// Deal chat privacy notes (items 52 and 53). The other person in a chat sees only your wallet
// address, but a wallet address is public. These notes tell people what in their wallet can
// point to them. Best effort: if the indexer can't be reached, nothing is shown.
import { useEffect, useState } from 'react';
import { Address } from '@ton/core';
import { cachedGiftOrigin, giftOrigin, ownedNfts } from '../chain';
import { EXPOSURE_INTRO, EXPOSURE_TIP, EXPOSURE_TITLE, Exposure, exposureKey, exposureLines, walletExposure } from '../privacy';

/** The public "Gifted by … to …" line of an item, if it is a vetted gift that shows one. */
export function useGiftOrigin(nft: Address | null | undefined): string | null {
    const key = nft ? nft.toRawString() : '';
    const [line, setLine] = useState<string | null>(() => (nft ? cachedGiftOrigin(nft) ?? null : null));
    useEffect(() => {
        if (!nft) { setLine(null); return; }
        const now = cachedGiftOrigin(nft);
        if (now !== undefined) { setLine(now); return; }
        let live = true;
        giftOrigin(nft).then((l) => { if (live) setLine(l ?? null); });
        return () => { live = false; };
    }, [key]);
    return line;
}

/** The same lookup for the Sell screens, which also need to know whether it is still running:
 *  a gift's warning must not be skippable while it loads (8-AI review, part 17). A failed lookup
 *  ends the wait (best effort), so selling never hangs on the indexer. */
export function useGiftOriginCheck(nft: Address | null | undefined): { line: string | null; loading: boolean } {
    const key = nft ? nft.toRawString() : '';
    const first = nft ? cachedGiftOrigin(nft) : null;
    const [state, setState] = useState<{ key: string; line: string | null; loading: boolean }>({ key, line: first ?? null, loading: !!nft && first === undefined });
    useEffect(() => {
        if (!nft) { setState({ key, line: null, loading: false }); return; }
        const now = cachedGiftOrigin(nft);
        if (now !== undefined) { setState({ key, line: now, loading: false }); return; }
        let live = true;
        setState({ key, line: null, loading: true });
        giftOrigin(nft).then((l) => { if (live) setState({ key, line: l ?? null, loading: false }); })
            .catch(() => { if (live) setState({ key, line: null, loading: false }); });
        return () => { live = false; };
    }, [key]);
    // Until the effect for a new item has run, the old item's answer must not count.
    return state.key === key ? { line: state.line, loading: state.loading } : { line: null, loading: !!nft };
}

/** Before listing or a private deal: the seller ticks that they saw the gift's public line. */
export function GiftOriginWarning({ line, ack, onAck }: { line: string | null; ack: boolean; onAck: (v: boolean) => void }) {
    if (!line) return null;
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

// One look per wallet per app session: the indexer is shared with the rest of the app.
const checked = new Map<string, Exposure | null>();

/** Chats screen: what in the chat wallet can point to its owner (item 53). */
export function WalletPrivacyNote({ wallet }: { wallet: string }) {
    const [found, setFound] = useState<Exposure | null | undefined>(() => checked.get(wallet));
    const [hidden, setHidden] = useState(false);
    useEffect(() => {
        if (checked.has(wallet)) { setFound(checked.get(wallet)); return; }
        let live = true;
        let addr: Address;
        try { addr = Address.parse(wallet); } catch { return; }
        ownedNfts(addr).then((items) => {
            const e = walletExposure(items);
            checked.set(wallet, e);
            if (live) setFound(e);
        }).catch(() => { /* best effort: say nothing rather than guess */ });
        return () => { live = false; };
    }, [wallet]);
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
