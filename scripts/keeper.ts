// Keeper bot: finds expired offers and OTC deals and closes them, so deposits
// go back to their owners even if nobody presses "Reclaim". Funds can only go
// to the original depositors; the keeper just pays ~0.05 TON gas per close.
//
// Run:  KEEPER_MNEMONIC="word1 ... word24" REGISTRY=EQ... NETWORK=testnet TONCENTER_KEY=... npx ts-node scripts/keeper.ts
import { Address, Cell, beginCell, internal, toNano } from '@ton/core';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { TonClient } from '@ton/ton';
import { openBotWallet, rpc } from './wallet';
import { Offer, storeCloseOffer } from '../build/Marketplace/Marketplace_Offer';
import { Deal, storeDealClose } from '../build/Marketplace/Marketplace_Deal';

const NETWORK = process.env.NETWORK ?? 'testnet';
const endpoint = NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC';
const client = new TonClient({ endpoint, apiKey: process.env.TONCENTER_KEY });
const registry = Address.parse(process.env.REGISTRY!);
const INTERVAL_MS = Number(process.env.INTERVAL_MS ?? 5 * 60 * 1000);
// RUN_ONCE=1: do a single sweep and exit (used by the scheduled GitHub Actions job).
const RUN_ONCE = process.env.RUN_ONCE === '1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const Z = new Address(0, Buffer.alloc(32));
async function codeHashes() {
    const offer = await Offer.fromInit(Z, 0n, { $$type: 'OfferConfig', buyer: Z, nft: Z, collection: Z, price: 0n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
    const deal = await Deal.fromInit(Z, 0n, { $$type: 'DealConfig', seller: Z, buyer: Z, nft: Z, collection: Z, price: 0n, fee: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
    return { offer: offer.init!.code.hash().toString('hex'), deal: deal.init!.code.hash().toString('hex') };
}

const done = new Set<string>();   // closed contracts, never checked again
const known = new Map<string, 'offer' | 'deal'>();
let newestLt = 0n;

// State survives between scheduled runs (the workflow caches this file), so a
// run only reads registry transactions it has not seen yet and still knows
// every older offer/deal. Without it, each run started from scratch and saw at
// most the last ~1000 registry transactions.
const STATE_FILE = process.env.KEEPER_STATE_FILE;
function loadState() {
    if (!STATE_FILE || !existsSync(STATE_FILE)) return;
    try {
        const s = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
        if (s.registry !== registry.toRawString()) return;   // a different registry: start fresh
        newestLt = BigInt(s.newestLt ?? '0');
        for (const [a, k] of s.known ?? []) known.set(a, k);
        for (const a of s.done ?? []) done.add(a);
        console.log(`Loaded keeper state: ${known.size} known, ${done.size} done, newest lt ${newestLt}`);
    } catch (e) {
        console.error('Could not read keeper state, starting fresh:', (e as Error).message);
    }
}
function saveState() {
    if (!STATE_FILE) return;
    writeFileSync(STATE_FILE, JSON.stringify({
        registry: registry.toRawString(), newestLt: newestLt.toString(),
        known: [...known.entries()], done: [...done],
    }));
}

async function discover(hashes: { offer: string; deal: string }) {
    let lt: string | undefined, hash: string | undefined;
    let maxLt = newestLt;
    // First sweep (no saved state) reads the whole history; later ones only new pages.
    const maxPages = newestLt === 0n ? 2000 : 20;
    let complete = false;
    for (let page = 0; page < maxPages; page++) {
        const txs = await rpc(() => client.getTransactions(registry, { limit: 50, lt, hash, archival: true }));
        let reachedOld = false;
        for (const tx of txs) {
            if (tx.lt <= newestLt) { reachedOld = true; break; }
            if (tx.lt > maxLt) maxLt = tx.lt;
            for (const m of tx.outMessages.values()) {
                if (m.info.type !== 'internal' || !m.init?.code) continue;
                const h = m.init.code.hash().toString('hex');
                if (h === hashes.offer) known.set(m.info.dest.toString(), 'offer');
                if (h === hashes.deal) known.set(m.info.dest.toString(), 'deal');
            }
        }
        if (reachedOld || txs.length < 50) { complete = true; break; }
        lt = txs[txs.length - 1].lt.toString();
        hash = txs[txs.length - 1].hash().toString('base64');
        await sleep(1100);
    }
    // Only move the marker forward once everything newer than it was read;
    // otherwise the next run would skip the unread middle pages.
    if (complete) newestLt = maxLt;
    else console.log('Registry history not fully read this run; will continue next run.');
}

async function main() {
    const bot = await openBotWallet(client, process.env.KEEPER_MNEMONIC!, NETWORK !== 'mainnet', rpc);
    console.log(`Keeper wallet ${bot.address} (${bot.version}) on ${NETWORK}; registry ${registry.toString()}`);
    const hashes = await codeHashes();
    loadState();
    for (;;) {
        try {
            await discover(hashes);
            const now = Math.floor(Date.now() / 1000);
            for (const [addrS, kind] of known) {
                if (done.has(addrS)) continue;
                const addr = Address.parse(addrS);
                const st: { closed: boolean; cfg: { expiry: bigint } } = kind === 'offer'
                    ? await rpc(() => client.open(Offer.fromAddress(addr)).getState())
                    : await rpc(() => client.open(Deal.fromAddress(addr)).getState());
                if (st.closed) { done.add(addrS); continue; }
                if (now < Number(st.cfg.expiry)) continue;
                const body: Cell = kind === 'offer'
                    ? beginCell().store(storeCloseOffer({ $$type: 'CloseOffer', queryId: 0n })).endCell()
                    : beginCell().store(storeDealClose({ $$type: 'DealClose', queryId: 0n })).endCell();
                const seqno = await rpc(() => bot.getSeqno());
                await rpc(() => bot.send(seqno, [internal({ to: addr, value: toNano('0.05'), bounce: true, body })]));
                console.log(`${new Date().toISOString()} closed expired ${kind} ${addrS}`);
                done.add(addrS);
                await sleep(15000); // wait for seqno to advance
            }
        } catch (e) {
            console.error('keeper error (will retry):', (e as Error).message);
            if (RUN_ONCE) { if (process.env.GITHUB_ACTIONS) console.log(`::error::${(e as Error).message}`); process.exit(1); }
        }
        saveState();
        if (RUN_ONCE) {
            const m = `Sweep done: ${known.size} offers/deals found, ${done.size} already closed or refunded.`;
            console.log(process.env.GITHUB_ACTIONS ? `::notice::${m}` : m);
            return;
        }
        await sleep(INTERVAL_MS);
    }
}
main();
