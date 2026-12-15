// Keeper bot: finds expired offers and OTC deals and closes them, so deposits
// go back to their owners even if nobody presses "Reclaim". Funds can only go
// to the original depositors; the keeper just pays ~0.05 TON gas per close.
//
// Run:  KEEPER_MNEMONIC="word1 ... word24" REGISTRY=EQ... NETWORK=testnet TONCENTER_KEY=... npx ts-node scripts/keeper.ts
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { Address, Cell, beginCell, internal, toNano } from '@ton/core';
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

/** True only if `addr` is the contract this registry deploys for the registry, id and terms it reports. */
async function genuine(kind: 'offer' | 'deal', addr: Address, st: { registry: Address; id: bigint; cfg: any }): Promise<boolean> {
    if (!st.registry.equals(registry)) return false;
    const c = kind === 'offer' ? await Offer.fromInit(st.registry, st.id, st.cfg) : await Deal.fromInit(st.registry, st.id, st.cfg);
    return c.address.equals(addr);
}

const done = new Set<string>();   // closed contracts, never checked again
const known = new Map<string, 'offer' | 'deal'>();
// Every registry transaction with lt <= doneLt has been scanned, except the
// ranges listed in `gaps` (left over when a sweep ran out of its page budget).
// Gap: scan backwards from (lt, hash) down to (exclusive) downTo.
interface Gap { lt: string; hash: string; downTo: string; }
let doneLt = 0n;
let gaps: Gap[] = [];

// STATE_FILE keeps this between runs (the GitHub Actions job caches it), so
// each run only reads new transactions and older trades are never forgotten.
// Without a state file the first run walks the whole history, over as many
// runs as needed.
const STATE_FILE = process.env.STATE_FILE;
const PAGE_BUDGET = Number(process.env.PAGE_BUDGET ?? 150); // 50 tx per page

function loadState() {
    if (!STATE_FILE || !existsSync(STATE_FILE)) return;
    const st = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    if (st.registry !== registry.toString()) return; // new registry: start over
    doneLt = BigInt(st.doneLt);
    gaps = st.gaps ?? [];
    for (const [a, k] of st.known ?? []) known.set(a, k);
    for (const a of st.done ?? []) done.add(a);
}

function saveState() {
    if (!STATE_FILE) return;
    writeFileSync(STATE_FILE, JSON.stringify({
        registry: registry.toString(), doneLt: doneLt.toString(), gaps, known: [...known], done: [...done],
    }));
}

/** Scan backwards from (lt, hash) (or the newest tx) down to downTo. Returns the cursor if the budget ran out. */
async function scan(hashes: { offer: string; deal: string }, from: { lt?: string; hash?: string }, downTo: bigint, budget: { pages: number }, top?: { lt: bigint }) {
    let { lt, hash } = from;
    for (;;) {
        if (budget.pages <= 0) return lt && hash ? { lt, hash } : null;
        budget.pages--;
        const txs = await rpc(() => client.getTransactions(registry, { limit: 50, lt, hash, archival: true }));
        for (const tx of txs) {
            if (tx.lt <= downTo) return null;
            if (top && tx.lt > top.lt) top.lt = tx.lt;
            for (const m of tx.outMessages.values()) {
                if (m.info.type !== 'internal' || !m.init?.code) continue;
                const h = m.init.code.hash().toString('hex');
                if (h === hashes.offer) known.set(m.info.dest.toString(), 'offer');
                if (h === hashes.deal) known.set(m.info.dest.toString(), 'deal');
            }
        }
        if (txs.length < 50) return null; // reached the start of history
        lt = txs[txs.length - 1].lt.toString();
        hash = txs[txs.length - 1].hash().toString('base64');
        await sleep(1100);
    }
}

async function discover(hashes: { offer: string; deal: string }) {
    const budget = { pages: PAGE_BUDGET };
    // A saved position past the registry's newest transaction can only come from a bad state file:
    // start over rather than skip every new offer and deal (security review, 13 Dec 2026).
    const last = (await rpc(() => client.getContractState(registry))).lastTransaction;
    if (last && doneLt > BigInt(last.lt)) { console.log('saved keeper state is ahead of the chain: scanning again from the start'); doneLt = 0n; gaps = []; }
    // 1. New transactions since the last sweep.
    const top = { lt: doneLt };
    const left = await scan(hashes, {}, doneLt, budget, top);
    if (left) gaps.push({ ...left, downTo: doneLt.toString() });
    doneLt = top.lt;
    // 2. Older ranges a previous sweep could not finish.
    const remaining: Gap[] = [];
    for (const g of gaps) {
        const rest = budget.pages > 0 ? await scan(hashes, { lt: g.lt, hash: g.hash }, BigInt(g.downTo), budget) : { lt: g.lt, hash: g.hash };
        if (rest) remaining.push({ ...rest, downTo: g.downTo });
    }
    gaps = remaining;
}

type Bot = Awaited<ReturnType<typeof openBotWallet>>;

/** Check one offer or deal and send a close if it is ours, open and expired. */
async function sweepOne(addrS: string, kind: 'offer' | 'deal', now: number, bot: Bot) {
    const addr = Address.parse(addrS);
    const st = kind === 'offer'
        ? await rpc(() => client.open(Offer.fromAddress(addr)).getState(), 3)
        : await rpc(() => client.open(Deal.fromAddress(addr)).getState(), 3);
    // The saved state file is only a hint (anything that can write the cache could add addresses):
    // close only a contract our registry really made, i.e. whose address is rebuilt from the
    // registry, id and terms it reports (security review, 13 Dec 2026).
    if (!(await genuine(kind, addr, st))) {
        console.log(`skipping ${addrS}: not a ${kind} made by this registry`);
        known.delete(addrS);
        return;
    }
    if (st.closed) { done.add(addrS); return; }
    if (now < Number(st.cfg.expiry)) return;
    const body: Cell = kind === 'offer'
        ? beginCell().store(storeCloseOffer({ $$type: 'CloseOffer', queryId: 0n })).endCell()
        : beginCell().store(storeDealClose({ $$type: 'DealClose', queryId: 0n })).endCell();
    const seqno = await rpc(() => bot.getSeqno());
    await rpc(() => bot.send(seqno, [internal({ to: addr, value: toNano('0.05'), bounce: true, body })]));
    // Not marked done here: the close could still fail or be dropped.
    // The next sweep reads the contract and marks it done only once
    // it is really closed (a duplicate close just bounces back).
    console.log(`${new Date().toISOString()} sent close for expired ${kind} ${addrS}`);
    await sleep(15000); // wait for seqno to advance
}

async function main() {
    const bot = await openBotWallet(client, process.env.KEEPER_MNEMONIC!, NETWORK !== 'mainnet', rpc);
    console.log(`Keeper wallet ${bot.address} (${bot.version}) on ${NETWORK}; registry ${registry.toString()}`);
    // Each close costs well under 0.05 GRAM; warn early so the owner can top up.
    if (bot.balance < toNano('0.5')) {
        const m = `Keeper wallet ${bot.address} on ${NETWORK} is low: ${Number(bot.balance) / 1e9} GRAM. Top it up (about 2 GRAM).`;
        console.log(process.env.GITHUB_ACTIONS ? `::warning::${m}` : m);
    }
    const hashes = await codeHashes();
    loadState();
    for (;;) {
        try {
            await discover(hashes);
            const now = Math.floor(Date.now() / 1000);
            let skipped = 0;
            for (const [addrS, kind] of known) {
                if (done.has(addrS)) continue;
                // One contract that can't be read or closed right now (not deployed, an RPC error) must not stop
                // the sweep for every other offer and deal: skip it and try again next run (part 24 review).
                try {
                    await sweepOne(addrS, kind, now, bot);
                } catch (e) {
                    console.log(`skipping ${addrS} this run: ${(e as Error).message}`);
                    skipped++;
                    // Many failures in a row usually means the RPC is down: stop here and save progress
                    // instead of running into the job's time limit.
                    if (skipped >= 5) { console.log('too many contracts could not be read: stopping this sweep early'); break; }
                }
            }
            if (skipped && process.env.GITHUB_ACTIONS) console.log(`::warning::${skipped} offer(s)/deal(s) could not be checked this run; the next run tries again.`);
        } catch (e) {
            console.error('keeper error (will retry):', (e as Error).message);
            saveState();
            if (RUN_ONCE) { if (process.env.GITHUB_ACTIONS) console.log(`::error::${(e as Error).message}`); process.exit(1); }
        }
        saveState();
        if (RUN_ONCE) {
            const m = `Sweep done: ${known.size} offers/deals found, ${done.size} already closed or refunded` +
                (gaps.length ? `; older history still being scanned (${gaps.length} range(s) left).` : '.');
            console.log(process.env.GITHUB_ACTIONS ? `::notice::${m}` : m);
            return;
        }
        await sleep(INTERVAL_MS);
    }
}
main();
