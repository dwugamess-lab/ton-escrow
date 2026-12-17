import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Address, fromNano } from '@ton/core';
import { TonConnectButton, useTonAddress, useTonConnectUI } from '@tonconnect/ui-react';
import { DEPLOY_OWNER, DEPLOY_FEE_WALLET, BETA_CAP_TEXT, RETIRED_REGISTRIES, REGISTRY, NETWORK, APP_NAME, BOT_USERNAME, CHAIN_ID, CHAT_API, E2EE_ON, TEST_COPY, TEST_COPY_TEXT } from './config';
import {
    scanRegistry, readState, type Child, type ScanGap, knownLabels, seedLabels, readVerified, expectedAddress, TxMessage,
    txPauseRegistry, txSetMaxPrice, registryConfig, parseGram, setLiveCap, txSetFees, txSetPausedCurrent, txSetCollection, POST_BETA_FEES, TG_USERNAMES, TG_NUMBERS, collectionTerms, deployRegistryMessage, isDeployed,
    ton, pct,
    resolveTelegramName, telegramNameKind, confirmedCollection,
} from './chain';
import { Item, StatusCard, nameOf, useNames, useSend } from './ui/common';
import { RecordPage, useRecord } from './ui/Record';
import { ItemPage, Market, MarketSkeleton, OfferForm, useChecks } from './ui/Market';
import { PrivateDealForm, SellFlow, cancelListingMsg, lockMsg } from './ui/Sell';
import { MyTrades, useMyTrades } from './ui/MyTrades';
import { classifySendError, loadErrorText } from './errors';
import { useTgBack } from './tg';
import { Footer, TermsPage } from './ui/Terms';
import { knownCollectionName } from './config';
import { ChatList, ChatScreen, StartEscrow, chatConfigured, useChatList, useChatOn } from './ui/Chat';
import { chatIdFromStart, escrowPrefill, itemFromStart } from './chatCore';
import { cacheKey, decodeSnapshot, encodeSnapshot } from './marketCache';

type Tab = 'market' | 'sell' | 'trades';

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

/** Chat link: t.me/<bot>?startapp=chat_<id>. */
function startParamChat(): string | null {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const sp: string | undefined = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param
        || url.searchParams.get('tgWebAppStartParam') || hash.get('tgWebAppStartParam') || undefined;
    return chatIdFromStart(sp);
}

function startParam(): string | undefined {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    return (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param
        || url.searchParams.get('tgWebAppStartParam') || hash.get('tgWebAppStartParam') || undefined;
}

/** Listing link from a new-listing alert: t.me/<bot>?startapp=item_<listing address>. */
function startParamItem(): string | null {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const sp: string | undefined = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param
        || url.searchParams.get('tgWebAppStartParam') || hash.get('tgWebAppStartParam') || undefined;
    return itemFromStart(sp);
}
let itemLinkUsed = false; // the alert link opens its listing once, not again on every refresh

/** Open straight on Terms & Privacy: ?page=terms, or t.me/<bot>?startapp=terms. */
function startOnTerms(): boolean {
    const url = new URL(window.location.href);
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
    const sp: string | undefined = (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param
        || url.searchParams.get('tgWebAppStartParam') || hash.get('tgWebAppStartParam') || undefined;
    return url.searchParams.get('page') === 'terms' || sp === 'terms';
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
        if (TEST_COPY) { setStatus(TEST_COPY_TEXT); return; }
        try {
            await tc.sendTransaction({ network: CHAIN_ID, validUntil: Math.floor(Date.now() / 1000) + 300, messages: [{ address: m.address, amount: m.amount, payload: m.payload, stateInit: m.stateInit }] });
            setStatus('Sent. It usually confirms in 5 to 15 seconds; refresh to see the change.');
        } catch (e) {
            // Never "Not sent" for an error that may come after signing (8-AI review, part 12).
            const o = classifySendError(e);
            setStatus(o.title + '. ' + o.text);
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
    const [names, setNames] = useState<{ user: bigint; num: bigint } | null>(null);
    const load = async () => {
        try { setCfg(await registryConfig()); } catch { setStatus('Could not read the registry (is it deployed?).'); return; }
        try {
            const [u, n] = await Promise.all([collectionTerms(Address.parse(TG_USERNAMES)), collectionTerms(Address.parse(TG_NUMBERS))]);
            setNames(u && n ? { user: u.feeBps, num: n.feeBps } : null);
        } catch { setNames(null); }
    };
    useEffect(() => { if (REGISTRY) load(); }, []);
    const owner = cfg?.owner ?? null;
    const isOwner = !!me && !!owner && Address.parse(me).equals(owner);
    const multisigOwner = NETWORK === 'mainnet'; // mainnet owner is the 2-of-3 multisig
    const act = (m: TxMessage) => { if (multisigOwner) setOrder(m); else sender.request(m); };
    const canAct = multisigOwner || isOwner;
    const send = async (msgs: TxMessage[], done: string) => {
        if (TEST_COPY) { setStatus(TEST_COPY_TEXT); return; }
        try {
            await tc.sendTransaction({ network: CHAIN_ID, validUntil: Math.floor(Date.now() / 1000) + 300,
                messages: msgs.map((m) => ({ address: m.address, amount: m.amount, payload: m.payload })) });
            setStatus(done);
        } catch (e) { const o = classifySendError(e); setStatus(o.title + '. ' + o.text); }
    };
    const parsedCap = parseGram(newCap);
    const capNano: bigint | null = typeof parsedCap === 'string' ? null : parsedCap;
    const cap = cfg?.maxPrice ?? null;
    return (
        <div className="app">
            <header className="row"><b>{APP_NAME} owner page</b>{!multisigOwner && <TonConnectButton />}</header>
            <div className="warnc small">Team-only page. Buyers and sellers never need it. If someone sent you this link, close it and open {APP_NAME} from @{BOT_USERNAME || 'TwinsealBot'} instead.</div>
            <p className="muted">Registry: <code className="addr">{REGISTRY?.toString({ testOnly: NETWORK === 'testnet' })}</code></p>
            <p className="muted">Owner: <code className="addr">{owner ? owner.toString({ testOnly: NETWORK === 'testnet' }) : '…'}</code>{multisigOwner ? ' (2-of-3 multisig)' : ''}</p>
            {cfg && <p className="muted">Fee wallet: <code className="addr">{cfg.feeWallet.toString({ testOnly: NETWORK === 'testnet', bounceable: false })}</code></p>}
            {cfg && <p>Now: listings/offers fee <b>{pct(cfg.defaultFeeBps)}</b>, deals fee <b>{pct(cfg.otcFeeBps)}</b> (min {ton(cfg.otcMinFee)} GRAM), cap <b>{cap === 0n ? 'none' : `${ton(cap!)} GRAM`}</b>, {cfg.paused ? <b>PAUSED</b> : 'open'}.{names && <> Usernames <b>{pct(names.user)}</b>, numbers <b>{pct(names.num)}</b>.</>} <button className="link" onClick={load}>Reload</button></p>}
            {!multisigOwner && me && owner && !isOwner && <div className="warn">The connected wallet is not the owner. The contracts will reject anything it sends.</div>}
            {/* The chain is the truth, but if it ever differs from the owner and fee wallet this build
                was made for, say so before anyone prepares an order (8-AI review, part 14). */}
            {cfg && DEPLOY_OWNER && !cfg.owner.equals(DEPLOY_OWNER) && <div className="warn">The registry's owner on the chain is not the owner this app was built for ({DEPLOY_OWNER.toString()}). Do not sign anything until you know why.</div>}
            {cfg && DEPLOY_FEE_WALLET && !cfg.feeWallet.equals(DEPLOY_FEE_WALLET) && <div className="warn">The registry's fee wallet on the chain is not the one this app was built for ({DEPLOY_FEE_WALLET.toString({ bounceable: false })}). Do not sign anything until you know why.</div>}

            <h3>1. Per-trade price cap</h3>
            <div className="row"><input placeholder="New cap, e.g. 1000 (0 = no cap)" value={newCap} onChange={(e) => setNewCap(e.target.value)} inputMode="decimal" /> GRAM</div>
            <button disabled={!canAct || capNano === null} onClick={() => act(txSetMaxPrice(capNano!, cap))}>
                {capNano === null ? 'Enter a number' : `Prepare: cap ${capNano === 0n ? 'none' : fromNano(capNano) + ' GRAM'}`}</button>

            <h3>2. Fees (new trades only)</h3>
            <button disabled={!canAct} onClick={() => act(txSetFees(0n, 0n, 0n))}>Prepare: 0% fees (beta)</button>
            <p className="muted small">After the beta (decided 9 Dec 2026): 0.5% on usernames and +888 numbers, 1.5% on private deals
                (at least 0.5 GRAM) and on other collections. Switch on only after the professional audit. It takes all three orders below,
                each approved by two signers.</p>
            <button disabled={!canAct || !cfg} className="ghost" onClick={() => cfg && act(txSetCollection(Address.parse(TG_USERNAMES), 'Telegram username', POST_BETA_FEES.namesBps, cfg.feeWallet))}>Prepare 1 of 3: usernames {pct(POST_BETA_FEES.namesBps)}</button>{' '}
            <button disabled={!canAct || !cfg} className="ghost" onClick={() => cfg && act(txSetCollection(Address.parse(TG_NUMBERS), '+888 number', POST_BETA_FEES.namesBps, cfg.feeWallet))}>Prepare 2 of 3: numbers {pct(POST_BETA_FEES.namesBps)}</button>{' '}
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetFees(POST_BETA_FEES.defaultBps, POST_BETA_FEES.otcBps, POST_BETA_FEES.otcMinFee))}>Prepare 3 of 3: deals and others {pct(POST_BETA_FEES.otcBps)} (min {fromNano(POST_BETA_FEES.otcMinFee)} GRAM)</button>

            <h3>3. Emergency pause</h3>
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetPausedCurrent(true))}>Prepare: pause new trades</button>{' '}
            <button disabled={!canAct} className="ghost" onClick={() => act(txSetPausedCurrent(false))}>Prepare: resume</button>

            {list.length > 0 && <>
                <h3>4. Pause retired registries</h3>
                {list.map((a) => <p key={a.toString()}><code className="addr">{a.toString({ testOnly: NETWORK === 'testnet' })}</code></p>)}
                {multisigOwner
                    ? list.map((a) => <button key={'p' + a.toString()} className="ghost" onClick={() => setOrder({ ...txPauseRegistry(a), summary: `PAUSE the retired registry ${a.toString()}: it takes no new trades.` })}>Prepare: pause {a.toString().slice(0, 8)}…</button>)
                    : <button disabled={!isOwner} onClick={() => send(list.map((a) => txPauseRegistry(a)), 'Sent. Give it about 30 seconds to confirm.')}>Pause all in wallet</button>}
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
            <div className="warnc small">Team-only page. Buyers and sellers never need it. If someone sent you this link, close it and open {APP_NAME} from @{BOT_USERNAME || 'TwinsealBot'} instead.</div>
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

type Overlay = null | { kind: 'item'; item: Item }
    // From a chat's "Start escrow": the normal forms, filled in; Back returns to the chat.
    | { kind: 'private'; buyer?: string; price?: string; nft?: Address; back?: Overlay }
    | { kind: 'offer'; initial?: string; price?: string; back?: Overlay } | { kind: 'trust' } | { kind: 'record' } | { kind: 'terms' }
    | { kind: 'chats' } | { kind: 'chat'; id: string } | { kind: 'chatItem'; nft: Address; from: Item };

function TrustSheet({ onClose, onTerms }: { onClose: () => void; onTerms: () => void }) {
    return (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Beta and safety" onClick={onClose}>
            <div className="sheet" onClick={(e) => e.stopPropagation()}>
                <div className="grab" />
                <h2 className="h2">Twinseal is in beta</h2>
                <div className="warnbox"><b>Not yet professionally audited. Use small amounts.</b></div>
                <div className="card table">
                    <div className="trow"><span>Most per trade</span><b>{BETA_CAP_TEXT}</b></div>
                    <div className="trow"><span>Twinseal fee</span><b>0%</b></div>
                    <div className="trow stackrow"><span>Who holds your item</span><span>Its own escrow contract, never Twinseal</span></div>
                </div>
                <b>What we have done</b>
                <div className="small muted2">Escrow contracts: automated security scanners; hundreds of random test trades, including mistakes and attacks, checked by computer (fuzz testing); and AI-assisted code reviews.</div>
                <div className="small muted2">Whole app (Dec 2026): eight AIs (Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity, Mistral, Meta AI) read every line of the contracts, this app, the chat server, the website, the helper bot and the GitHub jobs, then checked how the parts work together, and argued until all eight agreed. Fixes come with tests.</div>
                {CHAT_API && <div className="small muted2">Deal chat: a line-by-line review of the chat server, argued over by five AIs until all of them agreed (30 problems found and fixed, each with a test), then nine free security scanners, which found no new problems in the chat code. Chat can never move GRAM or items.</div>}
                {CHAT_API && E2EE_ON && <div className="small muted2">Locked chat (end-to-end encrypted): tested on Android phones, an iPhone, Telegram Web and Telegram Desktop with two wallet apps, then read line by line by eight AIs until all agreed. Not independently audited yet. Your devices keep the keys to your whole chat history on purpose, so a chat can serve as evidence in a dispute: anyone who gets into one of your devices can read past locked messages too.</div>}
                <div className="small muted2">These reduce risk, but they are not a professional audit. A professional audit is planned before the beta limits go up.</div>
                <a href="https://github.com/dwugamess-lab/ton-escrow/blob/main/docs/SECURITY_REVIEW.md" target="_blank" rel="noreferrer">Read the security summary</a>
                <a href="https://github.com/dwugamess-lab/ton-escrow/blob/main/docs/SECURITY_REVIEW.md#security-updates" target="_blank" rel="noreferrer">See what we improved, day by day</a>
                <b>Twinseal-verified means</b>
                <div className="small muted2">The item cannot be changed by its creator and comes from a known issuer (Telegram). We checked the collection. Others show as unverified.</div>
                <div className="small muted2">Only use @{BOT_USERNAME || 'TwinsealBot'}. We never DM you first and never ask for your recovery words.</div>
                <button className="link left" onClick={onTerms}>Read the Terms &amp; Privacy</button>
                <button className="btn" onClick={onClose}>Got it</button>
            </div>
        </div>
    );
}

function AnyOffer({ send, onBack, initial, price }: { send: (m: TxMessage) => void; onBack: () => void; initial?: string; price?: string }) {
    const [a, setA] = useState(initial ?? '');
    const [busy, setBusy] = useState(false);
    const [found, setFound] = useState<{ nft: Address; collection: Address; verified: boolean } | null>(null);
    const [err, setErr] = useState('');
    const names = useNames(found ? [found.nft] : []);
    // Only the newest lookup may fill the form: a slow answer for an earlier search must not
    // put a different item under the price typed for this one (AI review, part 15).
    const lookupId = useRef(0);
    const look = async (text = a) => {
        const id = ++lookupId.current;
        const mine = () => id === lookupId.current;
        setErr(''); setFound(null); setBusy(true);
        try {
            const nft = parseAddr(text);
            if (!nft) {
                if (!telegramNameKind(text)) return setErr('Type a @username, a +888 number, or the item\'s address.');
                const hit = await resolveTelegramName(text);
                if (!mine()) return;
                // The official collection itself named this item's address, and the item confirms that collection.
                if (!hit) return setErr(`${telegramNameKind(text)!.label} isn't a Telegram collectible on TON (it may never have been bought on Fragment).`);
                return setFound({ nft: hit.nft, collection: hit.collection, verified: true });
            }
            // An item can claim any collection: verified only if that collection confirms it (security review, 13 Dec 2026).
            const c = await confirmedCollection(nft);
            if (!mine()) return;
            if (!c.collection) return setErr("That address isn't an NFT item.");
            setFound({ nft, collection: c.collection, verified: !!c.name });
        } catch {
            if (mine()) setErr("Couldn't check that item right now (the TON data service did not answer). Nothing was sent. Try again in a moment.");
        } finally { if (mine()) setBusy(false); }
    };
    useEffect(() => { if (initial) look(initial); }, []);
    return (
        <div className="stack">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Make an offer</div>
            <div className="small muted2">Offer on any item, listed or not. Your GRAM waits in its own escrow contract until the owner accepts, or until you withdraw it.</div>
            <div className="row"><input placeholder="@username, +888 number or item address" value={a} enterKeyHint="search" onChange={(e) => { setA(e.target.value); if (found) { lookupId.current++; setFound(null); setBusy(false); } }} onKeyDown={(e) => { if (e.key === 'Enter' && !busy) { (e.target as HTMLInputElement).blur(); look(); } }} /><button className="ghost" disabled={busy} onClick={() => look()}>{busy ? 'Finding…' : 'Find'}</button></div>
            {err && <div className="warnc small">{err}</div>}
            {found && <>
                {!found.verified && <div className="warnc small">This item is from an unverified collection{knownCollectionName(found.collection) ? `: it claims to be in ${knownCollectionName(found.collection)}, but that collection does not confirm it. It may be a copy` : ''}.</div>}
                <OfferForm nft={found.nft} collection={found.collection} name={nameOf(names, found.nft)} send={send} initialPrice={price} />
            </>}
        </div>
    );
}

function Main() {
    const me = useTonAddress();
    const [tcui] = useTonConnectUI();
    useEffect(() => { tcui.setConnectionNetwork(CHAIN_ID); }, [tcui]);
    const [tab, setTab] = useState<Tab>(startParamDeal() ? 'trades' : 'market');
    const [overlay, setOverlay] = useState<Overlay>(() => {
        if (startOnTerms()) return { kind: 'terms' };
        if (startParam() === 'record') return { kind: 'record' }; // "See the on-chain record" in the daily sales recap
        const chatId = chatConfigured() ? startParamChat() : null;
        return chatId ? { kind: 'chat', id: chatId } : null;
    });
    const [sellKey, setSellKey] = useState(0);
    const [items, setItems] = useState<Item[]>([]);
    const [linked, setLinked] = useState<Item | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [ack, setAck] = useState<boolean>(() => { try { return localStorage.getItem('twinseal_beta_ack_v2') === '1'; } catch { return false; } });
    const closeTrust = () => { try { localStorage.setItem('twinseal_beta_ack_v2', '1'); } catch { /* storage unavailable */ } setAck(true); setOverlay(null); };
    useEffect(() => { if (REGISTRY) registryConfig().then((c) => setLiveCap(c.maxPrice)).catch(() => {}); }, []);

    const [updated, setUpdated] = useState(0);
    const [refreshing, setRefreshing] = useState(false);
    // ready: every open trade was read live from the chain in this session. Until then the
    // market may show the last visit's copy (marketCache), with buying switched off.
    const [ready, setReady] = useState(false);
    const busy = useRef(false);
    const again = useRef(false); // a refresh asked for while one was running: run it right after
    // Trades the registry announced but that the chain says do not exist, counted per refresh.
    const absent = useRef(new Map<string, number>());
    const quietRef = useRef(false);
    // Every trade we know of (last good state), the newest registry transaction already scanned,
    // and when settled trades were last read again.
    const known = useRef(new Map<string, Item>());
    const newestLt = useRef<string | null>(null);
    const scanGaps = useRef<ScanGap[]>([]);
    const settledReadAt = useRef(0);
    const genuineState = async (c: Child) => {
        const st = await readState(c);
        // Only genuine trades of OUR registry, whose address matches their (registry, id, cfg).
        return st && st.s.deployed && REGISTRY && st.s.registry.equals(REGISTRY) && (await expectedAddress(st)).equals(c.address) ? st : null;
    };
    const order = (list: Item[]) => list.sort((x, y) => (y.c.createdAt ?? 0) - (x.c.createdAt ?? 0));
    const saveSnapshot = () => {
        if (!REGISTRY) return;
        const list = [...known.current.values()];
        const { names: nm, images } = knownLabels(list.map((i) => i.st.s.cfg.nft));
        try { localStorage.setItem(cacheKey(NETWORK), encodeSnapshot({ items: list, names: nm, images, savedAt: Date.now(), newestLt: newestLt.current, gaps: scanGaps.current }, NETWORK, REGISTRY)); } catch { /* storage full or unavailable */ }
    };
    const reload = useCallback(async () => {
        if (busy.current) { again.current = true; return; }
        busy.current = true; setRefreshing(true);
        setError('');
        try {
            // 1. Only registry transactions newer than the last scan (all of them on a first visit).
            const scan = await scanRegistry(40, newestLt.current, scanGaps.current);
            const fresh = scan.children.filter((c) => !known.current.has(c.address.toRawString()));
            const open = [...known.current.values()].filter((i) => !i.st.s.closed).map((i) => i.c);
            // 2. Read every new and every open trade live. These decide what can be bought.
            let missed = false;
            const live = await Promise.all([...fresh, ...open].map(async (c) => {
                const st = await genuineState(c);
                if (!st && fresh.includes(c)) {
                    // Not readable now: scan it again next time. But a trade the chain answers "does not
                    // exist" for on 3 refreshes in a row (its setup failed) must not hold the scan
                    // point back for ever (AI review, part 15). A read error never counts.
                    // Only once the registry message is over 2 minutes old: a contract still being set up is never skipped (Perplexity).
                    const k = c.address.toRawString();
                    const old = Date.now() / 1000 - (c.createdAt ?? Date.now() / 1000) > 120;
                    const gone = old && await isDeployed(c.address).then((d) => !d, () => false);
                    const n = gone ? (absent.current.get(k) ?? 0) + 1 : 0;
                    absent.current.set(k, n);
                    if (n < 3) missed = true;
                }
                return st ? { c, st } as Item : null;
            }));
            const liveSet = new Set<string>();
            for (const x of live) if (x) { known.current.set(x.c.address.toRawString(), x); liveSet.add(x.c.address.toRawString()); }
            // Save the scan point (and any older stretch still to read) only when every trade found
            // could be read; otherwise the next Refresh scans the same stretch again.
            if (!missed) { newestLt.current = scan.newestLt; scanGaps.current = scan.gaps; }
            // An open trade that could not be read now is left off the screen (not shown with old data).
            const show = () => order([...known.current.values()].filter((i) => i.st.s.closed || liveSet.has(i.c.address.toRawString())));
            const list = show();
            setItems(list);
            setReady(true);
            setUpdated(Date.now());
            saveSnapshot();
            // Say so when the history was too long to read in one go, instead of quietly
            // leaving older trades out (they are safe on-chain either way).
            if (!scan.complete) setError('Still reading older trades: the full history is too long to read at once. Tap Refresh to read more. Older trades are safe on-chain either way.');
            // From a new-listing alert: open that listing, but only if it is on our own checked list.
            const want = itemLinkUsed ? null : startParamItem();
            if (want) {
                const wa = parseAddr(want);
                const hit = wa ? list.find((i) => i.st.kind === 'sale' && i.c.address.equals(wa)) : undefined;
                if (hit && hit.st.kind === 'sale' && hit.st.s.active && !hit.st.s.closed) { itemLinkUsed = true; setOverlay({ kind: 'item', item: hit }); }
                // While older history is still being read, the listing may simply not be reached yet: try again on the next refresh.
                else if (!wa || (scan.complete && !missed)) { itemLinkUsed = true; setError('That listing is no longer for sale. Here is everything that is.'); }
            }
            const d = startParamDeal();
            const a = d ? parseAddr(d) : null;
            if (d && !a) setError('This deal link is broken. Ask the seller to send it again.');
            if (a) {
                const st = await readVerified(a);
                const ok = st && st.kind === 'deal' ? st : null;
                setLinked(ok ? { c: { kind: 'deal', address: a }, st: ok } : null);
                if (!ok) setError(st ? 'This link points to a listing or offer, not a private deal.' : 'This deal link is not a genuine Twinseal contract. Do not send anything to it.');
            }
            // 3. Settled trades (sold, cancelled, refunded) cannot come back on sale, so they are
            //    read again after the market is up, and then every 5 minutes, not every 30 s.
            if (Date.now() - settledReadAt.current > 5 * 60_000) {
                const settled = [...known.current.values()].filter((i) => i.st.s.closed && !liveSet.has(i.c.address.toRawString()));
                const again = await Promise.all(settled.map(async (i) => { const st = await genuineState(i.c); return st ? { c: i.c, st } as Item : null; }));
                for (const x of again) if (x) known.current.set(x.c.address.toRawString(), x);
                settledReadAt.current = Date.now();
                if (settled.length) { setItems(show()); saveSnapshot(); }
            }
        } catch (e) {
            setError(loadErrorText(e));
        } finally {
            setLoading(false); setRefreshing(false); busy.current = false;
            if (again.current) { again.current = false; setTimeout(() => reloadRef.current(), 0); }
        }
    }, []);
    const reloadRef = useRef(reload);
    useEffect(() => {
        // Show the last visit's market at once (if this device has one), then read the chain.
        let live = true;
        (async () => {
            if (REGISTRY) {
                let text: string | null = null;
                try { text = localStorage.getItem(cacheKey(NETWORK)); } catch { /* storage unavailable */ }
                const snap = await decodeSnapshot(text, NETWORK, REGISTRY);
                if (live && snap && !known.current.size) {
                    seedLabels(snap.names, snap.images);
                    for (const i of snap.items) known.current.set(i.c.address.toRawString(), i as Item);
                    newestLt.current = snap.newestLt;
                    scanGaps.current = snap.gaps ?? [];
                    setItems(order([...known.current.values()]));
                    setUpdated(snap.savedAt);
                    setLoading(false);
                }
            }
            if (live) reload();
        })();
        return () => { live = false; };
    }, [reload]);
    // Keep the Market current: every 30 s while the app is on screen, and at once when it comes back into view.
    useEffect(() => {
        // Not while selling: the item picker needs the (rate-limited) data service to itself.
        const t = setInterval(() => { if (document.visibilityState === 'visible' && quietRef.current === false) reload(); }, 30000);
        const onVis = () => { if (document.visibilityState === 'visible' && quietRef.current === false) reload(); };
        document.addEventListener('visibilitychange', onVis);
        return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
    }, [reload]);

    // After a trade settles, read the chain again twice: the indexer can lag a few seconds behind.
    const { request: send, sheet, status, clearStatus } = useSend(me, () => { setTimeout(reload, 3000); setTimeout(reload, 12000); });
    const nfts = useMemo(() => items.map((i) => i.st.s.cfg.nft).concat(linked ? [linked.st.s.cfg.nft] : []), [items, linked]);
    const names = useNames(nfts);
    // Keep the names and gift pictures with the snapshot too, so the next open shows them at once.
    useEffect(() => { if (ready && names.size) saveSnapshot(); }, [ready, names]);
    const sales = useMemo(() => items.filter((i) => i.st.kind === 'sale' && i.st.s.active && !i.st.s.closed), [items]);
    const checks = useChecks(ready ? sales : [], updated); // no checks (so no Buy) on the last visit's copy; failed checks retried each refresh
    const rec = useRecord(items);
    const { rows, needs } = useMyTrades(me, ready ? items : [], linked, names, send);
    const meA = me ? Address.parse(me) : null;
    const halfDone = meA && ready ? items.filter((i) => i.st.kind === 'sale' && i.st.s.cfg.seller.equals(meA) && !i.st.s.active && !i.st.s.closed) : [];

    const chatOn = useChatOn();
    const chats = useChatList(chatOn && !!me);
    // "Start escrow" in a chat opens the normal trade form, filled in. The user still reviews and signs.
    const startEscrow = (x: StartEscrow, from: Overlay) => {
        window.scrollTo(0, 0);
        const p = escrowPrefill(x.role, x.gram, x.nft.toString(), x.other.toString({ bounceable: false }));
        if (p.form === 'offer') setOverlay({ kind: 'offer', initial: p.item, price: p.price, back: from });
        else setOverlay({ kind: 'private', buyer: p.buyer, price: p.price, nft: Address.parse(p.item), back: from });
    };
    const openTerms = () => { setOverlay({ kind: 'terms' }); window.scrollTo(0, 0); };
    quietRef.current = tab === 'sell' || overlay?.kind === 'private' || overlay?.kind === 'offer';
    const back = overlay ? () => setOverlay(null) : null;
    useTgBack(back);

    let body: JSX.Element;
    if (overlay?.kind === 'item') {
        const fromLive = items.find((i) => i.c.address.equals(overlay.item.c.address));
        const live = fromLive ?? overlay.item;
        // Not in the live list (could not be read just now): show it as old data, never as current.
        body = <ItemPage item={live} me={me} names={names} v={ready && fromLive ? checks[live.c.address.toString()] : undefined} stale={!ready || !fromLive} send={send} onBack={() => setOverlay(null)} rec={rec}
            onMessage={chatOn && live.st.kind === 'sale' ? () => setOverlay({ kind: 'chatItem', nft: live.st.s.cfg.nft, from: live }) : undefined} />;
    } else if (overlay?.kind === 'chats') {
        body = <ChatList me={me} list={chats} onOpen={(id) => setOverlay({ kind: 'chat', id })} onBack={() => { setOverlay(null); chats.load(); }} onTerms={openTerms} />;
    } else if (overlay?.kind === 'chat') {
        const here = overlay;
        body = <ChatScreen key={overlay.id} me={me} target={{ kind: 'id', id: overlay.id }} onBack={() => { setOverlay({ kind: 'chats' }); chats.load(); }} onTerms={openTerms}
            items={items} onStartEscrow={(x) => startEscrow(x, here)} onStale={reload} />;
    } else if (overlay?.kind === 'chatItem') {
        const here = overlay;
        body = <ChatScreen key={overlay.nft.toString()} me={me} target={{ kind: 'item', item: overlay.nft }} onBack={() => setOverlay({ kind: 'item', item: overlay.from })} onTerms={openTerms}
            items={items} onStartEscrow={(x) => startEscrow(x, here)} onStale={reload} />;
    } else if (overlay?.kind === 'record') {
        body = <RecordPage rec={rec} names={names} updated={updated} onBack={() => setOverlay(null)} />;
    } else if (overlay?.kind === 'terms') {
        body = <TermsPage onBack={() => { setOverlay(null); window.scrollTo(0, 0); }} />;
    } else if (overlay?.kind === 'private') {
        const prev = overlay.back ?? null;
        body = <PrivateDealForm me={me} send={send} onBack={() => setOverlay(prev)} initialBuyer={overlay.buyer} initialPrice={overlay.price} initialItem={overlay.nft} />;
    } else if (overlay?.kind === 'offer') {
        const prev = overlay.back ?? null;
        body = <AnyOffer send={send} onBack={() => setOverlay(prev)} initial={overlay.initial} price={overlay.price} />;
    } else if (tab === 'sell') {
        body = <SellFlow key={sellKey} me={me} items={items} send={send} onPrivate={() => setOverlay({ kind: 'private' })} onBackHome={() => { setTab('market'); setSellKey(sellKey + 1); }} />;
    } else if (tab === 'trades') {
        body = (
            <div className="stack">
                {chatOn && me && (
                    <button className="card chatentry" onClick={() => setOverlay({ kind: 'chats' })}>
                        <span className="grow left"><b>Chats</b><span className="small muted2 block">Talk to the other side of your trades</span></span>
                        {chats.unread > 0 && <span className="badgecount static" aria-label={`${chats.unread} unread messages`}>{chats.unread}</span>}
                        <span aria-hidden="true">›</span>
                    </button>
                )}
                {me && !ready ? <MarketSkeleton label="Checking your trades…" rows={2} /> : <MyTrades me={me} rows={rows} names={names} onNewOffer={() => setOverlay({ kind: 'offer' })} />}
            </div>
        );
    } else {
        body = (
            <div className="stack">
                {halfDone.map((i) => {
                    const n = nameOf(names, i.st.s.cfg.nft);
                    return (
                        <div key={i.c.address.toString()} className="resume">
                            <b>Finish listing {n}</b>
                            <div className="small">Step 1 of 2 is done. Lock the item to go live, or cancel to get the setup GRAM back.</div>
                            <div className="row">
                                <button className="btn sm grow" onClick={async () => { try { send(await lockMsg({ address: i.st.s.cfg.nft, name: n }, meA!, i.c.address, i.st.kind === 'sale' ? i.st.s.price : undefined)); } catch { setError("Couldn't prepare step 2 right now (the TON data service did not answer). Nothing was sent. Try again in a moment."); } }}>Finish (step 2)</button>
                                <button className="ghost sm grow" onClick={() => send(cancelListingMsg(i.c.address, n))}>Cancel</button>
                            </div>
                        </div>
                    );
                })}
                <Market sales={sales} names={names} checks={checks} onOpen={(item) => setOverlay({ kind: 'item', item })} updated={updated} refreshing={refreshing} onRefresh={reload} rec={rec} onRecord={() => setOverlay({ kind: 'record' })} onOfferFor={(q) => setOverlay({ kind: 'offer', initial: q })} stale={!ready} />
            </div>
        );
    }

    return (
        <div className="app">
            <header className="row top">
                <span className="row"><b className="brand">{APP_NAME}</b>
                    {NETWORK === 'testnet' ? <span className="pill amber">TESTNET</span> : <button className="betachip" onClick={() => setOverlay({ kind: 'trust' })}>Beta</button>}</span>
                <TonConnectButton />
            </header>
            {!REGISTRY && <div className="warnc">Registry address not configured (VITE_REGISTRY).</div>}
            {TEST_COPY && <div className="warnc">Test copy of Twinseal: trades are switched off here. Use the real app from @TwinsealBot to buy or sell.</div>}
            {error && <div className="status st-amber"><div className="row"><span className="small">{error}</span><button className="link" onClick={() => { setLoading(true); reload(); }}>Refresh</button></div></div>}
            <StatusCard status={status} onClose={clearStatus} onMyTrades={() => { clearStatus(); setOverlay(null); setTab('trades'); }} />
            <main className="content">{loading && overlay?.kind !== 'terms' && overlay?.kind !== 'chat' ? <MarketSkeleton label="Loading the market…" /> : body}</main>
            {!overlay && <Footer onTerms={() => { setOverlay({ kind: 'terms' }); window.scrollTo(0, 0); }} onSafety={NETWORK === 'mainnet' ? () => setOverlay({ kind: 'trust' }) : undefined} />}
            <nav className="tabbar" aria-label="Main">
                {(['market', 'sell', 'trades'] as Tab[]).map((t) => (
                    <button key={t} className={'tabbtn' + (tab === t && !overlay ? ' on' : '')} aria-current={tab === t ? 'page' : undefined}
                        onClick={() => { setOverlay(null); setTab(t); if (t === 'market' || t === 'trades') reload(); }}>
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                            {t === 'market' ? <path d="M3 9l9-6 9 6v11H3z" /> : t === 'sell' ? <path d="M12 5v14M5 12h14" /> : <path d="M4 6h16M4 12h16M4 18h10" />}
                        </svg>
                        <span>{{ market: 'Market', sell: 'Sell', trades: 'My trades' }[t]}</span>
                        {t === 'trades' && needs > 0 && <span className="badgecount" aria-label={`${needs} need your action`}>{needs}</span>}
                    </button>
                ))}
            </nav>
            {sheet}
            {(overlay?.kind === 'trust' || (NETWORK === 'mainnet' && !ack && overlay?.kind !== 'terms')) && <TrustSheet onClose={closeTrust} onTerms={() => { setOverlay({ kind: 'terms' }); window.scrollTo(0, 0); }} />}
        </div>
    );
}
