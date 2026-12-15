import { useEffect, useState } from 'react';
import { Address, fromNano, toNano } from '@ton/core';
import { BOT_USERNAME, EXPLORER, GAS } from '../config';
import { Verification, checkDomainNow, nftData, nftSentTo, readState, ton, short, txCloseOffer, txDealClose, txDealCommit, txDealPay, txNftToChecked, txRetryDelivery, verifyItem } from '../chain';
import { Item, Monogram, Send, ago, nameOf } from './common';
import { DomainCheck, isTonDnsCollection, sellerRenewalNote } from '../tonDomains';
import { cancelListingMsg, lockMsg } from './Sell';

type Row = { key: string; seg: 'listings' | 'offers' | 'deals' | 'history'; item: Item; title: string; badge: string; tone: 'amber' | 'green' | 'blue' | 'grey'; text: string; actions: JSX.Element[]; action: boolean;
    /** History only: which way the GRAM went in a completed trade. */
    flow?: 'bought' | 'sold';
    /** History only: the other side's wallet, shown in full when the row is opened (never shortened). */
    party?: { label: string; addr: Address } };

/** Everything the connected wallet is part of, with the one next action per row. */
export function useMyTrades(me: string, items: Item[], linked: Item | null, names: Map<string, string>, send: Send) {
    const meA = me ? Address.parse(me) : null;
    const now = Math.floor(Date.now() / 1000);
    const [offersOnMine, setOffersOnMine] = useState<string[]>([]);
    const [stuck, setStuck] = useState<string[]>([]);
    const [soldByOffer, setSoldByOffer] = useState<string[]>([]);
    // .ton domains in my live listings: their yearly renewal (security review 13 Dec 2026).
    const [domains, setDomains] = useState<Record<string, DomainCheck>>({});
    // A request that couldn't be prepared (a network read failed) says so on its row: nothing was sent (8-AI review, part 18).
    const [prepErr, setPrepErr] = useState<{ key: string; text: string } | null>(null);
    // State changes count too (a listing closing, an item delivered), not only new addresses (8-AI review, part 17).
    const key = items.map((i) => `${i.c.address.toString()}:${i.st.s.closed ? 1 : 0}${i.st.kind === 'sale' && i.st.s.active ? 'a' : ''}:${i.st.s.nftTo ? i.st.s.nftTo.toRawString() : ''}`).join(',') + '|' + me;
    // A wallet switch clears every answer about the old wallet at once (8-AI review, part 17).
    useEffect(() => { setOffersOnMine([]); setStuck([]); setSoldByOffer([]); setDomains({}); setPrepErr(null); }, [me]);
    useEffect(() => {
        if (!meA) return;
        // Answers for an earlier wallet or item list must never land after a switch (8-AI review, part 17).
        let live = true;
        const nowS = Math.floor(Date.now() / 1000);
        const owner = (nft: Address) => nftData(nft).then((d) => d?.owner ?? null).catch(() => null);
        const open = items.filter((i) => i.st.kind === 'offer' && !i.st.s.closed && nowS < Number(i.st.s.cfg.expiry) && !i.st.s.cfg.buyer.equals(meA));
        Promise.all(open.map(async (i) => ((await owner(i.st.s.cfg.nft))?.equals(meA) ? i.c.address.toString() : null)))
            .then((r) => { if (live) setOffersOnMine(r.filter((x): x is string => !!x)); });
        const done = items.filter((i) => i.st.s.closed && i.st.s.nftTo && i.st.s.nftTo.equals(meA));
        Promise.all(done.map(async (i) => ((await owner(i.st.s.cfg.nft))?.equals(i.c.address) ? i.c.address.toString() : null)))
            .then((r) => { if (live) setStuck(r.filter((x): x is string => !!x)); });
        // Accepted offers where someone else was the buyer: did this wallet send the item in?
        const accepted = items.filter((i) => i.st.kind === 'offer' && i.st.s.closed && i.st.s.nftTo && i.st.s.nftTo.equals(i.st.s.cfg.buyer) && !i.st.s.cfg.buyer.equals(meA));
        const myDomains = items.filter((i) => i.st.kind === 'sale' && !i.st.s.closed && i.st.s.active && i.st.s.cfg.seller.equals(meA) && isTonDnsCollection(i.st.s.cfg.collection));
        // One domain that can't be read must not hide the others' renewal notes.
        Promise.all(myDomains.map(async (i) => [i.c.address.toString(), await checkDomainNow(i.st.s.cfg.nft).catch(() => null)] as const))
            .then((r) => { if (live) setDomains(Object.fromEntries(r.filter((x): x is readonly [string, DomainCheck] => !!x[1]))); });
        if (!accepted.length) setSoldByOffer([]);
        else nftSentTo(meA).then((sent) => { if (live) setSoldByOffer(accepted.filter((i) => sent.has(i.c.address.toRawString())).map((i) => i.c.address.toString())); })
            .catch(() => { /* checked again on the next refresh */ });
        return () => { live = false; };
    }, [key]);

    const rows: Row[] = [];
    if (!meA) return { rows, needs: 0 };
    const prep = (key: string, build: () => Promise<Parameters<Send>[0]>) => async () => {
        setPrepErr(null);
        let m: Parameters<Send>[0];
        try { m = await build(); } catch (e) { setPrepErr({ key, text: e instanceof PrepRefusal ? e.message : PREP_ERR }); return; }
        send(m);
    };
    const when = (i: Item) => (i.c.createdAt ? ` · started ${ago(i.c.createdAt)}` : '');
    const all = linked && !items.find((i) => i.c.address.equals(linked.c.address)) ? [linked, ...items] : items;
    for (const i of all) {
        const k = i.c.address.toString();
        const n = nameOf(names, i.st.s.cfg.nft);
        if (stuck.includes(k)) {
            rows.push({ key: k + 's', seg: i.st.kind === 'sale' ? 'listings' : i.st.kind === 'offer' ? 'offers' : 'deals', item: i, title: n, badge: 'Waiting for you', tone: 'amber', action: true,
                text: `${n} is still in a finished trade. Pull it into your wallet.`,
                actions: [<button key="d" className="btn sm" onClick={() => send({ ...txRetryDelivery(i.c.address), plain: true, action: `Yes, deliver ${n} to me`, done: `${n} is on its way to your wallet.` })}>Deliver it to me</button>] });
        }
        if (i.st.kind === 'sale') {
            const s = i.st.s;
            if (!s.cfg.seller.equals(meA)) {
                if (s.closed && s.nftTo && s.nftTo.equals(meA)) rows.push({ key: k, seg: 'history', item: i, title: n, badge: 'Bought', tone: 'grey', action: false, flow: 'bought',
                    text: `You paid ${ton(s.price)} GRAM${when(i)}`, actions: [], party: { label: 'Seller wallet', addr: s.cfg.seller } });
                continue;
            }
            if (!s.closed && !s.active) rows.push({ key: k, seg: 'listings', item: i, title: n, badge: 'Half done', tone: 'amber', action: true,
                text: `Listing created at ${ton(s.price)} GRAM. Lock the item to go live.`,
                actions: [<button key="f" className="btn sm" onClick={prep(k, () => lockMsg({ address: s.cfg.nft, name: n }, meA, i.c.address, s.price))}>Finish</button>,
                    <button key="c" className="ghost sm" onClick={() => send(cancelListingMsg(i.c.address, n))}>Cancel</button>] });
            else if (!s.closed) {
                const renew = sellerRenewalNote(domains[k], now);
                rows.push({ key: k, seg: 'listings', item: i, title: n, badge: renew ? renew.badge : 'Live', tone: renew ? 'amber' : 'green', action: !!renew,
                    text: `${ton(s.price)} GRAM${i.c.createdAt ? ` · listed ${ago(i.c.createdAt)}` : ''}${renew ? `. ${renew.text}` : ''}`,
                    actions: [<button key="c" className={renew ? 'btn sm' : 'ghost sm'} onClick={() => send(cancelListingMsg(i.c.address, n))}>Cancel listing</button>] });
            }
            else {
                const sold = !!s.nftTo && !s.nftTo.equals(meA);
                rows.push({ key: k, seg: 'history', item: i, title: n, badge: sold ? 'Sold' : 'Cancelled', tone: 'grey', action: false, flow: sold ? 'sold' : undefined,
                    text: sold ? `You received ${ton(s.price)} GRAM${when(i)}` : `Listing cancelled, item returned to you${when(i)}`, actions: [],
                    party: sold ? { label: 'Buyer wallet', addr: s.nftTo! } : undefined });
            }
        } else if (i.st.kind === 'offer') {
            const s = i.st.s; const expired = now >= Number(s.cfg.expiry);
            if (s.cfg.buyer.equals(meA)) {
                if (s.closed) {
                    const got = !!s.nftTo && s.nftTo.equals(meA);
                    rows.push({ key: k, seg: 'history', item: i, title: got ? n : `Your offer on ${n}`, badge: got ? 'Bought' : 'Refunded', tone: 'grey', action: false, flow: got ? 'bought' : undefined,
                        text: got ? `Offer accepted · you paid ${ton(s.cfg.price)} GRAM${when(i)}` : `Offer of ${ton(s.cfg.price)} GRAM closed, GRAM returned to you${when(i)}`, actions: [] });
                }
                else if (expired) rows.push({ key: k, seg: 'offers', item: i, title: `Your offer on ${n}`, badge: 'Expired', tone: 'amber', action: true, text: `${ton(s.cfg.price)} GRAM is waiting to come back to you.`,
                    actions: [<button key="r" className="btn sm" onClick={() => send({ ...txCloseOffer(i.c.address), plain: true, action: 'Yes, refund my offer', done: 'Offer closed. Your GRAM is on its way back.' })}>Get my GRAM back</button>] });
                else rows.push({ key: k, seg: 'offers', item: i, title: `Your offer on ${n}`, badge: 'Waiting', tone: 'blue', action: false,
                    text: `${ton(s.cfg.price)} GRAM held in escrow · expires ${new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}`,
                    actions: [<button key="w" className="ghost sm" onClick={() => send({ ...txCloseOffer(i.c.address), plain: true, action: 'Yes, withdraw my offer', done: 'Offer withdrawn. Your GRAM is on its way back.' })}>Withdraw offer</button>] });
            } else if (s.closed && soldByOffer.includes(k)) {
                rows.push({ key: k, seg: 'history', item: i, title: n, badge: 'Sold', tone: 'grey', action: false, flow: 'sold',
                    text: `Offer accepted · sold for ${ton(s.cfg.price)} GRAM${when(i)}`, actions: [], party: { label: 'Buyer wallet', addr: s.cfg.buyer } });
            } else if (offersOnMine.includes(k)) {
                rows.push({ key: k, seg: 'offers', item: i, title: `Offer for your ${n}`, badge: 'New offer', tone: 'amber', action: true, text: `${ton(s.cfg.price)} GRAM from ${short(s.cfg.buyer)}`,
                    actions: [<button key="a" className="btn sm" onClick={prep(k, async () => {
                        // Read the offer again right before signing: if it was withdrawn or ran out since this
                        // list loaded, the item would only bounce back, so stop here (whole-picture review).
                        const fresh = await readState({ kind: 'offer', address: i.c.address });
                        if (!fresh || fresh.kind !== 'offer') throw new Error('unreadable');
                        if (fresh.s.closed || Date.now() / 1000 >= Number(fresh.s.cfg.expiry)) throw new PrepRefusal('This offer is no longer open: it was withdrawn or ran out. Nothing was sent.');
                        const m = await txNftToChecked(s.cfg.nft, meA, i.c.address, 'sale');
                        return { ...m, action: `Yes, sell ${n} for ${ton(s.cfg.price)} GRAM`,
                            dest: { title: 'Moves to: the buyer\'s offer contract', explain: 'It pays you and sends the item to the buyer in the same step. If the offer was withdrawn or expired, the item comes straight back.', tag: 'Goes to' },
                            itemRole: { title: `What moves: ${n}`, explain: 'The item itself (its ID on the TON network).', tag: 'Your item' },
                            done: `Item sent to the offer. If the offer was still open when it arrived, ${ton(s.cfg.price)} GRAM comes to you in the same step; otherwise the item comes straight back. My trades shows which in a minute.` };
                    })}>Accept {ton(s.cfg.price)} GRAM</button>] });
            }
        } else if (i.st.kind === 'deal') {
            const s = i.st.s;
            const isSeller = s.cfg.seller.equals(meA), isBuyer = s.cfg.buyer.equals(meA);
            if (!isSeller && !isBuyer && !(linked && linked.c.address.equals(i.c.address))) continue;
            const expired = now >= Number(s.cfg.expiry);
            // A deal opened from a link where this wallet is neither side: shown for viewing only, never as
            // "Buying" or "You paid", and never counted in this wallet's totals (8-AI review, part 18).
            if (!isSeller && !isBuyer) {
                rows.push({ key: k, seg: s.closed ? 'history' : 'deals', item: i, title: `Private deal: ${n}`, badge: s.closed ? 'Closed' : expired ? 'Deadline passed' : 'Not your deal', tone: s.closed ? 'grey' : 'blue', action: false,
                    text: `${ton(s.cfg.price)} GRAM · your connected wallet is not the seller or the buyer in this deal. Check you connected the right wallet.`,
                    actions: s.closed ? [] : [<DealActions key="d" addr={i.c.address} s={s} me={meA} name={n} send={send} />] });
                continue;
            }
            if (s.closed) {
                const done = !!s.nftTo && s.nftTo.equals(s.cfg.buyer);
                rows.push({ key: k, seg: 'history', item: i, title: `Private deal: ${n}`, badge: done ? (isSeller ? 'Sold' : 'Bought') : 'Cancelled', tone: 'grey', action: false,
                    flow: done ? (isSeller ? 'sold' : 'bought') : undefined,
                    text: done ? `${isSeller ? 'You received' : 'You paid'} ${ton(s.cfg.price)} GRAM${when(i)}`
                        : `Deal closed without a sale; item and GRAM went back${when(i)}`, actions: [],
                    party: { label: isSeller ? 'Buyer wallet' : 'Seller wallet', addr: isSeller ? s.cfg.buyer : s.cfg.seller } });
                continue;
            }
            const needs = !s.closed && ((expired) || (isSeller && !s.sellerDeposited) || (isBuyer && s.sellerDeposited && !s.buyerPaid));
            rows.push({ key: k, seg: 'deals', item: i, title: `${isSeller ? 'Selling' : 'Buying'} ${n}`, badge: s.closed ? 'Closed' : expired ? 'Deadline passed' : needs ? 'Your turn' : 'Waiting', tone: s.closed ? 'grey' : needs ? 'amber' : 'blue', action: needs,
                text: `${ton(s.cfg.price)} GRAM · deadline ${new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}`,
                actions: [<DealActions key="d" addr={i.c.address} s={s} me={meA} name={n} send={send} />] });
        }
    }
    if (prepErr) for (const r of rows) if (r.key === prepErr.key) r.text = `${r.text}. ${prepErr.text}`;
    return { rows, needs: rows.filter((r) => r.action).length };
}

/** A check before signing said no: its message is shown as it is (it already says "Nothing was sent"). */
class PrepRefusal extends Error {}
const PREP_ERR = "Couldn't prepare this request: the network data service is busy. Nothing was sent. Try again in a moment.";

function DealActions({ addr, s, me, name, send }: { addr: Address; s: any; me: Address; name: string; send: Send }) {
    const now = Math.floor(Date.now() / 1000);
    const expired = now >= Number(s.cfg.expiry);
    const isSeller = s.cfg.seller.equals(me), isBuyer = s.cfg.buyer.equals(me);
    const [v, setV] = useState<Verification | null>(null);
    const [nftHere, setNftHere] = useState<boolean | null>(null);
    const [payErr, setPayErr] = useState('');
    const [checking, setChecking] = useState(false);
    useEffect(() => {
        // Answers for an earlier deal state must not land late; a failed check turns paying off (8-AI review, part 18).
        let live = true;
        setV(null); setNftHere(null);
        verifyItem({ nft: s.cfg.nft, collection: s.cfg.collection, feeBps: null, royaltyBps: s.cfg.royaltyBps, royaltyAddr: s.cfg.royaltyAddr, until: Number(s.cfg.expiry) })
            .then((r) => { if (live) setV(r); })
            .catch(() => { if (live) setV({ ok: false, label: 'Unverified collection', collection: null, detail: "Couldn't check this item just now. Open My trades again in a moment." }); });
        nftData(s.cfg.nft).then((d) => { if (live) setNftHere(!!d && d.owner.equals(addr)); }).catch(() => { if (live) setNftHere(false); });
        return () => { live = false; };
    }, [addr.toString(), s.sellerDeposited, s.closed]);
    const payReady = !!v?.ok && s.sellerDeposited && nftHere === true;
    const link = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}?startapp=deal_${addr.toString()}` : `${window.location.origin}${window.location.pathname}?deal=${addr.toString()}`;
    if (s.closed) return null;
    const pay = async () => {
        setPayErr('');
        if (isTonDnsCollection(s.cfg.collection)) {
            // Re-read the domain right before paying: it must stay valid past the deal's deadline.
            setChecking(true);
            const d = await checkDomainNow(s.cfg.nft, Number(s.cfg.expiry)).catch(() => null).finally(() => setChecking(false));
            if (!d) return setPayErr("Couldn't check the domain right now. Nothing was sent. Try again in a moment.");
            if (!d.ok) return setPayErr(d.reason);
        }
        const extra = toNano(s.buyerCommitted ? GAS.payExtraCommitted : GAS.payExtraUncommitted);
        send({ ...txDealPay(addr, s.cfg.price, s.buyerCommitted),
            item: { name, collection: v?.ok ? v.label : 'Unverified collection', address: s.cfg.nft.toString(), verified: !!v?.ok },
            action: `Yes, pay ${ton(s.cfg.price)} GRAM for ${name}`,
            lines: [['Price', `${ton(s.cfg.price)} GRAM`], ['Gas (unused part refunded)', `${fromNano(extra)} GRAM`]],
            dest: { title: `Your GRAM goes to: the ${name} deal`, explain: 'The escrow contract for this private deal. The item is already locked inside; you get it in the same step.', tag: 'Pay to' },
            extra: { title: 'Your seller', explain: 'Compare it with the address your seller gave you.', tag: 'Seller', addr: s.cfg.seller.toString({ bounceable: false }) },
            itemRole: { title: `You receive: ${name}`, explain: 'The item itself (its ID on the TON network).', tag: 'You get' },
            ack: "I checked the seller's full address",
            done: `${name} is yours. It is on its way to your wallet.` });
    };
    return (
        <div className="stack">
            <div className="small muted">Seller {short(s.cfg.seller)} · item {s.sellerDeposited ? 'locked ✓' : 'not yet locked'} · buyer {s.buyerPaid ? 'paid ✓' : 'not yet paid'}</div>
            {isBuyer && !expired && !s.buyerPaid && !payReady && <div className="small muted">{!v ? 'Checking the item…' : !v.ok ? (v.detail ? `Paying is turned off. ${v.detail}` : 'Paying is turned off: this item could not be verified.') : 'You can pay once the seller has locked the item in this deal.'}</div>}
            <div className="row wrap">
                {isSeller && !expired && !s.sellerDeposited && <button className="btn sm" onClick={async () => {
                    setPayErr('');
                    let m: Awaited<ReturnType<typeof txNftToChecked>>;
                    try { m = await txNftToChecked(s.cfg.nft, me, addr, 'deal'); } catch { return setPayErr(PREP_ERR); }
                    send({ ...m, action: `Yes, lock ${name} in the deal`, done: `${name} is locked in the deal. Your buyer can pay now.`,
                    dest: { title: 'Moves to: your private deal', explain: 'The escrow contract for this deal. If the buyer does not pay by the deadline, it comes back to you.', tag: 'Goes to' },
                    itemRole: { title: `What moves: ${name}`, explain: 'The item itself (its ID on the TON network).', tag: 'Your item' } });
                }}>Lock {name}</button>}
                {/* Commit is only useful before the seller has locked the item (agreed: hide it after). */}
                {isBuyer && !expired && !s.buyerCommitted && !s.sellerDeposited && <button className="ghost sm" onClick={() => send({ ...txDealCommit(addr), plain: true, action: 'Yes, commit 0.1 GRAM', done: 'Committed.' })}>Commit (0.1 GRAM)</button>}
                {isBuyer && !expired && !s.buyerPaid && <button className="btn sm" disabled={!payReady || checking} onClick={pay}>{checking ? 'Checking the domain…' : `Pay ${ton(s.cfg.price)} GRAM`}</button>}
                {(isSeller || isBuyer) && !expired && <button className="ghost sm" onClick={() => send({ ...txDealClose(addr, false), plain: true, action: 'Yes, cancel the deal', done: 'Deal cancelled. Deposits are on their way back.' })}>Cancel deal</button>}
                {expired && <button className="btn sm" onClick={() => send({ ...txDealClose(addr, true), plain: true, action: 'Yes, return all deposits', done: 'Deposits are on their way back.' })}>{isSeller || isBuyer ? 'Get deposits back' : 'Close it: deposits go back to both sides'}</button>}
            </div>
            {payErr && <div className="small warnc">{payErr}</div>}
            {isSeller && <div className="small">Send this link to your buyer: <code className="addr">{link}</code> <button className="link" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></div>}
        </div>
    );
}

type Seg = 'action' | 'listings' | 'offers' | 'deals' | 'history';
export function MyTrades({ me, rows, names, onNewOffer }: { me: string; rows: Row[]; names: Map<string, string>; onNewOffer: () => void }) {
    const [seg, setSeg] = useState<Seg>(() => (rows.some((r) => r.action) ? 'action' : 'listings'));
    const [open, setOpen] = useState('');
    if (!me) return <p className="muted">Connect your wallet to see your trades.</p>;
    const shown = seg === 'action' ? rows.filter((r) => r.action) : rows.filter((r) => r.seg === seg);
    const active = shown.filter((r) => r.tone !== 'grey');
    const finished = shown.filter((r) => r.tone === 'grey');
    const count = (s: Seg) => (s === 'action' ? rows.filter((r) => r.action).length : rows.filter((r) => r.seg === s && (s === 'history' || r.tone !== 'grey')).length);
    const hist = rows.filter((r) => r.seg === 'history').sort((a, b) => (b.item.c.createdAt ?? 0) - (a.item.c.createdAt ?? 0));
    const sumOf = (f: 'bought' | 'sold') => hist.filter((r) => r.flow === f).reduce((t, r) => {
        const st = r.item.st; return t + (st.kind === 'sale' ? st.s.price : st.s.cfg.price);
    }, 0n);
    const card = (r: Row) => (
        <div key={r.key} className={'card trade ' + r.tone + (r.party ? ' tap' : '')} onClick={r.party ? () => setOpen(open === r.key ? '' : r.key) : undefined}>
            <div className="row"><span className="row"><Monogram name={nameOf(names, r.item.st.s.cfg.nft)} size={32} picSize={56} nft={r.item.st.s.cfg.nft} /><b>{r.title}</b></span><span className={'pill ' + r.tone}>{r.badge}</span></div>
            <div className="small muted2">{r.text}</div>
            {r.actions.length > 0 && <div className="row wrap">{r.actions}</div>}
            {r.party && open !== r.key && <div className="small muted">Tap for details ▾</div>}
            {r.party && open === r.key && (
                <div className="stack" onClick={(e) => e.stopPropagation()}>
                    <div className="lbl">{r.party.label} (full)</div>
                    <code className="addr">{r.party.addr.toString({ bounceable: false })}</code>
                    <div className="row">
                        <button className="link" onClick={() => navigator.clipboard?.writeText(r.party!.addr.toString({ bounceable: false }))}>Copy</button>
                        <a href={`${EXPLORER}/${r.party.addr.toString({ bounceable: false })}`} target="_blank" rel="noreferrer">View on Tonviewer</a>
                        <a href={`${EXPLORER}/${r.item.c.address.toString()}`} target="_blank" rel="noreferrer">Trade contract</a>
                    </div>
                </div>
            )}
        </div>
    );
    return (
        <div className="stack">
            <h1 className="h1">My trades</h1>
            <div className="chips">
                {(['action', 'listings', 'offers', 'deals', 'history'] as Seg[]).map((s) => (
                    <button key={s} className={'chip' + (seg === s ? ' on' : '')} onClick={() => setSeg(s)}>{{ action: 'Needs action', listings: 'Listings', offers: 'Offers', deals: 'Deals', history: 'History' }[s]} {count(s)}</button>
                ))}
            </div>
            {seg === 'history' ? (<>
                {hist.length > 0 && <div className="card table">
                    <div className="trow"><span className="muted">Completed trades</span><span>{hist.filter((r) => r.flow).length}</span></div>
                    <div className="trow"><span className="muted">You bought</span><span>{ton(sumOf('bought'))} GRAM</span></div>
                    <div className="trow"><span className="muted">You sold</span><span>{ton(sumOf('sold'))} GRAM</span></div>
                </div>}
                {!hist.length && <p className="muted">No finished trades yet.</p>}
                {hist.map(card)}
            </>) : (<>
            {!active.length && <p className="muted">{seg === 'action' ? 'Nothing needs you right now.' : 'Nothing here yet.'}</p>}
            {active.map(card)}
            {seg === 'offers' && <button className="ghost" onClick={onNewOffer}>Make an offer on any item</button>}
            {finished.length > 0 && <><div className="lbl">Finished</div>{finished.map(card)}</>}
            </>)}
        </div>
    );
}
