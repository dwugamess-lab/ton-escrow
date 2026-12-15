import { useEffect, useMemo, useRef, useState } from 'react';
import { RecordStrip, SellerRecord, TradeRecord } from './Record';
import { Address, toNano } from '@ton/core';
import { EXPLORER, GAS, HAS_DOMAINS, HAS_GIFTS, knownCollectionKind, knownCollectionName } from '../config';
import { Verification, checkDomainNow, confirmedCollection, parsePrice, short, telegramNameKind, ton, txBuy, txCancelSale, txChangePrice, txCreateOffer, verifyItem } from '../chain';
import { DOMAIN_MIN_DAYS, dayText, isTonDnsCollection } from '../tonDomains';
import { AlertsButton } from './ListingAlerts';
import { GiftWalletNote, Item, Monogram, Send, TrustLabel, ago, nameOf } from './common';


type Cat = 'all' | 'user' | 'num' | 'gift' | 'dom';
type Sort = 'new' | 'low' | 'high' | 'name';

/** Results that can come from a busy or unreachable network rather than from the item itself:
 *  these are checked again on the next market refresh (8-AI review, part 16). */
export const RETRY_LABELS = /^(Could not verify|Could not read fee terms|Collection does not confirm this item)/;
export const MAX_CHECK_RETRIES = 3;

/** Verification of each live listing (fails closed: unverified = no Buy button). A check that
 *  failed for a reason that may be the network is tried again on the next refresh (`round`),
 *  at most MAX_CHECK_RETRIES times per listing, one check per listing at a time. */
export function useChecks(sales: Item[], round = 0) {
    const [checks, setChecks] = useState<Record<string, Verification>>({});
    const done = useRef<Record<string, Verification>>({});
    const tries = useRef<Record<string, number>>({});
    const running = useRef(new Set<string>());
    useEffect(() => {
        sales.forEach(async (i) => {
            if (i.st.kind !== 'sale') return;
            const k = i.c.address.toString();
            const old = done.current[k];
            if (running.current.has(k)) return;
            if (old && (old.ok || !RETRY_LABELS.test(old.label) || (tries.current[k] ?? 0) >= MAX_CHECK_RETRIES)) return;
            if (old) tries.current[k] = (tries.current[k] ?? 0) + 1;
            running.current.add(k);
            const c = i.st.s.cfg;
            const v = await verifyItem({ nft: c.nft, collection: c.collection, feeBps: c.feeBps, royaltyBps: c.royaltyBps, royaltyAddr: c.royaltyAddr })
                .catch((): Verification => ({ ok: false, label: 'Could not verify (network error), try again later', collection: null }));
            running.current.delete(k);
            done.current[k] = v;
            setChecks((p) => ({ ...p, [k]: v }));
        });
    }, [sales.map((s) => s.c.address.toString()).join(','), round]);
    return checks;
}

export function Market({ sales, names, checks, onOpen, updated, refreshing, onRefresh, rec, onRecord, onOfferFor, stale = false }: { stale?: boolean; rec: TradeRecord; onRecord: () => void; onOfferFor: (q: string) => void; sales: Item[]; names: Map<string, string>; checks: Record<string, Verification>; onOpen: (i: Item) => void; updated: number; refreshing: boolean; onRefresh: () => void }) {
    const [, tick] = useState(0);
    useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 15000); return () => clearInterval(t); }, []);
    const [cat, setCat] = useState<Cat>('all');
    const [sort, setSort] = useState<Sort>('new');
    const [q, setQ] = useState('');
    const catOf = (i: Item): Cat => {
        const k = i.st.kind === 'sale' ? knownCollectionKind(i.st.s.cfg.collection) : null;
        return k === 'username' ? 'user' : k === 'number' ? 'num' : k === 'gift' ? 'gift' : k === 'domain' ? 'dom' : 'all';
    };
    const shown = useMemo(() => {
        const needle = q.trim().toLowerCase().replace(/^[@+]/, '');
        return sales.filter((i) => i.st.kind === 'sale')
            .filter((i) => cat === 'all' || catOf(i) === cat)
            .filter((i) => {
                if (!needle) return true;
                const s = i.st.s as any;
                return nameOf(names, s.cfg.nft).toLowerCase().includes(needle) || s.cfg.nft.toString().toLowerCase().includes(needle);
            })
            .sort((a, b) => {
                const sa = a.st.s as any, sb = b.st.s as any;
                if (sort === 'low') return Number(sa.price - sb.price);
                if (sort === 'high') return Number(sb.price - sa.price);
                if (sort === 'name') return nameOf(names, sa.cfg.nft).localeCompare(nameOf(names, sb.cfg.nft), undefined, { numeric: true });
                return (b.c.createdAt ?? 0) - (a.c.createdAt ?? 0) || Number(sb.id - sa.id);
            });
    }, [sales, names, cat, sort, q]);
    const count = (c: Cat) => sales.filter((i) => c === 'all' || catOf(i) === c).length;
    return (
        <div className="stack">
            <RecordStrip rec={rec} onOpen={onRecord} />
            <label className="search big"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                <input aria-label="Search listings" type="search" enterKeyHint="search" placeholder={HAS_GIFTS ? (HAS_DOMAINS ? 'Search @name, +888, gift, .ton or address' : 'Search @name, +888, gift or address') : 'Search @name, +888 or address'} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} /></label>
            <div className="row">
                <div className="chips">
                    <button className={'chip' + (cat === 'all' ? ' on' : '')} onClick={() => setCat('all')}>All {count('all')}</button>
                    {count('user') > 0 && <button className={'chip' + (cat === 'user' ? ' on' : '')} onClick={() => setCat('user')}>Usernames {count('user')}</button>}
                    {count('num') > 0 && <button className={'chip' + (cat === 'num' ? ' on' : '')} onClick={() => setCat('num')}>Numbers {count('num')}</button>}
                    {count('gift') > 0 && <button className={'chip' + (cat === 'gift' ? ' on' : '')} onClick={() => setCat('gift')}>Gifts {count('gift')}</button>}
                    {count('dom') > 0 && <button className={'chip' + (cat === 'dom' ? ' on' : '')} onClick={() => setCat('dom')}>Domains {count('dom')}</button>}
                </div>
                <select className="sortsel" aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                    <option value="new">Newest</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option><option value="name">Name</option>
                </select>
            </div>
            {cat === 'gift' && <GiftWalletNote />}
            {cat === 'dom' && <div className="small muted2">.ton domains: buying is turned off when a domain's yearly renewal is less than {DOMAIN_MIN_DAYS} days away. Every sale renews it for a year.</div>}
            <div className="row small muted refreshrow">
                <span className="grow">{stale ? `From your last visit${updated ? ` (${ago(Math.floor(updated / 1000))})` : ''}${refreshing ? ' · checking for changes…' : ''}` : refreshing ? 'Updating…' : updated ? `Updated ${ago(Math.floor(updated / 1000))}` : ''}</span>
                <AlertsButton />
                <button className="link" disabled={refreshing} onClick={onRefresh}>Refresh</button>
            </div>
            {!shown.length && !q.trim() && !stale && <p className="muted">No listings yet. Be the first: tap Sell below.</p>}
            {!shown.length && q.trim() && (() => {
                const kind = telegramNameKind(q);
                const label = kind?.label ?? q.trim();
                const needle = label.toLowerCase();
                const last = rec.settled.find((x) => nameOf(names, x.nft).toLowerCase() === needle);
                return (
                    <div className="card stack">
                        <b>{label} isn't for sale on Twinseal right now.</b>
                        {last && <div className="small muted">Last sold on Twinseal for {ton(last.price)} GRAM{last.at ? ` · trade started ${ago(last.at)}` : ''}.</div>}
                        {kind ? <>
                            <div className="small muted2">You can still make an offer. Your GRAM waits in its own escrow contract; the owner can accept, and you can withdraw any time before that.</div>
                            <button className="ghost" onClick={() => onOfferFor(q.trim())}>Make an offer on {label}</button>
                        </> : <div className="small muted">{HAS_GIFTS ? 'Try a @username, a +888 number, a gift name like "Swiss Watch #25486", or an item address.' : 'Try a @username, a +888 number or an item address.'}</div>}
                    </div>
                );
            })()}
            {shown.map((i) => {
                if (i.st.kind !== 'sale') return null;
                const s = i.st.s; const n = nameOf(names, s.cfg.nft);
                return (
                    <button key={i.c.address.toString()} className="card lcard" onClick={() => onOpen(i)}>
                        <Monogram name={n} picSize={64} nft={s.cfg.nft} />
                        <span className="grow"><span className="lname">{n}</span><span className="lsub"><TrustLabel v={checks[i.c.address.toString()]} />{i.c.createdAt ? <span className="small muted"> · {ago(i.c.createdAt)}</span> : null}</span></span>
                        <b>{ton(s.price)} GRAM</b>
                    </button>
                );
            })}
            <div className="small muted center">Max 500 GRAM per trade during beta · 0% fee</div>
        </div>
    );
}

/** The item page: everything about one listing, with Buy / Make an offer. */
export function ItemPage({ item, me, names, v, send, onBack, rec, onMessage, stale = false }: { stale?: boolean; rec: TradeRecord; item: Item; me: string; names: Map<string, string>; v: Verification | undefined; send: Send; onBack: () => void; onMessage?: () => void }) {
    const [offer, setOffer] = useState(false);
    const [newPrice, setNewPrice] = useState('');
    const [err, setErr] = useState('');
    const [checking, setChecking] = useState(false);
    if (item.st.kind !== 'sale') return null;
    const s = item.st.s; const n = nameOf(names, s.cfg.nft);
    const mine = !!me && s.cfg.seller.equals(Address.parse(me));
    const total = s.price + toNano(GAS.buyExtra);
    const ended = !s.active || s.closed;
    const boughtByMe = !!me && !!s.nftTo && s.nftTo.equals(Address.parse(me)) && !s.nftTo.equals(s.cfg.seller);
    const endText = !s.closed
        ? { t: 'Not for sale right now', d: 'The seller has not finished listing this item.' }
        : s.nftTo && !s.nftTo.equals(s.cfg.seller)
            ? { t: boughtByMe ? 'Sold to you' : 'Sold', d: boughtByMe ? `${n} has been sent to your wallet.` : `This item was bought by ${short(s.nftTo)}.` }
            : { t: 'Listing cancelled', d: `The seller cancelled this listing and ${n} went back to them.` };
    const isDomain = isTonDnsCollection(s.cfg.collection);
    const buy = async () => {
        setErr('');
        if (isDomain) {
            // Re-read the domain right before paying: refuse if its renewal is now too close.
            setChecking(true);
            const d = await checkDomainNow(s.cfg.nft).catch(() => null).finally(() => setChecking(false));
            if (!d) return setErr("Couldn't check this domain right now. Nothing was sent. Try again in a moment.");
            if (!d.ok) return setErr(d.reason);
        }
        doBuy();
    };
    const doBuy = () => send({
        ...txBuy(item.c.address, s.price),
        item: { name: n, collection: v?.ok ? v.label : 'Unverified collection', address: s.cfg.nft.toString(), verified: !!v?.ok },
        action: `Yes, buy ${n}`,
        lines: [['Price', `${ton(s.price)} GRAM`], ['Gas (unused part refunded)', `${GAS.buyExtra} GRAM`],
            ...(isDomain && v?.domainExpiresAt ? [['Yearly renewal', `Renewed for a year when it reaches you (was due ${dayText(v.domainExpiresAt)})`] as [string, string]] : [])],
        dest: { title: `Your ${ton(total)} GRAM goes to: the ${n} listing`, explain: `The escrow contract holding ${n} for sale. Your wallet shows this address: it must match every character.`, tag: 'Pay to' },
        itemRole: { title: `You receive: ${n}`, explain: 'The item itself (its ID on the TON network). It is sent to your wallet in the same step.', tag: 'You get' },
        done: `${n} is yours. It is on its way to your wallet.`,
    });
    const change = () => {
        setErr('');
        const p = parsePrice(newPrice); if (typeof p === 'string') return setErr(p);
        send({ ...txChangePrice(item.c.address, p), plain: true, action: `Yes, change price to ${ton(p)} GRAM`, done: 'Price changed.' });
    };
    return (
        <div className="stack">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Item</div>
            <div className="hero">
                <Monogram name={n} size={88} picSize={240} nft={s.cfg.nft} />
                <h1 className="h1">{n}</h1>
                <TrustLabel v={v} />
                <div className="price">{ended && s.closed && s.nftTo && !s.nftTo.equals(s.cfg.seller) ? 'Sold for ' : ''}{ton(s.price)} GRAM</div>
                <div className="small muted">Twinseal fee {Number(s.cfg.feeBps) / 100}%{s.cfg.royaltyBps > 0n ? ` · royalty ${Number(s.cfg.royaltyBps) / 100}%` : ''}</div>
            </div>
            <div className="card table">
                <div className="trow"><span className="muted">Seller</span><span>{mine ? 'You' : short(s.cfg.seller)}</span></div>
                <SellerRecord rec={rec} seller={s.cfg.seller} />
                {item.c.createdAt ? <div className="trow"><span className="muted">Listed</span><span>{ago(item.c.createdAt)}</span></div> : null}
                {isDomain && v?.domainExpiresAt ? <div className="trow stackrow"><span className="muted">Yearly renewal</span><span>Due {dayText(v.domainExpiresAt)}. Buying it renews it for another year, and you can change where it points once it is yours.</span></div> : null}
                <div className="trow stackrow"><span className="muted">How it works</span><span>The item sits in an escrow contract. You pay, it is sent to you in the same step.</span></div>
            </div>
            <div><div className="lbl">Item address (full)</div><code className="addr">{s.cfg.nft.toString()}</code></div>
            <a href={`${EXPLORER}/${s.cfg.nft.toString()}`} target="_blank" rel="noreferrer">View on Tonviewer</a>
            {stale && !ended ? (
                <div className="stack">
                    <button className="btn" disabled>Checking the latest price…</button>
                    <div className="small muted2">This is the listing as it was on your last visit. Twinseal is reading it again from the blockchain; buying turns on in a moment if it is still for sale.</div>
                </div>
            ) : ended ? (
                <div className="card ended"><b>{endText.t}</b><div className="small muted">{endText.d}</div></div>
            ) : mine ? (
                <div className="stack">
                    <div className="row"><input inputMode="decimal" placeholder="New price in GRAM" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} /><button className="ghost" onClick={change}>Change price</button></div>
                    {err && <div className="warnc small">{err}</div>}
                    <button className="ghost" onClick={() => send({ ...txCancelSale(item.c.address), plain: true, action: `Yes, cancel and return ${n}`, done: `Listing cancelled. ${n} is on its way back to you.` })}>Cancel listing</button>
                </div>
            ) : (
                <div className="stack">
                    <button className="btn" disabled={!me || !v?.ok || checking} onClick={buy}>{!me ? 'Connect your wallet to buy' : checking ? 'Checking the domain…' : `Buy for ${ton(s.price)} GRAM`}</button>
                    {v && !v.ok && <div className="small warnc">{v.detail ? `Buying is turned off. ${v.detail}` : `Buying is turned off: Twinseal could not verify this item (${v.label}).`}</div>}
                    {err && <div className="small warnc">{err}</div>}
                    {onMessage && <button className="ghost" disabled={!me} onClick={onMessage}>{me ? 'Message seller' : 'Connect your wallet to message the seller'}</button>}
                    {!offer ? <button className="ghost" disabled={!me} onClick={() => setOffer(true)}>Make an offer</button>
                        : <OfferForm nft={s.cfg.nft} collection={s.cfg.collection} name={n} send={send} />}
                </div>
            )}
        </div>
    );
}

export function OfferForm({ nft, collection, name, send, initialPrice }: { nft: Address; collection: Address; name: string; send: Send; initialPrice?: string }) {
    const [price, setPrice] = useState(initialPrice ?? '');
    const [hours, setHours] = useState('24');
    const [err, setErr] = useState('');
    const [checking, setChecking] = useState(false);
    const go = async () => {
        setErr('');
        const p = parsePrice(price); if (typeof p === 'string') return setErr(p);
        // The collection named here came from the item itself or from the seller's listing: both can lie.
        // Only a collection that confirms the item is shown as verified, and the offer uses the item's real
        // collection (security review, 13 Dec 2026). Anything else gets the "unverified" warning and tick box.
        setChecking(true);
        let c: { collection: Address | null; name: string | null };
        try { c = await confirmedCollection(nft); }
        catch { c = { collection: null, name: null }; }
        finally { setChecking(false); }
        if (!c.collection) return setErr("Couldn't read this item from the TON network. Check your connection and try again.");
        const m = txCreateOffer(nft, c.collection, p, BigInt(hours));
        send({
            ...m, item: { name, collection: c.name ?? (collection.equals(c.collection) ? 'Unverified collection' : 'Unverified collection (the listing names a different one)'), address: nft.toString(), verified: !!c.name },
            action: `Yes, offer ${ton(p)} GRAM for ${name}`,
            lines: [['Offer (held in escrow until accepted or withdrawn)', `${ton(p)} GRAM`], ['Gas (unused part refunded)', `${GAS.offerExtra} GRAM`]],
            dest: { title: 'Your GRAM goes to: the Twinseal registry', explain: 'It creates your own offer contract that holds the GRAM. You can withdraw any time before the owner accepts.', tag: 'Goes to' },
            itemRole: { title: `The item you want: ${name}`, explain: 'Its ID on the TON network. If the owner accepts, it is sent to you in the same step.', tag: 'You get' },
            done: `Offer placed. You'll find it under My trades › Offers.`,
        });
    };
    return (
        <div className="card stack">
            <b>Make an offer for {name}</b>
            {initialPrice && <div className="small muted2">Price filled in from your chat. Check it, then review. Nothing is sent until you confirm in your wallet.</div>}
            <div className="row"><input inputMode="decimal" placeholder="Your offer in GRAM" value={price} onChange={(e) => setPrice(e.target.value)} />
                <select value={hours} onChange={(e) => setHours(e.target.value)} aria-label="Offer valid for"><option value="24">24 hours</option><option value="72">3 days</option><option value="168">7 days</option></select></div>
            {err && <div className="warnc small">{err}</div>}
            <button className="btn" disabled={checking} onClick={go}>{checking ? 'Checking the item…' : 'Review offer'}</button>
        </div>
    );
}

/** Shown while the market loads for the first time on this device: grey cards in the shape
 *  of the real ones, so the screen does not jump when the listings arrive. */
export function MarketSkeleton({ label, rows = 4 }: { label: string; rows?: number }) {
    return (
        <div className="stack" role="status" aria-live="polite">
            <div className="small muted">{label}</div>
            {Array.from({ length: rows }, (_, k) => (
                <div key={k} className="card lcard skel" aria-hidden="true">
                    <span className="skbox" />
                    <span className="grow stack tight"><span className="skline" style={{ width: `${55 - k * 6}%` }} /><span className="skline short" /></span>
                    <span className="skline price" />
                </div>
            ))}
        </div>
    );
}
