// Deal chat screens: chat list, one chat, "Before you chat" sheet, block / report.
// Chat is only words. It can never move GRAM or items: only the user's wallet can, after
// they check and sign in the app's normal screens.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Address } from '@ton/core';
import { useTonConnectUI } from '@tonconnect/ui-react';
import { BOT_USERNAME, CHAT_API, CHAIN_ID } from '../config';
import {
    ChatClient, ChatDetail, ChatMessage, ChatSummary, MAX_MESSAGE, POLL_MS, chatClient, chatErrorText,
    chatLink, clock, mergeMessages, shortAddr,
} from '../chatCore';
import { Monogram, nameOf, useNames } from './common';
import { inTelegram } from '../tg';

export const chatEnabled = () => !!CHAT_API;

let client: ChatClient | null = null;
export function chatApi(): ChatClient {
    if (!client) {
        client = chatClient(CHAT_API, () => (window as any).Telegram?.WebApp?.initData || '', (url, init) => fetch(url, init));
    }
    return client;
}

const SEEN_KEY = 'twinseal_chat_intro_v1';

// ---------- wallet sign-in for chat (TON Connect ton_proof) ----------
export type ChatAuth = { state: 'checking' | 'out' | 'signing' | 'in' | 'off'; wallet: string | null; error: string };

/**
 * Chat needs to know which wallet you are. Your wallet signs a one-time code (no
 * transaction, nothing is sent, no cost). That needs a fresh wallet connection, so
 * the wallet reconnects once.
 */
export function useChatAuth(me: string) {
    const [tc] = useTonConnectUI();
    const [auth, setAuth] = useState<ChatAuth>({ state: chatEnabled() ? 'checking' : 'off', wallet: null, error: '' });
    const check = useCallback(async () => {
        if (!chatEnabled()) return;
        if (!inTelegram()) { setAuth({ state: 'out', wallet: null, error: 'Open Twinseal inside Telegram to use chat.' }); return; }
        try {
            const r = await chatApi().me();
            setAuth({ state: r.wallet ? 'in' : 'out', wallet: r.wallet, error: '' });
        } catch (e) { setAuth({ state: 'out', wallet: null, error: chatErrorText(e) }); }
    }, []);
    useEffect(() => { check(); }, [check]);

    // The chat wallet must be the wallet connected for trading, or chat would show
    // trades of one wallet and talk as another.
    const sameWallet = !!me && !!auth.wallet && Address.parse(me).equals(Address.parse(auth.wallet));

    const signIn = useCallback(async () => {
        setAuth((a) => ({ ...a, state: 'signing', error: '' }));
        let unsub: (() => void) | null = null;
        try {
            const { payload } = await chatApi().proofPayload();
            tc.setConnectRequestParameters({ state: 'ready', value: { tonProof: payload } });
            if (tc.connected) await tc.disconnect();
            const wallet = await new Promise<any>((resolve, reject) => {
                unsub = tc.onStatusChange((w) => { if (w) resolve(w); }, (err) => reject(err));
                tc.openModal().catch(reject);
                // If the user closes the wallet list without choosing, stop waiting.
                const stop = tc.onModalStateChange((s) => {
                    if (s.status === 'closed' && s.closeReason !== 'wallet-selected' && !tc.connected) { stop(); reject(new Error('closed')); }
                });
            });
            const tp = wallet?.connectItems?.tonProof;
            if (!tp || !('proof' in tp)) throw new Error('noproof');
            const r = await chatApi().link(wallet.account.address, tp.proof, wallet.account.chain ?? CHAIN_ID);
            setAuth({ state: 'in', wallet: r.wallet, error: '' });
        } catch (e: any) {
            const msg = e?.message === 'closed' ? 'Nothing was signed. The wallet list was closed.'
                : e?.message === 'noproof' ? 'Your wallet connected but did not sign the chat code. Try again, or try another wallet app.'
                : e instanceof Error && !(e as any).status ? 'Nothing was signed. Your wallet closed before signing. Try again.'
                : chatErrorText(e);
            setAuth((a) => ({ ...a, state: a.wallet ? 'in' : 'out', error: msg }));
        } finally {
            if (unsub) (unsub as () => void)();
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
                <div className="small muted">Four things to know. You'll see this once. Tap (i) to read it again.</div>
                {point(1, 'good', "Chat can't move money.", 'Only your wallet can, after you check and sign.')}
                {point(2, 'good', 'Staff never appear here.', 'We never ask you to send GRAM or sign anything outside the app. Anyone who does is a scammer.')}
                {point(3, 'warn', 'Not end-to-end encrypted.', 'Only you and the other person see this chat in the app, but our server can technically access messages.')}
                {point(4, 'warn', 'Kept 90 days.', 'Messages are deleted 90 days after the deal closes.')}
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
    const load = useCallback(async () => {
        if (!enabled) return;
        try { setChats((await chatApi().list()).chats); setError(''); } catch (e) { setError(chatErrorText(e)); } finally { setLoaded(true); }
    }, [enabled]);
    useEffect(() => {
        load();
        if (!enabled) return;
        const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000);
        return () => clearInterval(t);
    }, [load, enabled]);
    const unread = chats.reduce((n, c) => n + (c.unread ?? 0), 0);
    return { chats, error, loaded, load, unread };
}

export function ChatList({ me, list, onOpen, onBack, onTerms }: { me: string; list: ReturnType<typeof useChatList>; onOpen: (id: string) => void; onBack: () => void; onTerms: () => void }) {
    const { auth, sameWallet, signIn } = useChatAuth(me);
    const ready = auth.state === 'in' && (sameWallet || !me);
    useEffect(() => { if (ready) list.load(); }, [ready]);
    const nfts = useMemo(() => list.chats.map((c) => Address.parse(c.item)), [list.chats.map((c) => c.id).join(',')]);
    const names = useNames(nfts);
    return (
        <div className="stack">
            <div className="bar"><button className="back" aria-label="Back" onClick={onBack}>‹</button>Chats</div>
            <div className="safetyline small"><ShieldIcon /> Staff never ask you to send GRAM. Chat can't move money.</div>
            {!me && <p className="muted">Connect your wallet to see your chats.</p>}
            {me && !ready && <SignInCard auth={auth} sameWallet={sameWallet} onSignIn={signIn} me={me} />}
            {ready && list.error && <div className="warnc small" role="alert">{list.error} <button className="link" onClick={list.load}>Try again</button></div>}
            {ready && list.loaded && !list.chats.length && !list.error && (
                <div className="card stack center">
                    <b>No chats yet</b>
                    <div className="small muted2">Open a listing in the Market and tap "Message seller" to ask a question or agree a price. Sellers see your chat once you write.</div>
                </div>
            )}
            {ready && list.chats.map((c) => {
                const n = nameOf(names, Address.parse(c.item));
                return (
                    <button key={c.id} className="card chatrow" onClick={() => onOpen(c.id)}>
                        <Monogram name={n} size={40} />
                        <span className="grow left">
                            <span className="row"><b className="ellipsis">{n}</b><span className="small muted">{c.lastAt ? clock(c.lastAt) : ''}</span></span>
                            <span className="row"><span className="small muted2 ellipsis">{c.preview || 'No messages yet'}</span>
                                {(c.unread ?? 0) > 0 && <span className="badgecount static" aria-label={`${c.unread} unread`}>{c.unread}</span>}</span>
                            <span className={'pill ' + (c.role === 'buyer' ? 'blue' : 'green')}>{c.role === 'buyer' ? 'Buying' : 'Selling'}</span>
                        </span>
                    </button>
                );
            })}
            <button className="link" onClick={onTerms}>How chat works and what we keep</button>
        </div>
    );
}

// ---------- one chat ----------
function ShieldIcon() {
    return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--ok)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /></svg>;
}

type Target = { kind: 'id'; id: string } | { kind: 'item'; item: Address };

export function ChatScreen({ me, target, onBack, onTerms }: { me: string; target: Target; onBack: () => void; onTerms: () => void }) {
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
    const lastSeq = useRef(0);
    const feed = useRef<HTMLDivElement>(null);
    const id = chat?.id ?? (target.kind === 'id' ? target.id : null);

    // Open: by chat id (from the list or a link), or by item ("Message seller").
    const open = useCallback(async () => {
        setError('');
        try {
            const cid = target.kind === 'id' ? target.id : (await chatApi().open(target.item.toString())).id;
            const d = await chatApi().get(cid);
            lastSeq.current = d.messages.length ? d.messages[d.messages.length - 1].seq : 0;
            setChat(d);
        } catch (e) { setError(chatErrorText(e)); }
    }, [target.kind === 'id' ? target.id : target.item.toString()]);
    useEffect(() => { if (ready) { open(); if (!intro.seen) setShowIntro(true); } }, [ready, open]);

    // New messages: ask the server every few seconds while this chat is on screen.
    const poll = useCallback(async () => {
        if (!id || document.visibilityState !== 'visible') return;
        try {
            const d = await chatApi().get(id, lastSeq.current);
            if (d.messages.length) lastSeq.current = d.messages[d.messages.length - 1].seq;
            setChat((old) => (old ? { ...d, messages: mergeMessages(old.messages, d.messages) } : d));
        } catch { /* keep what we have; the next poll tries again */ }
    }, [id]);
    useEffect(() => {
        if (!ready || !id) return;
        const t = setInterval(poll, POLL_MS);
        return () => clearInterval(t);
    }, [ready, id, poll]);
    useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight }); }, [chat?.messages.length]);

    const names = useNames(useMemo(() => (chat ? [Address.parse(chat.item)] : target.kind === 'item' ? [target.item] : []), [chat?.item]));
    const itemName = chat ? nameOf(names, Address.parse(chat.item)) : target.kind === 'item' ? nameOf(names, target.item) : 'Chat';

    const send = async () => {
        const t = text.trim();
        if (!t || !id || sending) return;
        setSending(true); setNote('');
        try {
            const r = await chatApi().send(id, t);
            setText('');
            const mine: ChatMessage = { id: r.id, seq: r.seq, mine: true, text: t, at: r.at, hasLink: r.hasLink };
            setChat((c) => (c ? { ...c, messages: mergeMessages(c.messages, [mine]) } : c));
            lastSeq.current = Math.max(lastSeq.current, r.seq);
        } catch (e) { setNote(chatErrorText(e)); } finally { setSending(false); }
    };
    const act = async (what: 'block' | 'unblock') => {
        if (!id) return;
        setMenu(false); setNote('');
        try {
            await (what === 'block' ? chatApi().block(id) : chatApi().unblock(id));
            setChat((c) => (c ? { ...c, blockedByMe: what === 'block' } : c));
            setNote(what === 'block' ? 'Blocked. They can no longer write to you.' : 'Unblocked.');
        } catch (e) { setNote(chatErrorText(e)); }
    };
    const report = async () => {
        if (!id) return;
        try { await chatApi().report(id, reason.trim()); setReporting(false); setReason(''); setNote('Thanks. We received your report. If they asked you to pay or sign outside the app, block them.'); }
        catch (e) { setNote(chatErrorText(e)); }
    };
    const copyLink = () => { if (id && BOT_USERNAME) navigator.clipboard?.writeText(chatLink(BOT_USERNAME, id)).then(() => setNote('Chat link copied. Only you and the other person can open it.')).catch(() => {}); setMenu(false); };

    const role = chat?.role;
    const left = Math.max(0, MAX_MESSAGE - text.length);
    return (
        <div className="chatwrap">
            <div className="chathead">
                <button className="iconbtn" aria-label="Back" onClick={onBack}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg></button>
                <Monogram name={itemName} size={38} />
                <div className="grow">
                    <div className="row left nowrap"><b className="ellipsis">{itemName}</b>{role && <span className={'pill ' + (role === 'buyer' ? 'blue' : 'green')}>{role === 'buyer' ? 'Buying' : 'Selling'}</span>}</div>
                    {chat && <div className="small muted">{role === 'buyer' ? 'Seller' : 'Buyer'} {shortAddr(chat.other)}</div>}
                </div>
                <button className="iconbtn" aria-label="Chat safety and privacy" onClick={() => setShowIntro(true)}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg></button>
                <button className="iconbtn" aria-label="More: block, report" aria-expanded={menu} disabled={!chat} onClick={() => setMenu(!menu)}><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="12" cy="19" r="1.8" /></svg></button>
            </div>
            {menu && chat && (
                <div className="chatmenu" role="menu">
                    <button role="menuitem" onClick={() => act(chat.blockedByMe ? 'unblock' : 'block')}>{chat.blockedByMe ? 'Unblock' : 'Block'} {role === 'buyer' ? 'seller' : 'buyer'}</button>
                    <button role="menuitem" onClick={() => { setMenu(false); setReporting(true); }}>Report</button>
                    {BOT_USERNAME && <button role="menuitem" onClick={copyLink}>Copy chat link</button>}
                </div>
            )}
            <div className="safetyline small"><ShieldIcon /> Staff never ask you to send GRAM. Chat can't move money.</div>

            {!ready ? (
                <div className="chatbody"><SignInCard auth={auth} sameWallet={sameWallet} onSignIn={signIn} me={me} />{!me && <p className="muted">Connect your wallet first (top right).</p>}</div>
            ) : error ? (
                <div className="chatbody"><div className="warnc" role="alert">{error}</div><button className="ghost" onClick={open}>Try again</button></div>
            ) : !chat ? (
                <div className="chatbody"><p className="muted">Opening chat…</p></div>
            ) : (<>
                <div className="chatfeed" ref={feed} aria-live="polite">
                    <div className="sysline">Messages are just words. Prices and trades only count once they are on the blockchain and you sign in your wallet.</div>
                    {!chat.messages.length && <div className="sysline">{role === 'buyer' ? 'Say hello, ask a question, or suggest a price. The seller sees this chat once you write.' : 'No messages yet.'}</div>}
                    {chat.messages.map((m) => (
                        <div key={m.seq} className={'bubble ' + (m.mine ? 'me' : 'them')}>
                            <span className="btext">{m.text}</span>
                            <span className="btime">{clock(m.at)}{m.mine && chat.theyReadUpTo >= m.seq ? ' · read' : ''}</span>
                            {m.hasLink && !m.mine && <span className="linkwarn">Careful with links. Never connect your wallet or sign on another site.</span>}
                        </div>
                    ))}
                </div>
                {note && <div className="small chatnote" role="status">{note}</div>}
                {chat.paused ? (
                    <div className="chatbar small muted center">Chat is paused for maintenance. Your trades are not affected.</div>
                ) : chat.blockedByMe ? (
                    <div className="chatbar small muted center">You blocked this person. <button className="link" onClick={() => act('unblock')}>Unblock</button></div>
                ) : (
                    <form className="chatbar" onSubmit={(e) => { e.preventDefault(); send(); }}>
                        <label className="sr" htmlFor="chatmsg">Message</label>
                        <textarea id="chatmsg" className="chatin" rows={1} placeholder="Message" maxLength={MAX_MESSAGE} value={text}
                            onChange={(e) => setText(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
                        <button type="submit" className="sendbtn" aria-label="Send" disabled={!text.trim() || sending}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M12 5l7 7-7 7" /></svg></button>
                        {left < 200 && <span className="small muted counter">{left}</span>}
                    </form>
                )}
            </>)}

            {reporting && (
                <div className="modal" role="dialog" aria-modal="true" aria-label="Report this chat" onClick={() => setReporting(false)}>
                    <div className="sheet" onClick={(e) => e.stopPropagation()}>
                        <div className="grab" />
                        <h2 className="h2">Report this chat</h2>
                        <div className="small muted2">Tell us what happened, for example "asked me to pay outside the app". Reporting does not block them; use Block for that.</div>
                        <label className="sr" htmlFor="reason">What happened</label>
                        <textarea id="reason" className="chatin" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                        <div className="row"><button className="ghost" onClick={() => setReporting(false)}>Cancel</button><button className="btn" onClick={report}>Send report</button></div>
                    </div>
                </div>
            )}
            {showIntro && <BeforeYouChat onClose={() => { intro.done(); setShowIntro(false); }} onTerms={() => { intro.done(); setShowIntro(false); onTerms(); }} />}
        </div>
    );
}
