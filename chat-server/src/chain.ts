// What the chat server needs from the blockchain, and the checks it makes.
// The seller of a chat ALWAYS comes from here, never from what a user sends:
//   - the item's current owner, or
//   - if the item is held by a genuine Twinseal listing, the seller written in that listing.
import { Address, Cell, TupleBuilder, contractAddress } from '@ton/core';
import type { ContractProvider, Transaction } from '@ton/core';
import type { Deploy, ListingReads } from './listings';
import { Sale, SaleState } from '../../build/Marketplace/Marketplace_Sale';
import { Deal, DealState } from '../../build/Marketplace/Marketplace_Deal';
import { Offer } from '../../build/Marketplace/Marketplace_Offer';

export interface NftInfo { index: bigint; collection: Address | null; owner: Address }

/** The raw reads, so tests can swap in a sandbox or fakes. Each returns null when it can't read. */
export interface ChainReads {
    nftData(nft: Address): Promise<NftInfo | null>;
    nftAddressByIndex(collection: Address, index: bigint): Promise<Address | null>;
    codeHash(address: Address): Promise<string | null>;
    saleState(address: Address): Promise<SaleState | null>;
    dealState(address: Address): Promise<DealState | null>;
    publicKey(wallet: Address): Promise<string | null>; // 64 hex chars
    /** Device keys this wallet removed ON-CHAIN (successful text-comment transfers to the removal address), with the time
     *  (item 67 review, N7). Removal transactions from `wallet` back to time `since` (pages back as far as needed; throws ChainUnavailable
     *  if that point can't be reached, so "not found" always means "not there"). */
    revocations?(wallet: Address, revokeAddress: Address, since?: number): Promise<Map<string, number>>;
}

export interface ResolvedItem { nft: string; collection: string; seller: string; listing: string | null }

export class ChainCheckError extends Error {}

/**
 * The blockchain could not be read just now (toncenter down, rate limit, timeout). Never treated as
 * an answer: a failed read must not decide who the seller is or that an item is fake (security
 * review, 11 Dec 2026). The server answers 503 and saves nothing.
 */
export class ChainUnavailable extends Error {
    constructor() { super("Couldn't reach the blockchain just now. Try again in a minute."); }
}

/** A get-method that ran and failed (e.g. the contract does not exist) is an answer, not an outage. */
export const isAnswer = (e: unknown) => /exit_code|exit code/i.test(String((e as any)?.message || e));

/** Code hash of the deployed Sale contract. A test checks it still matches the build, so a
 *  contract change can't silently break listing checks. Saves work on every chat opened. */
export const SALE_CODE_HASH = '9345e05bbc6fceb38d58bb56212ffa1e7c475d81a1fa5867252fe11e311ecae6';

/** Code hash of Twinseal's private-deal contract (a test checks it against the build). */
export const DEAL_CODE_HASH = '9bbe83676f1c1919abe05d7c5356b73640b5f8de3ddf649b1917b631d5c81891';

/**
 * May this chat's seller still write? Yes while the item is in their wallet, in their own genuine open
 * Twinseal listing, in a genuine open Twinseal private deal between exactly these two people, or already
 * with this buyer (trade done). No once it is anywhere else:
 * someone who sold or gave the item away must not keep talking to buyers as "the seller" (security
 * review, 11 Dec 2026). The same places as the app's ownership safety stop. "Genuine" = our code, our
 * registry, this item, and the address the registry would derive. A failed read throws ChainUnavailable.
 */
export async function sellerStillHolds(reads: ChainReads, chat: { nft: string; seller: string; buyer: string }, registry: Address): Promise<boolean> {
    const nft = Address.parseRaw(chat.nft);
    const info = await reads.nftData(nft);
    if (!info) return false;
    const owner = info.owner.toRawString();
    if (owner === chat.seller || owner === chat.buyer) return true;
    const code = await reads.codeHash(info.owner);
    const genuine = async (st: { registry: Address; cfg: { nft: Address } }, init: Promise<{ code: Cell; data: Cell }>) =>
        st.registry.equals(registry) && st.cfg.nft.equals(nft) && contractAddress(0, await init).equals(info.owner);
    if (code === SALE_CODE_HASH) {
        const st = await reads.saleState(info.owner);
        return !!st && st.deployed && !st.closed && (await genuine(st, Sale.init(st.registry, st.id, st.cfg))) && st.cfg.seller.toRawString() === chat.seller;
    }
    if (code === DEAL_CODE_HASH) {
        // An open deal between exactly these two people (the seller put the item in; the buyer still has to pay).
        const st = await reads.dealState(info.owner);
        return !!st && st.deployed && !st.closed && (await genuine(st, Deal.init(st.registry, st.id, st.cfg)))
            && st.cfg.seller.toRawString() === chat.seller && st.cfg.buyer.toRawString() === chat.buyer;
    }
    // Not an offer: an offer holds the item only for the moment it passes it on to the buyer (it is closed
    // by then), and it does not record who accepted it, so it can't show this seller is the one (DeepSeek, round 4).
    return false;
}

let saleCodeHash: string | null = null;
/** Hash of the Sale contract code (the same for every listing). */
export async function knownSaleCodeHash(): Promise<string> {
    if (!saleCodeHash) {
        const zero = Address.parseRaw('0:' + '0'.repeat(64));
        const init = await Sale.init(zero, 0n, {
            $$type: 'SaleConfig', seller: zero, nft: zero, collection: zero, price: 0n,
            feeBps: 0n, royaltyBps: 0n, royaltyAddr: zero, feeWallet: zero, maxPrice: 0n,
        });
        saleCodeHash = init.code.hash().toString('hex');
    }
    return saleCodeHash;
}

/**
 * Works out who the seller is for a chat about this item. Fails closed: anything that can't be
 * confirmed on the blockchain is refused, so nobody can open a "chat about an item" with a
 * wallet of their choosing.
 */
export async function resolveItem(reads: ChainReads, nftInput: string, opts: { registry: Address; collections: Address[] }): Promise<ResolvedItem> {
    let nft: Address;
    try { nft = Address.parse(nftInput); } catch { throw new ChainCheckError('Not a valid item address'); }
    const info = await reads.nftData(nft);
    if (!info || !info.collection) throw new ChainCheckError('Could not find this item on the blockchain');
    const collection = info.collection;
    if (!opts.collections.some((c) => c.equals(collection))) {
        throw new ChainCheckError('Chat is only for items Twinseal supports');
    }
    // Anyone can deploy an item that claims a collection; the collection must confirm it.
    const confirmed = await reads.nftAddressByIndex(collection, info.index);
    if (!confirmed || !confirmed.equals(nft)) throw new ChainCheckError('The collection does not confirm this item');

    const owner = info.owner;
    const code = await reads.codeHash(owner);
    if (code && code === SALE_CODE_HASH) {
        const st = await reads.saleState(owner);
        if (!st || !st.deployed || st.closed || !st.registry.equals(opts.registry) || !st.cfg.nft.equals(nft)) {
            throw new ChainCheckError('Could not confirm this listing');
        }
        // Anyone can deploy our code with hand-made data; only the address the registry derives is genuine.
        const init = await Sale.init(st.registry, st.id, st.cfg);
        const expected = contractAddress(0, init);
        if (!expected.equals(owner)) throw new ChainCheckError('Could not confirm this listing');
        return { nft: nft.toRawString(), collection: collection.toRawString(), seller: st.cfg.seller.toRawString(), listing: owner.toRawString() };
    }
    return { nft: nft.toRawString(), collection: collection.toRawString(), seller: owner.toRawString(), listing: null };
}

/** Real reads through a TonClient-like object (toncenter). */
export interface RunMethodClient {
    runMethod(address: Address, name: string, stack?: any[]): Promise<{ stack: any }>;
    getContractState(address: Address): Promise<{ state: string; code: Buffer | null }>;
    provider(address: Address): ContractProvider;
    /** Only for new-listing alerts (item 39): the registry's newest transactions. */
    getTransactions?(address: Address, opts: { limit: number; lt?: string; hash?: string; archival?: boolean }): Promise<Transaction[]>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Optional hooks for the toncenter reads. beforeRetry is asked before each extra try of a failed read;
 * false means "don't try again" (the read then fails as "can't read now"). The server uses it so that
 * retries count against the same per-minute budget as first tries (security review, 11 Dec 2026).
 * waits is only for tests.
 */
export interface ReadHooks {
    beforeRetry?: () => Promise<boolean>; waits?: number[];
    /** toncenter v3 (base like https://toncenter.com/api/v3, key, fetch): lets removals be read as the wallet's own sends
     *  to the removal address only, so tiny transfers sent TO the wallet can't push them out of reach (whole-picture W-3). */
    v3?: { base: string; key?: string; fetch: typeof fetch };
}

/**
 * One blockchain read, tried up to 3 times. toncenter without an API key allows about 1 request a
 * second per IP, and Cloudflare shares IPs between many Workers, so "too many requests" is common.
 * A failure is logged (Cloudflare Workers Logs) with the reason, never with keys or user data.
 */
export async function readWithRetry<T>(what: string, f: () => Promise<T>, waits = [1200, 2500], beforeRetry?: () => Promise<boolean>): Promise<T> {
    for (let i = 0; ; i++) {
        try { return await f(); } catch (e: any) {
            const status = e?.response?.status ?? e?.status;
            const msg = String(e?.message || e);
            // A get-method that ran and failed (e.g. no such contract) is an answer, not a network problem.
            const answered = isAnswer(e);
            let retry = i < waits.length && !answered && (status === undefined || status === 429 || status >= 500);
            if (retry && beforeRetry && !(await beforeRetry())) retry = false; // out of budget: stop here
            console.log('chain read failed', what, status ?? '', msg.slice(0, 160), retry ? 'retrying' : 'giving up');
            if (!retry) throw e;
            await sleep(waits[i]);
        }
    }
}

/**
 * Reads through toncenter. Each read returns null only when the blockchain ANSWERED "no such thing"
 * (or the answer is not in the expected shape); when it could not be read at all it throws
 * ChainUnavailable. Before 11 Dec 2026 both were null, so a toncenter hiccup made a listed item's
 * "seller" the listing contract itself, or called a real item fake.
 */
/** Contracts the registry deployed in these transactions (with each transaction's lt and hash). */
function deploysOf(txs: Transaction[]): Deploy[] {
    const out: Deploy[] = [];
    for (const tx of txs) {
        for (const m of tx.outMessages.values()) {
            if (m.info.type !== 'internal' || !m.init?.code || !m.init.data) continue;
            out.push({ lt: tx.lt.toString(), hash: tx.hash().toString('base64'), now: tx.now, address: m.info.dest, codeHash: m.init.code.hash().toString('hex'), init: { code: m.init.code, data: m.init.data } });
        }
    }
    return out;
}

export function clientReads(client: RunMethodClient, hooks: ReadHooks = {}): ChainReads & ListingReads {
    async function read<T>(what: string, f: () => Promise<T>): Promise<T | null> {
        try { return await readWithRetry(what, f, hooks.waits, hooks.beforeRetry); } catch (e) {
            if (isAnswer(e)) return null;
            throw new ChainUnavailable();
        }
    }
    const run = (address: Address, name: string, stack?: any[]) => read(name, () => client.runMethod(address, name, stack));
    return {
        async nftData(nft) {
            const r = await run(nft, 'get_nft_data');
            if (!r) return null;
            try {
                r.stack.readBigNumber(); // init flag
                const index = r.stack.readBigNumber();
                const collection = r.stack.readAddressOpt();
                const owner = r.stack.readAddress();
                return { index, collection, owner };
            } catch { return null; }
        },
        async nftAddressByIndex(collection, index) {
            const tb = new TupleBuilder();
            tb.writeNumber(index);
            const r = await run(collection, 'get_nft_address_by_index', tb.build());
            if (!r) return null;
            try { return r.stack.readAddress(); } catch { return null; }
        },
        async codeHash(address) {
            const st = await read('state', () => client.getContractState(address));
            if (!st || st.state !== 'active' || !st.code) return null;
            try { return Cell.fromBoc(st.code)[0].hash().toString('hex'); } catch { return null; }
        },
        async saleState(address) {
            return read('sale state', () => Sale.fromAddress(address).getState(client.provider(address)));
        },
        async dealState(address) {
            return read('deal state', () => Deal.fromAddress(address).getState(client.provider(address)));
        },
        async registryDeploys(registry) {
            const get = client.getTransactions;
            if (!get) return [];
            const txs = await read('registry transactions', () => get.call(client, registry, { limit: 50 }));
            return deploysOf(txs ?? []);
        },
        async registryPage(registry, before) {
            const get = client.getTransactions;
            if (!get) return { deploys: [], last: null, count: 0 };
            const txs = (await read('registry history', () => get.call(client, registry, before ? { limit: 50, lt: before.lt, hash: before.hash, archival: true } : { limit: 50, archival: true }))) ?? [];
            const last = txs.length ? txs[txs.length - 1] : null;
            return { deploys: deploysOf(txs), last: last ? { lt: last.lt.toString(), hash: last.hash().toString('base64') } : null, count: txs.length };
        },
        async offerState(address) {
            return read('offer state', () => Offer.fromAddress(address).getState(client.provider(address)));
        },
        async tokenName(nft) {
            const r = await run(nft, 'get_telemint_token_name');
            if (!r) return null;
            try { return r.stack.readString(); } catch { return null; }
        },
        async domainName(nft) {
            const r = await run(nft, 'get_domain');
            if (!r) return null;
            try { return r.stack.readCell().beginParse().loadStringTail(); } catch { return null; }
        },
        async publicKey(wallet) {
            const r = await run(wallet, 'get_public_key');
            if (!r) return null;
            try { return r.stack.readBigNumber().toString(16).padStart(64, '0'); } catch { return null; }
        },
        async revocations(wallet, revokeAddress, since = 0) {
            const out = new Map<string, number>();
            if (hooks.v3) return await ownRemovals(hooks.v3, wallet, revokeAddress, since, read, hooks.beforeRetry);
            const get = client.getTransactions;
            if (!get) return out;
            // Page back until `since` (whole-picture review, round 2, Meta): a busy wallet's removal may be further back
            // than the newest 50, and peers scan further too. If 6 pages (300) don't reach it, the answer is
            // "can't tell", never "not removed".
            const txs: any[] = [];
            let from: { lt: string; hash: string } | undefined;
            for (let page = 0; ; page++) {
                if (page >= 6) throw new ChainUnavailable();
                // Each extra page is one more toncenter read: it takes budget like a retry does.
                if (page > 0 && hooks.beforeRetry && !(await hooks.beforeRetry())) throw new ChainUnavailable();
                const got = await read('wallet transactions', () => get.call(client, wallet, from ? { limit: 50, lt: from.lt, hash: from.hash, inclusive: false } as any : { limit: 50 }));
                if (got === null) throw new ChainUnavailable();
                const fresh = from ? got.filter((tx: any) => tx.lt.toString() !== from!.lt) : got;
                txs.push(...fresh);
                const last = got[got.length - 1];
                if (got.length < 50 || !last || last.now < since) break;
                from = { lt: last.lt.toString(), hash: last.hash().toString('base64') };
            }
            for (const tx of txs) {
                const d: any = tx.description;
                if (d?.aborted || (d?.computePhase?.type === 'vm' && d.computePhase.success === false) || d?.actionPhase?.success === false) continue;
                for (const m of tx.outMessages.values()) {
                    if (m.info.type !== 'internal' || !m.info.dest.equals(revokeAddress)) continue;
                    try {
                        const sl = m.body.beginParse();
                        if (sl.remainingBits < 32 || sl.loadUint(32) !== 0) continue;
                        const text = sl.loadStringTail();
                        const k = /^twinseal-revoke v1 ([A-Za-z0-9_-]{43})$/.exec(text)?.[1];
                        if (k && (!out.has(k) || out.get(k)! > tx.now)) out.set(k, tx.now);
                    } catch { /* not a text comment */ }
                }
            }
            return out;
        },
    };
}

/**
 * Removals as the wallet's OWN messages to the removal address (toncenter v3 /messages?source=&destination=),
 * whole-picture review W-3. Anyone can send a wallet thousands of tiny transfers; those are not messages FROM the
 * wallet, so they never count against the page limit. Each answer must really be from this wallet to that address;
 * anything else, or more than 6 pages (600 removals), is "can't tell" (ChainUnavailable), never "not removed".
 */
async function ownRemovals(v3: NonNullable<ReadHooks['v3']>, wallet: Address, revokeAddress: Address, since: number,
    read: <T>(what: string, f: () => Promise<T>) => Promise<T | null>, beforeRetry?: () => Promise<boolean>): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const me = wallet.toRawString(), to = revokeAddress.toRawString();
    const raw = (a: unknown) => { try { return typeof a === 'string' ? Address.parse(a).toRawString() : null; } catch { return null; } };
    for (let page = 0; ; page++) {
        if (page >= 6) throw new ChainUnavailable();
        if (page > 0 && beforeRetry && !(await beforeRetry())) throw new ChainUnavailable();
        const url = `${v3.base}/messages?source=${encodeURIComponent(me)}&destination=${encodeURIComponent(to)}&start_utime=${Math.max(0, Math.floor(since))}&limit=100&offset=${page * 100}&sort=desc`;
        const j: any = await read('wallet removals', async () => {
            const res = await v3.fetch(url, { headers: v3.key ? { 'X-API-Key': v3.key } : {} });
            if (!res.ok) throw Object.assign(new Error('toncenter ' + res.status), { status: res.status });
            return res.json();
        });
        const msgs: any[] | null = Array.isArray(j?.messages) ? j.messages : null;
        if (!msgs) throw new ChainUnavailable();
        for (const m of msgs) {
            if (raw(m?.source) !== me || raw(m?.destination) !== to) throw new ChainUnavailable();
            const at = Number(m.created_at);
            if (!Number.isFinite(at) || at < since) continue;
            try {
                const sl = Cell.fromBase64(String(m?.message_content?.body ?? '')).beginParse();
                if (sl.remainingBits < 32 || sl.loadUint(32) !== 0) continue;
                const k = /^twinseal-revoke v1 ([A-Za-z0-9_-]{43})$/.exec(sl.loadStringTail())?.[1];
                if (k && (!out.has(k) || out.get(k)! > at)) out.set(k, at);
            } catch { /* not a text comment */ }
        }
        if (msgs.length < 100) return out;
    }
}
