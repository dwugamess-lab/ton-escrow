import { useEffect, useState } from 'react';
import { Address, fromNano, toNano } from '@ton/core';
import { BOT_USERNAME, GAS } from '../config';
import { Verification, nftData, ton, short, txCloseOffer, txDealClose, txDealCommit, txDealPay, txNftToChecked, txRetryDelivery, verifyItem } from '../chain';
import { Item, Monogram, Send, ago, nameOf } from './common';
import { cancelListingMsg, lockMsg } from './Sell';

type Row = { key: string; seg: 'listings' | 'offers' | 'deals'; item: Item; title: string; badge: string; tone: 'amber' | 'green' | 'blue' | 'grey'; text: string; actions: JSX.Element[]; action: boolean };

/** Everything the connected wallet is part of, with the one next action per row. */
export function useMyTrades(me: string, items: Item[], linked: Item | null, names: Map<string, string>, send: Send) {
    const meA = me ? Address.parse(me) : null;
    const now = Math.floor(Date.now() / 1000);
    const [offersOnMine, setOffersOnMine] = useState<string[]>([]);
    const [stuck, setStuck] = useState<string[]>([]);
    const key = items.map((i) => i.c.address.toString()).join(',') + me;
    useEffect(() => {
        if (!meA) { setOffersOnMine([]); setStuck([]); return; }
        const open = items.filter((i) => i.st.kind === 'offer' && !i.st.s.closed && now < Number(i.st.s.cfg.expiry) && !i.st.s.cfg.buyer.equals(meA));
        Promise.all(open.map(async (i) => ((await nftData(i.st.s.cfg.nft))?.owner.equals(meA) ? i.c.address.toString() : null)))
            .then((r) => setOffersOnMine(r.filter((x): x is string => !!x)));
        const done = items.filter((i) => i.st.s.closed && i.st.s.nftTo && i.st.s.nftTo.equals(meA));
        Promise.all(done.map(async (i) => ((await nftData(i.st.s.cfg.nft))?.owner.equals(i.c.address) ? i.c.address.toString() : null)))
            .then((r) => setStuck(r.filter((x): x is string => !!x)));
    }, [key]);

    const rows: Row[] = [];
    if (!meA) return { rows, needs: 0 };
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
            if (!s.cfg.seller.equals(meA)) continue;
            if (!s.closed && !s.active) rows.push({ key: k, seg: 'listings', item: i, title: n, badge: 'Half done', tone: 'amber', action: true,
                text: `Listing created at ${ton(s.price)} GRAM. Lock the item to go live.`,
                actions: [<button key="f" className="btn sm" onClick={async () => send(await lockMsg({ address: s.cfg.nft, name: n }, meA, i.c.address))}>Finish</button>,
                    <button key="c" className="ghost sm" onClick={() => send(cancelListingMsg(i.c.address, n))}>Cancel</button>] });
            else if (!s.closed) rows.push({ key: k, seg: 'listings', item: i, title: n, badge: 'Live', tone: 'green', action: false,
                text: `${ton(s.price)} GRAM${i.c.createdAt ? ` · listed ${ago(i.c.createdAt)}` : ''}`,
                actions: [<button key="c" className="ghost sm" onClick={() => send(cancelListingMsg(i.c.address, n))}>Cancel listing</button>] });
            else rows.push({ key: k, seg: 'listings', item: i, title: n, badge: s.nftTo && !s.nftTo.equals(meA) ? 'Sold' : 'Closed', tone: 'grey', action: false, text: `${ton(s.price)} GRAM`, actions: [] });
        } else if (i.st.kind === 'offer') {
            const s = i.st.s; const expired = now >= Number(s.cfg.expiry);
            if (s.cfg.buyer.equals(meA)) {
                if (s.closed) rows.push({ key: k, seg: 'offers', item: i, title: `Your offer on ${n}`, badge: 'Closed', tone: 'grey', action: false, text: `${ton(s.cfg.price)} GRAM`, actions: [] });
                else if (expired) rows.push({ key: k, seg: 'offers', item: i, title: `Your offer on ${n}`, badge: 'Expired', tone: 'amber', action: true, text: `${ton(s.cfg.price)} GRAM is waiting to come back to you.`,
                    actions: [<button key="r" className="btn sm" onClick={() => send({ ...txCloseOffer(i.c.address), plain: true, action: 'Yes, refund my offer', done: 'Offer closed. Your GRAM is on its way back.' })}>Get my GRAM back</button>] });
                else rows.push({ key: k, seg: 'offers', item: i, title: `Your offer on ${n}`, badge: 'Waiting', tone: 'blue', action: false,
                    text: `${ton(s.cfg.price)} GRAM held in escrow · expires ${new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}`,
                    actions: [<button key="w" className="ghost sm" onClick={() => send({ ...txCloseOffer(i.c.address), plain: true, action: 'Yes, withdraw my offer', done: 'Offer withdrawn. Your GRAM is on its way back.' })}>Withdraw offer</button>] });
            } else if (offersOnMine.includes(k)) {
                rows.push({ key: k, seg: 'offers', item: i, title: `Offer for your ${n}`, badge: 'New offer', tone: 'amber', action: true, text: `${ton(s.cfg.price)} GRAM from ${short(s.cfg.buyer)}`,
                    actions: [<button key="a" className="btn sm" onClick={async () => {
                        const m = await txNftToChecked(s.cfg.nft, meA, i.c.address, 'sale');
                        send({ ...m, action: `Yes, sell ${n} for ${ton(s.cfg.price)} GRAM`,
                            dest: { title: 'Where it goes: the buyer\'s offer contract', explain: 'It pays you and sends the item to the buyer in the same step. If the offer was withdrawn or expired, the item comes straight back.', tag: 'Goes to' },
                            itemRole: { title: `What moves: ${n}`, explain: 'The item itself (its ID on the TON network).', tag: 'Your item' },
                            done: `Sold. ${ton(s.cfg.price)} GRAM is on its way to you.` });
                    }}>Accept {ton(s.cfg.price)} GRAM</button>] });
            }
        } else if (i.st.kind === 'deal') {
            const s = i.st.s;
            const isSeller = s.cfg.seller.equals(meA), isBuyer = s.cfg.buyer.equals(meA);
            if (!isSeller && !isBuyer && !(linked && linked.c.address.equals(i.c.address))) continue;
            const expired = now >= Number(s.cfg.expiry);
            const needs = !s.closed && ((expired) || (isSeller && !s.sellerDeposited) || (isBuyer && s.sellerDeposited && !s.buyerPaid));
            rows.push({ key: k, seg: 'deals', item: i, title: `${isSeller ? 'Selling' : 'Buying'} ${n}`, badge: s.closed ? 'Closed' : expired ? 'Deadline passed' : needs ? 'Your turn' : 'Waiting', tone: s.closed ? 'grey' : needs ? 'amber' : 'blue', action: needs,
                text: `${ton(s.cfg.price)} GRAM · deadline ${new Date(Number(s.cfg.expiry) * 1000).toLocaleString()}`,
                actions: [<DealActions key="d" addr={i.c.address} s={s} me={meA} name={n} send={send} />] });
        }
    }
    return { rows, needs: rows.filter((r) => r.action).length };
}

function DealActions({ addr, s, me, name, send }: { addr: Address; s: any; me: Address; name: string; send: Send }) {
    const now = Math.floor(Date.now() / 1000);
    const expired = now >= Number(s.cfg.expiry);
    const isSeller = s.cfg.seller.equals(me), isBuyer = s.cfg.buyer.equals(me);
    const [v, setV] = useState<Verification | null>(null);
    const [nftHere, setNftHere] = useState<boolean | null>(null);
    useEffect(() => {
        verifyItem({ nft: s.cfg.nft, collection: s.cfg.collection, feeBps: null, royaltyBps: s.cfg.royaltyBps, royaltyAddr: s.cfg.royaltyAddr }).then(setV);
        nftData(s.cfg.nft).then((d) => setNftHere(!!d && d.owner.equals(addr))).catch(() => setNftHere(false));
    }, [addr.toString(), s.sellerDeposited, s.closed]);
    const payReady = !!v?.ok && s.sellerDeposited && nftHere === true;
    const link = BOT_USERNAME ? `https://t.me/${BOT_USERNAME}?startapp=deal_${addr.toString()}` : `${window.location.origin}${window.location.pathname}?deal=${addr.toString()}`;
    if (s.closed) return null;
    const pay = () => {
        const extra = toNano(s.buyerCommitted ? GAS.payExtraCommitted : GAS.payExtraUncommitted);
        send({ ...txDealPay(addr, s.cfg.price, s.buyerCommitted),
            item: { name, collection: v?.ok ? v.label : 'Unverified collection', address: s.cfg.nft.toString() },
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
            {isBuyer && !expired && !s.buyerPaid && !payReady && <div className="small muted">{!v ? 'Checking the item…' : !v.ok ? 'Paying is turned off: this item could not be verified.' : 'You can pay once the seller has locked the item in this deal.'}</div>}
            <div className="row wrap">
                {isSeller && !expired && !s.sellerDeposited && <button className="btn sm" onClick={async () => send({ ...(await txNftToChecked(s.cfg.nft, me, addr, 'deal')), action: `Yes, lock ${name} in the deal`, done: `${name} is locked in the deal. Your buyer can pay now.`,
                    dest: { title: 'Where it goes: your private deal', explain: 'The escrow contract for this deal. If the buyer does not pay by the deadline, it comes back to you.', tag: 'Goes to' },
                    itemRole: { title: `What moves: ${name}`, explain: 'The item itself (its ID on the TON network).', tag: 'Your item' } })}>Lock {name}</button>}
                {/* Commit is only useful before the seller has locked the item (agreed: hide it after). */}
                {isBuyer && !expired && !s.buyerCommitted && !s.sellerDeposited && <button className="ghost sm" onClick={() => send({ ...txDealCommit(addr), plain: true, action: 'Yes, commit 0.1 GRAM', done: 'Committed.' })}>Commit (0.1 GRAM)</button>}
                {isBuyer && !expired && !s.buyerPaid && <button className="btn sm" disabled={!payReady} onClick={pay}>Pay {ton(s.cfg.price)} GRAM</button>}
                {(isSeller || isBuyer) && !expired && <button className="ghost sm" onClick={() => send({ ...txDealClose(addr, false), plain: true, action: 'Yes, cancel the deal', done: 'Deal cancelled. Deposits are on their way back.' })}>Cancel deal</button>}
                {expired && <button className="btn sm" onClick={() => send({ ...txDealClose(addr, true), plain: true, action: 'Yes, return all deposits', done: 'Deposits are on their way back.' })}>Get deposits back</button>}
            </div>
            {isSeller && <div className="small">Send this link to your buyer: <code className="addr">{link}</code> <button className="link" onClick={() => navigator.clipboard?.writeText(link)}>Copy</button></div>}
        </div>
    );
}

type Seg = 'action' | 'listings' | 'offers' | 'deals';
export function MyTrades({ me, rows, names, onNewOffer }: { me: string; rows: Row[]; names: Map<string, string>; onNewOffer: () => void }) {
    const [seg, setSeg] = useState<Seg>(() => (rows.some((r) => r.action) ? 'action' : 'listings'));
    if (!me) return <p className="muted">Connect your wallet to see your trades.</p>;
    const shown = seg === 'action' ? rows.filter((r) => r.action) : rows.filter((r) => r.seg === seg);
    const active = shown.filter((r) => r.tone !== 'grey');
    const finished = shown.filter((r) => r.tone === 'grey');
    const count = (s: Seg) => (s === 'action' ? rows.filter((r) => r.action).length : rows.filter((r) => r.seg === s && r.tone !== 'grey').length);
    const card = (r: Row) => (
        <div key={r.key} className={'card trade ' + r.tone}>
            <div className="row"><span className="row"><Monogram name={nameOf(names, r.item.st.s.cfg.nft)} size={32} /><b>{r.title}</b></span><span className={'pill ' + r.tone}>{r.badge}</span></div>
            <div className="small muted2">{r.text}</div>
            {r.actions.length > 0 && <div className="row wrap">{r.actions}</div>}
        </div>
    );
    return (
        <div className="stack">
            <h1 className="h1">My trades</h1>
            <div className="chips">
                {(['action', 'listings', 'offers', 'deals'] as Seg[]).map((s) => (
                    <button key={s} className={'chip' + (seg === s ? ' on' : '')} onClick={() => setSeg(s)}>{{ action: 'Needs action', listings: 'Listings', offers: 'Offers', deals: 'Deals' }[s]} {count(s)}</button>
                ))}
            </div>
            {!active.length && <p className="muted">{seg === 'action' ? 'Nothing needs you right now.' : 'Nothing here yet.'}</p>}
            {active.map(card)}
            {seg === 'offers' && <button className="ghost" onClick={onNewOffer}>Make an offer on any item</button>}
            {finished.length > 0 && <><div className="lbl">Finished</div>{finished.map(card)}</>}
        </div>
    );
}
