import { Address, beginCell, Cell, contractAddress } from '@ton/core';
import { Sale, SaleState, loadSaleState, storeSaleState, OfferState, loadOfferState, storeOfferState, DealState, loadDealState, storeDealState } from './contracts/Marketplace_Sale';
import { Offer } from './contracts/Marketplace_Offer';
import { Deal } from './contracts/Marketplace_Deal';

/**
 * The market from the last visit, kept on this device so the next open can show it at once
 * while the app reads the chain again (Kave, 13 Dec 2026: "Loading the market…" took 10+ s).
 *
 * Safety: this is a copy for display only. The app keeps buying switched off until the fresh
 * read of the chain is done, and every trade it shows is checked again here (its address must
 * be the one our registry derives for its terms), so a changed or broken copy shows nothing.
 * Each contract state is stored exactly as the chain encodes it (the generated store/load
 * functions), so no number or address is rewritten by hand.
 */

export type Kind = 'sale' | 'offer' | 'deal';
export type CachedItem = {
    c: { kind: Kind; address: Address; createdAt?: number };
    st: { kind: 'sale'; s: SaleState } | { kind: 'offer'; s: OfferState } | { kind: 'deal'; s: DealState };
};
export type Snapshot = {
    items: CachedItem[];
    names: Map<string, string>;   // raw NFT address -> display name
    images: Map<string, string>;  // raw NFT address -> gift picture URL
    savedAt: number;              // ms
    newestLt: string | null;      // newest registry transaction already scanned
};

const VERSION = 1;
const MAX_ITEMS = 3000;
export const cacheKey = (network: string) => `twinseal_market_v${VERSION}_${network}`;

function stateCell(st: CachedItem['st']): Cell {
    const b = beginCell();
    if (st.kind === 'sale') storeSaleState(st.s)(b);
    else if (st.kind === 'offer') storeOfferState(st.s)(b);
    else storeDealState(st.s)(b);
    return b.endCell();
}

function readStateCell(kind: Kind, boc: string): CachedItem['st'] {
    const s = Cell.fromBase64(boc).beginParse();
    if (kind === 'sale') return { kind, s: loadSaleState(s) };
    if (kind === 'offer') return { kind, s: loadOfferState(s) };
    return { kind, s: loadDealState(s) };
}

/** The address our registry derives for this trade's (registry, id, terms). */
export async function derivedAddress(st: CachedItem['st']): Promise<Address> {
    const init = st.kind === 'sale' ? await Sale.init(st.s.registry, st.s.id, st.s.cfg)
        : st.kind === 'offer' ? await Offer.init(st.s.registry, st.s.id, st.s.cfg)
        : await Deal.init(st.s.registry, st.s.id, st.s.cfg);
    return contractAddress(0, init);
}

export function encodeSnapshot(snap: Snapshot, network: string, registry: Address): string {
    return JSON.stringify({
        v: VERSION, network, registry: registry.toRawString(), savedAt: snap.savedAt, newestLt: snap.newestLt,
        items: snap.items.slice(0, MAX_ITEMS).map((i) => ({
            k: i.c.kind, a: i.c.address.toRawString(), t: i.c.createdAt ?? null,
            s: stateCell(i.st).toBoc().toString('base64'),
        })),
        names: [...snap.names], images: [...snap.images],
    });
}

/** Reads a saved snapshot back. Returns null if it is missing, from another network or
 *  registry, or damaged. Items that fail the address check are left out. */
export async function decodeSnapshot(text: string | null, network: string, registry: Address): Promise<Snapshot | null> {
    if (!text) return null;
    try {
        const j = JSON.parse(text);
        if (j?.v !== VERSION || j.network !== network || j.registry !== registry.toRawString() || !Array.isArray(j.items)) return null;
        const items: CachedItem[] = [];
        for (const x of j.items.slice(0, MAX_ITEMS)) {
            try {
                if (x.k !== 'sale' && x.k !== 'offer' && x.k !== 'deal') continue;
                const address = Address.parse(x.a);
                const st = readStateCell(x.k, x.s);
                if (st.kind !== x.k || !st.s.deployed || !st.s.registry.equals(registry)) continue;
                if (!(await derivedAddress(st)).equals(address)) continue;
                items.push({ c: { kind: x.k, address, createdAt: typeof x.t === 'number' ? x.t : undefined }, st });
            } catch { /* skip a damaged entry */ }
        }
        const pairs = (v: any) => new Map<string, string>(Array.isArray(v) ? v.filter((p: any) => Array.isArray(p) && typeof p[0] === 'string' && typeof p[1] === 'string') : []);
        return {
            items, names: pairs(j.names), images: pairs(j.images),
            savedAt: typeof j.savedAt === 'number' ? j.savedAt : 0,
            newestLt: typeof j.newestLt === 'string' && /^\d+$/.test(j.newestLt) ? j.newestLt : null,
        };
    } catch { return null; }
}

/** A trade whose state can no longer change in a way the market shows (sold, cancelled, refunded).
 *  Its delivery record can still change in rare cases (a bounced item), so the app reads these
 *  again too, just after the open ones and less often. */
export const isSettled = (i: CachedItem) => i.st.s.closed;
