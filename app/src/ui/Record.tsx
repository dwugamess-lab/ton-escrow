import { useEffect, useMemo, useState } from 'react';
import { Address } from '@ton/core';
import { EXPLORER, NETWORK, REGISTRY } from '../config';
import { nftData, ton } from '../chain';
import { Item, Monogram, ago, nameOf } from './common';

/** One trade the chain shows as settled: closed, item sent to the buyer, price paid out. */
export type Settled = { item: Item; nft: Address; price: bigint; seller: Address | null; buyer: Address; at: number };

/** Twinseal's public record, computed in the app from the registry's own contracts. Nothing is stored by Twinseal.
 *  Agreed by the five reviewers: no wallet or value rankings; cancels and refunds shown openly; no "0 lost" claim. */
export function useRecord(items: Item[]) {
    return useMemo(() => {
        const settled: Settled[] = [];
        let cancelled = 0, refunded = 0;
        for (const i of items) {
            const at = i.c.createdAt ?? 0;
            if (i.st.kind === 'sale') {
                const s = i.st.s; if (!s.closed) continue;
                if (s.nftTo && !s.nftTo.equals(s.cfg.seller)) settled.push({ item: i, nft: s.cfg.nft, price: s.price, seller: s.cfg.seller, buyer: s.nftTo, at });
                else cancelled++;
            } else if (i.st.kind === 'offer') {
                const s = i.st.s; if (!s.closed) continue;
                // The offer contract does not record who sold, so seller-based counts leave accepted offers out.
                if (s.nftTo && s.nftTo.equals(s.cfg.buyer)) settled.push({ item: i, nft: s.cfg.nft, price: s.cfg.price, seller: null, buyer: s.cfg.buyer, at });
                else refunded++;
            } else {
                const s = i.st.s; if (!s.closed) continue;
                if (s.nftTo && s.nftTo.equals(s.cfg.buyer)) settled.push({ item: i, nft: s.cfg.nft, price: s.cfg.price, seller: s.cfg.seller, buyer: s.cfg.buyer, at });
                else refunded++;
            }
        }
        settled.sort((a, b) => b.at - a.at);
        const volume = settled.reduce((t, x) => t + x.price, 0n);
        return { settled, cancelled, refunded, volume };
    }, [items]);
}
export type TradeRecord = ReturnType<typeof useRecord>;

/** Recent sales are re-checked on-chain: the item must really have left the escrow contract.
 *  A check that fails is 'unknown', never "delivered" (8-AI review, part 18). */
type Delivery = boolean | 'unknown';
function useDelivered(list: Settled[]) {
    const [ok, setOk] = useState<{ [k: string]: Delivery }>({});
    const key = list.map((x) => x.item.c.address.toString()).join(',');
    useEffect(() => {
        let live = true;
        (async () => {
            for (const x of list) {
                const k = x.item.c.address.toString();
                const d = await nftData(x.nft).catch(() => null);
                if (!live) return;
                setOk((m) => ({ ...m, [k]: d ? !d.owner.equals(x.item.c.address) : 'unknown' }));
            }
        })();
        return () => { live = false; };
    }, [key]);
    return ok;
}

export function RecordStrip({ rec, onOpen }: { rec: TradeRecord; onOpen: () => void }) {
    const n = rec.settled.length;
    return (
        <button className="recstrip" onClick={onOpen}>
            {n >= 5 ? <span>{n} completed trades · {ton(rec.volume)} GRAM settled</span> : <span>Twinseal's on-chain record</span>}
            <span aria-hidden="true">›</span>
        </button>
    );
}

export function RecordPage({ rec, names, updated, onBack }: { rec: TradeRecord; names: Map<string, string>; updated: number; onBack: () => void }) {
    const recent = rec.settled.slice(0, 20);
    const delivered = useDelivered(recent);
    const shown = recent.filter((x) => delivered[x.item.c.address.toString()] !== false);
    return (
        <div className="stack">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Twinseal's on-chain record</div>
            <div className="card table">
                <div className="trow"><span className="muted">Completed trades</span><span>{rec.settled.length}</span></div>
                <div className="trow"><span className="muted">GRAM paid to sellers</span><span>{ton(rec.volume)} GRAM</span></div>
                <div className="trow"><span className="muted">Cancelled listings: NFT returned to seller</span><span>{rec.cancelled}</span></div>
                <div className="trow"><span className="muted">Refunded offers/deals: GRAM returned</span><span>{rec.refunded}</span></div>
            </div>
            <div className="lbl">Recent sales</div>
            {!shown.length && <p className="muted small">No completed sales yet.</p>}
            {shown.map((x) => {
                const n = nameOf(names, x.nft);
                const st = delivered[x.item.c.address.toString()];
                return (
                    <div key={x.item.c.address.toString()} className="card trade grey">
                        <div className="row"><span className="row"><Monogram name={n} size={32} picSize={56} nft={x.nft} /><b>{n}</b></span><b>{ton(x.price)} GRAM</b></div>
                        {st !== true && <div className="small muted">{st === 'unknown' ? "Couldn't re-check the delivery just now" : 'Re-checking the delivery…'}</div>}
                        <div className="small muted2">{x.at ? `started ${ago(x.at)} · ` : ''}<a href={`${EXPLORER}/${x.item.c.address.toString()}`} target="_blank" rel="noreferrer">View the trade contract</a></div>
                    </div>
                );
            })}
            <div className="small muted">
                Counted from the trade contracts of Twinseal's registry on TON {NETWORK}:
                {REGISTRY && <><code className="addr">{REGISTRY.toString()}</code><a href={`${EXPLORER}/${REGISTRY.toString()}`} target="_blank" rel="noreferrer">Check it on Tonviewer</a></>}
            </div>
            <div className="small muted">On-chain escrow results only. Twinseal does not vouch for buyers or sellers.{updated ? ` Updated ${ago(Math.floor(updated / 1000))}.` : ''}</div>
        </div>
    );
}

/** Seller line on a listing: only when the seller has completed sales. Muted, never a badge. */
export function SellerRecord({ rec, seller }: { rec: TradeRecord; seller: Address }) {
    const mine = rec.settled.filter((x) => x.seller && x.seller.equals(seller));
    if (!mine.length) return null;
    const buyers = new Set(mine.map((x) => x.buyer.toRawString())).size;
    const first = Math.min(...mine.map((x) => x.at).filter((t) => t > 0));
    return (
        <div className="small muted">
            Seller's record on Twinseal: {mine.length} completed sale{mine.length > 1 ? 's' : ''}
            {mine.length >= 2 ? ` · ${buyers} different buyer wallet${buyers > 1 ? 's' : ''}` : ''}
            {Number.isFinite(first) ? ` · selling here since ${ago(first)}` : ''}
        </div>
    );
}
