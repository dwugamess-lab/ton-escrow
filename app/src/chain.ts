import { Address, contractAddress, beginCell, Cell, fromNano, toNano, TupleBuilder } from '@ton/core';
import { TonClient } from '@ton/ton';
import { ENDPOINT, INDEX_API, TONCENTER_KEY, REGISTRY, GAS, knownCollectionKind, knownCollectionName, DEPLOY_OWNER, DEPLOY_FEE_WALLET } from './config';
import { indexFetch, throttledAdapter } from './throttle';
import { notTelegramStyle, plainLabel, stripHidden, withUnverified } from './labelText';
import { DomainCheck, DomainStatus, domainLabel, domainTradeCheck, isTonDnsCollection } from './tonDomains';
import { TELEMINT_MIN_BALANCE, TG_NUMBERS, TG_USERNAMES, giftImageFromUri, isUsernameOrNumberCollection, labelFromUri, telemintLabel, telemintTopUpFor } from './telegramItems';
import { giftOriginText } from './privacy';
import {
    Marketplace, storeCreateSale, storeCreateOffer, storeCreateDeal, CollectionCfg,
} from './contracts/Marketplace_Marketplace';
import { storeSetPaused, storeSetMaxPrice, storeSetFees, storeSetCollection } from './contracts/Marketplace_Marketplace';
import { storeStateInit } from '@ton/core';
import { Sale, SaleState, storeBuy, storeCancelSale, storeChangePrice, storeNftTransfer, storeRetryDelivery } from './contracts/Marketplace_Sale';
import { Offer, OfferState, storeCloseOffer } from './contracts/Marketplace_Offer';
import { Deal, DealState, storeDealCommit, storeDealPay, storeDealClose } from './contracts/Marketplace_Deal';

export const client = new TonClient({ endpoint: ENDPOINT, apiKey: TONCENTER_KEY || undefined, httpAdapter: throttledAdapter(!!TONCENTER_KEY) });

export type Kind = 'sale' | 'offer' | 'deal';
export interface Child { kind: Kind; address: Address; createdAt?: number; }
export type AnyState = { kind: 'sale'; s: SaleState } | { kind: 'offer'; s: OfferState } | { kind: 'deal'; s: DealState };

// ---------- code hashes of genuine trade contracts ----------
const Z = new Address(0, Buffer.alloc(32));
let codeHashes: Promise<Record<string, Kind>> | null = null;
function knownCodes() {
    if (!codeHashes) {
        codeHashes = (async () => {
            const sale = await Sale.fromInit(Z, 0n, { $$type: 'SaleConfig', seller: Z, nft: Z, collection: Z, price: 0n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, maxPrice: 0n });
            const offer = await Offer.fromInit(Z, 0n, { $$type: 'OfferConfig', buyer: Z, nft: Z, collection: Z, price: 0n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
            const deal = await Deal.fromInit(Z, 0n, { $$type: 'DealConfig', seller: Z, buyer: Z, nft: Z, collection: Z, price: 0n, fee: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
            return {
                [sale.init!.code.hash().toString('hex')]: 'sale',
                [offer.init!.code.hash().toString('hex')]: 'offer',
                [deal.init!.code.hash().toString('hex')]: 'deal',
            } as Record<string, Kind>;
        })();
        // If it ever fails, let the next call try again instead of failing forever (Meta AI, part 12).
        codeHashes.catch(() => { codeHashes = null; });
    }
    return codeHashes;
}

/** A stretch of registry history not read yet: continue paging from (lt, hash) down to stop
 *  (exclusive; null = down to the registry's first transaction). */
export type ScanGap = { lt: string; hash: string; stop: string | null };

/**
 * Every genuine trade contract is deployed by the registry, so we discover them
 * from the registry's own outgoing deploy messages. Nothing else is shown.
 * since: the newest registry transaction (lt) already scanned. Paging stops there, so a
 * repeat scan reads only what is new (usually one request instead of all history).
 * gaps: older stretches an earlier scan could not finish (too long, or the node lacked
 * history). Each scan reads what is new first, then continues the gaps with the pages left,
 * so a long history is read over several refreshes and nothing is skipped (8-AI review, part 12).
 */
export async function scanRegistry(maxPages = 10, since: string | null = null, gaps: ScanGap[] = []):
    Promise<{ children: Child[]; newestLt: string | null; gaps: ScanGap[]; complete: boolean }> {
    if (!REGISTRY) return { children: [], newestLt: since, gaps: [], complete: true };
    const codes = await knownCodes();
    const out: Child[] = [];
    let budget = maxPages;
    let newestLt: string | null = since;
    // Read from (lt, hash) down to stop. Returns null when that stretch is fully read,
    // or where to continue next time.
    const walk = async (from: { lt?: string; hash?: string }, stopLt: string | null, first: boolean): Promise<ScanGap | null> => {
        const stop = stopLt ? BigInt(stopLt) : null;
        let lt = from.lt, hash = from.hash;
        while (budget > 0) {
            budget--;
            // Archival nodes see the full history, but testnet toncenter often has none
            // available (HTTP 542), so fall back to a regular node.
            // to_lt: toncenter returns only transactions newer than stop (an empty answer,
            // about 50 bytes instead of about 120 KB, when nothing changed).
            const to_lt = stopLt ?? undefined;
            let archival = true;
            const txs = await client
                .getTransactions(REGISTRY!, { limit: 50, lt, hash, to_lt, archival: true })
                .catch(() => { archival = false; return client.getTransactions(REGISTRY!, { limit: 50, lt, hash, to_lt }); });
            if (first && txs.length && (newestLt === null || txs[0].lt > BigInt(newestLt))) newestLt = txs[0].lt.toString();
            first = false;
            for (const tx of txs) {
                if (stop !== null && tx.lt <= stop) return null; // reached what an earlier scan read
                for (const m of tx.outMessages.values()) {
                    if (m.info.type !== 'internal' || !m.init?.code || !m.init.data) continue;
                    const kind = codes[m.init.code.hash().toString('hex')];
                    // Bind the address to the deployed code+data, so a faulty or
                    // malicious RPC cannot slip a different address into the market.
                    if (kind && contractAddress(0, { code: m.init.code, data: m.init.data }).equals(m.info.dest)) {
                        out.push({ kind, address: m.info.dest, createdAt: tx.now });
                    }
                }
            }
            if (txs.length < 50) {
                // A short page from an archival node = the registry's first transaction. A regular
                // node may simply not keep older history: keep the place and try again later (Meta AI).
                if (archival || (stop === null && txs.length === 0 && lt === undefined)) return null;
                return txs.length ? { lt: txs[txs.length - 1].lt.toString(), hash: txs[txs.length - 1].hash().toString('base64'), stop: stopLt }
                    : lt && hash ? { lt, hash, stop: stopLt } : null;
            }
            const last = txs[txs.length - 1];
            lt = last.lt.toString();
            hash = last.hash().toString('base64');
        }
        return lt && hash ? { lt, hash, stop: stopLt } : null;
    };
    // 1. What is new since the last scan.
    const rest: ScanGap[] = [];
    const fresh = await walk({}, since, true);
    if (fresh) rest.push(fresh);
    // 2. Older stretches left over from earlier scans, newest first.
    for (const g of gaps) {
        const still = await walk({ lt: g.lt, hash: g.hash }, g.stop, false);
        if (still) rest.push(still);
    }
    return { children: out, newestLt, gaps: rest, complete: rest.length === 0 };
}

export async function readState(c: Child): Promise<AnyState | null> {
    try {
        if (c.kind === 'sale') return { kind: 'sale', s: await client.open(Sale.fromAddress(c.address)).getState() };
        if (c.kind === 'offer') return { kind: 'offer', s: await client.open(Offer.fromAddress(c.address)).getState() };
        return { kind: 'deal', s: await client.open(Deal.fromAddress(c.address)).getState() };
    } catch {
        return null; // not deployed / not ours
    }
}

/** Read a contract that the user opened from a shared link, and check it is genuinely ours. */
export async function readVerified(address: Address): Promise<AnyState | null> {
    if (!REGISTRY) return null;
    const st = await client.getContractState(address);
    if (st.state !== 'active' || !st.code) return null;
    const codes = await knownCodes();
    const kind = codes[Cell.fromBoc(st.code)[0].hash().toString('hex')];
    if (!kind) return null;
    const s = await readState({ kind, address });
    if (!s || !s.s.deployed || !s.s.registry.equals(REGISTRY)) return null;
    // Anyone can deploy our code with hand-made data (deployed = true, any fee
    // wallet). Only the address the registry itself derives is genuine.
    if (!(await expectedAddress(s)).equals(address)) return null;
    return s;
}

/** The address the registry derives for this trade's (registry, id, cfg). */
export async function expectedAddress(st: AnyState): Promise<Address> {
    const init =
        st.kind === 'sale' ? await Sale.init(st.s.registry, st.s.id, st.s.cfg)
        : st.kind === 'offer' ? await Offer.init(st.s.registry, st.s.id, st.s.cfg)
        : await Deal.init(st.s.registry, st.s.id, st.s.cfg);
    return contractAddress(0, init);
}

// ---------- NFT checks ----------
export interface NftInfo { index: bigint; collection: Address | null; owner: Address; }

export async function nftData(nft: Address): Promise<NftInfo | null> {
    try {
        const r = await client.runMethod(nft, 'get_nft_data');
        // init = 0: the item is not set up yet (no real owner); treat it as unreadable.
        if (r.stack.readBigNumber() === 0n) return null;
        const index = r.stack.readBigNumber();
        const collection = r.stack.readAddressOpt();
        const owner = r.stack.readAddress();
        return { index, collection, owner };
    } catch {
        return null;
    }
}

// ---------- the connected wallet's NFTs (for the Sell / Deal pickers) ----------
/** group: one per collection. key is the collection address (or 'none'); label is our
 *  vetted name, else the collection's own name marked unverified (metadata is untrusted). */
export type OwnedNft = { address: Address; collection: Address | null; name: string; collectionName: string | null; group: { key: string; label: string; vetted: boolean }; giftOrigin: string | null };

/** A display name for an item. Names in metadata are written by whoever made the
 *  collection, so they are shown only as a label: what is traded is always the
 *  item's address, and the collection's vetted status comes from our own list. */
function nftLabel(n: any, meta: any): string {
    // .ton domains: the indexer reads the name from the item itself (content.domain). Only
    // trusted for the official TON DNS collection, and only if it is a plain domain name.
    try {
        if (n?.collection_address && isTonDnsCollection(Address.parse(n.collection_address))) {
            const d = domainLabel(n?.content?.domain);
            if (d) return d;
        }
    } catch { /* fall through */ }
    // The kind of the collection the item NAMES (our vetted list). Telegram-style labels
    // ("@name", "+888...") come from the metadata link only for Telegram's own collections;
    // any other collection could put "/username/durov.json" in its link (8-AI review, part 13).
    let kind: string | null = null;
    try { if (n?.collection_address) kind = knownCollectionKind(Address.parse(n.collection_address)); } catch { kind = null; }
    const uri: string = n?.content?.uri ?? '';
    const fromUri = typeof uri === 'string' && (kind === 'username' || kind === 'number' || kind === 'gift') ? labelFromUri(uri) : null;
    if (fromUri && !fromUri.includes('#')) return fromUri;   // @username or +888 number
    const name = meta?.token_info?.[0]?.name ?? n?.content?.name;
    // Strip invisible and text-direction characters, so a made-up name can't
    // visually reorder or hide part of itself (e.g. to look like another item).
    if (typeof name === 'string') { const clean = plainLabel(name); if (clean) return notTelegramStyle(clean, kind); }
    if (fromUri) return fromUri;                              // gift: "Plushpepe #1081"
    return 'Item #' + String(n?.index ?? '?');
}

/** Pictures of Telegram gifts, by raw item address. Filled from the same indexer reads as
 *  the names, and only for items whose collection is on our vetted gift list. */
const imageCache = new Map<string, string>();
function rememberImage(n: any): void {
    try {
        if (!n?.collection_address) return;
        if (knownCollectionKind(Address.parse(n.collection_address)) !== 'gift') return;
        const img = giftImageFromUri(n?.content?.uri);
        if (img) imageCache.set(Address.parse(n.address).toRawString(), img);
    } catch { /* pictures are best effort */ }
}
/** The public "Gifted by … to …" line of vetted Telegram gifts (item 52), by raw item address.
 *  null = the indexer showed no such line; missing = not looked up yet. */
const originCache = new Map<string, string | null>();
function rememberOrigin(n: any, meta: any): string | null {
    try {
        if (!n?.collection_address || knownCollectionKind(Address.parse(n.collection_address)) !== 'gift') return null;
        const line = giftOriginText(meta?.token_info?.[0]);
        originCache.set(Address.parse(n.address).toRawString(), line);
        return line;
    } catch { return null; }
}
/** The public "Gifted by" line of a vetted gift, null if it shows none, undefined if not looked up yet. */
export function cachedGiftOrigin(nft: Address): string | null | undefined {
    return originCache.get(nft.toRawString());
}
/** Looks the item up if needed (best effort: undefined when the indexer can't be reached). */
export async function giftOrigin(nft: Address): Promise<string | null | undefined> {
    if (!originCache.has(nft.toRawString())) {
        try {
            const j = await indexFetch(`${INDEX_API}/nft/items?address=${encodeURIComponent(nft.toRawString())}&limit=1`);
            for (const n of j.nft_items ?? []) { rememberImage(n); rememberOrigin(n, j.metadata?.[n.address]); }
            if (!originCache.has(nft.toRawString())) originCache.set(nft.toRawString(), null);
        } catch { return undefined; }
    }
    return originCache.get(nft.toRawString());
}

/** The picture for an item, if it is a vetted Telegram gift whose name was loaded. */
export function nftImage(nft: Address | string | null | undefined): string | null {
    if (!nft) return null;
    try { return imageCache.get((typeof nft === 'string' ? Address.parse(nft) : nft).toRawString()) ?? null; } catch { return null; }
}

/** NFTs the wallet owns right now, from toncenter's indexer, vetted collections first.
 *  Read-only and best effort: a failed lookup just leaves the address box. */
export async function ownedNfts(owner: Address, max = 500): Promise<OwnedNft[]> {
    const out: OwnedNft[] = [];
    for (let offset = 0; offset < max; offset += 100) {
        const url = `${INDEX_API}/nft/items?owner_address=${encodeURIComponent(owner.toRawString())}&limit=100&offset=${offset}`;
        const j = await indexFetch(url);
        const items: any[] = j.nft_items ?? [];
        for (const n of items) {
            try {
                const address = Address.parse(n.address);
                const collection = n.collection_address ? Address.parse(n.collection_address) : null;
                const collectionName = collection ? knownCollectionName(collection) : null;
                const name = nftLabel(n, j.metadata?.[n.address]);
                if (claimsKnownCollection(n)) needsProof.add(address.toRawString());
                rememberImage(n);
                const giftOrigin = rememberOrigin(n, j.metadata?.[n.address]);
                const own = collection ? j.metadata?.[n.collection_address]?.token_info?.[0]?.name : null;
                const ownName = typeof own === 'string' && plainLabel(own) ? plainLabel(own).slice(0, 40) + ' (unverified)' : (collection ? 'Collection ' + collection.toString().slice(-6) : 'No collection');
                const group = { key: collection ? collection.toRawString() : 'none', label: collectionName ?? ownName, vetted: !!collectionName };
                out.push({ address, collection, name, collectionName, group, giftOrigin });
            } catch { /* skip malformed entries */ }
        }
        if (items.length < 100) break;
    }
    // Items that claim a known collection: ask the collection (first ones first). A refused claim
    // leaves the known group; an item not checked yet keeps " (unverified)" on its name.
    await proveItems(out.map((o) => o.address), 40);
    for (const o of out) {
        const k = o.address.toRawString();
        if (!needsProof.has(k)) continue;
        if (proven.get(k) === false && o.collection) {
            o.group = { key: 'claim:' + o.collection.toRawString(), label: `Claims to be ${o.collectionName ?? 'a known collection'} (unverified)`, vetted: false };
            o.collectionName = null;
        }
        o.name = shownLabel(k, o.name);
    }
    out.sort((a, b) => Number(!!b.collectionName) - Number(!!a.collectionName) || a.name.localeCompare(b.name));
    return out;
}

/**
 * The collection an item belongs to, and its Twinseal-verified name only if the collection itself confirms
 * the item (get_nft_address_by_index). Anyone can deploy an item that merely CLAIMS to be in a known
 * collection (for example a fake "@durov" naming the Telegram Usernames collection), so the claim alone
 * is never shown as verified (security review, 13 Dec 2026).
 */
export async function confirmedCollection(nft: Address): Promise<{ collection: Address | null; name: string | null }> {
    const info = await nftData(nft).catch(() => null);
    if (!info?.collection) return { collection: null, name: null };
    const known = knownCollectionName(info.collection);
    if (!known) return { collection: info.collection, name: null };
    return { collection: info.collection, name: (await nftBelongsTo(nft, info)) ? known : null };
}

/** Display details of one NFT for the confirmation screen (best effort). */
export async function describeNft(nft: Address): Promise<TxItem> {
    // Same lookup as everywhere else: indexer with retries, then the item's own name (Telegram items).
    const name = (await nftNames([nft]).catch(() => new Map<string, string>())).get(nft.toRawString()) ?? 'NFT';
    const c = await confirmedCollection(nft);
    const collection = c.collection ? (c.name ?? 'Unverified collection') : 'Unknown collection';
    return { name, collection, address: nft.toString(), verified: !!c.collection && !!c.name };
}

/** Contracts this wallet sent NFTs to (its last 100 outgoing NFT transfers), as raw addresses.
 *  An offer contract does not record who accepted it, so My trades uses this to show the
 *  seller's side of an accepted offer. Best effort: an empty set if the lookup fails. */
export async function nftSentTo(owner: Address): Promise<Set<string>> {
    const out = new Set<string>();
    try {
        const j = await indexFetch(`${INDEX_API}/nft/transfers?owner_address=${encodeURIComponent(owner.toRawString())}&direction=out&limit=100&sort=desc`);
        for (const t of j.nft_transfers ?? []) {
            if (t.transaction_aborted) continue;
            try { if (Address.parse(t.old_owner).equals(owner)) out.add(Address.parse(t.new_owner).toRawString()); } catch { /* skip */ }
        }
    } catch { /* history is best effort */ }
    return out;
}

/** Names and gift pictures already looked up, to keep with the market snapshot (labels only). */
export function knownLabels(addrs: Address[]): { names: Map<string, string>; images: Map<string, string> } {
    const names = new Map<string, string>(), images = new Map<string, string>();
    for (const a of addrs) {
        const k = a.toRawString();
        const n = nameCache.get(k); if (n && (!needsProof.has(k) || proven.get(k) === true)) names.set(k, n);   // unproven claims are not kept
        const i = imageCache.get(k); if (i) images.set(k, i);
    }
    return { names, images };
}
/** Fills the name and picture lists from the last visit's snapshot, so names show at once
 *  and are not looked up again. A gift picture is kept only if it is a Telegram gift URL. */
export function seedLabels(names: Map<string, string>, images: Map<string, string>): void {
    for (const [k, v] of names) { const clean = typeof v === 'string' && v.length <= 120 ? stripHidden(v) : ''; if (!nameCache.has(k) && clean) nameCache.set(k, clean); }
    for (const [k, v] of images) if (!imageCache.has(k) && /^https:\/\/nft\.fragment\.com\/gift\/[a-z0-9]{1,40}-\d{1,9}\.webp$/.test(v)) imageCache.set(k, v);
}

/** Display names for many NFTs at once (labels only; trades always use addresses). */
const nameCache = new Map<string, string>();
/** Items whose label only means something if the item really is in the known collection it
 *  names (a Telegram username/number/gift or a .ton domain). Anyone can deploy an item that
 *  CLAIMS such a collection and calls itself "@durov", so these labels carry " (unverified)"
 *  until the collection itself confirms the item (8-AI review, part 13 debate). */
const needsProof = new Set<string>();
const proven = new Map<string, boolean>();
const PROOFS_PER_CALL = 20;
function claimsKnownCollection(n: any): boolean {
    try {
        if (!n?.collection_address) return false;
        const c = Address.parse(n.collection_address);
        return isTonDnsCollection(c) || knownCollectionKind(c) !== null;
    } catch { return false; }
}
/** Ask the collections about items whose label depends on them (at most `limit` lookups). */
const proofTries = new Map<string, number>();
async function proveItems(addrs: Address[], limit = PROOFS_PER_CALL): Promise<void> {
    // Items asked about least often go first, so a few that keep failing can't hold back the
    // rest of a long list: each retry moves further through it (8-AI review, part 13 round 2).
    const todo = addrs.filter((a) => needsProof.has(a.toRawString()) && !proven.has(a.toRawString()))
        .sort((x, y) => (proofTries.get(x.toRawString()) ?? 0) - (proofTries.get(y.toRawString()) ?? 0))
        .slice(0, limit);
    for (const a of todo) {
        const k = a.toRawString();
        proofTries.set(k, (proofTries.get(k) ?? 0) + 1);
        try {
            // Only a clear answer decides. A network error leaves the item undecided (still shown
            // "(unverified)" and asked again later), never marked as refused for the session.
            const r = await client.runMethod(a, 'get_nft_data');
            const init = r.stack.readBigNumber(); const index = r.stack.readBigNumber(); const collection = r.stack.readAddressOpt();
            if (init === 0n || !collection) { proven.set(k, false); continue; }   // not set up / no collection: a clear no
            const tb = new TupleBuilder(); tb.writeNumber(index);
            const c = await client.runMethod(collection, 'get_nft_address_by_index', tb.build());
            proven.set(k, c.stack.readAddress().equals(a));
        } catch { /* not decided: ask again next time */ }
    }
}
/** The label to show: unproven claims of a known collection are marked. */
function shownLabel(raw: string, label: string): string {
    return needsProof.has(raw) && proven.get(raw) !== true ? withUnverified(label) : label;
}
/** How many of these items still wait for their collection to confirm them (for a retry). */
export function unprovenCount(addrs: Address[]): number {
    return addrs.filter((a) => needsProof.has(a.toRawString()) && !proven.has(a.toRawString()) && nameCache.has(a.toRawString())).length;
}
export async function nftNames(addrs: Address[]): Promise<Map<string, string>> {
    const want = addrs.filter((a) => !nameCache.has(a.toRawString()));
    for (let i = 0; i < want.length; i += 50) {
        const part = want.slice(i, i + 50);
        const asked = new Set(part.map((a) => a.toRawString()));
        const q = part.map((a) => 'address=' + encodeURIComponent(a.toRawString())).join('&');
        try {
            const j = await indexFetch(`${INDEX_API}/nft/items?${q}&limit=50`);
            for (const n of j.nft_items ?? []) {
                try { const raw = Address.parse(n.address).toRawString(); if (!asked.has(raw)) continue; /* only addresses we asked for (8-AI review, part 13) */ if (claimsKnownCollection(n)) needsProof.add(raw); nameCache.set(raw, nftLabel(n, j.metadata?.[n.address])); rememberImage(n); rememberOrigin(n, j.metadata?.[n.address]); } catch { /* skip */ }
            }
        } catch { /* names are best effort */ }
    }
    // Telegram usernames, numbers and gifts can also name themselves: ask the item directly.
    for (const a of want.filter((x) => !nameCache.has(x.toRawString())).slice(0, 10)) {
        try {
            const r = await client.runMethod(a, 'get_telemint_token_name');
            const label = telemintLabel(r.stack.readString());
            if (label) { needsProof.add(a.toRawString()); nameCache.set(a.toRawString(), label); }
        } catch { /* not a Telegram item */ }
    }
    // .ton domains name themselves too (get_domain), when the indexer had nothing.
    for (const a of want.filter((x) => !nameCache.has(x.toRawString())).slice(0, 10)) {
        try {
            const info = await nftData(a);
            if (!info || !isTonDnsCollection(info.collection)) continue;
            const label = domainLabel((await client.runMethod(a, 'get_domain')).stack.readCell().beginParse().loadStringTail());
            if (label) { needsProof.add(a.toRawString()); nameCache.set(a.toRawString(), label); }
        } catch { /* best effort */ }
    }
    await proveItems(addrs);
    const out = new Map<string, string>();
    for (const a of addrs) { const k = a.toRawString(); const n = nameCache.get(k); if (n) out.set(k, shownLabel(k, n)); }
    return out;
}

/** After a wallet reports "sent": did the destination process a message from us since
 *  `sinceSec`? 'ok' = processed and accepted, 'failed' = processed but refused (the
 *  value bounces back minus fees), null = not seen yet. Never guesses. */
export async function checkDelivery(dest: Address, from: Address, sinceSec: number, payload?: string): Promise<'ok' | 'failed' | null> {
    // Match THIS message, not just "the newest one from this wallet": the body we asked the wallet
    // to send must be the body that arrived (8-AI review, part 13). A quick retry or another
    // message from the same wallet to the same contract can no longer answer for this one.
    let want: Buffer | null = null;
    try { want = (payload ? Cell.fromBase64(payload) : beginCell().endCell()).hash(); } catch { return null; } // unreadable body: never match "any message" (whole-picture review)
    try {
        const txs = await client.getTransactions(dest, { limit: 40 });
        for (const tx of txs) {
            if (tx.now < sinceSec - 5) continue;
            const im = tx.inMessage;
            if (!im || im.info.type !== 'internal' || !im.info.src.equals(from)) continue;
            if (!want || !im.body.hash().equals(want)) continue;
            const d: any = tx.description;
            const ok = d?.type === 'generic' && !d.aborted && d.computePhase?.type === 'vm' && d.computePhase.success && d.actionPhase?.success !== false;
            return ok ? 'ok' : 'failed';
        }
        return null;
    } catch { return null; }
}

/** True if the collection itself confirms this NFT is one of its items. */
export async function nftBelongsTo(nft: Address, info: NftInfo): Promise<boolean> {
    if (!info.collection) return false;
    try {
        const tb = new TupleBuilder();
        tb.writeNumber(info.index);
        const r = await client.runMethod(info.collection, 'get_nft_address_by_index', tb.build());
        return r.stack.readAddress().equals(nft);
    } catch {
        return false;
    }
}

export async function collectionTerms(collection: Address): Promise<CollectionCfg | null> {
    if (!REGISTRY) return null;
    return client.open(Marketplace.fromAddress(REGISTRY)).getCollectionTerms(collection);
}

/** ok: verified, buying/paying allowed. Only vetted collections can be ok. */
export interface Verification { ok: boolean; label: string; collection: Address | null;
    /** .ton domains only: when the yearly renewal is due (unix seconds), if it could be read. */
    domainExpiresAt?: number | null;
    /** A longer, plain explanation when buying is refused for a reason the buyer should read. */
    detail?: string; }

/** What a trade contract says about its NFT (from its immutable cfg). */
export interface ItemTerms { nft: Address; collection: Address; feeBps: bigint | null; royaltyBps: bigint; royaltyAddr: Address;
    /** The trade's deadline (unix seconds), if it has one: a .ton domain must stay valid past it. */
    until?: number; }

/** A .ton domain's renewal time and auction state, read from the item itself. null if unreadable. */
export async function domainStatus(nft: Address): Promise<DomainStatus | null> {
    try {
        const lf = await client.runMethod(nft, 'get_last_fill_up_time');
        const lastFillUp = lf.stack.readNumber();
        const au = await client.runMethod(nft, 'get_auction_info');
        const bidder = au.stack.readAddressOpt();
        const bid = au.stack.readBigNumber();
        const end = au.stack.readNumber();
        return { lastFillUp, inAuction: !!bidder || bid > 0n || end > 0 };
    } catch {
        return null;
    }
}

/** Fresh .ton domain check, right before paying (see tonDomains.ts). */
export async function checkDomainNow(nft: Address, until?: number): Promise<DomainCheck> {
    return domainTradeCheck(await domainStatus(nft), Math.floor(Date.now() / 1000), until);
}

/**
 * Full buyer-side check. Fails closed: any error, or anything we cannot
 * confirm, means "not verified" and buying/paying stays disabled.
 *  1. the NFT reports a collection, and that collection confirms the item;
 *  2. the collection is one we vetted (per-network allowlist). Anyone can deploy
 *     a collection plus an item that vouch for each other, so others are refused;
 *  3. the collection the trade was created with is that same collection;
 *  4. fee, royalty and royalty address match the registry's terms for it.
 */
export async function verifyItem(t: ItemTerms): Promise<Verification> {
    try {
        const info = await nftData(t.nft);
        if (!info || !info.collection) return { ok: false, label: 'Not a recognised NFT', collection: null };
        const belongs = await nftBelongsTo(t.nft, info);
        if (!belongs) return { ok: false, label: 'Collection does not confirm this item', collection: info.collection };
        const name = knownCollectionName(info.collection);
        if (!name) return { ok: false, label: 'Unlisted collection, not verified', collection: info.collection };
        if (!t.collection.equals(info.collection)) {
            return { ok: false, label: 'Trade names a different collection', collection: info.collection };
        }
        const terms = await collectionTerms(info.collection);
        if (!terms) return { ok: false, label: 'Could not read fee terms', collection: info.collection };
        if ((t.feeBps !== null && terms.feeBps !== t.feeBps) || terms.royaltyBps !== t.royaltyBps
            || (t.royaltyBps > 0n && !terms.royaltyAddr.equals(t.royaltyAddr))) {
            // Terms may also differ because fees changed after listing; still flag it.
            return { ok: false, label: 'Fee terms do not match this collection', collection: info.collection };
        }
        if (isTonDnsCollection(info.collection)) {
            // .ton domain: refuse if it is in an auction or its yearly renewal is under 60 days away.
            const d = await checkDomainNow(t.nft, t.until);
            if (!d.ok) return { ok: false, label: d.short, detail: d.reason, collection: info.collection, domainExpiresAt: d.expiresAt };
            return { ok: true, label: name, collection: info.collection, domainExpiresAt: d.expiresAt };
        }
        return { ok: true, label: name, collection: info.collection };
    } catch {
        return { ok: false, label: 'Could not verify (network error), try again later', collection: null };
    }
}

// ---------- transaction builders (TON Connect messages) ----------
/** item: the NFT this action concerns. The confirmation screen shows it and asks the
 *  user to tick that it is the right one before the wallet opens. */
/** verified: true only when the collection is a vetted one AND it confirmed this item. The pre-sign
 *  sheet shows "Twinseal-verified" only on this flag, never from the collection text (8-AI review, part 16). */
export interface TxItem { name: string; collection: string; address: string; verified?: boolean }
export interface TxMessage {
    address: string; amount: string; payload?: string; stateInit?: string; summary: string;
    item?: TxItem;
    /** UI extras for the pre-sign sheet (all optional; the sheet has safe defaults). */
    action?: string;                                         // primary button, e.g. "Yes, buy @name"
    itemRole?: { title: string; explain: string; tag: string };   // what the NFT address is
    dest?: { title: string; explain: string; tag: string };       // what the destination address is
    lines?: [string, string][];                              // itemised amounts
    ack?: string;                                            // a tick the user must give first
    extra?: { title: string; explain: string; tag: string; addr: string };
    /** NFT transfers: the wallet message goes to the item itself; this is where the item moves to. */
    moveTo?: string;   // e.g. the other party in a private deal
    done?: string;                                           // success message once confirmed
    plain?: boolean;                                         // cancels/reclaims: simple confirm
}
const b64 = (c: Cell) => c.toBoc().toString('base64');
const qid = () => BigInt(Date.now());
const tonStr = (n: bigint) => `${fromNano(n)} GRAM`;

export function fwdEmpty() {
    return beginCell().storeUint(0, 1).endCell().asSlice();
}

export function txCreateSale(nft: Address, collection: Address, price: bigint): TxMessage {
    const body = beginCell().store(storeCreateSale({ $$type: 'CreateSale', queryId: qid(), nft, collection, price })).endCell();
    return { address: REGISTRY!.toString(), amount: toNano(GAS.createSale).toString(), payload: b64(body), summary: `Create a listing at ${tonStr(price)} (step 1 of 2). Unused gas is returned when the listing closes.` };
}

export function txNftTo(nft: Address, owner: Address, to: Address, kind: 'sale' | 'deal'): TxMessage {
    const forward = toNano(kind === 'sale' ? GAS.saleForward : GAS.dealForward);
    const body = beginCell().store(storeNftTransfer({
        $$type: 'NftTransfer', queryId: qid(), newOwner: to, responseDestination: owner, customPayload: null, forwardAmount: forward, forwardPayload: fwdEmpty(),
    })).endCell();
    return {
        address: nft.toString(), amount: toNano(kind === 'sale' ? GAS.nftIntoSale : GAS.nftIntoDeal).toString(), payload: b64(body), moveTo: to.toString(),
        summary: `Lock your NFT in the ${kind === 'sale' ? 'listing' : 'escrow'} contract ${short(to)}. Only you can cancel and get it back${kind === 'deal' ? ' (or it returns automatically after the deadline)' : ''}.`,
    };
}

/** Telegram's username/number NFTs refuse any transfer that would leave the item holding
 *  less than 1 GRAM (error 206, "not enough funds"). Items minted with less, or worn down
 *  by storage fees, need a top-up sent with the transfer; it stays inside the NFT and
 *  moves with it to the next owner. Only for the Telegram Usernames and Anonymous Numbers
 *  collections: gifts answer the same name getter but have no such rule (see
 *  telegramItems.ts). Capped at 1 GRAM and shown on the confirmation screen. */
export { TELEMINT_MIN_BALANCE };
export async function telemintTopUp(nft: Address): Promise<bigint> {
    const info = await nftData(nft);
    let nameItem: boolean;
    if (info) {
        // gifts and other NFTs: no top-up. The collection the item names must also confirm it
        // (get_nft_address_by_index), so a look-alike item can't collect the top-up (8-AI review, part 13).
        nameItem = isUsernameOrNumberCollection(info.collection) && await nftBelongsTo(nft, info);
    } else {
        // Could not read the item's collection: no top-up. Any contract can answer Telegram's name
        // getter, so it can't decide where GRAM goes; a real username or number just bounces back
        // to the seller and can be listed again (8-AI review, part 13).
        return 0n;
    }
    if (!nameItem) return 0n;
    return telemintTopUpFor(true, await client.getBalance(nft));
}

/** txNftTo plus any Telemint top-up the item needs. Use this for every deposit. */
export async function txNftToChecked(nft: Address, owner: Address, to: Address, kind: 'sale' | 'deal'): Promise<TxMessage> {
    const [extra, item] = await Promise.all([telemintTopUp(nft), describeNft(nft)]);
    const m = { ...txNftTo(nft, owner, to, kind), item };
    if (extra === 0n) return m;
    return { ...m, amount: (BigInt(m.amount) + extra).toString(),
        summary: m.summary + ` Includes ${tonStr(extra)} that Telegram requires this username/number NFT to hold (at least 1 GRAM); it stays inside the NFT and goes with it to the new owner.` };
}

export function txBuy(sale: Address, price: bigint): TxMessage {
    const body = beginCell().store(storeBuy({ $$type: 'Buy', queryId: qid(), expectedPrice: price })).endCell();
    return { address: sale.toString(), amount: (price + toNano(GAS.buyExtra)).toString(), payload: b64(body), summary: `Buy for exactly ${tonStr(price)}. If the price changed or someone bought first, your GRAM comes back automatically.` };
}

export function txCancelSale(sale: Address): TxMessage {
    const body = beginCell().store(storeCancelSale({ $$type: 'CancelSale', queryId: qid() })).endCell();
    return { address: sale.toString(), amount: toNano(GAS.cancel).toString(), payload: b64(body), summary: 'Cancel the listing and return the NFT to you. No fee.' };
}

export function txChangePrice(sale: Address, newPrice: bigint): TxMessage {
    const body = beginCell().store(storeChangePrice({ $$type: 'ChangePrice', queryId: qid(), newPrice })).endCell();
    return { address: sale.toString(), amount: toNano('0.05').toString(), payload: b64(body), summary: `Change the price to ${tonStr(newPrice)}.` };
}

export function txCreateOffer(nft: Address, collection: Address, price: bigint, hours: bigint): TxMessage {
    const body = beginCell().store(storeCreateOffer({ $$type: 'CreateOffer', queryId: qid(), nft, collection, price, durationHours: hours })).endCell();
    return { address: REGISTRY!.toString(), amount: (price + toNano(GAS.offerExtra)).toString(), payload: b64(body), summary: `Offer ${tonStr(price)} for this NFT for ${hours} hours. Your GRAM is locked in an offer contract; you can withdraw it at any time before the owner accepts.` };
}

export function txCloseOffer(offer: Address): TxMessage {
    const body = beginCell().store(storeCloseOffer({ $$type: 'CloseOffer', queryId: qid() })).endCell();
    return { address: offer.toString(), amount: toNano(GAS.close).toString(), payload: b64(body), summary: 'Close the offer and refund the GRAM to the buyer.' };
}

export function txCreateDeal(buyer: Address, nft: Address, collection: Address, price: bigint, hours: bigint): TxMessage {
    const body = beginCell().store(storeCreateDeal({ $$type: 'CreateDeal', queryId: qid(), buyer, nft, collection, price, durationHours: hours })).endCell();
    return { address: REGISTRY!.toString(), amount: toNano(GAS.createDeal).toString(), payload: b64(body), summary: `Create a private escrow deal: the buyer ${buyer.toString()} (check every character, not just the start and end) pays ${tonStr(price)} within ${hours} hours. Includes your 0.1 GRAM commitment, which you get back unless you cancel after the buyer has paid.` };
}

export function txDealCommit(deal: Address): TxMessage {
    const body = beginCell().store(storeDealCommit({ $$type: 'DealCommit', queryId: qid() })).endCell();
    return { address: deal.toString(), amount: toNano(GAS.commit).toString(), payload: b64(body), summary: 'Commit to this deal with a 0.1 GRAM deposit. You get it back when the deal completes; you lose it to the seller only if they have deposited the NFT and you then cancel or never pay.' };
}

export function txDealPay(deal: Address, price: bigint, committed: boolean): TxMessage {
    const body = beginCell().store(storeDealPay({ $$type: 'DealPay', queryId: qid(), expectedPrice: price })).endCell();
    const extra = toNano(committed ? GAS.payExtraCommitted : GAS.payExtraUncommitted);
    return { address: deal.toString(), amount: (price + extra).toString(), payload: b64(body), summary: `Pay ${tonStr(price)} into escrow. The NFT is released to you the moment both sides are in; otherwise you are refunded at the deadline.` };
}

export function txDealClose(deal: Address, expired: boolean): TxMessage {
    const body = beginCell().store(storeDealClose({ $$type: 'DealClose', queryId: qid() })).endCell();
    return { address: deal.toString(), amount: toNano(GAS.close).toString(), payload: b64(body), summary: expired ? 'Deadline passed: return every deposit to its owner.' : 'Cancel the deal. Deposits are returned; if the other side has already deposited (NFT or payment), your commitment goes to them.' };
}

// ---------- formatting ----------
export const short = (a: Address) => {
    const s = a.toString();
    return `${s.slice(0, 4)}…${s.slice(-4)}`;
};
export const ton = (n: bigint) => fromNano(n);
export const pct = (bps: bigint) => `${Number(bps) / 100}%`;

/** Ask a closed trade contract to (re)send its NFT to the recorded recipient. Anyone may do this. */
export function txRetryDelivery(trade: Address): TxMessage {
    const body = beginCell().store(storeRetryDelivery({ $$type: 'RetryDelivery', queryId: qid() })).endCell();
    return { address: trade.toString(), amount: toNano('0.1').toString(), payload: b64(body), summary: 'Send the NFT from this finished trade to the wallet it belongs to. If it was already delivered, your GRAM comes back minus a small fee.' };
}

// Owner only: pause a retired registry (rejected on-chain for anyone else; the
// TON then bounces back minus fees).
export function txPauseRegistry(registry: Address): TxMessage {
    const body = beginCell().store(storeSetPaused({ $$type: 'SetPaused', paused: true })).endCell();
    return { address: registry.toString(), amount: toNano('0.05').toString(), payload: b64(body), summary: 'Pause retired registry' };
}

// Registry settings (owner, price cap, paused...), read live from the chain.
export async function registryConfig() {
    return client.open(Marketplace.fromAddress(REGISTRY!)).getConfig();
}

// Owner only: set the per-trade price cap of the CURRENT registry (0 = no cap).
// Applies to trades created afterwards; existing trades keep the cap they started with.
export function txSetMaxPrice(maxPrice: bigint, current: bigint | null): TxMessage {
    const body = beginCell().store(storeSetMaxPrice({ $$type: 'SetMaxPrice', maxPrice })).endCell();
    const summary = maxPrice === 0n
        ? 'WARNING: this REMOVES the per-trade price cap. Trades of ANY size will be allowed. Only do this after a professional audit.'
        : `Change the per-trade price cap${current !== null ? ` from ${current === 0n ? 'no cap' : fromNano(current) + ' GRAM'}` : ''} to ${fromNano(maxPrice)} GRAM.`
          + (current !== null && current > 0n && maxPrice > current * 10n ? ' WARNING: this is more than 10 times the current cap.' : '');
    return { address: REGISTRY!.toString(), amount: toNano('0.05').toString(), payload: b64(body), summary };
}

// ---------- amount input (round 6) ----------
// Live per-trade cap of the current registry (set once read from the chain).
let liveCap: bigint | null = null;
export const setLiveCap = (c: bigint) => { liveCap = c; };
export const MIN_PRICE = toNano('0.1'); // same as MIN_PRICE in contracts/common.tact
const COINS_MAX = (1n << 120n) - 1n;   // largest amount a contract field can hold

/** Parse an amount typed by the user. Plain digits and a dot only (no minus,
 *  exponent or locale comma), at most 9 decimals, within the coins range. */
export function parseGram(s: string): bigint | string {
    let t = s.trim();
    if (/,/.test(t)) return 'Use a dot for decimals, e.g. 1.5';
    if (/^\.\d/.test(t)) t = '0' + t;   // accept ".2" as 0.2
    if (!/^\d{1,15}(\.\d{1,9})?$/.test(t)) return 'Enter an amount in GRAM, e.g. 12.5';
    const v = toNano(t);
    return v > COINS_MAX ? 'That amount is too large.' : v;
}

/** A trade price: as parseGram, plus the contract's minimum and the live cap. */
export function parsePrice(s: string): bigint | string {
    const v = parseGram(s);
    if (typeof v === 'string') return v;
    if (v < MIN_PRICE) return `The minimum price is ${fromNano(MIN_PRICE)} GRAM.`;
    if (liveCap !== null && liveCap > 0n && v > liveCap) return `The per-trade limit is ${fromNano(liveCap)} GRAM during beta.`;
    return v;
}

// ---------- owner actions (mainnet: sent through the multisig) ----------
export function txSetFees(defaultFeeBps: bigint, otcFeeBps: bigint, otcMinFee: bigint): TxMessage {
    const body = beginCell().store(storeSetFees({ $$type: 'SetFees', defaultFeeBps, otcFeeBps, otcMinFee })).endCell();
    return { address: REGISTRY!.toString(), amount: toNano('0.05').toString(), payload: b64(body),
        summary: `Set fees for NEW trades: listings and offers ${Number(defaultFeeBps) / 100}%, private deals ${Number(otcFeeBps) / 100}% (minimum ${fromNano(otcMinFee)} GRAM). Existing trades keep their fees.` };
}
/** Fees the owner chose on 9 Dec 2026 for after the beta (claude-tasks.json item 16).
 *  They switch on only through multisig orders, after the professional audit. */
export const POST_BETA_FEES = {
    namesBps: 50n,            // Telegram usernames and +888 numbers: 0.5%
    defaultBps: 150n,         // listings/offers of other collections: 1.5%
    otcBps: 150n,             // private deals: 1.5%
    otcMinFee: toNano('0.5'), // private deals: at least 0.5 GRAM
};
/** Per-collection fee. Royalty stays 0 for the Telegram collections: they have no
 *  royalty_params get-method (exit code 11, checked 9 Dec 2026), the same result
 *  scripts/setCollections.ts falls back to. The royalty address is then unused. */
export function txSetCollection(collection: Address, name: string, feeBps: bigint, royaltyAddr: Address): TxMessage {
    const body = beginCell().store(storeSetCollection({ $$type: 'SetCollection', collection, feeBps, royaltyBps: 0n, royaltyAddr })).endCell();
    return { address: REGISTRY!.toString(), amount: toNano('0.05').toString(), payload: b64(body),
        summary: `Set the fee for NEW ${name} trades to ${Number(feeBps) / 100}% (no royalty). Existing trades keep their fees.` };
}
export function txSetPausedCurrent(paused: boolean): TxMessage {
    const body = beginCell().store(storeSetPaused({ $$type: 'SetPaused', paused })).endCell();
    return { address: REGISTRY!.toString(), amount: toNano('0.05').toString(), payload: b64(body),
        summary: paused ? 'PAUSE the marketplace: no new trades. Open trades can still finish or be refunded.' : 'Resume the marketplace: allow new trades again.' };
}

// ---------- registry deployment (?admin=deploy) ----------
/** The deployment message for the registry with the owner and fee wallet fixed at build
 *  time. Refuses unless the computed address equals the configured REGISTRY. */
export async function deployRegistryMessage(): Promise<TxMessage> {
    if (!DEPLOY_OWNER || !DEPLOY_FEE_WALLET || !REGISTRY) throw new Error('Deploy settings are not part of this build.');
    const m = await Marketplace.fromInit(DEPLOY_OWNER, DEPLOY_FEE_WALLET);
    if (!m.address.equals(REGISTRY)) throw new Error('Computed registry address does not match the configured one. Do not deploy.');
    const init = beginCell().store(storeStateInit(m.init!)).endCell();
    return { address: m.address.toString({ bounceable: false }), amount: toNano('0.3').toString(), stateInit: b64(init),
        summary: `Deploy the Twinseal registry. Owner (2-of-3 multisig): ${DEPLOY_OWNER.toString()}. Fee wallet: ${DEPLOY_FEE_WALLET.toString({ bounceable: false })}. The paying wallet gets no control.` };
}
export async function isDeployed(a: Address): Promise<boolean> {
    return client.isContractDeployed(a);
}


/** "@name" or "+888…" typed by a person -> the Telegram item's address (Telemint: index = sha256(name)).
 *  Returns null if the text is not a username/number, or the item was never minted. Mainnet collections only. */
export { TG_USERNAMES, TG_NUMBERS };
export function telegramNameKind(text: string): { token: string; collection: string; label: string } | null {
    const t = text.trim();
    const num = t.replace(/[\s-]/g, '').match(/^\+?(888\d{4,16})$/);
    if (num) return { token: num[1], collection: TG_NUMBERS, label: '+' + num[1] };
    const u = t.match(/^@?([A-Za-z][A-Za-z0-9_]{3,31})$/);
    if (u) return { token: u[1].toLowerCase(), collection: TG_USERNAMES, label: '@' + u[1].toLowerCase() };
    return null;
}
export async function resolveTelegramName(text: string): Promise<{ nft: Address; collection: Address; label: string } | null> {
    const k = telegramNameKind(text); if (!k) return null;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k.token)));
    const index = BigInt('0x' + [...digest].map((b) => b.toString(16).padStart(2, '0')).join(''));
    const args = new TupleBuilder(); args.writeNumber(index);
    const collection = Address.parse(k.collection);
    const r = await client.runMethod(collection, 'get_nft_address_by_index', args.build());
    const nft = r.stack.readAddress();
    const info = await nftData(nft).catch(() => null);
    if (!info?.collection || !info.collection.equals(collection)) return null;   // never minted / not this collection
    return { nft, collection, label: k.label };
}
