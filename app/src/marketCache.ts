import { Address, beginCell, Cell, contractAddress } from '@ton/core';
import { Sale, SaleState, loadSaleState, storeSaleState, OfferState, loadOfferState, storeOfferState, DealState, loadDealState, storeDealState } from './contracts/Marketplace_Sale';
import { Offer } from './contracts/Marketplace_Offer';
import { Deal } from './contracts/Marketplace_Deal';
import type { ScanGap } from './chain';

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
    gaps?: ScanGap[];             // older registry history not read yet (continued on the next scans)
};

// 2: names are kept only once the collection confirmed the item (8-AI review, part 13 debate).
const VERSION = 2;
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
    // Too many trades to keep them all: save no scan point, so the next visit reads the whole
    // history again instead of losing the trades left out (8-AI review, part 14).
    const whole = snap.items.length <= MAX_ITEMS;
    return JSON.stringify({
        v: VERSION, network, registry: registry.toRawString(), savedAt: snap.savedAt,
        newestLt: whole ? snap.newestLt : null, gaps: whole ? snap.gaps ?? [] : [],
        items: snap.items.slice(0, MAX_ITEMS).map((i) => ({
            k: i.c.kind, a: i.c.address.toRawString(), t: i.c.createdAt ?? null,
            s: stateCell(i.st).toBoc().toString('base64'),
        })),
        names: [...snap.names], images: [...snap.images],
    });
}

/** Saved scan gaps, checked field by field. Anything odd drops the saved newest-scan point too
 *  (see decodeSnapshot), so a damaged entry means a fresh full scan, never a skipped stretch. */
export function readGaps(v: unknown): ScanGap[] | null {
    if (v === undefined) return [];
    if (!Array.isArray(v) || v.length > 50) return null;
    const out: ScanGap[] = [];
    for (const g of v) {
        if (!g || typeof g.lt !== 'string' || !/^\d{1,20}$/.test(g.lt) || typeof g.hash !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(g.hash)
            || !(g.stop === null || (typeof g.stop === 'string' && /^\d{1,20}$/.test(g.stop) && BigInt(g.stop) < BigInt(g.lt)))) return null;
        out.push({ lt: g.lt, hash: g.hash, stop: g.stop });
    }
    return out;
}

/** Reads a saved snapshot back. Returns null if it is missing, from another network or
 *  registry, or damaged. Items that fail the address check are left out. */
export async function decodeSnapshot(text: string | null, network: string, registry: Address): Promise<Snapshot | null> {
    if (!text) return null;
    try {
        const j = JSON.parse(text);
        if (j?.v !== VERSION || j.network !== network || j.registry !== registry.toRawString() || !Array.isArray(j.items)) return null;
        const items: CachedItem[] = [];
        // Every saved trade must come back. If one is left out (damaged) or the list is too long,
        // the saved scan point is dropped too, so the next scan reads the whole history again.
        let whole = j.items.length <= MAX_ITEMS;
        const seen = new Set<string>();
        for (const x of j.items.slice(0, MAX_ITEMS)) {
            try {
                if (x.k !== 'sale' && x.k !== 'offer' && x.k !== 'deal') { whole = false; continue; }
                const address = Address.parse(x.a);
                if (seen.has(address.toRawString())) continue;
                const st = readStateCell(x.k, x.s);
                if (st.kind !== x.k || !st.s.deployed || !st.s.registry.equals(registry)) { whole = false; continue; }
                if (!(await derivedAddress(st)).equals(address)) { whole = false; continue; }
                seen.add(address.toRawString());
                items.push({ c: { kind: x.k, address, createdAt: typeof x.t === 'number' && Number.isFinite(x.t) ? x.t : undefined }, st });
            } catch { whole = false; /* skip a damaged entry */ }
        }
        const gaps = readGaps(j.gaps);
        // Labels: only for an item of a trade that came back above, short strings only (seedLabels
        // checks each one again). A label for any other address is dropped (8-AI review, part 14 debate).
        const nfts = new Set(items.map((i) => i.st.s.cfg.nft.toRawString()));
        const pairs = (v: any) => new Map<string, string>(Array.isArray(v) ? v.slice(0, 2 * MAX_ITEMS).filter((p: any) => Array.isArray(p)
            && typeof p[0] === 'string' && nfts.has(p[0]) && typeof p[1] === 'string' && p[1].length <= 300) : []);
        return {
            items, names: pairs(j.names), images: pairs(j.images),
            savedAt: typeof j.savedAt === 'number' && Number.isFinite(j.savedAt) ? Math.min(j.savedAt, Date.now()) : 0,
            // Damaged gaps or a left-out trade: forget the scan point as well, so the next scan reads everything again.
            newestLt: whole && gaps !== null && typeof j.newestLt === 'string' && /^\d{1,20}$/.test(j.newestLt) ? j.newestLt : null,
            gaps: whole ? gaps ?? [] : [],
        };
    } catch { return null; }
}

/** A trade whose state can no longer change in a way the market shows (sold, cancelled, refunded).
 *  Its delivery record can still change in rare cases (a bounced item), so the app reads these
 *  again too, just after the open ones and less often. */
export const isSettled = (i: CachedItem) => i.st.s.closed;
