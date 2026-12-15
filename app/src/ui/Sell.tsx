import { useEffect, useState } from 'react';
import { Address, fromNano, toNano } from '@ton/core';
import { GAS, HAS_GIFTS, knownCollectionName } from '../config';
import { OwnedNft, TxMessage, client, confirmedCollection, domainStatus, giftOrigin, nftData, ownedNfts, parsePrice, telemintTopUp, ton, txCancelSale, txCreateDeal, txCreateSale, txNftToChecked } from '../chain';
import { NftPicker } from './Picker';
import { GiftWalletNote, Item, Monogram, Send } from './common';
import { DomainStatus, dayText, domainExpiresAt, isTonDnsCollection } from '../tonDomains';
import { GiftOriginWarning, giftOriginUnread, useGiftOriginCheck } from './Privacy';

type Picked = { address: Address; name: string; collection: Address | null; collectionLabel: string; vetted: boolean };
type Step = 'pick' | 'price' | 'review' | 'sign';

const STEPS: Step[] = ['pick', 'price', 'review', 'sign'];
function Progress({ step }: { step: Step }) {
    const i = STEPS.indexOf(step);
    return <div className="progress" aria-label={`Step ${i + 1} of 4`}>{STEPS.map((s, k) => <span key={s} className={k <= i ? 'on' : ''} />)}</div>;
}

function parseAddr(s: string): Address | null { try { return Address.parse(s.trim()); } catch { return null; } }

const CHECKING = 'Checking the collection…';

/** An item from the wallet list. Its collection is only what the item CLAIMS, so it is shown as
 *  "checking" until the collection itself confirms it (8-AI review, part 13). */
function fromOwned(n: OwnedNft): Picked {
    return { address: n.address, name: n.name, collection: n.collection, collectionLabel: n.group.vetted ? CHECKING : n.group.label, vetted: false };
}

/** Asks the collection whether it really holds the picked item, then shows the verified name or "Unverified collection". */
function useConfirmPick(picked: Picked | null, setPicked: (f: (p: Picked | null) => Picked | null) => void) {
    const key = picked?.address.toString();
    useEffect(() => {
        if (!picked) return;
        const a = picked.address;
        let live = true;
        const apply = (name: string | null) => { if (live) setPicked((p) => p && p.address.equals(a) ? { ...p, vetted: !!name, collectionLabel: name ?? 'Unverified collection', name: name ? p.name.replace(/ \(unverified\)$/, '') : p.name } : p); };
        confirmedCollection(a).then((c) => apply(c.name)).catch(() => apply(null));
        return () => { live = false; };
    }, [key]);
}

/** The 4-step Sell wizard with two signatures, and the private-deal form. */
export function SellFlow({ me, items, send, onPrivate, onBackHome }: { me: string; items: Item[]; send: Send; onPrivate: () => void; onBackHome: () => void }) {
    const [step, setStep] = useState<Step>('pick');
    const [picked, setPicked] = useState<Picked | null>(null);
    useConfirmPick(picked, setPicked);
    const [paste, setPaste] = useState('');
    const [price, setPrice] = useState('');
    const [err, setErr] = useState('');
    const [startedAt, setStartedAt] = useState(0);
    // Listings of this item that already existed when signature 1 was asked for: never the one to lock into.
    const [before, setBefore] = useState<Set<string>>(new Set());
    const [lockErr, setLockErr] = useState('');
    const meA = me ? Address.parse(me) : null;
    // A gift whose public page names people (item 52): the seller ticks that they saw it.
    const { line: origin, loading: originLoading } = useGiftOriginCheck(picked?.address, picked?.collection);
    const [originAck, setOriginAck] = useState(false);
    useEffect(() => { setOriginAck(false); }, [picked?.address.toString()]);

    const pickOwned = (n: OwnedNft) => { setErr(''); setPaste(''); setPicked(fromOwned(n)); };
    const usePaste = async () => {
        setErr('');
        const a = parseAddr(paste); if (!a) return setErr("That isn't a valid TON address.");
        const info = await nftData(a);
        if (!info?.collection) return setErr("That address isn't an NFT item.");
        if (!meA || !info.owner.equals(meA)) return setErr("The connected wallet doesn't own that item.");
        setPicked({ address: a, name: `Item ${a.toString().slice(0, 4)}…${a.toString().slice(-4)}`, collection: info.collection, collectionLabel: knownCollectionName(info.collection) ? CHECKING : 'Unverified collection', vetted: false });
        // A gift whose public page names people stays on this screen until the seller ticks the warning.
        // An unreadable page (undefined) counts as clear only for items that can't be gifts (8-AI debate, part 17).
        const o = await giftOrigin(a);
        if (o === null || (o === undefined && !giftOriginUnread(info.collection))) setStep('price');
    };

    if (step === 'pick') return (
        <div className="stack withcta">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBackHome}>‹</button>Sell · Step 1 of 4</div>
            <Progress step="pick" />
            <h1 className="h1">What do you want to sell?</h1>
            <button className="link left" onClick={onPrivate}>Selling to someone you already agreed with? Sell to a specific person ›</button>
            <NftPicker me={me} value={picked?.address.toString() ?? ''} onPick={pickOwned} paste />
            {picked && <GiftOriginWarning line={origin} ack={originAck} onAck={setOriginAck} />}
            {HAS_GIFTS && <GiftWalletNote selling />}
            <details className="small"><summary className="muted">Paste an item address instead</summary>
                <div className="row"><input placeholder="NFT item address" value={paste} onChange={(e) => setPaste(e.target.value)} /><button className="ghost" onClick={usePaste}>Use</button></div>
            </details>
            {err && <div className="warnc small">{err}</div>}
            {picked && !picked.vetted && picked.collectionLabel !== CHECKING && <div className="warnc small">{picked.name} is from an unverified collection. You can list it, but the Twinseal app does not let buyers buy it yet.</div>}
            <div className="cta"><button className="btn" disabled={!picked || originLoading || (!!origin && !originAck)} onClick={() => setStep('price')}>{!picked ? 'Pick an item' : originLoading ? 'Checking this item…' : origin && !originAck ? 'Read the note about this gift first' : `Continue with ${picked.name}`}</button></div>
        </div>
    );

    if (!picked) return <BackToPick onPick={() => setStep('pick')} />;
    const card = (
        <div className="card itemcard"><Monogram name={picked.name} picSize={96} nft={picked.address} /><div><div className="lname">{picked.name}</div><div className={'small ' + (picked.vetted ? 'ok' : 'warnc')}>{picked.vetted ? `✓ Twinseal-verified · ${picked.collectionLabel}` : picked.collectionLabel === CHECKING ? CHECKING : 'Unverified collection'}</div></div></div>
    );

    if (step === 'price') {
        const p = parsePrice(price);
        const ok = typeof p !== 'string';
        return (
            <div className="stack withcta">
                <div className="bar"><button className="back" aria-label="Back" onClick={() => setStep('pick')}>‹</button>Sell · Step 2 of 4</div>
                <Progress step="price" />
                {card}
                <h1 className="h1">Set your price</h1>
                <label className="bigprice"><input aria-label="Price in GRAM" inputMode="decimal" placeholder="0.0" value={price} onChange={(e) => setPrice(e.target.value)} /><span>GRAM</span></label>
                <div className="small muted">{price && !ok ? <span className="warnc">{p as string}</span> : 'Typed .2? We read it as 0.2. Minimum 0.1 · maximum 500 GRAM during beta.'}</div>
                {ok && <div className="card table">
                    <div className="trow"><span>Buyer pays</span><span>{ton(p as bigint)} GRAM</span></div>
                    <div className="trow"><span>Twinseal fee (beta)</span><span>0%</span></div>
                    <div className="trow total"><b>You receive</b><b>{ton(p as bigint)} GRAM</b></div>
                </div>}
                <div className="cta"><button className="btn" disabled={!ok} onClick={() => setStep('review')}>Review costs</button></div>
            </div>
        );
    }

    const priceN = parsePrice(price) as bigint;
    if (step === 'review') return <Review me={me} picked={picked} price={priceN} card={card} onBack={() => setStep('price')}
        onStart={() => {
            if (!picked.collection) return;
            // Every listing of this item that exists now is older than this flow (8-AI review, part 17).
            setBefore(new Set(items.filter((i) => i.st.kind === 'sale' && i.st.s.cfg.nft.equals(picked.address)).map((i) => i.c.address.toRawString())));
            setLockErr('');
            send({
                ...txCreateSale(picked.address, picked.collection, priceN),
                item: { name: picked.name, collection: picked.vetted ? picked.collectionLabel : 'Unverified collection', address: picked.address.toString(), verified: picked.vetted },
                action: `Yes, create the listing for ${picked.name}`,
                lines: [['Listing setup (unused part comes back when the listing closes)', `${GAS.createSale} GRAM`]],
                dest: { title: 'Goes to: the Twinseal registry', explain: 'It creates your own listing contract. Your item stays in your wallet until signature 2.', tag: 'Goes to' },
                itemRole: { title: `The item you are listing: ${picked.name}`, explain: 'Its ID on the TON network. Nothing moves yet.', tag: 'Your item' },
                done: 'Listing created (signature 1 of 2). Now lock the item to go live.',
            });
            setStartedAt(Math.floor(Date.now() / 1000));
            setStep('sign');
        }} />;

    // step === 'sign'
    // Only the listing made in THIS flow: same seller, item and price, not one that already existed when
    // signature 1 was asked for, with a known creation time after that moment, newest first. An older
    // half-finished listing of the same item must never receive the item here (security review 13 Dec,
    // 8-AI review part 17). 30 minutes of slack cover a phone clock that runs ahead; an older listing
    // is excluded by the list taken at signature 1 anyway, and can be finished under My trades.
    const listing = items.filter((i) => i.st.kind === 'sale' && meA && i.st.s.cfg.seller.equals(meA) && i.st.s.cfg.nft.equals(picked.address) && !i.st.s.closed
        && i.st.s.price === priceN && !before.has(i.c.address.toRawString()) && i.c.createdAt !== undefined && i.c.createdAt >= startedAt - 1800)
        .sort((a, b) => (b.c.createdAt ?? 0) - (a.c.createdAt ?? 0))[0];
    const live = listing && listing.st.kind === 'sale' && listing.st.s.active;
    const waiting = listing && listing.st.kind === 'sale' && !listing.st.s.active;
    return (
        <div className="stack withcta">
            <div className="bar">Sell · Step 4 of 4</div>
            <Progress step="sign" />
            <h1 className="h1">{live ? `${picked.name} is live` : 'Two signatures'}</h1>
            <div className="steprow"><span className={'dot ' + (listing ? 'done' : 'now')}>{listing ? '✓' : '1'}</span>
                <div><b>Signature 1 of 2 · {listing ? 'Listing created' : 'Create the listing'}</b><div className="small muted">{listing ? 'Confirmed on the network.' : 'Waiting for your wallet and the network… this screen updates by itself.'}</div></div></div>
            <div className="steprow"><span className={'dot ' + (live ? 'done' : waiting ? 'now' : '')}>{live ? '✓' : '2'}</span>
                <div><b>Signature 2 of 2 · Lock {picked.name}</b><div className="small muted">{live ? 'Locked. Buyers can see it now.' : 'Moves the item into your listing contract. It goes live as soon as it arrives.'}</div></div></div>
            {lockErr && <div className="warnc small" role="alert">{lockErr}</div>}
            {!live && <div className="note small">Need a break? You can leave now. Your listing waits under My trades with a Finish button, and you can cancel it instead to get the setup GRAM back.</div>}
            <div className="cta stack">
                {waiting && listing && <button className="btn" onClick={async () => {
                    setLockErr('');
                    // Reading the item can fail (network busy): say so instead of a button that does nothing (8-AI review, part 17).
                    let m: TxMessage;
                    try { m = await lockMsg(picked, meA!, listing.c.address, priceN); }
                    catch { setLockErr("Couldn't prepare signature 2: the network data service is busy. Nothing was sent. Try again in a moment."); return; }
                    send(m);
                }}>Continue: signature 2 of 2</button>}
                {!listing && <button className="ghost" onClick={() => setStep('review')}>Didn't sign it? Go back</button>}
                {live ? <button className="btn" onClick={onBackHome}>Done</button> : <button className="ghost" onClick={onBackHome}>Finish later</button>}
            </div>
        </div>
    );
}

function Review({ me, picked, price, card, onBack, onStart }: { me: string; picked: Picked; price: bigint; card: JSX.Element; onBack: () => void; onStart: () => void }) {
    const [topUp, setTopUp] = useState<bigint | null>(null);
    const [bal, setBal] = useState<bigint | null>(null);
    const isDomain = isTonDnsCollection(picked.collection);
    // .ton domains: undefined = still reading, null = could not read.
    const [dom, setDom] = useState<DomainStatus | null | undefined>(undefined);
    // Telegram's 1 GRAM rule could not be read: the exact amount shows on the signature 2 sheet.
    const [topUpUnknown, setTopUpUnknown] = useState(false);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        // A late answer for another item or wallet must not land here (8-AI review, part 17).
        let live = true;
        setTopUp(null); setTopUpUnknown(false); setDom(undefined);
        telemintTopUp(picked.address).then((v) => { if (live) setTopUp(v); }).catch(() => { if (live) { setTopUp(0n); setTopUpUnknown(true); } });
        if (isDomain) domainStatus(picked.address).then((d) => { if (live) setDom(d); }).catch(() => { if (live) setDom(null); });
        client.getBalance(Address.parse(me)).then((b) => { if (live) setBal(b); }).catch(() => { if (live) setBal(null); });
        return () => { live = false; };
    }, [picked.address.toString(), me, attempt]);
    const lock = toNano(GAS.nftIntoSale) + (topUp ?? 0n);
    const total = toNano(GAS.createSale) + lock;
    const back = toNano(GAS.nftIntoSale) - toNano(GAS.saleForward) + (topUp && topUp > 0n ? toNano('0.02') : 0n);
    const short = bal !== null && bal < total + toNano('0.05');
    return (
        <div className="stack withcta">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Sell · Step 3 of 4</div>
            <Progress step="review" />
            {card}
            <h1 className="h1">List {picked.name} for {ton(price)} GRAM</h1>
            <div className="small muted2">Listing takes two signatures in your wallet. Here is what each one costs.</div>
            <div className="card table">
                <b>Signature 1 · Create the listing</b>
                <div className="trow"><span>Listing setup</span><span>{GAS.createSale} GRAM</span></div>
                <div className="small muted">Unused part comes back when the listing closes. Your item stays in your wallet.</div>
            </div>
            <div className="card table">
                <b>Signature 2 · Lock {picked.name}</b>
                <div className="trow"><span>Gas to move the item (unused part refunded)</span><span>{GAS.nftIntoSale}</span></div>
                {topUp === null ? <div className="small muted">Checking Telegram's 1 GRAM rule…</div>
                    : topUpUnknown ? <div className="small warnc">Couldn't check Telegram's 1 GRAM rule right now. If this item needs a top-up, the signature 2 sheet shows the exact amount before anything moves.</div>
                    : topUp > 0n ? <><div className="trow"><span>Telegram top-up (stays inside {picked.name} and goes to the buyer)</span><span>{fromNano(topUp)}</span></div>
                        <div className="small muted">Telegram requires every username and number to hold 1 GRAM. This one holds less.</div></> : null}
            </div>
            <div className="card table good">
                <div className="trow total"><b>You send in total</b><b>≈ {fromNano(total)} GRAM{topUpUnknown ? ' + any top-up' : ''}</b></div>
                <div className="small">≈ {fromNano(back)} comes back right after signature 2. When it sells you receive {ton(price)} GRAM.</div>
            </div>
            {isDomain && (dom === undefined ? <div className="small muted">Checking the domain's yearly renewal…</div>
                : dom === null ? <div className="warnc small stack">Couldn't check this domain's renewal and auction state right now, so it can't be listed yet. Nothing was sent.<button className="ghost" onClick={() => setAttempt((a) => a + 1)}>Try again</button></div>
                : dom.inAuction ? <div className="warnc small">This domain is in a TON DNS auction, so it can't be listed right now.</div>
                : <div className="note small">{`Yearly renewal: due ${dayText(domainExpiresAt(dom.lastFillUp))}. `}Locking it in your listing renews it for a year (TON DNS renews a domain every time it changes owner). A listing can't renew it for you: if it is still unsold about 10 months from now, buying is turned off and My trades asks you to cancel and list it again. Left a full year, anyone could start an auction and take it.</div>)}
            {short && <div className="warnc small">Your wallet holds {fromNano(bal!)} GRAM. You need about {fromNano(total + toNano('0.05'))} GRAM including network fees. Top up first.</div>}
            <div className="small muted2">Stop after signature 1? Your listing waits for you under My trades. Finish it or cancel any time.</div>
            {!picked.collection && <div className="warnc small">This item doesn't belong to any collection, so it can't be listed on Twinseal.</div>}
            <div className="cta"><button className="btn" disabled={!picked.collection || topUp === null || short || (isDomain && (!dom || dom.inAuction))} onClick={onStart}>Start: signature 1 of 2</button></div>
        </div>
    );
}

/** The wizard lost its item (e.g. the wallet changed): go back to step 1 without changing state during render. */
function BackToPick({ onPick }: { onPick: () => void }) {
    useEffect(() => { onPick(); }, []);
    return null;
}

/** Signature 2: lock the item, with labelled addresses (used by the wizard and the resume card). */
export async function lockMsg(p: { address: Address; name: string }, me: Address, sale: Address, price?: bigint): Promise<TxMessage> {
    const m = await txNftToChecked(p.address, me, sale, 'sale');
    const extra = BigInt(m.amount) - toNano(GAS.nftIntoSale);
    const name = m.item?.name && m.item.name !== 'NFT' ? m.item.name : p.name;
    return {
        ...m,
        action: `Yes, lock ${name}`,
        // The listing's price, so the seller sees what the item goes live at before it moves (security review, 13 Dec 2026).
        lines: (price !== undefined ? [['Listing price (buyers pay this)', `${fromNano(price)} GRAM`]] as [string, string][] : [])
            .concat([['Gas to move the item (unused part refunded)', `${GAS.nftIntoSale} GRAM`]], extra > 0n ? [[`Telegram top-up (stays in ${name})`, `${fromNano(extra)} GRAM`]] : []),
        itemRole: { title: `What moves: ${name}`, explain: `The item itself (its ID on the TON network). Your wallet may show it as "${name.replace(/^@/, '')}".`, tag: 'Your item' },
        dest: { title: `Moves to: your ${name} listing`, explain: `The escrow contract you created in step 1. Only you can cancel it and get ${name} back.`, tag: 'Moves to' },
        done: `${name} is live. Buyers can see it now.`,
    };
}

export function cancelListingMsg(sale: Address, name: string) {
    return { ...txCancelSale(sale), plain: true, action: `Yes, cancel the ${name} listing`, done: `Listing cancelled. Anything it held is on its way back to you.` };
}

/** "Sell to a specific person": a private escrow deal. */
export function PrivateDealForm({ me, send, onBack, initialBuyer, initialPrice, initialItem }: {
    me: string; send: Send; onBack: () => void; initialBuyer?: string; initialPrice?: string; initialItem?: Address;
}) {
    const [picked, setPicked] = useState<Picked | null>(null);
    useConfirmPick(picked, setPicked);
    const [buyerS, setBuyer] = useState(initialBuyer ?? '');
    const [price, setPrice] = useState(initialPrice ?? '');
    // From a chat: pick the chat's item if it is in this wallet now. If it is listed for sale,
    // the sale contract holds it, so the seller must cancel the listing first.
    const [itemNote, setItemNote] = useState('');
    useEffect(() => {
        if (!initialItem || !me) return;
        let live = true;
        setItemNote('Looking for the item in your wallet…');
        ownedNfts(Address.parse(me)).then((list) => {
            if (!live) return;
            const n = list.find((x) => x.address.equals(initialItem));
            if (n) { setPicked(fromOwned(n)); setItemNote(''); }
            else setItemNote("The item from your chat isn't in this wallet right now. If it is listed for sale, cancel the listing first (My trades), then come back.");
        }).catch(() => { if (live) setItemNote("Couldn't check your wallet right now. Pick the item below."); });
        return () => { live = false; };
    }, [initialItem?.toString(), me]);
    const [hours, setHours] = useState('24');
    const [err, setErr] = useState('');
    const { line: origin, loading: originLoading } = useGiftOriginCheck(picked?.address, picked?.collection);
    const [originAck, setOriginAck] = useState(false);
    useEffect(() => { setOriginAck(false); }, [picked?.address.toString()]);
    const create = () => {
        setErr('');
        if (originLoading) return setErr('Still checking this item. Try again in a moment.');
        if (origin && !originAck) return setErr("Tick \"I understand\" under the gift's public page first.");
        // The chat's item can't be picked (e.g. it sits in a listing): repeat why, next to the button.
        if (!picked?.collection) return setErr(itemNote && !itemNote.startsWith('Looking') ? itemNote : 'Pick the item first.');
        const buyer = parseAddr(buyerS); if (!buyer) return setErr("The buyer's address isn't a valid TON address.");
        if (buyer.equals(Address.parse(me))) return setErr("That's your own wallet. Enter the buyer's wallet address.");
        const p = parsePrice(price); if (typeof p === 'string') return setErr(p);
        send({
            ...txCreateDeal(buyer, picked.address, picked.collection, p, BigInt(hours)),
            item: { name: picked.name, collection: picked.vetted ? picked.collectionLabel : 'Unverified collection', address: picked.address.toString(), verified: picked.vetted },
            action: `Yes, create private deal for ${picked.name}`,
            lines: [['Your commitment (returned when the deal completes or expires)', '0.1 GRAM'], ['Gas', `${fromNano(toNano(GAS.createDeal) - toNano('0.1'))} GRAM`]],
            dest: { title: 'Goes to: the Twinseal registry', explain: 'It creates the escrow contract for this deal. Nothing else moves yet.', tag: 'Goes to' },
            extra: { title: 'Your buyer', explain: 'Only this wallet can pay into the deal. Compare it with the address your buyer sent you.', tag: 'Buyer', addr: buyer.toString({ bounceable: false }) },
            itemRole: { title: `The item: ${picked.name}`, explain: 'You lock it in the deal in the next step.', tag: 'Your item' },
            ack: "I checked the buyer's full address",
            done: 'Private deal created. Open it under My trades › Deals to lock the item and share the link with your buyer.',
        });
    };
    return (
        <div className="stack withcta">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Sell to a specific person</div>
            {(initialBuyer || initialPrice) && <div className="small muted2">Buyer and price filled in from your chat. Check both, then review. Nothing is sent until you confirm in your wallet.</div>}
            {itemNote && <div className={itemNote.startsWith('Looking') ? 'small muted' : 'warnc small'}>{itemNote}</div>}
            <div className="small muted2">For a price you agreed in chat. Both sides deposit; the swap happens automatically. If the deadline passes, everyone gets their deposit back.</div>
            {picked ? <div className="card itemcard"><Monogram name={picked.name} picSize={96} nft={picked.address} /><div className="grow"><div className="lname">{picked.name}</div><div className="small muted">{picked.collectionLabel}</div></div><button className="link" onClick={() => setPicked(null)}>Change</button></div>
                : <NftPicker me={me} value="" onPick={(n) => setPicked(fromOwned(n))} />}
            <GiftOriginWarning line={origin} ack={originAck} onAck={setOriginAck} />
            <label className="field"><span className="lbl">Buyer's wallet address</span><input value={buyerS} onChange={(e) => setBuyer(e.target.value)} placeholder="UQ… or EQ…" /></label>
            <div className="row">
                <label className="field grow"><span className="lbl">Price (GRAM)</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
                <label className="field grow"><span className="lbl">Deadline</span><select value={hours} onChange={(e) => setHours(e.target.value)}><option value="24">24 hours</option><option value="48">48 hours</option><option value="72">72 hours</option></select></label>
            </div>
            {err && <div className="warnc small">{err}</div>}
            <div className="small muted">Next you get a link to send your buyer. It opens this deal straight in Twinseal.</div>
            <div className="cta"><button className="btn" disabled={!me} onClick={create}>{picked ? `Review private deal for ${picked.name}` : 'Review private deal'}</button></div>
        </div>
    );
}
