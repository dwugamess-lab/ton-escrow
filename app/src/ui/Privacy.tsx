// Deal chat privacy notes (items 52 and 53). The other person in a chat sees only your wallet
// address, but a wallet address is public. These notes tell people what in their wallet can
// point to them. Best effort: if the indexer can't be reached, nothing is shown.
import { useEffect, useState } from 'react';
import { Address } from '@ton/core';
import { cachedGiftOrigin, giftOrigin, ownedNfts } from '../chain';
import { knownCollectionKind } from '../config';
import { EXPOSURE_INTRO, EXPOSURE_TIP, EXPOSURE_TITLE, Exposure, exposureKey, exposureLines, walletExposure } from '../privacy';

/** The public "Gifted by … to …" line of an item, if it is a vetted gift that shows one. */
export const GIFT_RETRY_MS = 20_000;
export function useGiftOrigin(nft: Address | null | undefined): string | null {
    const key = nft ? nft.toRawString() : '';
    const [state, setState] = useState<{ key: string; line: string | null }>(() => ({ key, line: nft ? cachedGiftOrigin(nft) ?? null : null }));
    useEffect(() => {
        if (!nft) { setState({ key, line: null }); return; }
        const now = cachedGiftOrigin(nft);
        if (now !== undefined) { setState({ key, line: now }); return; }
        let live = true;
        setState({ key, line: null });
        // A failed lookup is tried again (every 20 s, up to 3 times), so a network hiccup doesn't
        // hide a gift's public line for the whole chat (8-AI debate, part 19).
        let tries = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const look = () => {
            giftOrigin(nft).then((l) => {
                if (!live) return;
                if (l === undefined && ++tries <= 3) { timer = setTimeout(look, GIFT_RETRY_MS); return; }
                setState({ key, line: l ?? null });
            }).catch(() => { if (live && ++tries <= 3) timer = setTimeout(look, GIFT_RETRY_MS); });
        };
        look();
        return () => { live = false; if (timer) clearTimeout(timer); };
    }, [key]);
    // Another item's line must never show for this one, not even for one render (8-AI review, part 19).
    return state.key === key ? state.line : null;
}

/** The same lookup for the Sell screens, which also need to know whether it is still running:
 *  a gift's warning must not be skippable while it loads (8-AI review, part 17). If the lookup fails
 *  for a Telegram gift, the seller must still tick a warning (fails closed, 8-AI debate part 17);
 *  other items can't carry such a line, so for them a failed lookup just ends the wait. */
export const GIFT_ORIGIN_UNREAD = "Couldn't read this gift's public page right now. It may name the people who gave or received it.";
export function giftOriginUnread(collection: Address | null | undefined): boolean {
    try { return !!collection && knownCollectionKind(collection) === 'gift'; } catch { return false; }
}
export function useGiftOriginCheck(nft: Address | null | undefined, collection?: Address | null): { line: string | null; loading: boolean } {
    const key = nft ? nft.toRawString() : '';
    // The collection can arrive after the item: the check runs again then, so a failed lookup of a
    // Telegram gift still asks for the tick (8-AI review, part 19).
    let ckey = '';
    try { ckey = collection ? collection.toRawString() : ''; } catch { /* treat as unknown */ }
    const sk = key + '|' + ckey;
    const first = nft ? cachedGiftOrigin(nft) : null;
    const [state, setState] = useState<{ key: string; line: string | null; loading: boolean }>({ key: sk, line: first ?? null, loading: !!nft && first === undefined });
    useEffect(() => {
        if (!nft) { setState({ key: sk, line: null, loading: false }); return; }
        const now = cachedGiftOrigin(nft);
        if (now !== undefined) { setState({ key: sk, line: now, loading: false }); return; }
        let live = true;
        setState({ key: sk, line: null, loading: true });
        const unread = giftOriginUnread(collection) ? GIFT_ORIGIN_UNREAD : null;
        giftOrigin(nft).then((l) => { if (live) setState({ key: sk, line: l === undefined ? unread : l, loading: false }); })
            .catch(() => { if (live) setState({ key: sk, line: unread, loading: false }); });
        return () => { live = false; };
    }, [key, ckey]);
    // Until the effect for a new item has run, the old item's answer must not count.
    return state.key === sk ? { line: state.line, loading: state.loading } : { line: null, loading: !!nft };
}

/** Before listing or a private deal: the seller ticks that they saw the gift's public line. */
export function GiftOriginWarning({ line, ack, onAck }: { line: string | null; ack: boolean; onAck: (v: boolean) => void }) {
    if (!line) return null;
    if (line === GIFT_ORIGIN_UNREAD) return (
        <div className="card stack small privnote" role="alert">
            <b className="warnc">Couldn't check this gift's public page</b>
            <span>Telegram's page for a gift can name the people who gave or received it, and anyone can see it, including the buyer. We couldn't read it right now, so check the gift in Telegram first, or come back in a moment.</span>
            <label className="ackrow"><input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} />I understand</label>
        </div>
    );
    return (
        <div className="card stack small privnote" role="alert">
            <b className="warnc">This gift's public page names people</b>
            <span>Anyone can see it on the blockchain and on Telegram's page for this gift, including the buyer and anyone you chat with. It says: “{line}”</span>
            <span>Selling it can show who you are. Nothing can remove this line.</span>
            <label className="ackrow"><input type="checkbox" checked={ack} onChange={(e) => onAck(e.target.checked)} />I understand</label>
        </div>
    );
}

/** In a chat about a gift: one quiet line, for both sides. */
export function GiftOriginLine({ line }: { line: string | null }) {
    if (!line) return null;
    return <div className="chainstatus small muted">This gift's public page says: “{line}” Anyone can see it.</div>;
}

// One look per wallet every few minutes: the indexer is shared with the rest of the app, and a
// wallet can receive a new item while the app is open (8-AI debate, part 19).
export const EXPOSURE_RECHECK_MS = 10 * 60_000;
const checkedAt = new Map<string, { e: Exposure | null; at: number }>();
const checked = {
    /** One read: the fresh answer, or undefined when there is none (expiry checked once). */
    peek: (w: string): { e: Exposure | null } | undefined => { const c = checkedAt.get(w); return c && Date.now() - c.at < EXPOSURE_RECHECK_MS ? { e: c.e } : undefined; },
    get: (w: string) => checked.peek(w)?.e,
    set: (w: string, e: Exposure | null) => { checkedAt.set(w, { e, at: Date.now() }); },
};

/** Chats screen: what in the chat wallet can point to its owner (item 53). */
export function WalletPrivacyNote({ wallet }: { wallet: string }) {
    // Kept with the wallet it belongs to: after a wallet switch the old wallet's note must not show
    // for the new one, not even for one render (8-AI review, part 19).
    const [state, setState] = useState<{ wallet: string; found: Exposure | null | undefined }>(() => ({ wallet, found: checked.get(wallet) }));
    const [hidden, setHidden] = useState(false);
    useEffect(() => {
        setHidden(false);
        const hit = checked.peek(wallet);
        if (hit) { setState({ wallet, found: hit.e }); return; }
        setState({ wallet, found: undefined });
        let live = true;
        let addr: Address;
        try { addr = Address.parse(wallet); } catch { return; }
        ownedNfts(addr).then((items) => {
            const e = walletExposure(items);
            checked.set(wallet, e);
            if (live) setState({ wallet, found: e });
        }).catch(() => { /* best effort: say nothing rather than guess; a later visit tries again */ });
        return () => { live = false; };
    }, [wallet]);
    const found = state.wallet === wallet ? state.found : undefined;
    if (!found || hidden) return null;
    const key = exposureKey(wallet, found);
    try { if (localStorage.getItem(key) === '1') return null; } catch { /* storage unavailable: show it */ }
    const dismiss = () => { try { localStorage.setItem(key, '1'); } catch { /* storage unavailable */ } setHidden(true); };
    return (
        <div className="card stack small privnote" role="note">
            <b className="warnc">{EXPOSURE_TITLE}</b>
            <span>{EXPOSURE_INTRO}</span>
            <ul>{exposureLines(found).map((l) => <li key={l}>{l}</li>)}</ul>
            <span>{EXPOSURE_TIP}</span>
            <button className="ghost" onClick={dismiss}>Got it</button>
        </div>
    );
}
