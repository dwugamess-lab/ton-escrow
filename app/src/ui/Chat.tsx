// Deal chat screens: chat list, one chat, "Before you chat" sheet, block / report.
// Chat is only words. It can never move GRAM or items: only the user's wallet can, after
// they check and sign in the app's normal screens.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Address, toNano } from '@ton/core';
import { useTonConnectUI } from '@tonconnect/ui-react';
import { BOT_USERNAME, CHAT_API, CHAIN_ID, E2EE_ON, E2EE_REVOKE, EXPLORER } from '../config';
import { LockedPanel, useLocked } from './Locked';
import { DevicesSheet } from './Devices';
import { LegacyNotice, OlderMessages } from './Older';
import type { WalletProof } from '../e2ee/client';
import { REVOKE_GRAM, isRevokePayload } from '../e2ee/revoke';
import {
    ChatClient, ChatDetail, ChatError, ChatMessage, ChatSummary, MAX_MESSAGE, POLL_MS, chatClient, chatErrorText, signInErrorText, retryUnreachable, whenVisible,
    chatLink, clock, mergeMessages, shortAddr,
    ChainItemLike, PROPOSAL_HOURS, TradeLite, cleanGram, formatProposal, gramText, latestProposal, parseProposal,
    timeLeft, tradeFromChain, tradesForChat, Holding, holding, lastChainEvent, ChatAccess, chatAccess,
    ChatPin, applyPin, pinCheck, pinFrom,
} from '../chatCore';
import { afterRemovalLabel, isAfterRemoval, isLoginPayload, pinKey, usableForDeals } from './lockedRules';
import { nftData } from '../chain';

const OWNER_CHECK_MS = 30_000;
/** An address from the chat server, or null if it can't be read (8-AI review, part 21: never crash the screen on bad data). */
function addrOf(s: string | null | undefined): Address | null {
    if (!s) return null;
    try { return Address.parse(s); } catch { return null; }
}
export const ESCROW_ARM_MS = 3_000;
const toNanoSafe = (g: string) => { try { return toNano(g); } catch { return 0n; } };
import { Monogram, nameOf, useNames } from './common';
import { inTelegram } from '../tg';
import { GiftOriginLine, WalletPrivacyNote, useGiftOrigin } from './Privacy';

/** Chat is configured for this app build (the server address is set). */
export const chatConfigured = () => !!CHAT_API;

// Whether this person may see chat (testing phase: listed testers only). Checked once per app start.
let access: ChatAccess = CHAT_API ? 'checking' : 'no';
let probing = false;
const accessListeners = new Set<() => void>();
function probeAccess() {
    if (!CHAT_API || probing) return;
    probing = true;
    chatAccess(chatApi(), inTelegram()).then((a) => { access = a; accessListeners.forEach((f) => f()); });
}
/** True once the server says this person may use chat. Hidden while checking, so nothing flickers. */
export function useChatOn(): boolean {
    const [, bump] = useState(0);
    useEffect(() => {
        const f = () => bump((n) => n + 1);
        accessListeners.add(f);
        probeAccess();
        return () => { accessListeners.delete(f); };
    }, []);
    return access === 'yes';
}

let client: ChatClient | null = null;
export function chatApi(): ChatClient {
    if (!client) {
        client = chatClient(CHAT_API, () => (window as any).Telegram?.WebApp?.initData || '', (url, init) => fetch(url, init));
    }
    return client;
}

// v2 (11 Dec 2026): adds "Your wallet is public", so everyone sees the sheet once more.
const SEEN_KEY = 'twinseal_chat_intro_v2';
// Set once this device has confirmed a wallet for chat. Until then the app never contacts the chat
// server in the background, so people who don't use chat send it nothing (security review, 11 Dec 2026).
const LINKED_KEY = 'twinseal_chat_linked_v1';
const markLinked = () => { try { localStorage.setItem(LINKED_KEY, '1'); } catch { /* storage unavailable */ } };
const usedChatHere = () => { try { return localStorage.getItem(LINKED_KEY) === '1'; } catch { return false; } };

// Locked chat pins (item 67 review, parts 10-11 debate D2 + R4): kept on this phone per chat id.
const PINS_KEY = 'twinseal_chat_pins_v2'; // v2: keyed by wallet + chat id (N8)
const MAX_PINS = 500;
/** The saved pins; null when the saved list is damaged (it is never quietly treated as "no pins"). */
function readPins(): Record<string, ChatPin> | null {
    let raw: string | null = null;
    try { raw = localStorage.getItem(PINS_KEY); } catch { return {}; } // storage unavailable: no saved pins at all
    if (!raw) return {};
    try { const v = JSON.parse(raw); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}
function savePin(id: string, pin: ChatPin) {
    try {
        const all = readPins() ?? {};
        delete all[id];
        all[id] = pin; // newest last, so the oldest go first when the list is full
        const keys = Object.keys(all);
        for (const k of keys.slice(0, Math.max(0, keys.length - MAX_PINS))) delete all[k];
        localStorage.setItem(PINS_KEY, JSON.stringify(all));
    } catch { /* storage unavailable: the in-memory pin of this screen still applies */ }
}
const sameAddr = (a: string, b: string) => { try { return Address.parse(a).equals(Address.parse(b)); } catch { return false; } };

// ---------- wallet sign-in for chat (TON Connect ton_proof) ----------
export type ChatAuth = { state: 'checking' | 'out' | 'signing' | 'in' | 'off'; wallet: string | null; error: string; moveAsked?: boolean };

/**
 * Chat needs to know which wallet you are. Your wallet signs a one-time code (no
 * transaction, nothing is sent, no cost). That needs a fresh wallet connection, so
 * the wallet reconnects once.
 */
export function useChatAuth(me: string) {
    const [tc] = useTonConnectUI();
    const [auth, setAuth] = useState<ChatAuth>({ state: chatConfigured() ? 'checking' : 'off', wallet: null, error: '' });
    const check = useCallback(async () => {
        if (!chatConfigured()) return;
        if (!inTelegram()) { setAuth({ state: 'out', wallet: null, error: 'Open Twinseal inside Telegram to use chat.' }); return; }
        try {
            const r = await chatApi().me();
            if (r.wallet) markLinked();
            setAuth({ state: r.wallet ? 'in' : 'out', wallet: r.wallet, error: '', moveAsked: !!r.moveAsked });
        } catch (e) { setAuth({ state: 'out', wallet: null, error: chatErrorText(e) }); }
    }, []);
    useEffect(() => { check(); }, [check]);

    // The chat wallet must be the wallet connected for trading, or chat would show
    // trades of one wallet and talk as another.
    const sameWallet = !!me && !!auth.wallet && sameAddr(me, auth.wallet); // a bad server value can't crash the screen (D16)

    const signIn = useCallback(async () => {
        setAuth((a) => ({ ...a, state: 'signing', error: '' }));
        let unsub: (() => void) | null = null;
        let stopModal: (() => void) | null = null; // also removed when the wallet connects (R11)
        // Signing for chat needs a fresh connection, so the trading wallet is disconnected first. If the
        // person then cancels, say so, so they know to connect it again (8-AI review, part 20).
        let wasConnected = false;
        try {
            const { payload } = await retryUnreachable(() => chatApi().proofPayload());
            // A sign-in code must look like one (item 67 review, H5): never let the wallet sign a locked-chat
            // device approval (96 characters) while the person thinks they are only signing in.
            if (!isLoginPayload(payload)) throw new Error('The chat server sent a sign-in code in the wrong format. Nothing was signed. Try again later.');
            tc.setConnectRequestParameters({ state: 'ready', value: { tonProof: payload } });
            if (tc.connected) { wasConnected = true; await tc.disconnect(); }
            const wallet = await new Promise<any>((resolve, reject) => {
                unsub = tc.onStatusChange((w) => { if (w) resolve(w); }, (err) => reject(err));
                tc.openModal().catch(reject);
                // If the user closes the wallet list without choosing, stop waiting.
                stopModal = tc.onModalStateChange((s) => {
                    if (s.status === 'closed' && s.closeReason !== 'wallet-selected' && !tc.connected) { stopModal?.(); reject(new Error('closed')); }
                });
            });
            const tp = wallet?.connectItems?.tonProof;
            if (!tp || !('proof' in tp)) throw new Error('noproof');
            // Back from the wallet app: let the page wake up, and retry if the network isn't back yet.
            await whenVisible(typeof document === 'undefined' ? undefined : document);
            const r = await retryUnreachable(() => chatApi().link(wallet.account.address, tp.proof, wallet.account.chain ?? CHAIN_ID));
            // The server must link the wallet that just signed, never another one (8-AI review, part 20).
            let same = false;
            try { same = Address.parse(r.wallet).equals(Address.parse(wallet.account.address)); } catch { same = false; }
            if (!same) throw new Error('wallet-mismatch');
            markLinked();
            setAuth({ state: 'in', wallet: r.wallet, error: '', moveAsked: false });
        } catch (e: any) {
            const msg = signInErrorText(e) + (wasConnected && !tc.connected ? ' Your wallet was disconnected for this: connect it again to trade.' : '');
            console.warn('chat sign-in failed', e?.name, e?.message);
            setAuth((a) => ({ ...a, state: a.wallet ? 'in' : 'out', error: msg }));
        } finally {
            if (unsub) (unsub as () => void)();
            // The wallet-list listener is removed on every outcome, not only when the list is closed.
            if (stopModal) (stopModal as () => void)();
            tc.setConnectRequestParameters(null);
        }
    }, [tc]);
    return { auth, sameWallet, signIn, recheck: check };
}

function SignInCard({ auth, sameWallet, onSignIn, me }: { auth: ChatAuth; sameWallet: boolean; onSignIn: () => void; me: string }) {
    if (auth.state === 'checking') return <p className="muted">Checking chat…</p>;
    const switching = auth.state === 'in' && !sameWallet && !!me;
    return (
        <div className="card stack chatsign">
            <b>{switching ? 'Confirm this wallet for chat' : 'Confirm your wallet for chat'}</b>
            <div className="small muted2">
                {switching
                    ? `Chat is linked to ${shortAddr(auth.wallet!)}, not the wallet you have connected now. Confirm the connected wallet to chat as it.`
                    : 'Chat needs to know your wallet. Your wallet signs a one-time code: no transaction, nothing is sent, no cost. It reconnects once to do this.'}
            </div>
            {auth.error && <div className="warnc small" role="alert">{auth.error}</div>}
            {inTelegram() && <button className="btn" disabled={auth.state === 'signing'} onClick={onSignIn}>{auth.state === 'signing' ? 'Waiting for your wallet…' : 'Confirm wallet'}</button>}
        </div>
    );
}

// ---------- "Before you chat" (shown once) ----------
export function BeforeYouChat({ onClose, onTerms }: { onClose: () => void; onTerms: () => void }) {
    const point = (n: number, tone: 'good' | 'warn', title: string, text: string) => (
        <div className="introrow"><span className={'intronum ' + tone}>{n}</span><div><b>{title}</b><div className="small muted2">{text}</div></div></div>
    );
    return (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Before you chat">
            <div className="sheet">
                <div className="grab" />
                <h2 className="h2">Before you chat</h2>
                <div className="small muted">Five things to know. You'll see this once. Tap (i) to read it again.</div>
                {point(1, 'good', "Chat can't move money.", 'Only your wallet can, after you check and sign.')}
                {point(2, 'good', 'Staff never appear here.', 'We never ask you to send GRAM or sign anything outside the app. Anyone who does is a scammer.')}
                {E2EE_ON
                    ? point(3, 'good', 'End-to-end encrypted (locked chat).', 'Once you and the other person turn on locked chat with your wallets, only your devices can read new messages, not our server. Older messages from before stay readable to our server until they are locked or deleted. Not independently audited yet. They see your wallet address, never your Telegram name.')
                    : point(3, 'warn', 'Not end-to-end encrypted.', 'Only you and the other person see this chat in the app. They see your wallet address, never your Telegram name. Our server can technically access messages.')}
                {point(4, 'warn', 'Kept up to one year.', 'A chat with no new message for 30 days moves to Archived (still readable). It is deleted one year after its last message.')}
                {point(5, 'warn', 'Your wallet is public.', 'Anyone can look up what it holds. A Telegram username, a +888 number, a .ton name or a gift marked "Gifted by" in it can point to you. For more privacy, chat from a separate wallet.')}
                <button className="btn" onClick={onClose}>I understand</button>
                <button className="link" onClick={onTerms}>Read the Privacy page</button>
            </div>
        </div>
    );
}

export function useChatIntro() {
    const [seen, setSeen] = useState<boolean>(() => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } });
    const done = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* storage unavailable */ } setSeen(true); };
    return { seen, done };
}

// ---------- chat list ----------
export function useChatList(enabled: boolean) {
    const [chats, setChats] = useState<ChatSummary[]>([]);
    const [error, setError] = useState('');
    const [loaded, setLoaded] = useState(false);
    // The server sends 60 chats a page, newest first. Older pages are added by "Show older chats" and kept
    // until the next full reload; the 20-second refresh only renews the first page.
    const first = useRef<{ more: boolean; next: string | null }>({ more: false, next: null });
    const [older, setOlder] = useState<{ chats: ChatSummary[]; more: boolean; next: string | null }>({ chats: [], more: false, next: null });
    const [loadingOlder, setLoadingOlder] = useState(false);
    // Someone who never confirmed a wallet for chat has no chats: don't keep asking the server
    // (each ask sends their Telegram login data and costs a request). Opening Chats asks again.
    const noWallet = useRef(false);
    const have = useRef<ChatSummary[]>([]);
    // Only the newest load may change the list: an older, slower answer is dropped (8-AI review, part 21).
    const loadNo = useRef(0);
    const load = useCallback(async () => {
        if (!enabled) return;
        noWallet.current = false;
        const no = ++loadNo.current;
        try {
            // Ask only for previews that changed since the newest chat we have (the server skips decrypting the rest).
            const prev = have.current;
            const since = prev.length ? Math.max(...prev.map((c) => c.lastAt || 0)) : 0;
            let got = await chatApi().list(since);
            if (got.chats.some((c) => c.preview == null && !prev.some((p) => p.id === c.id))) got = await chatApi().list();
            if (no !== loadNo.current) return;
            const list = got.chats;
            first.current = { more: !!got.more, next: got.next ?? null };
            if (!got.more) setOlder({ chats: [], more: false, next: null });
            const next = list.map((c) => (c.preview == null ? { ...c, preview: prev.find((p) => p.id === c.id)?.preview ?? '' } : c));
            have.current = next;
            setChats(next);
            setError('');
        } catch (e) {
            if (no !== loadNo.current) return;
            if (e instanceof ChatError && e.code === 'no-wallet') {
                noWallet.current = true; have.current = []; first.current = { more: false, next: null };
                setChats([]); setOlder({ chats: [], more: false, next: null }); setError('');
            }
            else setError(chatErrorText(e));
        } finally { setLoaded(true); }
    }, [enabled]);
    useEffect(() => {
        if (!enabled) return;
        // Background refresh (for the unread badge) only on a device that has used chat; the Chats
        // screen still loads the list when someone opens it.
        if (usedChatHere()) load();
        const t = setInterval(() => { if (document.visibilityState === 'visible' && !noWallet.current && usedChatHere()) load(); }, 20000);
        return () => clearInterval(t);
    }, [load, enabled]);
    const loadOlder = useCallback(async () => {
        const cursor = older.chats.length ? older.next : first.current.next;
        if (!cursor || loadingOlder) return;
        setLoadingOlder(true);
        const no = loadNo.current;
        try {
            const got = await chatApi().list(0, cursor);
            // A full reload since this started may have reset the pages: don't add an old page back.
            if (no !== loadNo.current) return;
            setOlder((o) => ({ chats: [...o.chats, ...got.chats.filter((c) => !o.chats.some((x) => x.id === c.id))], more: !!got.more, next: got.next ?? null }));
            setError('');
        } catch (e) { setError(chatErrorText(e)); } finally { setLoadingOlder(false); }
    }, [older, loadingOlder]);
    // A chat from an older page that got a new message is in the first page again: show it once.
    const all = useMemo(() => [...chats, ...older.chats.filter((o) => !chats.some((c) => c.id === o.id))], [chats, older.chats]);
    const more = older.chats.length ? older.more : first.current.more;
    const unread = all.reduce((n, c) => n + (c.unread ?? 0), 0);
    return { chats: all, error, loaded, load, unread, more, loadOlder, loadingOlder };
}

export function ChatList({ me, list, onOpen, onBack, onTerms }: { me: string; list: ReturnType<typeof useChatList>; onOpen: (id: string) => void; onBack: () => void; onTerms: () => void }) {
    const { auth, sameWallet, signIn } = useChatAuth(me);
    const ready = auth.state === 'in' && (sameWallet || !me);
    useEffect(() => { if (ready) list.load(); }, [ready]);
    const nfts = useMemo(() => list.chats.map((c) => addrOf(c.item)).filter((a): a is Address => !!a), [list.chats.map((c) => c.id).join(',')]);
    const names = useNames(nfts);
    const [showArchived, setShowArchived] = useState(false);
    const archived = list.chats.filter((c) => c.archived);
    const row = (c: ChatSummary) => {
        const a = addrOf(c.item);
        const n = a ? nameOf(names, a) : 'Unreadable item';
        return (
            <button key={c.id} className={'card chatrow' + (c.archived ? ' archived' : '')} onClick={() => onOpen(c.id)}>
                <Monogram name={n} size={40} picSize={56} nft={c.item} />
                <span className="grow left">
                    <span className="row"><b className="ellipsis">{n}</b><span className="small muted">{c.lastAt ? clock(c.lastAt) : ''}</span></span>
                    <span className="row"><span className="small muted2 ellipsis">{c.preview || 'No messages yet'}</span>
                        {(c.unread ?? 0) > 0 && <span className="badgecount static" aria-label={`${c.unread} unread`}>{c.unread}</span>}</span>
                    <span className={'pill ' + (c.role === 'buyer' ? 'blue' : 'green')}>{c.role === 'buyer' ? 'Buying' : 'Selling'}</span>
                </span>
            </button>
        );
    };
    return (
        <div className="stack">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Chats</div>
            <div className="safetyline small"><ShieldIcon /> Staff never ask you to send GRAM. Chat messages can't move money.</div>
            {!me && <p className="muted">Connect your wallet to see your chats.</p>}
            {me && !ready && <SignInCard auth={auth} sameWallet={sameWallet} onSignIn={signIn} me={me} />}
            {ready && auth.moveAsked && (
                <div className="warnc small stack" role="alert">
                    <b>Another Telegram account asked to use your chat wallet.</b>
                    <span>If that was not you, tap Confirm again now: it keeps your wallet and chats here. Never connect your wallet on a site you reached from a link.</span>
                    <button className="btn" disabled={auth.state === 'signing'} onClick={signIn}>Confirm again</button>
                </div>
            )}
            {ready && list.error && <div className="warnc small" role="alert">{list.error} <button className="link" onClick={list.load}>Try again</button></div>}
            {ready && list.loaded && !list.chats.some((c) => !c.archived) && !list.error && (
                <div className="card stack center">
                    <b>{archived.length ? 'No recent chats' : 'No chats yet'}</b>
                    <div className="small muted2">Open a listing in the Market and tap "Message seller" to ask a question or agree a price. Sellers see your chat once you write.</div>
                </div>
            )}
            {ready && list.chats.filter((c) => !c.archived).map(row)}
            {ready && archived.length > 0 && (
                <button className="link left" aria-expanded={showArchived} onClick={() => setShowArchived(!showArchived)}>
                    {showArchived ? 'Hide archived chats' : `Archived chats (${archived.length})`}</button>
            )}
            {ready && showArchived && <>
                <div className="small muted">Chats with no new message for 30 days. You can still read them; a new message brings a chat back.</div>
                {archived.map(row)}
            </>}
            {ready && list.more && (
                <button className="link left" disabled={list.loadingOlder} onClick={list.loadOlder}>{list.loadingOlder ? 'Loading…' : 'Show older chats'}</button>
            )}
            {ready && auth.wallet && <WalletPrivacyNote wallet={auth.wallet} />}
            {ready && <AlertsToggle />}
            {ready && auth.wallet && (
                <div className="small muted center">Chat wallet {shortAddr(auth.wallet)} · <button className="link" disabled={auth.state === 'signing'} onClick={signIn}>Confirm again</button></div>
            )}
            {ready && auth.error && <div className="warnc small" role="alert">{auth.error}</div>}
            <button className="link" onClick={onTerms}>How chat works and what we keep</button>
        </div>
    );
}

/** "New message" alerts from the bot: on by default, one switch to turn them off. */
function AlertsToggle() {
    const [on, setOn] = useState<boolean | null>(null);
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    useEffect(() => { chatApi().me().then((r) => setOn(r.alerts !== false)).catch(() => setOn(null)); }, []);
    if (on === null) return null;
    const flip = async () => {
        setBusy(true); setErr('');
        try { setOn((await chatApi().setAlerts(!on)).alerts); } catch (e) { setErr(chatErrorText(e)); } finally { setBusy(false); }
    };
    return (
        <div className="card stack">
            <label className="row left alertrow">
                <span className="grow"><b>Message alerts</b><span className="small muted2 block">{BOT_USERNAME ? `@${BOT_USERNAME}` : 'The bot'} tells you when someone writes. Alerts never show the message itself.</span></span>
                <input type="checkbox" role="switch" className="switch" checked={on} disabled={busy} onChange={flip} aria-label="Message alerts" />
            </label>
            {err && <div className="warnc small">{err}</div>}
        </div>
    );
}

// ---------- one chat ----------
function ShieldIcon() {
    return <i className="shieldtile" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l7.5 2.8v6c0 4.7-3.2 7.8-7.5 9.2-4.3-1.4-7.5-4.5-7.5-9.2v-6z" /><path d="M9 12l2 2 4-4" /></svg></i>;
}
function LockIcon() {
    return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.5" /><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" /></svg>;
}
/** Corner brackets: only On-chain cards get them, so a real trade never looks like chat. */
function Brackets() {
    return <svg className="brk" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke"><path d="M0 16V0h6" vectorEffect="non-scaling-stroke" /><path d="M94 0h6v16" vectorEffect="non-scaling-stroke" /><path d="M100 84v16h-6" vectorEffect="non-scaling-stroke" /><path d="M6 100H0V84" vectorEffect="non-scaling-stroke" /></g></svg>;
}

type Target = { kind: 'id'; id: string } | { kind: 'item'; item: Address };

/** What "Start escrow" hands to the app's normal trade forms. Nothing is signed here. */
export type StartEscrow = { role: 'buyer' | 'seller'; nft: Address; other: Address; gram: string };

const KIND_WORD: Record<TradeLite['kind'], string> = { listing: 'Listing', offer: 'Offer', deal: 'Private deal' };
const PRICE_WORD: Record<TradeLite['kind'], string> = { listing: 'asking price', offer: 'offered, held in escrow', deal: 'agreed price' };

/** A card made only from the blockchain: the price and status are read from the trade contract itself. */
function ChainCard({ t }: { t: TradeLite }) {
    const addr = (() => { try { return Address.parseRaw(t.address).toString(); } catch { return null; } })();
    return (
        <div className={'chaincard' + (t.open ? '' : ' past')}>
            <Brackets />
            <div className="chainlabel"><span className="seal" aria-hidden="true" />On-chain · {KIND_WORD[t.kind]}
                {addr && <a className="ref" href={`${EXPLORER}/${addr}`} target="_blank" rel="noreferrer" aria-label="View this trade contract on Tonviewer">
                    {shortAddr(addr)}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 16L16 8M9 8h7v7" /></svg></a>}</div>
            <div className="amt"><b>{gramText(t.priceNano)}</b><span>GRAM</span><em>{PRICE_WORD[t.kind]}</em></div>
            <div className="meta">{t.stage}{t.open && t.expiry ? ` · ${timeLeft(t.expiry)}` : ''}</div>
        </div>
    );
}

/** A price suggested in chat. Talk only: nothing is locked until someone signs in their wallet. */
function ProposalCard({ m, role, gram, hours }: { m: ChatMessage; role: 'buyer' | 'seller' | undefined; gram: string; hours: number }) {
    const ends = m.at + hours * 3600;
    const who = m.mine ? 'You suggest' : role === 'buyer' ? 'Seller suggests' : 'Buyer suggests';
    const left = timeLeft(ends);
    return (
        <div className={'proposal ' + (m.mine ? 'me' : 'them') + (left === 'expired' ? ' past' : '')}>
            <div className="chainlabel talk"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 5.5h15v10h-9l-6 4z" /></svg>Just talk · nothing locked</div>
            <div className="pv">{who} {gram} <span>GRAM</span></div>
            <div className="small muted">{left === 'expired' ? 'This proposal has expired' : `Valid ${hours}h · ${left}`} · {clock(m.at)}</div>
        </div>
    );
}

/** Round a suggested price so the chips read nicely: whole GRAM from 10 up, cents below. */
function niceGram(nano: bigint): string {
    const step = nano >= 10_000_000_000n ? 1_000_000_000n : 10_000_000n;
    return gramText(((nano + step / 2n) / step) * step);
}

/**
 * Locked chat (item 60): the wallet approves this device for the key log. Like the chat sign-in, TON
 * Connect only gives a ton_proof on a fresh connection, so the wallet reconnects once.
 */
async function walletApproval(tc: ReturnType<typeof useTonConnectUI>[0], payload: string, me: string): Promise<WalletProof> {
    let unsub: (() => void) | null = null;
    let stopModal: (() => void) | null = null; // also removed when the wallet connects (R11)
    let wasConnected = false;
    try {
        tc.setConnectRequestParameters({ state: 'ready', value: { tonProof: payload } });
        if (tc.connected) { wasConnected = true; await tc.disconnect(); }
        const wallet = await new Promise<any>((resolve, reject) => {
            unsub = tc.onStatusChange((w) => { if (w) resolve(w); }, (err) => reject(err));
            tc.openModal().catch(reject);
            stopModal = tc.onModalStateChange((st) => {
                if (st.status === 'closed' && st.closeReason !== 'wallet-selected' && !tc.connected) { stopModal?.(); reject(new Error('closed')); }
            });
        });
        const tp = wallet?.connectItems?.tonProof;
        if (!tp || !('proof' in tp)) throw new Error('noproof');
        // Same network, and the same wallet the person trades with; a different wallet is disconnected again
        // so it isn't left connected for trading by mistake (8-AI review, part 21).
        if (wallet.account.chain && wallet.account.chain !== CHAIN_ID) { await tc.disconnect().catch(() => {}); throw new Error('Your wallet is on the wrong network. Switch it to mainnet, then connect your trading wallet again.'); }
        const signer = addrOf(wallet.account.address);
        const mine = addrOf(me);
        if (!signer || !mine || !signer.equals(mine)) { await tc.disconnect().catch(() => {}); throw new Error('Approve with the same wallet you trade with. That wallet was disconnected again: connect your trading wallet.'); }
        await whenVisible(typeof document === 'undefined' ? undefined : document);
        return { proof: tp.proof, stateInit: wallet.account.walletStateInit || undefined };
    } catch (e) {
        // Say so when this step left the trading wallet disconnected (8-AI review, part 21 debate).
        if (wasConnected && !tc.connected && e instanceof Error) (e as Error & { walletDisconnected?: boolean }).walletDisconnected = true;
        throw e;
    } finally {
        if (unsub) (unsub as () => void)();
        if (stopModal) (stopModal as () => void)();
        tc.setConnectRequestParameters(null);
    }
}

/** Locked chat (item 61): one small transaction from the person's own wallet (removing a device). */
async function walletSend(tc: ReturnType<typeof useTonConnectUI>[0], me: string, to: string, gram: string, payload: string): Promise<void> {
    const w = tc.wallet;
    const signer = addrOf(w?.account.address);
    const mine = addrOf(me);
    if (!signer || !mine || !signer.equals(mine)) throw new Error('Connect the same wallet you trade with first');
    // The chat screen only ever sends the device-removal transaction: fixed address and amount (8-AI review, part 21).
    const dest = addrOf(to);
    const revoke = addrOf(E2EE_REVOKE);
    if (!dest || !revoke || !dest.equals(revoke) || gram !== REVOKE_GRAM || !isRevokePayload(payload)) throw new Error('This transaction is not a device removal, so it was not sent.');
    await tc.sendTransaction({ network: CHAIN_ID, validUntil: Math.floor(Date.now() / 1000) + 300, messages: [{ address: to, amount: toNano(gram).toString(), payload }] });
}

export function ChatScreen({ me, target, onBack, onTerms, items, onStartEscrow, onStale }: {
    me: string; target: Target; onBack: () => void; onTerms: () => void;
    items?: ChainItemLike[]; onStartEscrow?: (s: StartEscrow) => void;
    /** Ask the app to re-read the market, e.g. the item moved into a trade we haven't seen yet. */
    onStale?: () => void;
}) {
    const { auth, sameWallet, signIn } = useChatAuth(me);
    const ready = auth.state === 'in' && (sameWallet || !me);
    const intro = useChatIntro();
    const [showIntro, setShowIntro] = useState(false);
    const [chat, setChat] = useState<ChatDetail | null>(null);
    const [error, setError] = useState('');
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);
    const [menu, setMenu] = useState(false);
    const [reporting, setReporting] = useState(false);
    const [reason, setReason] = useState('');
    const [note, setNote] = useState('');
    const [proposing, setProposing] = useState(false);
    const [pPrice, setPPrice] = useState('');
    const [pHours, setPHours] = useState<number>(24);
    const [pErr, setPErr] = useState('');
    const lastSeq = useRef(0);
    // Each Block/Unblock bumps this, so a poll that started before it can't put the old state back.
    const pollGen = useRef(0);
    // One send at a time, even if two taps land before React re-renders the button.
    const sendLock = useRef(false);
    const feed = useRef<HTMLDivElement>(null);
    const [pinErr, setPinErr] = useState('');
    const pinRef = useRef<ChatPin | undefined>(undefined);
    useEffect(() => { pinRef.current = undefined; }, [me]); // another wallet: its own pin (N8)
    /** Check a server answer against this chat's pin; null (and a stop) when it changed (D2 + R4). */
    const accept = useCallback((d: ChatDetail): ChatDetail | null => {
        let pins = pinRef.current ? null : readPins();
        if (!pinRef.current && pins === null) {
            // Damaged saved checks fail closed for this opening (round 3, ChatGPT): the person is told, and the
            // damaged list is cleared so the next opening can pin again.
            try { localStorage.removeItem(PINS_KEY); } catch { /* nothing to clear */ }
            setPinErr("Locked chat stopped: this device's saved chat checks were damaged and were reset. Nothing was sent. Close the chat and open it again; if the other person's wallet looks different from before, don't trust it.");
            return null;
        }
        const pin = pinRef.current ?? pins?.[pinKey(me, d.id)];
        let why = pinCheck(pin, d);
        if (!why && d.me && me && !sameAddr(d.me, me)) why = "Locked chat stopped: the server named a different wallet for you. Nothing was sent.";
        if (why) { setPinErr(why); return null; }
        const next = pinFrom(d, pin);
        pinRef.current = next;
        savePin(pinKey(me, d.id), next);
        return applyPin(d, next);
    }, [me]);
    const id = chat?.id ?? (target.kind === 'id' ? target.id : null);
    const [tc] = useTonConnectUI();
    const approve = useCallback((payload: string) => walletApproval(tc, payload, me), [tc, me]);
    const sendTx = useCallback((to: string, gram: string, payload: string) => walletSend(tc, me, to, gram, payload), [tc, me]);
    const locked = useLocked(chatApi, chat, approve, sendTx);
    const [devicesOpen, setDevicesOpen] = useState(false);
    const shown = useMemo(() => (chat ? locked.show(chat.messages) : []), [chat?.messages, locked.show]);

    // Open: by chat id (from the list or a link), or by item ("Message seller").
    const open = useCallback(async () => {
        setError('');
        try {
            const cid = target.kind === 'id' ? target.id : (await chatApi().open(target.item.toString())).id;
            const d = accept(await chatApi().get(cid));
            if (!d) return;
            lastSeq.current = d.messages.length ? d.messages[d.messages.length - 1].seq : 0;
            setChat(d);
        } catch (e) { setError(chatErrorText(e)); }
    }, [target.kind === 'id' ? target.id : target.item.toString(), accept]);
    useEffect(() => { if (ready) { open(); if (!intro.seen) setShowIntro(true); } }, [ready, open]);

    // New messages: ask the server every few seconds while this chat is on screen.
    const polling = useRef(false);
    const poll = useCallback(async () => {
        // One poll at a time (round 3, Perplexity N12): a slow answer can't land after a newer one.
        if (!id || document.visibilityState !== 'visible' || polling.current) return;
        polling.current = true;
        const gen = pollGen.current;
        try {
            const d = accept(await chatApi().get(id, lastSeq.current));
            if (!d) return;
            if (gen !== pollGen.current) return; // Block/Unblock happened meanwhile: this answer is out of date
            // The position only moves forward: a server answer can't send it back to re-deliver old rows.
            if (d.messages.length) lastSeq.current = Math.max(lastSeq.current, ...d.messages.map((m) => m.seq).filter(Number.isSafeInteger));
            setChat((old) => (old ? { ...d, messages: mergeMessages(old.messages, d.messages) } : d));
        } catch { /* keep what we have; the next poll tries again */ } finally { polling.current = false; }
    }, [id, accept]);
    useEffect(() => {
        if (!ready || !id) return;
        const t = setInterval(poll, POLL_MS);
        return () => clearInterval(t);
    }, [ready, id, poll]);
    useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight }); }, [chat?.messages.length]);

    // The server's item address is parsed once; a broken one never crashes the chat (it only turns trade buttons off).
    const itemAddr = useMemo(() => (chat ? addrOf(chat.item) : target.kind === 'item' ? target.item : null), [chat?.item]);
    const itemBad = !!chat && !itemAddr;
    const names = useNames(useMemo(() => (itemAddr ? [itemAddr] : []), [itemAddr]));
    const itemName = itemBad ? 'Unreadable item' : itemAddr ? nameOf(names, itemAddr) : 'Chat';

    const send = async (proposal?: string) => {
        const t = (proposal ?? text).trim();
        if (!t || !id || sending || sendLock.current) return false;
        if (pinErr) { setNote(pinErr); return false; }
        sendLock.current = true;
        setSending(true); setNote('');
        try {
            if (locked.active) {
                // Locked (item 60): sealed on this phone; the server only stores the envelope.
                const m = await locked.send(t);
                if (!proposal) setText('');
                if (!m) { setNote(`Your message waits on this phone until the ${role === 'buyer' ? 'seller' : 'buyer'} turns on locked chat. They were told.`); return true; }
                // lastSeq is NOT moved here: the other person may have written in between, and the
                // next poll must still fetch that (part 21 review). mergeMessages drops the repeat.
                setChat((c) => (c ? { ...c, messages: mergeMessages(c.messages, [m]) } : c));
                return true;
            }
            if (chat?.lockedChat) { setNote('This chat is locked. Turn on locked chat on this device to write.'); return false; }
            const r = await chatApi().send(id, t);
            if (!proposal) setText('');
            const mine: ChatMessage = { id: r.id, seq: r.seq, mine: true, text: t, at: r.at, hasLink: r.hasLink, hasAddress: r.hasAddress };
            setChat((c) => (c ? { ...c, messages: mergeMessages(c.messages, [mine]) } : c));
            return true;
        } catch (e) {
            const msg = chatErrorText(e);
            setNote(msg);
            if (proposal) setPErr(msg); // the price sheet covers the note, so show the error there too
            return false;
        } finally { sendLock.current = false; setSending(false); }
    };
    const act = async (what: 'block' | 'unblock') => {
        if (!id) return;
        setMenu(false); setNote('');
        pollGen.current++;
        try {
            await (what === 'block' ? chatApi().block(id) : chatApi().unblock(id));
            pollGen.current++;
            setChat((c) => (c ? { ...c, blockedByMe: what === 'block' } : c));
            setNote(what === 'block' ? 'Blocked. They can no longer write to you.' : 'Unblocked.');
        } catch (e) { setNote(chatErrorText(e)); }
    };
    const [showMsgs, setShowMsgs] = useState(false);
    const [reportBusy, setReportBusy] = useState(false);
    const [reportErr, setReportErr] = useState('');
    const closeReport = () => { setReporting(false); setShowMsgs(false); setReportErr(''); };
    const report = async () => {
        if (!id || reportBusy) return;
        setReportBusy(true); setReportErr('');
        try {
            // Locked chat (item 63): only if the reporter agreed, the newest messages go along with
            // their senders' signatures, so Twinseal can check who wrote them. Nothing else can read them.
            const built = locked.active && showMsgs && chat ? await locked.reportItems(chat.messages) : undefined;
            const items = built?.items;
            const attached = !!items && items.length > 0;
            // Asked to include messages but none could go along (locked chat not ready here, or none could
            // be opened): say so plainly instead of a "received" that sounds like they went (D4).
            const wanted = showMsgs && !!chat?.messages.some((m) => m.locked);
            await chatApi().report(id, reason.trim(), attached ? items : undefined);
            closeReport(); setReason('');
            setNote(wanted && !attached
                ? (built
                    // Locked chat works here, but no message could be opened: nothing checkable to attach (whole-picture review).
                    ? "We received your report, but WITHOUT the messages: none of them could be opened on this device, so there was nothing we could check. If they asked you to pay or sign outside the app, block them."
                    : 'We received your report, but WITHOUT the messages: locked chat is not ready on this device, so they could not be attached. Open the chat again and report once more to include them.')
                : built?.gaps
                    ? `Thanks. We received your report. ${built.gaps === 1 ? '1 message' : `${built.gaps} messages`} couldn't be opened on this device, so ${built.gaps === 1 ? 'it was' : 'they were'} marked as unreadable. If they asked you to pay or sign outside the app, block them.`
                    : 'Thanks. We received your report. If they asked you to pay or sign outside the app, block them.');
        } catch (e) { setReportErr(`Report not sent. ${chatErrorText(e)}`); } finally { setReportBusy(false); }
    };
    const copyLink = () => { if (id && BOT_USERNAME) navigator.clipboard?.writeText(chatLink(BOT_USERNAME, id)).then(() => setNote('Chat link copied. Only you and the other person can open it.')).catch(() => {}); setMenu(false); };

    const role = chat?.role;
    const left = Math.max(0, MAX_MESSAGE - text.length);

    // Cards from the blockchain: this item's Twinseal trades between exactly these two people.
    const pair = useMemo(() => {
        if (!chat || !me) return null;
        try {
            const mine = Address.parse(me).toRawString();
            const other = Address.parse(chat.other).toRawString();
            return { nft: Address.parse(chat.item).toRawString(), seller: chat.role === 'seller' ? mine : other, buyer: chat.role === 'buyer' ? mine : other };
        } catch { return null; }
    }, [chat?.item, chat?.other, chat?.role, me]);
    // Every verified Twinseal trade on this item (any people): needed to tell "in the seller's own listing" from "gone".
    const itemTrades = useMemo(() => (pair && items ? items.map((i) => tradeFromChain(i)).filter((t) => t.nft === pair.nft) : []), [pair, items]);
    const trades = useMemo(() => (pair ? tradesForChat(pair, itemTrades).slice(0, 3) : []), [pair, itemTrades]);
    const lastEvent = lastChainEvent(trades);

    // Ownership safety stop: read the item's current owner from the NFT itself, now and every 30 s.
    const [owner, setOwner] = useState<{ raw: string | null; at: number } | undefined>(undefined);
    const [checkNo, setCheckNo] = useState(0);
    useEffect(() => {
        if (!chat || !itemAddr) return;
        let live = true;
        let readNo = 0;
        const run = async () => {
            if (document.visibilityState !== 'visible') return;
            const no = ++readNo; // only the newest read may update the screen
            const info = await nftData(itemAddr).catch(() => null);
            if (live && no === readNo) setOwner({ raw: info ? info.owner.toRawString() : null, at: Math.floor(Date.now() / 1000) });
        };
        run();
        const t = setInterval(run, OWNER_CHECK_MS);
        // Coming back to the app re-checks at once, so an old "ok" from before the tab was hidden isn't trusted.
        const onShow = () => { if (document.visibilityState === 'visible') { setOwner(undefined); run(); } };
        document.addEventListener('visibilitychange', onShow);
        return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onShow); };
    }, [itemAddr?.toRawString(), !!chat, checkNo]);
    const hold: Holding = pair ? holding(owner === undefined ? undefined : owner.raw, pair, itemTrades) : { state: 'checking' };
    const [why, setWhy] = useState(false);
    // The item may have just gone into a brand-new Twinseal listing the app hasn't read yet: re-read once per new owner.
    const staleAsked = useRef('');
    useEffect(() => {
        if (hold.state === 'stopped' && owner?.raw && staleAsked.current !== owner.raw) { staleAsked.current = owner.raw; onStale?.(); }
    }, [hold.state, owner?.raw]);
    const listing = trades.find((t) => t.kind === 'listing' && t.open);
    // A proposal from a removed device or one that arrived out of order is never used to fill in escrow
    // (security review, 13 Dec 2026): it still shows in the chat, with its warning.
    const usable = (list: typeof shown) => list.filter(usableForDeals);
    const offerNow = latestProposal(usable(shown));
    // Messages from a removed device first seen after the removal: collapsed until tapped (H1/A2).
    const [opened, setOpened] = useState<Set<number>>(() => new Set());
    useEffect(() => { setOpened(new Set()); }, [id]); // another chat: nothing is shown open (whole-picture review)
    // Start escrow waits 3 seconds for every new price, and also when the chat, item, other person or role
    // behind it changes, so a last-second change can't catch a tap meant for something else (part 21 review).
    // The key is compared in the same render, so there is no frame where a new price is already tappable.
    const armKey = offerNow && chat ? `${chat.id}|${chat.item}|${chat.other}|${role}|${offerNow.seq}:${offerNow.gram}` : '';
    const firstKey = useRef<string | null>(null);
    if (firstKey.current === null && chat) firstKey.current = armKey; // the price shown when the chat opens is ready at once ('' if none)
    const [armedFor, setArmedFor] = useState('');
    useEffect(() => {
        if (!armKey) return;
        const t = setTimeout(() => setArmedFor(armKey), armKey === firstKey.current ? 0 : ESCROW_ARM_MS);
        return () => clearTimeout(t);
    }, [armKey]);
    const escrowReady = !!armKey && (armedFor === armKey || armKey === firstKey.current);
    const aboveListing = !!(offerNow && listing && role === 'buyer' && toNanoSafe(offerNow.gram) > listing.priceNano);

    const openPropose = () => {
        setPErr(''); setPHours(24);
        setPPrice(offerNow?.gram ?? (listing ? gramText(listing.priceNano) : ''));
        setProposing(true);
    };
    const chips: { gram: string; label: string }[] = [];
    const addChip = (gram: string, label: string) => { if (Number(gram) > 0 && !chips.some((c) => c.gram === gram)) chips.push({ gram, label }); };
    if (listing) {
        addChip(gramText(listing.priceNano), 'listed'); // the exact listed price, never rounded
        addChip(niceGram((listing.priceNano * 95n) / 100n), '−5%');
        addChip(niceGram((listing.priceNano * 90n) / 100n), '−10%');
    }
    if (offerNow) addChip(offerNow.gram, 'last');
    const sendProposal = async () => {
        const g = cleanGram(pPrice);
        if (typeof g !== 'string') return setPErr(g.error);
        if (await send(formatProposal(g, pHours))) setProposing(false);
    };
    const giftLine = useGiftOrigin(itemAddr);
    const [tapCheck, setTapCheck] = useState(false);
    // A ref, not state: two fast taps can't both get past it before the button turns off (part 23B, ChatGPT).
    const escrowLock = useRef(false);
    // What the screen shows right now, read again after the blockchain check, which takes a moment (part 23B).
    const live = useRef({ key: '', ready: false, pin: '', shown });
    live.current = { key: armKey, ready: escrowReady, pin: pinErr, shown };
    // Leaving the chat while the item is checked opens nothing afterwards (part 23B round 2, Meta).
    const gone = useRef(false);
    useEffect(() => { gone.current = false; return () => { gone.current = true; }; }, []);
    const startEscrow = async () => {
        // A pin stop stops everything here, Start escrow included, until the chat is opened again (whole-picture review).
        if (pinErr) { setNote(pinErr); return; }
        if (!chat || !offerNow || !onStartEscrow || !role || hold.state !== 'ok' || !escrowReady) return;
        if (tapCheck || escrowLock.current || !pair) return;
        // Checked again at the moment of the tap: the proposal may have expired while the screen sat still.
        const now = latestProposal(usable(shown));
        if (!now || now.seq !== offerNow.seq || now.gram !== offerNow.gram) { setNote('That proposal has expired or changed. Nothing was opened. Check the latest price above.'); return; }
        const other = addrOf(chat.other);
        if (!itemAddr || !other) { setNote("This chat's item or address can't be read, so Start escrow is off."); return; }
        const tapKey = armKey; // chat, item, other person, role and the exact proposal that was tapped
        // And who holds the item, read fresh from the blockchain at the tap (8-AI review, part 21 debate).
        escrowLock.current = true;
        setTapCheck(true);
        try {
            const info = await nftData(itemAddr).catch(() => null);
            if (gone.current) return;
            const raw = info ? info.owner.toRawString() : null;
            setOwner({ raw, at: Math.floor(Date.now() / 1000) });
            if (holding(raw, pair, itemTrades).state !== 'ok') { setNote(raw === null ? "Couldn't read who holds the item just now. Nothing was opened. Try again." : 'The item just moved. Nothing was opened.'); return; }
            // Anything that changed while the blockchain answered (a new price, another chat, a pin stop) wins.
            if (live.current.pin) { setNote(live.current.pin); return; }
            if (live.current.key !== tapKey || !live.current.ready) { setNote('The proposal changed while the item was checked. Nothing was opened. Check the latest price above.'); return; }
            // Expiry alone may not re-render, so the proposal is read again at this moment (part 23B round 2, ChatGPT).
            const again = latestProposal(usable(live.current.shown));
            if (!again || again.seq !== now.seq || again.gram !== now.gram) { setNote('That proposal has expired or changed. Nothing was opened. Check the latest price above.'); return; }
        } finally { escrowLock.current = false; setTapCheck(false); }
        onStartEscrow({ role, nft: itemAddr, other, gram: now.gram });
    };
    return (
        <div className="chatwrap">
            <div className="chathead">
                <button className="iconbtn" aria-label="Back" onClick={onBack}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
                <Monogram name={itemName} size={38} picSize={44} nft={chat?.item ?? (target.kind === 'item' ? target.item : null)} />
                <div className="grow">
                    <div className="row left nowrap"><b className="ellipsis">{itemName}</b>{role && <span className={'pill ' + (role === 'buyer' ? 'blue' : 'green')}>{role === 'buyer' ? 'Buying' : 'Selling'}</span>}{locked.active && <span className="pill lockpill" title="Locked on your devices"><LockIcon />Locked</span>}</div>
                    {chat && <div className="small muted">{role === 'buyer' ? 'Seller' : 'Buyer'} {shortAddr(chat.other)}</div>}
                </div>
                <button className="iconbtn" aria-label="Chat safety and privacy" onClick={() => setShowIntro(true)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg></button>
                <button className="iconbtn" aria-label="More: block, report" aria-expanded={menu} disabled={!chat} onClick={() => setMenu(!menu)}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg></button>
            </div>
            {menu && chat && (
                <div className="chatmenu" role="menu">
                    <button role="menuitem" onClick={() => act(chat.blockedByMe ? 'unblock' : 'block')}>{chat.blockedByMe ? 'Unblock' : 'Block'} {role === 'buyer' ? 'seller' : 'buyer'}</button>
                    <button role="menuitem" onClick={() => { setMenu(false); setReportErr(''); setReporting(true); }}>Report</button>
                    {locked.active && <button role="menuitem" onClick={() => { setMenu(false); setDevicesOpen(true); }}>Devices</button>}
                    {BOT_USERNAME && <button role="menuitem" onClick={copyLink}>Copy chat link</button>}
                </div>
            )}
            <div className="safetyline small"><ShieldIcon /> Staff never ask you to send GRAM. Chat messages can't move money.</div>
            <GiftOriginLine line={giftLine} />
            {itemBad && <div className="warnc small" role="alert">This chat's item address can't be read. Start escrow is off. Don't send anything based on this chat.</div>}
            {ready && chat && hold.state === 'stopped' && (
                <div className="stopcard" role="alert">
                    <div className="stoptitle"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M8 8l8 8" /></svg>
                        {hold.why === 'other-deal'
                            ? (role === 'buyer' ? `Stopped: the seller locked ${itemName} in a deal with someone else` : `Stopped: ${itemName} is locked in your deal with someone else`)
                            : (role === 'buyer' ? `Stopped: the seller no longer holds ${itemName}` : `Stopped: ${itemName} is no longer in your wallet`)}</div>
                    <div className="small">{role === 'buyer'
                        ? `The blockchain shows it is no longer with the seller (checked ${owner ? clock(owner.at) : 'just now'}). Start escrow is off, so you don't lock GRAM for an item they can't deliver.`
                        : `The blockchain shows it is no longer with you (checked ${owner ? clock(owner.at) : 'just now'}). Start escrow is off. If the item comes back to this wallet, it turns on again by itself.`}</div>
                    {role === 'buyer' && <div className="small muted2">This check sent nothing from your wallet. GRAM already in an offer or deal stays in that contract and comes back under its rules. If the seller says "just pay me directly", don't.</div>}
                </div>
            )}
            {ready && chat && (
                <div className="chainstatus small muted" aria-live="polite">
                    {lastEvent ? <>Last confirmed blockchain event: {lastEvent.text} (created {clock(lastEvent.at)})</> : 'No Twinseal trade on the blockchain yet between you two for this item.'}
                    {owner && <> · item checked {clock(owner.at)}</>}
                </div>
            )}

            {!ready ? (
                <div className="chatbody"><SignInCard auth={auth} sameWallet={sameWallet} onSignIn={signIn} me={me} />{!me && <p className="muted">Connect your wallet first (top right).</p>}</div>
            ) : error ? (
                <div className="chatbody"><div className="warnc" role="alert">{error}</div><button className="ghost" onClick={open}>Try again</button></div>
            ) : !chat ? (
                <div className="chatbody"><p className="muted">Opening chat…</p></div>
            ) : (<>
                <div className="chatfeed" ref={feed} aria-live="polite">
                    <div className="sysline">Messages are just words. Only On-chain cards are real, and nothing moves until you sign in your wallet.</div>
                    {trades.map((t) => <ChainCard key={t.address} t={t} />)}
                    <OlderMessages v={locked} chat={chat} otherName={role === 'buyer' ? 'Seller' : 'Buyer'} api={chatApi} />
                    <LegacyNotice chat={chat} otherName={role === 'buyer' ? 'Seller' : 'Buyer'} />
                    {!chat.messages.length && <div className="sysline">{role === 'buyer' ? 'Say hello, ask a question, or suggest a price. The seller sees this chat once you write.' : 'No messages yet.'}</div>}
                    {shown.map((m) => {
                        if (m.problem) return <div key={m.seq} className={'bubble ' + (m.mine ? 'me' : 'them') + ' lockedprob'}><span className="btext small">{m.problem}</span><span className="btime">{m.at ? clock(m.at) : ''}</span></div>;
                        if (isAfterRemoval(m.lockedFlags)) {
                            const label = afterRemovalLabel(m.lockedRemovedAt, m.lockedFlags);
                            if (!opened.has(m.seq)) return (
                                <div key={m.seq} className={'bubble ' + (m.mine ? 'me' : 'them') + ' lockedprob'}>
                                    <span className="btext small">{label}</span>
                                    <button className="link small" onClick={() => setOpened((o) => new Set(o).add(m.seq))}>Show the message</button>
                                    <span className="btime">{clock(m.at)}</span>
                                </div>
                            );
                            return (
                                <div key={m.seq} className={'bubble ' + (m.mine ? 'me' : 'them') + ' lockedprob'}>
                                    <span className="linkwarn" role="note">{label} Start escrow does not use it.</span>
                                    <span className="btext">{m.text}</span>
                                    <span className="btime">{clock(m.at)}</span>
                                </div>
                            );
                        }
                        const p = parseProposal(m.text);
                        if (p) return (
                            <div key={m.seq} className="stack tight">
                                <ProposalCard m={m} role={role} gram={p.gram} hours={p.hours} />
                                {m.lockedFlags?.includes('out-of-order') && <span className="linkwarn">This locked proposal arrived out of order. Start escrow does not use it.</span>}
                                {m.lockedFlags?.includes('removed-device') && <span className="linkwarn">Sent from a device the sender has since removed. Start escrow does not use it.</span>}
                            </div>
                        );
                        return (
                        <div key={m.seq} className={'bubble ' + (m.mine ? 'me' : 'them')}>
                            <span className="btext">{m.text}</span>
                            <span className="btime">{clock(m.at)}{m.mine && chat.theyReadUpTo >= m.seq ? ' · read' : ''}</span>
                            {m.hasAddress && !m.mine && <span className="linkwarn">Never send GRAM or an item straight to an address from chat, even one that looks like a Twinseal escrow. Only Start escrow protects you.</span>}
                            {m.hasLink && !m.mine && <span className="linkwarn">Careful with links. Never connect your wallet or sign on another site.</span>}
                            {m.lockedFlags?.includes('out-of-order') && <span className="linkwarn">This locked message arrived out of order.</span>}
                            {m.lockedFlags?.includes('removed-device') && <span className="linkwarn">Sent from a device the sender has since removed.</span>}
                        </div>
                        );
                    })}
                    <LockedPanel v={locked} role={role} />
                </div>
                {pinErr && <div className="warnc small" role="alert">{pinErr}</div>}
                {note && <div className="small chatnote" role="status">{note}</div>}
                {chat.paused ? (
                    <div className="chatbar small muted center">Chat is paused for maintenance. Your trades are not affected.</div>
                ) : chat.blockedByMe ? (
                    <div className="chatbar small muted center">You blocked this person. <button className="link" onClick={() => act('unblock')}>Unblock</button></div>
                ) : (<>
                    {offerNow && onStartEscrow && (hold.state === 'ok' && role === 'seller' && hold.where === 'listing' ? (
                        // The seller's item sits in their own listing, so a private deal can't take it yet.
                        <div className="escrowbar">
                            <button className="btn" disabled>Cancel your listing first</button>
                            <div className="small muted center">{itemName} is listed{listing ? ` at ${gramText(listing.priceNano)} GRAM` : ''}, so the listing holds it. To sell it to this buyer at {offerNow.gram} GRAM, cancel the listing in My trades (it comes back to your wallet), then tap Start escrow here. Or the buyer can buy it at the listed price.</div>
                        </div>
                    ) : hold.state === 'ok' ? (
                        <div className="escrowbar">
                            <button className="btn lockbtn" disabled={!escrowReady || tapCheck || !!pinErr} onClick={startEscrow}><LockIcon />{tapCheck ? 'Checking the item…' : `Start escrow at ${offerNow.gram} GRAM`}</button>
                            {role === 'buyer' && hold.state === 'ok' && hold.where === 'listing' && <div className="small muted center">The seller's listing holds this item, so your offer can only complete after they cancel the listing and accept. You can withdraw your offer any time in My trades{listing ? `, or buy the listing now at ${gramText(listing.priceNano)} GRAM` : ''}.</div>}
                            {aboveListing && listing && <div className="small warnc center">That is more than the listed price ({gramText(listing.priceNano)} GRAM). Buying the listing costs less.</div>}
                            <div className="small muted center">{role === 'buyer'
                                ? 'Opens the offer form, filled in. You confirm in your wallet.'
                                : 'Opens the private deal form, filled in. You confirm in your wallet.'}</div>
                        </div>
                    ) : hold.state === 'stopped' ? (
                        <div className="escrowbar">
                            <button className="btn" disabled>Start escrow is off</button>
                            <div className="small muted center"><button className="link" aria-expanded={why} onClick={() => setWhy(!why)}>Why did this stop?</button> · <button className="link" onClick={() => { setReportErr(''); setReporting(true); }}>Report {role === 'buyer' ? 'seller' : 'buyer'}</button></div>
                            {why && <div className="small muted2">Before a trade starts, Twinseal checks on the blockchain that the seller still holds the item: in their wallet, in their own Twinseal listing, or in a private deal with you. Right now it is somewhere else. Chat messages can't change this check.</div>}
                        </div>
                    ) : (
                        <div className="escrowbar">
                            <button className="btn" disabled>{hold.state === 'checking' ? 'Checking who holds the item…' : 'Start escrow is waiting'}</button>
                            {hold.state === 'unknown' && <div className="small muted center">Couldn't read the blockchain just now. <button className="link" onClick={() => setCheckNo((n) => n + 1)}>Check again</button></div>}
                        </div>
                    ))}
                    <form className="chatbar" onSubmit={(e) => { e.preventDefault(); send(); }}>
                        <button type="button" className="iconbtn plusbtn" aria-label="Suggest a price" onClick={openPropose}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
                        <label className="sr" htmlFor="chatmsg">Message</label>
                        <textarea id="chatmsg" className="chatin" rows={1} placeholder="Message" maxLength={MAX_MESSAGE} value={text}
                            onChange={(e) => setText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
                        <button type="submit" className="sendbtn" aria-label="Send" disabled={!text.trim() || sending}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7" /></svg></button>
                        {left < 200 && <span className="small muted counter">{left}</span>}
                    </form>
                </>)}
            </>)}

            {devicesOpen && locked.active && <DevicesSheet v={locked} api={chatApi} sendTx={sendTx} onClose={() => setDevicesOpen(false)} />}
            {reporting && (
                <div className="modal" role="dialog" aria-modal="true" aria-label="Report this chat" onClick={() => { if (!reportBusy) closeReport(); }}>
                    <div className="sheet" onClick={(e) => e.stopPropagation()}>
                        <div className="grab" />
                        <h2 className="h2">Report this chat</h2>
                        <div className="small muted2">Tell us what happened, for example "asked me to pay outside the app". Reporting does not block them; use Block for that.</div>
                        <label className="sr" htmlFor="reason">What happened</label>
                        <textarea id="reason" className="chatin" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                        {locked.active && (
                            <label className="checkrow small">
                                <input type="checkbox" checked={showMsgs} onChange={(e) => setShowMsgs(e.target.checked)} />
                                <span><b>Show Twinseal the messages of this chat.</b> This chat is locked, so we can't read it unless you share it. Your phone sends the newest messages (up to 200) with each writer's signature, so we can check who really wrote them. This will be shown to Twinseal.</span>
                            </label>
                        )}
                        {reportErr && <div className="warnc small" role="alert">{reportErr}</div>}
                        <div className="row"><button className="ghost" disabled={reportBusy} onClick={closeReport}>Cancel</button><button className="btn" disabled={reportBusy} onClick={report}>{reportBusy ? 'Sending…' : 'Send report'}</button></div>
                    </div>
                </div>
            )}
            {proposing && (
                <div className="modal" role="dialog" aria-modal="true" aria-label="Suggest a price" onClick={() => setProposing(false)}>
                    <div className="sheet" onClick={(e) => e.stopPropagation()}>
                        <div className="grab" />
                        <h2 className="h2">Suggest a price</h2>
                        <div className="small muted2">This is just talk. Nothing is locked and no GRAM moves. A trade only starts when one of you signs in the wallet.</div>
                        {listing && <div className="small muted">Listed on the blockchain at <b>{gramText(listing.priceNano)} GRAM</b></div>}
                        <label className="field"><span className="lbl">Price (GRAM)</span>
                            <input inputMode="decimal" value={pPrice} onChange={(e) => { setPPrice(e.target.value); setPErr(''); }} placeholder="e.g. 400" /></label>
                        {chips.length > 0 && <div className="chips" role="group" aria-label="Quick prices">{chips.map((c) => (
                            <button key={c.gram} type="button" className={'chip' + (pPrice === c.gram ? ' on' : '')} aria-pressed={pPrice === c.gram} onClick={() => { setPPrice(c.gram); setPErr(''); }}>
                                {c.gram} GRAM <span className="muted">({c.label})</span></button>))}</div>}
                        <div className="lbl">Valid for</div>
                        <div className="chips" role="group" aria-label="Valid for">{PROPOSAL_HOURS.map((h) => (
                            <button key={h} type="button" className={'chip' + (pHours === h ? ' on' : '')} aria-pressed={pHours === h} onClick={() => setPHours(h)}>{h}h</button>))}</div>
                        {pErr && <div className="warnc small">{pErr}</div>}
                        <div className="row"><button className="ghost" onClick={() => setProposing(false)}>Cancel</button><button className="btn" disabled={sending} onClick={sendProposal}>Send proposal</button></div>
                    </div>
                </div>
            )}
            {showIntro && <BeforeYouChat onClose={() => { intro.done(); setShowIntro(false); }} onTerms={() => { intro.done(); setShowIntro(false); onTerms(); }} />}
        </div>
    );
}
