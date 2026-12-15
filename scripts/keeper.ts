// Keeper bot: finds expired offers and OTC deals and closes them, so deposits
// go back to their owners even if nobody presses "Reclaim". Funds can only go
// to the original depositors; the keeper just pays ~0.05 TON gas per close.
//
// Run:  KEEPER_MNEMONIC="word1 ... word24" REGISTRY=EQ... NETWORK=testnet TONCENTER_KEY=... npx ts-node scripts/keeper.ts
import { existsSync, readFileSync, renameSync, writeFileSync } from 'fs';
import { Address, Cell, beginCell, internal, toNano } from '@ton/core';
import { TonClient } from '@ton/ton';
import { openBotWallet, rpc } from './wallet';
import { Gap, Sent, envNumber, ghText, parseState, sendDue } from './keeperState';
import { Offer, storeCloseOffer } from '../build/Marketplace/Marketplace_Offer';
import { Deal, storeDealClose } from '../build/Marketplace/Marketplace_Deal';

const NETWORK = process.env.NETWORK ?? 'testnet';
// Part 24 review: a typo must not silently pick the other network's endpoint.
if (NETWORK !== 'testnet' && NETWORK !== 'mainnet') throw new Error(`NETWORK must be testnet or mainnet, not "${NETWORK}"`);
const endpoint = NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC';
const client = new TonClient({ endpoint, apiKey: process.env.TONCENTER_KEY });
const registry = Address.parse(process.env.REGISTRY!);
const INTERVAL_MS = envNumber('INTERVAL_MS', 5 * 60 * 1000, 10_000);
// RUN_ONCE=1: do a single sweep and exit (used by the scheduled GitHub Actions job).
const RUN_ONCE = process.env.RUN_ONCE === '1';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const Z = new Address(0, Buffer.alloc(32));
/** Code hashes of the Offer and Deal contracts the live registry deploys (the Deal one is the same pin the
 *  chat server uses). If the contract source changes without a new registry, the keeper would find nothing
 *  and still finish green, so a mismatch stops the run red instead (whole-picture review, W-7). */
export const PINNED_CODE_HASHES = {
    offer: '4c644dbbf72b308faae06d9821b9ddb9211cec3f6fa90711ae40d3d5f9673a93',
    deal: '9bbe83676f1c1919abe05d7c5356b73640b5f8de3ddf649b1917b631d5c81891',
};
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
let doneLt = 0n;
let gaps: Gap[] = [];
// When this state began. After FRESH_AFTER the keeper forgets everything and walks the whole history again, so a
// damaged or tampered cache (say, open contracts wrongly marked done) can hide a contract for a week at most.
let startedAt = Math.floor(Date.now() / 1000);
// Where the next sweep starts in the list of contracts, so a sweep cut short by its time limit doesn't
// always leave the same contracts unchecked.
let cursor = 0;
const SWEEP_MS = envNumber('SWEEP_MS', 8 * 60 * 1000, 30_000);
// Closes sent per contract (count, time of the last one): a contract that keeps refusing its close is retried
// less and less often instead of costing 0.05 GRAM every run (part 24 review).
let sent: Record<string, Sent> = {};
const RECHECK_DONE = envNumber('RECHECK_DONE', 10, 0);

// STATE_FILE keeps this between runs (the GitHub Actions job caches it), so
// each run only reads new transactions and older trades are never forgotten.
// Without a state file the first run walks the whole history, over as many
// runs as needed.
const STATE_FILE = process.env.STATE_FILE;
const PAGE_BUDGET = envNumber('PAGE_BUDGET', 150, 1); // 50 tx per page

function loadState() {
    if (!STATE_FILE || !existsSync(STATE_FILE)) return;
    const st = parseState(readFileSync(STATE_FILE, 'utf8'), registry.toString(), Math.floor(Date.now() / 1000));
    if (!st) { console.log('keeper state is missing, damaged or a week old: walking the whole history again'); return; }
    doneLt = st.doneLt;
    gaps = st.gaps;
    for (const [a, k] of st.known) known.set(a, k);
    for (const a of st.done) done.add(a);
    startedAt = st.startedAt;
    cursor = st.cursor;
    sent = st.sent;
}

function saveState(at = cursor) {
    if (!STATE_FILE) return;
    for (const a of Object.keys(sent)) if (done.has(a) || !known.has(a)) delete sent[a];
    // Write a new file and swap it in, so a run killed mid-write never leaves half a file (part 24 review).
    writeFileSync(STATE_FILE + '.tmp', JSON.stringify({
        registry: registry.toString(), doneLt: doneLt.toString(), gaps, known: [...known], done: [...done], startedAt, cursor: at, sent,
    }));
    renameSync(STATE_FILE + '.tmp', STATE_FILE);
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
    // Marked closed in the saved state but open on chain (a tampered cache): forget the mark.
    if (done.has(addrS)) { console.log(`${addrS} was marked closed but is still open: checking it again`); done.delete(addrS); }
    if (now < Number(st.cfg.expiry)) return;
    // A close already went out recently (or keeps failing): don't pay for another one yet.
    if (!sendDue(sent[addrS], now)) return;
    if ((sent[addrS]?.n ?? 0) >= 3) warn(`${kind} ${addrS} is still open after ${sent[addrS].n} closes; trying again (now once a day).`);
    const body: Cell = kind === 'offer'
        ? beginCell().store(storeCloseOffer({ $$type: 'CloseOffer', queryId: 0n })).endCell()
        : beginCell().store(storeDealClose({ $$type: 'DealClose', queryId: 0n })).endCell();
    const seqno = await rpc(() => bot.getSeqno());
    await rpc(() => bot.send(seqno, [internal({ to: addr, value: toNano('0.05'), bounce: true, body })]));
    sent[addrS] = { n: (sent[addrS]?.n ?? 0) + 1, at: now };
    // Not marked done here: the close could still fail or be dropped.
    // The next sweep reads the contract and marks it done only once
    // it is really closed (a duplicate close just bounces back).
    console.log(`${new Date().toISOString()} sent close for expired ${kind} ${addrS}`);
    // Wait until the wallet's seqno really moved on, so the next close doesn't reuse it and get dropped.
    for (let waited = 0; waited < 90_000; waited += 5000) {
        await sleep(5000);
        try { if ((await bot.getSeqno()) > seqno) return; } catch { /* RPC hiccup: keep waiting */ }
    }
    throw new Error(`the close for ${addrS} was sent but the wallet's seqno did not move within 90 s`);
}

function warn(m: string) { console.log(process.env.GITHUB_ACTIONS ? `::warning::${ghText(m)}` : m); }

async function main() {
    const bot = await openBotWallet(client, process.env.KEEPER_MNEMONIC!, NETWORK !== 'mainnet', rpc);
    console.log(`Keeper wallet ${bot.address} (${bot.version}) on ${NETWORK}; registry ${registry.toString()}`);
    // Each close costs well under 0.05 GRAM; warn early so the owner can top up.
    if (bot.balance < toNano('0.5')) {
        const m = `Keeper wallet ${bot.address} on ${NETWORK} is low: ${Number(bot.balance) / 1e9} GRAM. Top it up (about 2 GRAM).`;
        warn(m);
    }
    const hashes = await codeHashes();
    if (hashes.offer !== PINNED_CODE_HASHES.offer || hashes.deal !== PINNED_CODE_HASHES.deal) {
        const m = 'The Offer/Deal contract code built here is not the code the live registry deploys. Update PINNED_CODE_HASHES only together with a new registry.';
        if (process.env.GITHUB_ACTIONS) console.log(`::error::${ghText(m)}`);
        console.error(m);
        process.exit(1);
    }
    loadState();
    for (;;) {
        let failed = '';
        // Finding new contracts and closing known ones are separate: a registry scan that fails (RPC down,
        // a bad saved range) must not stop the closes for offers and deals already known (part 24 review).
        try {
            await discover(hashes);
        } catch (e) {
            failed = `looking for new offers/deals failed: ${(e as Error).message}`;
            console.error('keeper error (will retry):', failed);
        }
        try {
            const now = Math.floor(Date.now() / 1000);
            let skipped = 0, inARow = 0;
            const list = [...known].filter(([a]) => !done.has(a));
            // Re-check a few contracts the saved state says are closed, picked at random each run: a cache that
            // wrongly marks open contracts closed is then caught within days, without waiting for the weekly
            // fresh start (part 24 debate, DeepSeek).
            const closed = [...known].filter(([a]) => done.has(a));
            for (let i = 0; i < Math.min(RECHECK_DONE, closed.length); i++) {
                const j = i + Math.floor(Math.random() * (closed.length - i));
                [closed[i], closed[j]] = [closed[j], closed[i]];
                list.push(closed[i]);
            }
            const until = Date.now() + SWEEP_MS;
            let checked = 0;
            for (; checked < list.length; checked++) {
                // Stop in time to save progress before the job's limit; the next run starts where this one stopped.
                if (Date.now() > until) { console.log(`time is up: ${list.length - checked} contract(s) left for the next run`); break; }
                const [addrS, kind] = list[(cursor + checked) % list.length];
                // One contract that can't be read or closed right now (not deployed, an RPC error) must not stop
                // the sweep for every other offer and deal: skip it and try again next run (part 24 review).
                try {
                    await sweepOne(addrS, kind, now, bot);
                    inARow = 0;
                } catch (e) {
                    console.log(`skipping ${addrS} this run: ${(e as Error).message}`);
                    skipped++;
                    // Many failures IN A ROW usually means the RPC is down: stop here and save progress
                    // instead of running into the job's time limit. The next run starts after this point.
                    if (++inARow >= 5) { console.log('5 contracts in a row could not be read: stopping this sweep early'); checked++; break; }
                }
                // Save progress now and then, so a run stopped by the job's time limit doesn't lose it all.
                if (checked % 20 === 19) saveState((cursor + checked + 1) % list.length);
            }
            cursor = list.length ? (cursor + checked) % list.length : 0;
            if (skipped) warn(`${skipped} offer(s)/deal(s) could not be checked this run; the next run tries again.`);
        } catch (e) {
            failed = failed || (e as Error).message;
            console.error('keeper error (will retry):', (e as Error).message);
        }
        if (failed) {
            saveState();
            if (RUN_ONCE) { if (process.env.GITHUB_ACTIONS) console.log(`::error::${ghText(failed)}`); process.exit(1); }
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
