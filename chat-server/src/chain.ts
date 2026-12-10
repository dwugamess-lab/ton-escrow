// What the chat server needs from the blockchain, and the checks it makes.
// The seller of a chat ALWAYS comes from here, never from what a user sends:
//   - the item's current owner, or
//   - if the item is held by a genuine Twinseal listing, the seller written in that listing.
import { Address, Cell, TupleBuilder, contractAddress } from '@ton/core';
import type { ContractProvider } from '@ton/core';
import { Sale, SaleState } from '../../build/Marketplace/Marketplace_Sale';
import { Deal, DealState } from '../../build/Marketplace/Marketplace_Deal';
import { Offer, OfferState } from '../../build/Marketplace/Marketplace_Offer';

export interface NftInfo { index: bigint; collection: Address | null; owner: Address }

/** The raw reads, so tests can swap in a sandbox or fakes. Each returns null when it can't read. */
export interface ChainReads {
    nftData(nft: Address): Promise<NftInfo | null>;
    nftAddressByIndex(collection: Address, index: bigint): Promise<Address | null>;
    codeHash(address: Address): Promise<string | null>;
    saleState(address: Address): Promise<SaleState | null>;
    dealState(address: Address): Promise<DealState | null>;
    offerState(address: Address): Promise<OfferState | null>;
    publicKey(wallet: Address): Promise<string | null>; // 64 hex chars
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

/** Code hashes of Twinseal's private-deal and offer contracts (a test checks them against the build). */
export const DEAL_CODE_HASH = '9bbe83676f1c1919abe05d7c5356b73640b5f8de3ddf649b1917b631d5c81891';
export const OFFER_CODE_HASH = '4c644dbbf72b308faae06d9821b9ddb9211cec3f6fa90711ae40d3d5f9673a93';

/**
 * May this chat's seller still write? Yes while the item is in their wallet, in their own genuine
 * Twinseal listing, in a genuine Twinseal private deal between exactly these two people, in a genuine
 * Twinseal offer from this buyer, or already with this buyer (trade done). No once it is anywhere else:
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
        const st = await reads.dealState(info.owner);
        return !!st && st.deployed && (await genuine(st, Deal.init(st.registry, st.id, st.cfg)))
            && st.cfg.seller.toRawString() === chat.seller && st.cfg.buyer.toRawString() === chat.buyer;
    }
    if (code === OFFER_CODE_HASH) {
        const st = await reads.offerState(info.owner);
        return !!st && st.deployed && (await genuine(st, Offer.init(st.registry, st.id, st.cfg))) && st.cfg.buyer.toRawString() === chat.buyer;
    }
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
        throw new ChainCheckError('Chat is only for Telegram usernames and numbers');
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
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Optional hooks for the toncenter reads. beforeRetry is asked before each extra try of a failed read;
 * false means "don't try again" (the read then fails as "can't read now"). The server uses it so that
 * retries count against the same per-minute budget as first tries (security review, 11 Dec 2026).
 * waits is only for tests.
 */
export interface ReadHooks { beforeRetry?: () => Promise<boolean>; waits?: number[] }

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
export function clientReads(client: RunMethodClient, hooks: ReadHooks = {}): ChainReads {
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
        async offerState(address) {
            return read('offer state', () => Offer.fromAddress(address).getState(client.provider(address)));
        },
        async publicKey(wallet) {
            const r = await run(wallet, 'get_public_key');
            if (!r) return null;
            try { return r.stack.readBigNumber().toString(16).padStart(64, '0'); } catch { return null; }
        },
    };
}
