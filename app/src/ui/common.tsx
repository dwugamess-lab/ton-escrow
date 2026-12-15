import { useEffect, useRef, useState } from 'react';
import { Address } from '@ton/core';
import { useTonConnectUI } from '@tonconnect/ui-react';
import { CHAIN_ID, TEST_COPY, TEST_COPY_TEXT } from '../config';
import { AnyState, Child, TxMessage, Verification, checkDelivery, nftImage, nftNames, ton, unprovenCount } from '../chain';
import { classifySendError } from '../errors';
import { haptic } from '../tg';

export type Item = { c: Child; st: AnyState };
export type Send = (m: TxMessage) => void;

// ---------- names ----------
/** Display names (@name, +888…) for a set of NFT addresses, loaded in the background. */
export function useNames(addrs: Address[]): Map<string, string> {
    const [names, setNames] = useState<Map<string, string>>(new Map());
    const key = addrs.map((a) => a.toRawString()).sort().join(',');
    useEffect(() => {
        if (!addrs.length) return;
        let live = true; let timer: ReturnType<typeof setTimeout> | undefined;
        // Names are best effort: if some are missing (indexer busy), try again a few times.
        const load = (left: number) => nftNames(addrs).then((m) => {
            if (!live) return;
            setNames(m);
            if ((m.size < new Set(addrs.map((a) => a.toRawString())).size || unprovenCount(addrs) > 0) && left > 0) timer = setTimeout(() => load(left - 1), 4000);
        }, () => { if (live && left > 0) timer = setTimeout(() => load(left - 1), 4000); });
        load(3);
        return () => { live = false; if (timer) clearTimeout(timer); };
    }, [key]);
    return names;
}
export const nameOf = (names: Map<string, string>, nft: Address) => names.get(nft.toRawString()) ?? 'Unnamed item';

/** The item's tile: a Telegram gift's real picture when we have one (vetted gift
 *  collections only, see nftImage), else a letter. Falls back to the letter if the
 *  picture fails to load. */
export function Monogram({ name, size = 40, nft, picSize }: { name: string; size?: number; nft?: Address | string | null; picSize?: number }) {
    const img = nftImage(nft);
    const [broken, setBroken] = useState<string | null>(null);
    if (img && broken !== img) {
        // Pictures get more room than letters (picSize), but never wider than the screen allows.
        const px = picSize ?? size;
        return <img className={'mono pic' + (px >= 160 ? ' hero' : '')} src={img} alt="" width={px} height={px} loading="lazy" decoding="async" referrerPolicy="no-referrer"
            style={{ width: px, height: px }} onError={() => setBroken(img)} />;
    }
    const ch = name.startsWith('@') ? '@' : name.startsWith('+') ? '+' : name === 'Unnamed item' ? '?' : (name[0] ?? '?').toUpperCase();
    const cls = ch === '+' ? 'mono num' : 'mono';
    return <span className={cls} style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{ch}</span>;
}

/** Plain warning about "offchain" Telegram gifts: marketplaces sell gifts that are not yet
 *  NFTs in a wallet, and those cannot be traded on Twinseal until they are minted. */
export function GiftWalletNote({ selling }: { selling?: boolean }) {
    return (
        <div className="card note small">
            <b>Gifts must be in your wallet.</b>{' '}
            {selling
                ? 'Only gifts that are NFTs in your TON wallet show up here. A gift that is still in Telegram, or that a marketplace marks "Offchain", must first be minted or withdrawn to your wallet.'
                : 'Twinseal only trades gifts that are real NFTs in a TON wallet.'}
            {' '}Buying a gift somewhere else to sell here? Check it is not marked "Offchain" before you pay. Offchain gifts cannot be traded here until they are minted, which can take days.
        </div>
    );
}

export function TrustLabel({ v }: { v: Verification | null | undefined }) {
    if (!v) return <span className="small muted">checking…</span>;
    if (v.ok) return <span className="small ok">✓ Twinseal-verified · {v.label}</span>;
    return <span className="small warnc">Unverified · {v.label}</span>;
}

export function ago(sec?: number): string {
    if (!sec) return '';
    const d = Math.max(0, Math.floor(Date.now() / 1000) - sec);
    if (d < 60) return 'just now';
    if (d < 3600) return `${Math.floor(d / 60)} min ago`;
    if (d < 86400) return `${Math.floor(d / 3600)} h ago`;
    const days = Math.floor(d / 86400);
    return days === 1 ? '1 day ago' : `${days} days ago`;
}

// ---------- the pre-sign sheet ----------
function AddrBlock({ title, explain, tag, addr }: { title: string; explain: string; tag: string; addr: string }) {
    return (
        <div className="addrblock">
            <div className="row"><b className="small">{title}</b><span className="tag">{tag}</span></div>
            <div className="small muted2">{explain}</div>
            {/* Full address, never shortened: look-alike address scams match only the ends. */}
            <code className="addr">{addr}</code>
        </div>
    );
}

export function ConfirmSheet({ m, onBack, onGo }: { m: TxMessage; onBack: () => void; onGo: () => void }) {
    const [ack, setAck] = useState(false);
    // Verified only on the explicit flag that the caller sets after the collection confirmed the item;
    // the text check stays as a second, fail-closed guard (8-AI review, part 16).
    const unverified = !!m.item && (m.item.verified !== true || /unverified|unknown/i.test(m.item.collection));
    const [ack2, setAck2] = useState(false);
    const needAck = !!m.ack;
    const ready = (!needAck || ack) && (!unverified || ack2);
    const dest = Address.parse(m.address).toString();
    const nftMove = !!m.item && !!m.moveTo && Address.parse(m.item.address).equals(Address.parse(m.address));
    const lines = m.lines ?? [];
    return (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Check before you sign">
            <div className="sheet">
                <div className="grab" />
                <h2 className="h2">{m.plain ? 'Confirm' : 'Check before you sign'}</h2>
                {m.item && (
                    <div className={'card itemcard' + (m.itemRole?.tag === 'Your item' ? ' warnring' : '')}>
                        <Monogram name={m.item.name} size={52} picSize={96} nft={m.item.address} />
                        <div><div className="itemname">{m.item.name}</div><div className={'small ' + (unverified ? 'warnc' : 'ok')}>{unverified ? 'Unverified collection' : `✓ Twinseal-verified · ${m.item.collection}`}</div></div>
                    </div>
                )}
                <p className="small muted2">{m.summary}</p>
                <div className="card table">
                    {lines.map(([k, v]) => <div className="trow" key={k}><span>{k}</span><span>{v}</span></div>)}
                    <div className="trow total"><b>You send now</b><b>{ton(BigInt(m.amount))} GRAM</b></div>
                </div>
                {/* Moving an NFT: the wallet message goes to the item itself, so show that once,
                    then where the item moves to. Two different addresses, never the same one twice. */}
                {nftMove && <AddrBlock title={`Your wallet sends this to: ${m.item!.name} itself`} explain="To move an item, your wallet sends the instruction to the item. Your wallet shows this address: it must match every character." tag="Sent to" addr={dest} />}
                {nftMove && <AddrBlock title={m.dest?.title ?? 'Where the item moves to'} explain={m.dest?.explain ?? 'The new owner of the item.'} tag={m.dest?.tag ?? 'Moves to'} addr={Address.parse(m.moveTo!).toString()} />}
                {/* Shown on every sheet, short ones too (8-AI review, part 16): the wallet shows this address. */}
                {!nftMove && <AddrBlock title={m.dest?.title ?? 'Sent to this address'} explain={m.dest?.explain ?? 'Your wallet shows this address. It must match every character.'} tag={m.dest?.tag ?? 'Goes to'} addr={dest} />}
                {!nftMove && m.moveTo && <AddrBlock title="Where the item moves to" explain="The new owner of the item." tag="Moves to" addr={Address.parse(m.moveTo).toString()} />}
                {m.extra && <AddrBlock title={m.extra.title} explain={m.extra.explain} tag={m.extra.tag} addr={m.extra.addr} />}
                {m.item && !m.plain && !nftMove && <AddrBlock title={m.itemRole?.title ?? m.item.name} explain={m.itemRole?.explain ?? 'The item itself (its ID on the TON network).'} tag={m.itemRole?.tag ?? 'Item'} addr={m.item.address} />}
                {unverified && (
                    <label className="ackrow"><input type="checkbox" checked={ack2} onChange={(e) => setAck2(e.target.checked)} />I understand Twinseal has not checked this collection</label>
                )}
                {needAck && (
                    <div className="warnbox">
                        <div className="small">Scammers send look-alike addresses that match only the first and last characters. Compare every character.</div>
                        <label className="ackrow"><input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />{m.ack}</label>
                    </div>
                )}
                <button className="btn" disabled={!ready} onClick={onGo}>{m.action ?? 'Continue in wallet'}</button>
                <button className="ghost" onClick={onBack}>Back</button>
            </div>
        </div>
    );
}

// ---------- sending, with honest status ----------
export type Status =
    | { state: 'sent' | 'confirmed' | 'failed' | 'slow' | 'not_sent' | 'unknown'; title: string; text: string }
    | null;

/** request(m) opens the pre-sign sheet; after the wallet answers, the status card says
 *  only what we know: not sent / sent and waiting / confirmed / refused / not sure. */
export function useSend(me: string, onSettled: () => void) {
    const [tc] = useTonConnectUI();
    const [pending, setPending] = useState<TxMessage | null>(null);
    const [status, setStatus] = useState<Status>(null);
    const poll = useRef(0);
    const busy = useRef(false);
    // A new request ends the old message's status checks, so they can never overwrite the new status (8-AI review, part 16).
    const request = (m: TxMessage) => { poll.current++; setStatus(null); setPending(m); haptic('light'); };
    const go = async () => {
        // One wallet request at a time: a quick double tap must not open two.
        if (!pending || busy.current) return;
        const m = pending; setPending(null);
        busy.current = true;
        try { await send(m); } finally { busy.current = false; }
    };
    const send = async (m: TxMessage) => {
        if (TEST_COPY) { setStatus({ state: 'not_sent', title: 'Nothing was sent', text: TEST_COPY_TEXT.replace(/^Nothing was sent\. /, '') }); return; }
        const sentAt = Math.floor(Date.now() / 1000);
        try {
            await tc.sendTransaction({ network: CHAIN_ID, validUntil: sentAt + 300, messages: [{ address: m.address, amount: m.amount, payload: m.payload, stateInit: m.stateInit }] });
        } catch (e) {
            const o = classifySendError(e);
            setStatus(o); haptic(o.state === 'not_sent' ? 'warning' : 'error');
            return;
        }
        setStatus({ state: 'sent', title: 'Sent. Waiting for the network to confirm…', text: 'Usually 5 to 15 seconds. You can leave this screen.' });
        const id = ++poll.current;
        let from: Address | null = null;
        try { from = Address.parse(me); } catch { /* not connected? */ }
        const dest = Address.parse(m.address);
        // Check for about 96 s, then say "still waiting" but keep checking quietly until the wallet's
        // own deadline (validUntil, 300 s) has passed, so a late confirmation still shows (8-AI review, part 16).
        for (let i = 0; i < 84 && id === poll.current; i++) {
            if (i === 24 && from) {
                setStatus({ state: 'slow', title: 'Still waiting for the network', text: 'It was sent, but confirmation is taking longer than usual. Check My trades in a minute before trying again.' });
                onSettled();
            }
            await new Promise((z) => setTimeout(z, 4000));
            if (!from || id !== poll.current) break;
            const r = await checkDelivery(dest, from, sentAt, m.payload).catch(() => null);
            if (id !== poll.current) break;
            if (r === 'ok') {
                setStatus({ state: 'confirmed', title: m.done ?? 'Done', text: 'Confirmed on the network.' });
                haptic('success'); onSettled(); return;
            }
            if (r === 'failed') {
                setStatus({ state: 'failed', title: 'The contract refused this', text: 'It arrived but was not accepted, so your GRAM bounced back minus a small network fee. Nothing else changed. Check the details and try again.' });
                haptic('error'); onSettled(); return;
            }
        }
        if (id === poll.current && !from) {
            setStatus({ state: 'slow', title: 'Still waiting for the network', text: 'It was sent, but confirmation is taking longer than usual. Check My trades in a minute before trying again.' });
            onSettled();
        }
    };
    const sheet = pending && <ConfirmSheet key={`${pending.address}|${pending.amount}|${pending.payload ?? ''}`} m={pending} onBack={() => setPending(null)} onGo={go} />;
    return { request, sheet, status, clearStatus: () => { poll.current++; setStatus(null); } };
}

export function StatusCard({ status, onClose, onMyTrades }: { status: Status; onClose: () => void; onMyTrades: () => void }) {
    if (!status) return null;
    const cls = { sent: 'st-blue', confirmed: 'st-green', failed: 'st-amber', slow: 'st-amber', not_sent: 'st-grey', unknown: 'st-amber' }[status.state];
    return (
        <div className={'status ' + cls} role="status" aria-live="polite">
            <div className="row"><b>{status.title}</b><button className="x" aria-label="Close" onClick={onClose}>×</button></div>
            <div className="small">{status.text}</div>
            {(status.state === 'unknown' || status.state === 'slow') && <button className="ghost sm" onClick={onMyTrades}>Check My trades</button>}
        </div>
    );
}
