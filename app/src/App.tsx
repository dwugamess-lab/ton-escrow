import { useEffect, useMemo, useState } from 'react';
import { Address, toNano, fromNano } from '@ton/core';
import { TonConnectButton, useTonAddress, useTonConnectUI } from '@tonconnect/ui-react';
import { DEPLOY_OWNER, DEPLOY_FEE_WALLET, BETA_CAP_TEXT, RETIRED_REGISTRIES, REGISTRY, NETWORK, EXPLORER, APP_NAME, BOT_USERNAME, CHAIN_ID } from './config';
import {
    scanRegistry, readState, readVerified, expectedAddress, nftData, verifyItem, AnyState, Child, TxMessage, Verification,
    txCreateSale, txNftToChecked, txBuy, txCancelSale, txCreateOffer, txCloseOffer, txCreateDeal, txDealCommit, txDealPay, txDealClose, txRetryDelivery, txPauseRegistry, txSetMaxPrice, registryConfig, parsePrice, parseGram, setLiveCap, txSetFees, txSetPausedCurrent, deployRegistryMessage, isDeployed,
    short, ton, pct,
    ownedNfts, OwnedNft, describeNft,
} from './chain';

type Tab = 'market' | 'sell' | 'offers' | 'deals';

function parseAddr(s: string): Address | null {
    try { return Address.parse(s.trim()); } catch { return null; }
}

function startParamDeal(): string | null {
    const url = new URL(window.location.href);
    const q = url.searchParams.get('deal');
    if (q) return q;
    // Telegram passes the start parameter in initData, and some clients also in the
    // URL (query or hash) as tgWebAppStartParam, possibly before initData is ready.
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const sp: string | undefined = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param
        || url.searchParams.get('tgWebAppStartParam') || hash.get('tgWebAppStartParam') || undefined;
    return sp?.startsWith('deal_') ? sp.slice(5) : null;
}

// ---------------- confirm + send ----------------
function useSender() {
    const [tc] = useTonConnectUI();
    const [pending, setPending] = useState<TxMessage | null>(null);
    const [itemOk, setItemOk] = useState(false);
    const [status, setStatus] = useState<string>('');
    const request = (m: TxMessage) => { setStatus(''); setItemOk(false); setPending(m); };
    const confirm = async () => {
        if (!pending) return;
        const m = pending;
        setPending(null);
        try {
            await tc.sendTransaction({ network: CHAIN_ID, validUntil: Math.floor(Date.now() / 1000) + 300, messages: [{ address: m.address, amount: m.amount, payload: m.payload, stateInit: m.stateInit }] });
            setStatus('Sent. It usually confirms in 5 to 15 seconds; refresh to see the change.');
        } catch (e: any) {
            setStatus('Not sent: ' + (e?.message ?? 'cancelled'));
        }
    };
    const modal = pending && (
        <div className="modal"><div className="sheet">
            <h3>Check before you sign</h3>
            {pending.item && (
                <div className="note itemcheck">
                    <div className="small muted">Is this the right item?</div>
                    <div className="itemname">{pending.item.name}</div>
                    <div className="small">{pending.item.collection}</div>
                    <code className="addr">{pending.item.address}</code>
                    <label className="row small" style={{ justifyContent: 'flex-start' }}>
                        <input type="checkbox" style={{ width: 'auto' }} checked={itemOk} onChange={(e) => setItemOk(e.target.checked)} />
                        Yes, this is the item I mean
                    </label>
                </div>
            )}
            <p>{pending.summary}</p>
            {/* Full address, never shortened: address-poisoning scams (2023-2025) rely on
                look-alike addresses that share the first and last characters. */}
            <p className="muted">You will send {ton(BigInt(pending.amount))} GRAM to:</p>
            <p><code className="addr">{Address.parse(pending.address).toString()}</code></p>
            <p className="muted">Check that your wallet shows exactly this address and amount. Amounts are in GRAM, the native coin of the TON network (formerly Toncoin), never a GRAM token or jetton. Unused gas is refunded. We never ask for your seed phrase.</p>
            <div className="row"><button onClick={() => setPending(null)} className="ghost">Back</button><button disabled={!!pending.item && !itemOk} onClick={confirm}>Continue in wallet</button></div>
        </div></div>
    );
    return { request, modal, status };
}

// ---------------- verification badge ----------------
function Badge({ v }: { v: Verification | null }) {
    if (!v) return <span className="badge">checking…</span>;
    if (v.ok) return <span className="badge ok">✓ {v.label}</span>;
    return <span className="badge warn">⚠ {v.label}{v.collection ? ` ${short(v.collection)}` : ''}</span>;
}


// ---------------- market ----------------
function Market({ items, me, send, reload }: { items: { c: Child; st: AnyState }[]; me: string; send: (m: TxMessage) => void; reload: () => void }) {
    const sales = items.filter((i) => i.st.kind === 'sale' && i.st.s.active && !i.st.s.closed);
    const [checks, setChecks] = useState<Record<string, Verification>>({});
    useEffect(() => {
        sales.forEach(async (i) => {
            if (i.st.kind !== 'sale') return;
            const k = i.c.address.toString();
            if (checks[k]?.ok) return;   // re-check failed or errored items on every reload
            const c = i.st.s.cfg;
            const v = await verifyItem({ nft: c.nft, collection: c.collection, feeBps: c.feeBps, royaltyBps: c.royaltyBps, royaltyAddr: c.royaltyAddr });
            setChecks((p) => ({ ...p, [k]: v }));
        });
    }, [items]);
    if (!sales.length) return <p className="muted">No live listings yet. <button className="link" onClick={reload}>Refresh</button></p>;
    return (
        <div className="list">
            {sales.map((i) => {
                if (i.st.kind !== 'sale') return null;
                const s = i.st.s; const k = i.c.address.toString();
                const mine = me && s.cfg.seller.equals(Address.parse(me));
                return (
                    <div className="card" key={k}>
                        <div className="row"><b>{ton(s.price)} GRAM</b><Badge v={checks[k] ?? null} /></div>
                        <div className="muted">Item <a href={`${EXPLORER}/${s.cfg.nft.toString()}`} target="_blank">{short(s.cfg.nft)}</a> · fee {pct(s.cfg.feeBps)}{s.cfg.royaltyBps > 0n ? ` · royalty ${pct(s.cfg.royaltyBps)}` : ''}</div>
                        {mine
                            ? <button className="ghost" onClick={() => send(txCancelSale(i.c.address))}>Cancel listing</button>
                            : <BuyButton v={checks[k]} me={me} onBuy={() => send(txBuy(i.c.address, s.price))} />}
                    </div>
                );
            })}
        </div>
    );
}

function BuyButton({ v, me, onBuy }: { v: Verification | undefined; me: string; onBuy: () => void }) {
    return (
        <>
            <button disabled={!me || !v?.ok} onClick={onBuy}>Buy</button>
            {v && !v.ok && <div className="warn small">Buying is disabled for unverified items.</div>}
        </>
    );
}

// Finished trades whose NFT is still in the contract (a delivery failed, or the
// NFT was sent without a notification). The recipient can pull it out.
function StuckNfts({ me, items, send }: { me: Address | null; items: { c: Child; st: AnyState }[]; send: (m: TxMessage) => void }) {
    const [stuck, setStuck] = useState<{ c: Child; st: AnyState }[]>([]);
    useEffect(() => {
        if (!me) return;
        const mine = items.filter((i) => i.st.s.closed && i.st.s.nftTo && i.st.s.nftTo.equals(me));
        Promise.all(mine.map(async (i) => ((await nftData(i.st.s.cfg.nft))?.owner.equals(i.c.address) ? i : null)))
            .then((r) => setStuck(r.filter((x): x is { c: Child; st: AnyState } => !!x)));
    }, [items, me?.toString()]);
    if (!stuck.length) return null;
    return (
        <div>
            <h3>NFTs waiting for you</h3>
            {stuck.map((i) => (
                <div className="card" key={i.c.address.toString()}>
                    <div>Item {short(i.st.s.cfg.nft)} is still in a finished {i.st.kind}.</div>
                    <button onClick={() => send(txRetryDelivery(i.c.address))}>Deliver it to me</button>
                </div>
            ))}
        </div>
    );
}

// ---------------- pick one of my NFTs ----------------
/** Lists the connected wallet's NFTs so the seller taps one instead of pasting an
 *  address. Only vetted collections are shown by default, since buyers in Pactly can
 *  only buy those; the address box below stays for anything else. */
function NftPicker({ me, value, onPick }: { me: string; value: string; onPick: (addr: string) => void }) {
    const [list, setList] = useState<OwnedNft[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [q, setQ] = useState('');
    const [showMore, setShowMore] = useState(false);
    // View settings are a per-device convenience: kept in localStorage when it works.
    const saved = (() => { try { return JSON.parse(localStorage.getItem('pactly.picker') || '{}'); } catch { return {}; } })();
    const [view, setView] = useState<'list' | 'tiles'>(saved.view === 'tiles' ? 'tiles' : 'list');
    const [desc, setDesc] = useState<boolean>(saved.desc === true);
    const [grp, setGrp] = useState<string>('all');   // 'all' or a collection key
    useEffect(() => { try { localStorage.setItem('pactly.picker', JSON.stringify({ view, desc })); } catch { /* not available */ } }, [view, desc]);
    useEffect(() => {
        setList(null); setFailed(false);
        if (!me) return;
        let live = true;
        ownedNfts(Address.parse(me)).then((l) => { if (live) setList(l); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [me]);
    if (!me) return <p className="muted small">Connect your wallet to pick one of your items.</p>;
    if (failed) return <p className="muted small">Could not load your items right now. Paste the NFT address below instead.</p>;
    if (!list) return <p className="muted small">Loading your items…</p>;
    const sel = (() => { try { return value ? Address.parse(value) : null; } catch { return null; } })();
    const needle = q.trim().toLowerCase().replace(/^[@+]/, '');
    const match = (n: OwnedNft) => !needle || n.name.toLowerCase().includes(needle) || n.group.label.toLowerCase().includes(needle);
    const order = (a: OwnedNft, b: OwnedNft) => (desc ? -1 : 1) * a.name.localeCompare(b.name, undefined, { numeric: true });
    // One group per collection: vetted ones first (tradeable), then the rest, largest first.
    const groups = Array.from(list.reduce((m, n) => {
        const g = m.get(n.group.key) ?? { ...n.group, count: 0 };
        g.count++; m.set(n.group.key, g); return m;
    }, new Map<string, { key: string; label: string; vetted: boolean; count: number }>()).values())
        .sort((a, b) => Number(b.vetted) - Number(a.vetted) || b.count - a.count || a.label.localeCompare(b.label));
    const vettedGroups = groups.filter((g) => g.vetted);
    const otherGroups = groups.filter((g) => !g.vetted);
    const visibleGroups = grp === 'all' ? groups.filter((g) => g.vetted || showMore) : groups.filter((g) => g.key === grp);
    const item = (n: OwnedNft) => {
        const on = !!sel && sel.equals(n.address);
        return (
            <button key={n.address.toString()} className={(view === 'tiles' ? 'tile' : 'pick') + (on ? ' on' : '')} onClick={() => onPick(n.address.toString())}>
                <span className="pname">{n.name}</span>
                <span className="small muted">{n.group.label}{n.group.vetted ? '' : ' · unverified'}</span>
            </button>
        );
    };
    const chip = (key: string, label: string, k: number, vetted = true) =>
        <button key={key} className={'chip' + (grp === key ? ' on' : '') + (vetted ? '' : ' unv')} onClick={() => setGrp(key)}>{label} ({k})</button>;
    const selected = list.find((n) => sel && sel.equals(n.address));
    return (
        <div className="picker">
            <div className="small muted">Your items, by collection. Tap one:</div>
            <div className="row wrap">
                {chip('all', 'All', list.filter((n) => n.group.vetted || showMore).length)}
                {vettedGroups.map((g) => chip(g.key, g.label, g.count))}
                {otherGroups.length > 0 && <button className="link small" onClick={() => setShowMore(!showMore)}>{showMore ? 'Fewer' : `+ ${otherGroups.length} more collections`}</button>}
            </div>
            {showMore && otherGroups.length > 0 && (
                <div className="row wrap">{otherGroups.map((g) => chip(g.key, g.label, g.count, false))}</div>
            )}
            <div className="row">
                {list.length > 8 ? <input placeholder="Search, e.g. @name" value={q} onChange={(e) => setQ(e.target.value)} /> : <span />}
                <button className="ghost small" title="Sort order" onClick={() => setDesc(!desc)}>{desc ? 'Z→A' : 'A→Z'}</button>
                <button className="ghost small" title="Layout" onClick={() => setView(view === 'list' ? 'tiles' : 'list')}>{view === 'list' ? 'Tiles' : 'List'}</button>
            </div>
            <div className="pickscroll">
                {visibleGroups.map((g) => {
                    const items = list.filter((n) => n.group.key === g.key && match(n)).sort(order);
                    if (!items.length) return null;
                    return (
                        <div key={g.key}>
                            <div className="grouphead">{g.label} <span className="muted small">({items.length}){g.vetted ? '' : ' · unverified, buyers in Pactly cannot buy these yet'}</span></div>
                            <div className={'picklist' + (view === 'tiles' ? ' tiles' : '')}>{items.map(item)}</div>
                        </div>
                    );
                })}
                {visibleGroups.every((g) => !list.some((n) => n.group.key === g.key && match(n))) && <p className="muted small">Nothing matches.</p>}
            </div>
            {selected && !selected.group.vetted && <div className="warn small">This item is from an unverified collection. You can list it, but buyers in Pactly cannot buy it yet.</div>}
        </div>
    );
}

// ---------------- sell ----------------
function Sell({ me, items, send }: { me: string; items: { c: Child; st: AnyState }[]; send: (m: TxMessage) => void }) {
    const [nftS, setNft] = useState('');
    const [price, setPrice] = useState('');
    const [err, setErr] = useState('');
    const meA = me ? Address.parse(me) : null;
    // Listings of mine that are deployed but still waiting for the NFT (step 2).
    const waiting = items.filter((i) => i.st.kind === 'sale' && meA && i.st.s.cfg.seller.equals(meA) && i.st.s.deployed && !i.st.s.active && !i.st.s.closed);

    const step1 = async () => {
        setErr('');
        const nft = parseAddr(nftS);
        if (!nft || !meA) return setErr('Enter a valid NFT address and connect your wallet.');
        const info = await nftData(nft);
        if (!info?.collection) return setErr('This address is not an NFT item.');
        if (!info.owner.equals(meA)) return setErr('This wallet does not own that NFT.');
        let p: bigint;
        const pp = parsePrice(price); if (typeof pp === 'string') return setErr(pp); p = pp;
        send({ ...txCreateSale(nft, info.collection, p), item: await describeNft(nft) });
    };

    return (
        <div>
            <h3>List an item for sale</h3>
            <p className="muted">Step 1 creates your listing contract. Step 2 locks your NFT in it; the listing goes live once it arrives. Cancel at any time before a sale.</p>
            <NftPicker me={me} value={nftS} onPick={setNft} />
            <input placeholder="or paste an NFT item address" value={nftS} onChange={(e) => setNft(e.target.value)} />
            <input placeholder="Price in GRAM" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            <button disabled={!me} onClick={step1}>Step 1: create listing</button>
            {err && <div className="warn">{err}</div>}
            {waiting.length > 0 && <h3>Step 2: lock the NFT</h3>}
            {waiting.map((i) => i.st.kind === 'sale' && (
                <div className="card" key={i.c.address.toString()}>
                    <div>{ton(i.st.s.price)} GRAM · item {short(i.st.s.cfg.nft)}</div>
                    <div className="row">
                        <button onClick={async () => send(await txNftToChecked(i.st.s.cfg.nft, meA!, i.c.address, 'sale'))}>Lock NFT and go live</button>
                        <button className="ghost" onClick={() => send(txCancelSale(i.c.address))}>Cancel</button>
                    </div>
                </div>
            ))}
        </div>
    );
}

// ---------------- offers ----------------
function Offers({ me, items, send }: { me: string; items: { c: Child; st: AnyState }[]; send: (m: TxMessage) => void }) {
    const [nftS, setNft] = useState('');
    const [price, setPrice] = useState('');
    const [hours, setHours] = useState('24');
    const [err, setErr] = useState('');
    const meA = me ? Address.parse(me) : null;
    const now = Math.floor(Date.now() / 1000);
    const open = items.filter((i) => i.st.kind === 'offer' && !i.st.s.closed);

    const make = async () => {
        setErr('');
        const nft = parseAddr(nftS);
        if (!nft) return setErr('Enter a valid NFT address.');
        const info = await nftData(nft);
        if (!info?.collection) return setErr('This address is not an NFT item.');
        let p: bigint;
        const pp = parsePrice(price); if (typeof pp === 'string') return setErr(pp); p = pp;
        send(txCreateOffer(nft, info.collection, p, BigInt(hours)));
    };

    return (
        <div>
            <h3>Make an offer</h3>
            <input placeholder="NFT item address" value={nftS} onChange={(e) => setNft(e.target.value)} />
            <input placeholder="Offer in GRAM" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            <select value={hours} onChange={(e) => setHours(e.target.value)}>
                <option value="24">Valid 24 hours</option><option value="72">Valid 3 days</option><option value="168">Valid 7 days</option>
            </select>
            <button disabled={!me} onClick={make}>Place offer</button>
            {err && <div className="warn">{err}</div>}
            <h3>Open offers</h3>
            {!open.length && <p className="muted">None.</p>}
            {open.map((i) => {
                if (i.st.kind !== 'offer') return null;
                const s = i.st.s; const expired = now >= Number(s.cfg.expiry);
                const mineAsBuyer = meA && s.cfg.buyer.equals(meA);
                return (
                    <div className="card" key={i.c.address.toString()}>
                        <div className="row"><b>{ton(s.cfg.price)} GRAM</b><span className="muted">{expired ? 'expired' : `until ${new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}`}</span></div>
                        <div className="muted">for item {short(s.cfg.nft)}</div>
                        {mineAsBuyer || expired
                            ? <button className="ghost" onClick={() => send(txCloseOffer(i.c.address))}>{expired ? 'Refund buyer' : 'Withdraw offer'}</button>
                            : meA && <AcceptOffer nft={s.cfg.nft} me={meA} offer={i.c.address} send={send} />}
                    </div>
                );
            })}
        </div>
    );
}

function AcceptOffer({ nft, me, offer, send }: { nft: Address; me: Address; offer: Address; send: (m: TxMessage) => void }) {
    const [owns, setOwns] = useState(false);
    useEffect(() => { nftData(nft).then((d) => setOwns(!!d && d.owner.equals(me))); }, [nft.toString(), me.toString()]);
    if (!owns) return null;
    return <button onClick={async () => send({ ...(await txNftToChecked(nft, me, offer, 'sale')), summary: 'Accept this offer: your NFT goes to the buyer and you are paid in the same transaction. If the offer was withdrawn or expired, the NFT comes straight back.' })}>Accept offer</button>;
}

// ---------------- OTC deals ----------------
function Deals({ me, items, send, linked }: { me: string; items: { c: Child; st: AnyState }[]; send: (m: TxMessage) => void; linked: { c: Child; st: AnyState } | null }) {
    const [buyerS, setBuyer] = useState('');
    const [nftS, setNft] = useState('');
    const [price, setPrice] = useState('');
    const [hours, setHours] = useState('24');
    const [err, setErr] = useState('');
    const meA = me ? Address.parse(me) : null;
    const mine = items.filter((i) => i.st.kind === 'deal' && meA && (i.st.s.cfg.seller.equals(meA) || i.st.s.cfg.buyer.equals(meA)));
    const list = linked && !mine.find((m) => m.c.address.equals(linked.c.address)) ? [linked, ...mine] : mine;

    const create = async () => {
        setErr('');
        const buyer = parseAddr(buyerS); const nft = parseAddr(nftS);
        if (!buyer || !nft || !meA) return setErr('Enter valid addresses and connect your wallet.');
        const info = await nftData(nft);
        if (!info?.collection) return setErr('This address is not an NFT item.');
        if (!info.owner.equals(meA)) return setErr('This wallet does not own that NFT.');
        let p: bigint;
        const pp = parsePrice(price); if (typeof pp === 'string') return setErr(pp); p = pp;
        send({ ...txCreateDeal(buyer, nft, info.collection, p, BigInt(hours)), item: await describeNft(nft) });
    };

    return (
        <div>
            <h3>Private escrow deal</h3>
            <p className="muted">For a price you agreed in chat. Both sides deposit; the swap happens automatically when both are in. After the deadline every deposit goes back to its owner. Fee 1.5% (min 0.5 GRAM), only if the deal completes.</p>
            <input placeholder="Buyer's wallet address" value={buyerS} onChange={(e) => setBuyer(e.target.value)} />
            <NftPicker me={me} value={nftS} onPick={setNft} />
            <input placeholder="or paste an NFT item address" value={nftS} onChange={(e) => setNft(e.target.value)} />
            <input placeholder="Price in GRAM" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            <select value={hours} onChange={(e) => setHours(e.target.value)}>
                <option value="24">Deadline 24 hours</option><option value="48">Deadline 48 hours</option><option value="72">Deadline 72 hours</option>
            </select>
            <button disabled={!me} onClick={create}>Create deal</button>
            {err && <div className="warn">{err}</div>}
            <h3>Your deals</h3>
            {!list.length && <p className="muted">None yet.</p>}
            {list.map((i) => i.st.kind === 'deal' && <DealCard key={i.c.address.toString()} addr={i.c.address} s={i.st.s} me={meA} send={send} />)}
        </div>
    );
}

function DealCard({ addr, s, me, send }: { addr: Address; s: any; me: Address | null; send: (m: TxMessage) => void }) {
    const now = Math.floor(Date.now() / 1000);
    const expired = now >= Number(s.cfg.expiry);
    const isSeller = me && s.cfg.seller.equals(me);
    const isBuyer = me && s.cfg.buyer.equals(me);
    const [v, setV] = useState<Verification | null>(null);
    const [nftHere, setNftHere] = useState<boolean | null>(null);   // does the deal contract hold the NFT right now?
    useEffect(() => {
        setV(null); setNftHere(null);
        verifyItem({ nft: s.cfg.nft, collection: s.cfg.collection, feeBps: null, royaltyBps: s.cfg.royaltyBps, royaltyAddr: s.cfg.royaltyAddr }).then(setV);
        nftData(s.cfg.nft).then((d) => setNftHere(!!d && d.owner.equals(addr))).catch(() => setNftHere(false));
    }, [addr.toString(), s.sellerDeposited, s.closed]);
    // Pay only once the item is verified AND the NFT is verifiably locked in this
    // contract. Paying first is allowed on-chain, but it only ties up the buyer's
    // TON until the deadline, so the app does not offer it.
    const payReady = !!v?.ok && s.sellerDeposited && nftHere === true;
    const link = BOT_USERNAME
        ? `https://t.me/${BOT_USERNAME}?startapp=deal_${addr.toString()}`
        : `${window.location.origin}${window.location.pathname}?deal=${addr.toString()}`;
    const status = s.closed ? 'Closed' : expired ? 'Deadline passed' : 'Open';
    return (
        <div className="card">
            <div className="row"><b>{ton(s.cfg.price)} GRAM</b><span className="badge">{status}</span></div>
            <div className="muted">Item {short(s.cfg.nft)} <Badge v={v} /></div>
            <div className="muted">Seller {short(s.cfg.seller)} · NFT {s.sellerDeposited ? 'deposited ✓' : 'not yet'}</div>
            <div className="muted">Buyer {short(s.cfg.buyer)} · {s.buyerPaid ? 'paid ✓' : s.buyerCommitted ? 'committed' : 'not yet'}</div>
            <div className="muted">Fee {ton(s.cfg.fee)} GRAM · deadline {new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}</div>
            {!s.closed && isBuyer && !expired && !s.buyerPaid && !payReady && <div className="small muted">{!v ? 'Checking the item…' : !v.ok ? 'Paying is disabled: this item could not be verified.' : 'You can pay once the seller has locked the NFT in this contract.'}</div>}
            {!s.closed && (
                <div className="row wrap">
                    {isSeller && !expired && !s.sellerDeposited && <button onClick={async () => send(await txNftToChecked(s.cfg.nft, me!, addr, 'deal'))}>Deposit NFT</button>}
                    {isBuyer && !expired && !s.buyerCommitted && <button className="ghost" onClick={() => send(txDealCommit(addr))}>Commit (0.1 GRAM)</button>}
                    {isBuyer && !expired && !s.buyerPaid && <button disabled={!payReady} onClick={() => send(txDealPay(addr, s.cfg.price, s.buyerCommitted))}>Pay {ton(s.cfg.price)} GRAM</button>}
                    {(isSeller || isBuyer) && !expired && <button className="ghost" onClick={() => send(txDealClose(addr, false))}>Cancel deal</button>}
                    {expired && <button onClick={() => send(txDealClose(addr, true))}>Reclaim deposits</button>}
                </div>
            )}
            {isSeller && !s.closed && <div className="small">Share with the buyer: <code>{link}</code> <button className="link" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></div>}
        </div>
    );
}

// ---------------- owner page (?admin=pause) ----------------
// Owner actions. When the owner is a plain wallet, the connected owner wallet signs
// here. When the owner is a multisig (mainnet), the page shows the three fields to
// paste into multisig.ton.org -> "Arbitrary order"; two signers then approve.
// Every action is enforced on-chain: only the registry owner is accepted.
function MultisigFields({ m }: { m: TxMessage }) {
    const [copied, setCopied] = useState('');
    const copy = async (k: string, v: string) => { try { await navigator.clipboard.writeText(v); setCopied(k); } catch { setCopied(''); } };
    const row = (k: string, label: string, v: string) => (
        <div><p className="muted small">{label}</p><p><code className="addr">{v}</code> <button className="link" onClick={() => copy(k, v)}>{copied === k ? 'Copied' : 'Copy'}</button></p></div>
    );
    return (
        <div className="note">
            <p><b>Multisig order:</b> {m.summary}</p>
            <p className="muted small">On multisig.ton.org: open your multisig, Create new order, Order Type "Arbitrary order", then paste:</p>
            {row('to', 'Destination Address', Address.parse(m.address).toString())}
            {row('amt', 'GRAM Amount', fromNano(BigInt(m.amount)))}
            {row('boc', 'Order BOC (body cell in Base64)', m.payload ?? '')}
            <p className="muted small">Check that multisig.ton.org shows the same destination before approving. Then approve with a second signer.</p>
        </div>
    );
}

function OwnerPage() {
    const [tc] = useTonConnectUI();
    const me = useTonAddress();
    const [status, setStatus] = useState('');
    const [cfg, setCfg] = useState<Awaited<ReturnType<typeof registryConfig>> | null>(null);
    const [newCap, setNewCap] = useState('');
    const [order, setOrder] = useState<TxMessage | null>(null);
    const sender = useSender();
    const list = RETIRED_REGISTRIES.map((a) => Address.parse(a));
    const load = async () => { try { setCfg(await registryConfig()); } catch { setStatus('Could not read the registry (is it deployed?).'); } };
    useEffect(() => { if (REGISTRY) load(); }, []);
    const owner = cfg?.owner ?? null;
    const isOwner = !!me && !!owner && Address.parse(me).equals(owner);
    const multisigOwner = NETWORK === 'mainnet'; // mainnet owner is the 2-of-3 multisig
    const act = (m: TxMessage) => { if (multisigOwner) setOrder(m); else sender.request(m); };
    const canAct = multisigOwner || isOwner;
    const send = async (msgs: TxMessage[], done: string) => {
        try {
            await tc.sendTransaction({ network: CHAIN_ID, validUntil: Math.floor(Date.now() / 1000) + 300,
                messages: msgs.map((m) => ({ address: m.address, amount: m.amount, payload: m.payload })) });
            setStatus(done);
        } catch (e: any) { setStatus('Not sent: ' + (e?.message ?? 'cancelled')); }
    };
    const parsedCap = parseGram(newCap);
    const capNano: bigint | null = typeof parsedCap === 'string' ? null : parsedCap;
    const cap = cfg?.maxPrice ?? null;
    return (
        <div className="app">
            <header className="row"><b>{APP_NAME} owner page</b>{!multisigOwner && <TonConnectButton />}</header>
            <p className="muted">Registry: <code className="addr">{REGISTRY?.toString({ testOnly: NETWORK === 'testnet' })}</code></p>
            <p className="muted">Owner: <code className="addr">{owner ? owner.toString({ testOnly: NETWORK === 'testnet' }) : '…'}</code>{multisigOwner ? ' (2-of-3 multisig)' : ''}</p>
            {cfg && <p className="muted">Fee wallet: <code className="addr">{cfg.feeWallet.toString({ testOnly: NETWORK === 'testnet', bounceable: false })}</code></p>}
            {cfg && <p>Now: listings/offers fee <b>{pct(cfg.defaultFeeBps)}</b>, deals fee <b>{pct(cfg.otcFeeBps)}</b> (min {ton(cfg.otcMinFee)} GRAM), cap <b>{cap === 0n ? 'none' : `${ton(cap!)} GRAM`}</b>, {cfg.paused ? <b>PAUSED</b> : 'open'}. <button className="link" onClick={load}>Reload</button></p>}
            {!multisigOwner && me && owner && !isOwner && <div className="warn">The connected wallet is not the owner. The contracts will reject anything it sends.</div>}

            <h3>1. Per-trade price cap</h3>
            <div className="row"><input placeholder="New cap, e.g. 1000 (0 = no cap)" value={newCap} onChange={(e) => setNewCap(e.target.value)} inputMode="decimal" /> GRAM</div>
            <button disabled={!canAct || capNano === null} onClick={() => act(txSetMaxPrice(capNano!, cap))}>
                {capNano === null ? 'Enter a number' : `Prepare: cap ${capNano === 0n ? 'none' : fromNano(capNano) + ' GRAM'}`}</button>

            <h3>2. Fees (new trades only)</h3>
            <button disabled={!canAct} onClick={() => act(txSetFees(0n, 0n, 0n))}>Prepare: 0% fees (trial)</button>{' '}
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetFees(150n, 150n, toNano('0.5')))}>Prepare: standard 1.5% (min 0.5 GRAM on deals)</button>

            <h3>3. Emergency pause</h3>
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetPausedCurrent(true))}>Prepare: pause new trades</button>{' '}
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetPausedCurrent(false))}>Prepare: resume</button>

            {list.length > 0 && <>
                <h3>4. Pause retired registries</h3>
                {list.map((a) => <p key={a.toString()}><code className="addr">{a.toString({ testOnly: NETWORK === 'testnet' })}</code></p>)}
                {multisigOwner
                    ? list.map((a) => <button key={'p' + a.toString()} className="ghost" onClick={() => setOrder({ ...txPauseRegistry(a), summary: `PAUSE the retired registry ${a.toString()}: it takes no new trades.` })}>Prepare: pause {a.toString().slice(0, 8)}…</button>)
                    : <button disabled={!isOwner} onClick={() => send(list.map(txPauseRegistry), 'Sent. Give it about 30 seconds to confirm.')}>Pause all in wallet</button>}
            </>}
            {order && <MultisigFields m={order} />}
            {!multisigOwner && !me && <p className="muted">Connect the owner wallet to enable the buttons.</p>}
            {status && <div className="note">{status}</div>}
            {sender.status && <div className="note">{sender.status}</div>}
            {sender.modal}
        </div>
    );
}

// ---------------- deploy page (?admin=deploy) ----------------
// Creates the registry with the owner and fee wallet fixed in this build. Any wallet
// can pay (about 0.3 GRAM); paying gives it no control.
function DeployPage() {
    const me = useTonAddress();
    const sender = useSender();
    const [state, setState] = useState<'checking' | 'deployed' | 'ready' | 'error'>('checking');
    const [err, setErr] = useState('');
    const check = async () => {
        setState('checking');
        try { await deployRegistryMessage(); setState(REGISTRY && await isDeployed(REGISTRY) ? 'deployed' : 'ready'); }
        catch (e: any) { setErr(e?.message ?? String(e)); setState('error'); }
    };
    useEffect(() => { check(); }, []);
    const go = async () => { try { sender.request(await deployRegistryMessage()); } catch (e: any) { setErr(e?.message ?? String(e)); } };
    return (
        <div className="app">
            <header className="row"><b>{APP_NAME}: deploy the {NETWORK} registry</b><TonConnectButton /></header>
            <p>Registry: <code className="addr">{REGISTRY?.toString()}</code></p>
            <p>Owner (2-of-3 multisig): <code className="addr">{DEPLOY_OWNER?.toString() ?? 'not set'}</code></p>
            <p>Fee wallet: <code className="addr">{DEPLOY_FEE_WALLET?.toString({ bounceable: false }) ?? 'not set'}</code></p>
            <p className="muted">These are fixed in the contract's address: the page refuses to deploy anything else. Cost about 0.3 GRAM; unused gas stays in the registry.</p>
            {state === 'checking' && <p className="muted">Checking…</p>}
            {state === 'deployed' && <div className="note">Already deployed. Nothing to do. <button className="link" onClick={check}>Check again</button></div>}
            {state === 'error' && <div className="warn">{err}</div>}
            {state === 'ready' && <button disabled={!me} onClick={go}>{me ? 'Deploy registry in wallet' : 'Connect a wallet first'}</button>}
            {state === 'ready' && <button className="link" onClick={check}>Check again</button>}
            {sender.status && <div className="note">{sender.status}</div>}
            {sender.modal}
        </div>
    );
}

// ---------------- app ----------------
export default function App() {
    const admin = new URL(window.location.href).searchParams.get('admin');
    if (admin === 'pause' || admin === 'owner') return <OwnerPage />;
    if (admin === 'deploy') return <DeployPage />;
    return <Main />;
}

function Main() {
    const me = useTonAddress();
    const [tcui] = useTonConnectUI();
    useEffect(() => { tcui.setConnectionNetwork(CHAIN_ID); }, [tcui]);
    const [tab, setTab] = useState<Tab>(startParamDeal() ? 'deals' : 'market');
    const [items, setItems] = useState<{ c: Child; st: AnyState }[]>([]);
    const [linked, setLinked] = useState<{ c: Child; st: AnyState } | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const { request, modal, status } = useSender();
    const [ack, setAck] = useState<boolean>(() => { try { return localStorage.getItem('pactly_beta_ack_v1') === '1'; } catch { return false; } });
    const acknowledge = () => { try { localStorage.setItem('pactly_beta_ack_v1', '1'); } catch { /* storage unavailable */ } setAck(true); };
    const [cap, setCap] = useState<bigint | null>(null);
    useEffect(() => { if (REGISTRY) registryConfig().then((c) => { setCap(c.maxPrice); setLiveCap(c.maxPrice); }).catch(() => {}); }, []);

    const reload = async () => {
        setLoading(true); setError('');
        try {
            const children = await scanRegistry();
            const states = await Promise.all(children.map(async (c) => ({ c, st: await readState(c) })));
            // Show only genuine trades of OUR registry, whose address matches
            // their (registry, id, cfg): the same check as for shared links.
            const genuine = await Promise.all(states.map(async (x) =>
                x.st && x.st.s.deployed && REGISTRY && x.st.s.registry.equals(REGISTRY)
                    && (await expectedAddress(x.st)).equals(x.c.address) ? x : null));
            setItems(genuine.filter((x): x is { c: Child; st: AnyState } => !!x));
            const d = startParamDeal();
            const a = d ? parseAddr(d) : null;
            if (d && !a) setError('This deal link is broken (not a valid TON address). Ask the seller to share it again.');
            if (a) {
                const st = await readVerified(a);
                // Only a genuine DEAL may be opened from a deal link; a genuine
                // listing or offer address would otherwise be shown as a deal.
                const ok = st && st.kind === 'deal' ? st : null;
                setLinked(ok ? { c: { kind: 'deal', address: a }, st: ok } : null);
                if (!ok) setError(st ? 'This link points to a listing or offer, not an OTC deal. Open it from the Market or Offers tab instead.' : 'This deal link is not a genuine contract of this marketplace. Do not send anything to it.');
            }
        } catch (e: any) {
            setError('Could not load data: ' + (e?.message ?? e));
        } finally { setLoading(false); }
    };
    useEffect(() => { reload(); }, []);

    const body = useMemo(() => {
        if (tab === 'market') return <Market items={items} me={me} send={request} reload={reload} />;
        if (tab === 'sell') return <Sell items={items} me={me} send={request} />;
        if (tab === 'offers') return <Offers items={items} me={me} send={request} />;
        return <Deals items={items} me={me} send={request} linked={linked} />;
    }, [tab, items, me, linked]);

    return (
        <div className="app">
            <header className="row">
                <b>{APP_NAME} {NETWORK === 'testnet' && <span className="badge warn">TESTNET</span>}</b>
                <TonConnectButton />
            </header>
            {!REGISTRY && <div className="warn">Registry address not configured (VITE_REGISTRY).</div>}
            {NETWORK === 'mainnet' && <div className="warn small"><b>BETA</b>: pending professional audit. Max {BETA_CAP_TEXT} per trade. Only use @{BOT_USERNAME || 'PactlyMarketBot'}; we never DM you first or ask for your recovery words.</div>}
            <nav className="tabs">
                {(['market', 'sell', 'offers', 'deals'] as Tab[]).map((t) => (
                    <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>{{ market: 'Buy', sell: 'Sell', offers: 'Offers', deals: 'Escrow deals' }[t]}</button>
                ))}
            </nav>
            {error && <div className="warn">{error}</div>}
            {status && <div className="note">{status}</div>}
            {!loading && <StuckNfts me={me ? Address.parse(me) : null} items={items} send={request} />}
            {loading ? <p className="muted">Loading…</p> : body}
            <footer className="muted small">Non-custodial: every trade is a smart contract that swaps or refunds. {cap !== null && (cap === 0n ? 'No per-trade limit. ' : `Per-trade limit ${ton(cap)} GRAM during beta. `)} <button className="link" onClick={reload}>Refresh</button></footer>
            {modal}
            {NETWORK === 'mainnet' && !ack && (
                <div className="modal"><div className="sheet">
                    <h3>Before you trade</h3>
                    <p>Pactly is a <b>beta</b>, pending a professional security audit. Each trade is capped at {BETA_CAP_TEXT}.</p>
                    <p>Every trade is its own smart contract: it swaps or refunds. Pactly never holds your NFT or GRAM, but smart contracts can still carry risk.</p>
                    <p>Always check the item, amount and address in your wallet before you approve. Admins never DM you first.</p>
                    <div className="row"><button onClick={acknowledge}>I understand</button></div>
                </div></div>
            )}
        </div>
    );
}
