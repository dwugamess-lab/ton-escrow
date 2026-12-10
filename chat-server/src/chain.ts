// What the chat server needs from the blockchain, and the checks it makes.
// The seller of a chat ALWAYS comes from here, never from what a user sends:
//   - the item's current owner, or
//   - if the item is held by a genuine Twinseal listing, the seller written in that listing.
import { Address, Cell, TupleBuilder, contractAddress } from '@ton/core';
import type { ContractProvider } from '@ton/core';
import { Sale, SaleState } from '../../build/Marketplace/Marketplace_Sale';

export interface NftInfo { index: bigint; collection: Address | null; owner: Address }

/** The raw reads, so tests can swap in a sandbox or fakes. Each returns null when it can't read. */
export interface ChainReads {
    nftData(nft: Address): Promise<NftInfo | null>;
    nftAddressByIndex(collection: Address, index: bigint): Promise<Address | null>;
    codeHash(address: Address): Promise<string | null>;
    saleState(address: Address): Promise<SaleState | null>;
    publicKey(wallet: Address): Promise<string | null>; // 64 hex chars
}

export interface ResolvedItem { nft: string; collection: string; seller: string; listing: string | null }

export class ChainCheckError extends Error {}

/** Code hash of the deployed Sale contract. A test checks it still matches the build, so a
 *  contract change can't silently break listing checks. Saves work on every chat opened. */
export const SALE_CODE_HASH = '9345e05bbc6fceb38d58bb56212ffa1e7c475d81a1fa5867252fe11e311ecae6';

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
 * One blockchain read, tried up to 3 times. toncenter without an API key allows about 1 request a
 * second per IP, and Cloudflare shares IPs between many Workers, so "too many requests" is common.
 * A failure is logged (Cloudflare Workers Logs) with the reason, never with keys or user data.
 */
export async function readWithRetry<T>(what: string, f: () => Promise<T>, waits = [1200, 2500]): Promise<T> {
    for (let i = 0; ; i++) {
        try { return await f(); } catch (e: any) {
            const status = e?.response?.status ?? e?.status;
            const msg = String(e?.message || e);
            // A get-method that ran and failed (e.g. no such contract) is an answer, not a network problem.
            const answered = /exit_code|exit code/i.test(msg);
            const retry = i < waits.length && !answered && (status === undefined || status === 429 || status >= 500);
            console.log('chain read failed', what, status ?? '', msg.slice(0, 160), retry ? 'retrying' : 'giving up');
            if (!retry) throw e;
            await sleep(waits[i]);
        }
    }
}

export function clientReads(client: RunMethodClient): ChainReads {
    const run = (address: Address, name: string, stack?: any[]) => readWithRetry(name, () => client.runMethod(address, name, stack));
    return {
        async nftData(nft) {
            try {
                const r = await run(nft, 'get_nft_data');
                r.stack.readBigNumber(); // init flag
                const index = r.stack.readBigNumber();
                const collection = r.stack.readAddressOpt();
                const owner = r.stack.readAddress();
                return { index, collection, owner };
            } catch { return null; }
        },
        async nftAddressByIndex(collection, index) {
            try {
                const tb = new TupleBuilder();
                tb.writeNumber(index);
                const r = await run(collection, 'get_nft_address_by_index', tb.build());
                return r.stack.readAddress();
            } catch { return null; }
        },
        async codeHash(address) {
            try {
                const st = await readWithRetry('state', () => client.getContractState(address));
                if (st.state !== 'active' || !st.code) return null;
                return Cell.fromBoc(st.code)[0].hash().toString('hex');
            } catch { return null; }
        },
        async saleState(address) {
            try { return await readWithRetry('sale state', () => Sale.fromAddress(address).getState(client.provider(address))); } catch { return null; }
        },
        async publicKey(wallet) {
            try {
                const r = await run(wallet, 'get_public_key');
                return r.stack.readBigNumber().toString(16).padStart(64, '0');
            } catch { return null; }
        },
    };
}
