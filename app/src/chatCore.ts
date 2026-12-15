// Deal chat: talking to the chat server. No Vite or React here, so the tests can use it
// against the real server code. The chat server can never move GRAM or items.

export interface ChatSummary {
    id: string;
    item: string;        // NFT address (friendly form)
    collection: string;
    listing: string | null;
    role: 'buyer' | 'seller';
    other: string;       // the other person's wallet
    createdAt: number;
    lastAt: number;
    unread?: number;
    preview?: string | null; // null: unchanged since the "since" the app passed (keep the old one)
    archived?: boolean;  // no new message for 30 days: shown under "Archived", still readable
}
export interface ChatMessage {
    id: string; seq: number; mine: boolean; text: string; at: number; hasLink: boolean; hasAddress?: boolean;
    /** Locked (end-to-end encrypted) message: the server sends the envelope; the app opens it and fills text. */
    locked?: boolean; envelope?: string;
    /** Locked message that failed a check on this phone (never shown as text). */
    problem?: string;
    lockedFlags?: string[];
    /** When the sending device was removed (seconds), for the "after removal" label (item 67 review, H1/A2). */
    lockedRemovedAt?: number;
}
export type PairRequestRow = {
    card: { signPk: string; boxPk: string; kind: 'phone' | 'desktop'; name: string }; at: number;
    rid: string; commit: string; sig: string; time: number; n2?: string; approver?: string; n1?: string;
};
export interface LockedAck { mine: boolean; ack: string; sig: string; at: number }
export interface ChatDetail extends ChatSummary {
    messages: ChatMessage[]; theyReadUpTo: number; blockedByMe: boolean; paused: boolean;
    // Only when the server's locked-chat switch is on:
    lockedChat?: boolean; me?: string; otherRaw?: string; acks?: LockedAck[]; theyWaitForMe?: boolean; iWait?: boolean;
    /** Item 64: when old (server-readable) messages move into a locked section; and whether mine exists. */
    legacyNotice?: number; legacySection?: boolean;
}
export interface TonProofItem { timestamp: number; domain: { lengthBytes: number; value: string }; payload: string; signature: string }

export class ChatError extends Error {
    constructor(public status: number, message: string, public code?: string) { super(message); }
}

export type ChatAccess = 'checking' | 'yes' | 'no';

/**
 * Should this person see chat at all? While chat is in its testing phase the server only lets listed
 * Telegram accounts in; everyone else sees no chat buttons. Any other problem still shows chat,
 * so the person gets a clear error inside it instead of a feature that silently vanished.
 * Asks the public health check first: once chat is open to everyone, opening the app sends nothing
 * about the person to the chat server (security review, 11 Dec 2026).
 */
export async function chatAccess(c: { me(): Promise<unknown>; health(): Promise<{ testersOnly?: boolean }> }, inTelegram: boolean): Promise<'yes' | 'no'> {
    try {
        if (!(await c.health()).testersOnly) return 'yes';
        if (!inTelegram) return 'no';
        await c.me();
        return 'yes';
    } catch (e) {
        return e instanceof ChatError && e.code === 'not-tester' ? 'no' : 'yes';
    }
}

export const MAX_MESSAGE = 2000;
export const POLL_MS = 5000;

/** Plain words for whatever went wrong. Server messages are already written for people. */
export function chatErrorText(e: unknown): string {
    if (e instanceof ChatError) {
        if (e.status === 0) return 'Chat is unreachable right now. Check your connection and try again.';
        if (e.status >= 500 && e.status !== 503) return 'Chat had a problem on our side. Try again in a minute.';
        return e.message;
    }
    return 'Chat is unreachable right now. Check your connection and try again.';
}

/**
 * Plain words for a failed "Confirm wallet" (chat sign-in). Before 11 Dec 2026 every error that was
 * not from the chat server, including "chat unreachable", showed "Your wallet closed before signing",
 * which hid the real reason in the first public test. Each case now says what is known, and anything
 * unexpected keeps a short code so a screenshot tells us what happened.
 */
export function signInErrorText(e: unknown): string {
    if (e instanceof ChatError) return chatErrorText(e);
    const err = e as { name?: unknown; message?: unknown } | null | undefined;
    const name = typeof err?.name === 'string' ? err.name : '';
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (msg === 'closed') return 'Nothing was signed. The wallet list was closed.';
    if (msg === 'wallet-mismatch') return 'Chat sign-in stopped: the server answered with a different wallet than the one you signed with. Nothing was changed in the app. Try again.';
    if (msg === 'noproof') return 'Your wallet connected but did not sign the chat code. Try again, or try another wallet app.';
    if (name === 'UserRejectsError') return 'Nothing was signed. The request was cancelled in your wallet.';
    if (name === 'WalletWrongNetworkError') return 'Your wallet is on the wrong network. Switch it to mainnet and try again.';
    if (name === 'WalletMissingRequiredFeaturesError') return 'This wallet app cannot sign the chat code. Update it, or try Tonkeeper or Wallet in Telegram.';
    const code = (name && name !== 'Error' ? name : msg).replace(/^\[TON_CONNECT_SDK_ERROR\]\s*/, '').replace(/[^\w .:-]/g, '').slice(0, 60);
    return `Your wallet could not finish signing. Try again, or try another wallet app.${code ? ` (Code: ${code})` : ''}`;
}

/**
 * Runs a chat call again when it could not reach the server at all (status 0), after short waits.
 * On Android, Telegram's page often comes back from the wallet app with its network not ready yet,
 * so the first request after signing fails without ever reaching the server (first public test,
 * 11 Dec 2026: the server saw no sign-in request on the failed tries). Server answers are never retried.
 */
export async function retryUnreachable<T>(fn: () => Promise<T>, waitsMs = [800, 2000, 4000], sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
    for (let i = 0; ; i++) {
        try { return await fn(); } catch (e) {
            if (!(e instanceof ChatError && e.status === 0) || i >= waitsMs.length) throw e;
            await sleep(waitsMs[i]);
        }
    }
}

/** Waits until the page is on screen again (back from the wallet app), at most maxMs. */
export function whenVisible(doc: { visibilityState?: string; addEventListener?: Function; removeEventListener?: Function } | undefined, maxMs = 5000): Promise<void> {
    if (!doc || doc.visibilityState !== 'hidden' || !doc.addEventListener) return Promise.resolve();
    return new Promise((resolve) => {
        const done = () => { clearTimeout(t); doc.removeEventListener?.('visibilitychange', on); resolve(); };
        const on = () => { if (doc.visibilityState !== 'hidden') done(); };
        const t = setTimeout(done, maxMs);
        doc.addEventListener!('visibilitychange', on);
    });
}

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<any> }>;

export function chatClient(base: string, initData: () => string, fetchImpl: FetchLike) {
    const root = base.replace(/\/$/, '');
    async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown, signedIn = true): Promise<T> {
        let res;
        // Telegram's signed login data goes in "Authorization: tma ..." (Telegram's convention; hosting
        // logs hide headers named like that). The public health check gets nothing about the person.
        const headers: Record<string, string> = {};
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (signedIn) headers['Authorization'] = `tma ${initData()}`;
        try {
            res = await fetchImpl(root + path, {
                method,
                headers,
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch { throw new ChatError(0, 'unreachable'); }
        let data: any = null;
        try { data = await res.json(); } catch { /* not JSON */ }
        if (res.status !== 200) throw new ChatError(res.status, data?.error || 'Something went wrong', typeof data?.code === 'string' ? data.code : undefined);
        return data as T;
    }
    return {
        health: () => call<{ ok: boolean; paused: boolean; network: string; testersOnly?: boolean }>('GET', '/health', undefined, false),
        me: () => call<{ wallet: string | null; network: string; paused: boolean; alerts?: boolean; moveAsked?: boolean }>('GET', '/api/me'),
        setAlerts: (alerts: boolean) => call<{ alerts: boolean }>('POST', '/api/settings', { alerts }),
        proofPayload: () => call<{ payload: string }>('GET', '/api/proof/payload'),
        link: (address: string, proof: TonProofItem, network?: string) => call<{ wallet: string }>('POST', '/api/wallet/link', { address, proof, network }),
        open: (item: string) => call<ChatSummary>('POST', '/api/chats', { item }),
        list: (since = 0, before = '') => call<{ chats: ChatSummary[]; more?: boolean; next?: string | null }>('GET',
            '/api/chats' + (before ? `?before=${encodeURIComponent(before)}` : since ? `?since=${since}` : '')),
        get: (id: string, after = 0) => call<ChatDetail>('GET', `/api/chats/${encodeURIComponent(id)}${after ? `?after=${after}` : ''}`),
        send: (id: string, text: string) => call<{ id: string; seq: number; at: number; hasLink: boolean; hasAddress?: boolean }>('POST', `/api/chats/${encodeURIComponent(id)}/messages`, { text }),
        block: (id: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/block`, {}),
        unblock: (id: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/unblock`, {}),
        report: (id: string, reason: string, locked?: ReportItem[]) =>
            call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/report`, locked ? { reason, locked } : { reason }),
        listingAlerts: () => call<ListingAlerts>('GET', '/api/listing-alerts'),
        setListingAlerts: (b: { on: false } | { on: true; every: number; kinds: AlertKind[]; maxPrice: string | null }) =>
            call<ListingAlerts>('POST', '/api/listing-alerts', b),
        setSalesRecap: (on: boolean) => call<ListingAlerts>('POST', '/api/sales-recap', { on }),
        // Locked chat (items 58-60)
        keyLog: (wallet: string) => call<{ entries: any[]; head: string | null; seq: number; pending: any }>('GET', `/api/keys/${encodeURIComponent(wallet)}`),
        keyNonce: () => call<{ nonce: string }>('GET', '/api/keys/nonce'),
        keyStep: (entry: string, auth: unknown) => call<{ pending: boolean; seq: number; hash: string; readyAt?: number }>('POST', '/api/keys', { entry, auth }),
        keyFinish: () => call<{ ok: true }>('POST', '/api/keys/pending/finish', {}),
        keyPendingOnChain: () => call<{ done: boolean; waiting: boolean }>('POST', '/api/keys/pending/onchain', {}),
        keyRequest: (r: { card: { signPk: string; boxPk: string; kind: string; name: string }; rid: string; time: number; commit: string; sig: string }) =>
            call<{ ok: true; expiresAt: number }>('POST', '/api/keys/request', r),
        keyRequests: () => call<{ requests: PairRequestRow[] }>('GET', '/api/keys/requests'),
        /** Commit-reveal pairing (item 67 review, H3): an existing device answers with n2; the new device reveals n1. */
        keyPairAnswer: (rid: string, n2: string, device: string, sig: string) => call<{ ok: true }>('POST', '/api/keys/request/answer', { rid, n2, device, sig }),
        keyPairReveal: (rid: string, n1: string) => call<{ ok: true }>('POST', '/api/keys/request/reveal', { rid, n1 }),
        legacy: (id: string) => call<{ label: string; section: { accountPk: string; blob: string } | null }>('GET', `/api/chats/${encodeURIComponent(id)}/legacy`),
        keyProof: (wallet: string, n: number) => call<{ n: number; proof: { siblings: string[]; leaf: { key: string; value: string } | null } }>('GET', `/api/keys/proof/${encodeURIComponent(wallet)}?n=${n}`),
        keyCancel: (device: string, sig: string) => call<{ ok: true }>('POST', '/api/keys/pending/cancel', { device, sig }),
        backupGen: () => call<{ gen: number }>('GET', '/api/keys/backup-gen'),
        claimBackupGen: (gen: number) => call<{ gen: number }>('POST', '/api/keys/backup-gen', { gen }),
        sendLocked: (id: string, envelope: string) => call<{ id: string; seq: number; at: number }>('POST', `/api/chats/${encodeURIComponent(id)}/messages`, { envelope }),
        ack: (id: string, ack: string, sig: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/ack`, { ack, sig }),
        wait: (id: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/wait`, {}),
    };
}
export type ChatClient = ReturnType<typeof chatClient>;

// ---------- new-listing alerts (item 40) ----------
export type AlertKind = 'username' | 'number' | 'gift' | 'domain';
export interface ListingAlerts { on: boolean; every: number; kinds: AlertKind[]; maxPrice: string | null; recap?: boolean; available?: boolean; bot?: string | null }
export const ALERT_EVERY = [4, 8, 12, 24] as const;
export const everyText = (h: number) => (h === 24 ? 'Once a day' : `Every ${h} hours`);

/** The max price as typed: '' = any price; else a plain GRAM amount (like the server accepts), or 'bad'. */
export function cleanMaxPrice(s: string): string | null | 'bad' {
    const t = s.trim().replace(',', '.');
    if (!t) return null;
    if (!/^\d{1,6}(\.\d{1,9})?$/.test(t)) return 'bad';
    const n = Number(t);
    return n > 0 && n <= 100000 ? t : 'bad';
}

/** Listing address from a start parameter like "item_EQ..." (alert buttons), else null. The app then
 *  opens it only if it is on its own Market list (genuine, checked like every listing). */
export function itemFromStart(sp: string | null | undefined): string | null {
    const m = /^item_([A-Za-z0-9_-]{48})$/.exec(sp ?? '');
    return m ? m[1] : null;
}

/** Chat id from a start parameter like "chat_0123456789abcdef01234567", else null. */
export function chatIdFromStart(sp: string | null | undefined): string | null {
    const m = /^chat_([0-9a-f]{24})$/.exec(sp ?? '');
    return m ? m[1] : null;
}

/** Link that opens a chat inside Telegram. */
export function chatLink(botUsername: string, id: string): string {
    return `https://t.me/${botUsername}?startapp=chat_${id}`;
}

/** Merge newly fetched messages into the ones already shown (no duplicates, in order). */
export function mergeMessages(old: ChatMessage[], fresh: ChatMessage[]): ChatMessage[] {
    const seen = new Set(old.map((m) => m.seq));
    return old.concat(fresh.filter((m) => !seen.has(m.seq))).sort((a, b) => a.seq - b.seq);
}

export const shortAddr = (a: string) => (a.length > 12 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a);

export function clock(sec: number, nowMs = Date.now()): string {
    const d = new Date(sec * 1000);
    const sameDay = new Date(nowMs).toDateString() === d.toDateString();
    const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return sameDay ? hm : `${d.getDate()} ${d.toLocaleString('en', { month: 'short' })} ${hm}`;
}

// ---------- proposals: "just talk", never a trade ----------
export const PROPOSAL_HOURS = [1, 6, 24, 48] as const;
const PROPOSAL_RE = /^Proposal: (\d{1,9}(?:\.\d{1,9})?) GRAM, valid (1|6|24|48)h$/;

/** Price typed by a person → a clean GRAM string, or an error in plain words. */
export function cleanGram(input: string): string | { error: string } {
    const s = input.trim().replace(',', '.');
    if (!/^\d{1,9}(\.\d{1,9})?$/.test(s)) return { error: 'Type a price like 400 or 12.5' };
    if (Number(s) <= 0) return { error: 'The price must be more than 0' };
    return s.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

export function formatProposal(gram: string, hours: number): string {
    return `Proposal: ${gram} GRAM, valid ${hours}h`;
}

export function parseProposal(text: string): { gram: string; hours: number } | null {
    const m = PROPOSAL_RE.exec(text.trim());
    // A typed "Proposal: 0 GRAM" is never a price (the app's own button can't make one).
    if (!m || !(Number(m[1]) > 0)) return null;
    return { gram: m[1], hours: Number(m[2]) };
}

/** The newest proposal that has not run out, with who made it. */
export function latestProposal(messages: ChatMessage[], nowSec = Math.floor(Date.now() / 1000)): { gram: string; hours: number; mine: boolean; seq: number } | null {
    for (let i = messages.length - 1; i >= 0; i--) {
        const p = parseProposal(messages[i].text);
        if (p) return messages[i].at + p.hours * 3600 > nowSec ? { ...p, mine: messages[i].mine, seq: messages[i].seq } : null;
    }
    return null;
}

// ---------- cards from the blockchain ----------
/** A Twinseal trade as read from the chain (already checked as genuine by the app). Addresses in raw form. */
export interface TradeLite {
    kind: 'listing' | 'offer' | 'deal';
    address: string;
    nft: string;
    seller: string | null; // listing, deal
    buyer: string | null;  // offer, deal
    priceNano: bigint;
    expiry: number | null; // unix seconds (offer, deal)
    open: boolean;
    stage: string;         // plain words, from the contract's own state
    createdAt: number;
}

type RawAddr = { toRawString(): string };
/** The parts of the app's verified chain items that a chat card needs (kept loose so tests need no React). */
export type ChainItemLike = {
    c: { address: RawAddr; createdAt?: number };
    st:
        | { kind: 'sale'; s: { cfg: { seller: RawAddr; nft: RawAddr }; price: bigint; active: boolean; closed: boolean } }
        | { kind: 'offer'; s: { cfg: { buyer: RawAddr; nft: RawAddr; price: bigint; expiry: bigint }; closed: boolean; nftTo: RawAddr | null } }
        | { kind: 'deal'; s: { cfg: { seller: RawAddr; buyer: RawAddr; nft: RawAddr; price: bigint; expiry: bigint }; sellerDeposited: boolean; buyerPaid: boolean; closed: boolean; nftTo: RawAddr | null } };
};

/** Turn a verified on-chain trade into a chat card. Every number comes from the contract, never from chat text. */
export function tradeFromChain(it: ChainItemLike, nowSec = Math.floor(Date.now() / 1000)): TradeLite {
    const base = { address: it.c.address.toRawString(), createdAt: it.c.createdAt ?? 0 };
    const st = it.st;
    if (st.kind === 'sale') {
        const open = st.s.active && !st.s.closed;
        return { ...base, kind: 'listing', nft: st.s.cfg.nft.toRawString(), seller: st.s.cfg.seller.toRawString(), buyer: null, priceNano: st.s.price, expiry: null, open,
            stage: st.s.closed ? 'Closed' : st.s.active ? 'For sale now' : 'Waiting for the item' };
    }
    const expiry = Number(st.s.cfg.expiry);
    const late = expiry <= nowSec;
    if (st.kind === 'offer') {
        const open = !st.s.closed && !late;
        return { ...base, kind: 'offer', nft: st.s.cfg.nft.toRawString(), seller: null, buyer: st.s.cfg.buyer.toRawString(), priceNano: st.s.cfg.price, expiry, open,
            stage: st.s.closed ? (st.s.nftTo && st.s.nftTo.toRawString() === st.s.cfg.buyer.toRawString() ? 'Accepted' : 'Withdrawn or closed') : late ? 'Expired, GRAM not yet returned' : 'GRAM held in escrow, waiting for the owner' };
    }
    const open = !st.s.closed && !late;
    const d = st.s;
    return { ...base, kind: 'deal', nft: d.cfg.nft.toRawString(), seller: d.cfg.seller.toRawString(), buyer: d.cfg.buyer.toRawString(), priceNano: d.cfg.price, expiry, open,
        stage: d.closed ? (d.nftTo && d.nftTo.toRawString() === d.cfg.buyer.toRawString() ? 'Completed' : 'Closed') : late ? 'Expired, deposits not yet returned'
            : d.sellerDeposited && d.buyerPaid ? 'Both sides in, finishing' : d.sellerDeposited ? 'Item locked, waiting for payment' : d.buyerPaid ? 'Paid, waiting for the item' : 'Created, waiting for the item' };
}

/** The trades that belong to this chat: same item, and the same people. Open ones first, newest first. */
export function tradesForChat(chat: { nft: string; seller: string; buyer: string }, trades: TradeLite[]): TradeLite[] {
    return trades
        .filter((t) => t.nft === chat.nft)
        .filter((t) => (t.kind === 'listing' ? t.seller === chat.seller
            : t.kind === 'offer' ? t.buyer === chat.buyer
            : t.seller === chat.seller && t.buyer === chat.buyer))
        .sort((a, b) => Number(b.open) - Number(a.open) || b.createdAt - a.createdAt);
}

export function gramText(nano: bigint): string {
    const whole = nano / 1_000_000_000n;
    const frac = (nano % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
    return frac ? `${whole}.${frac}` : `${whole}`;
}

export function timeLeft(expiry: number, nowSec = Math.floor(Date.now() / 1000)): string {
    const s = expiry - nowSec;
    if (s <= 0) return 'expired';
    if (s < 3600) return `${Math.max(1, Math.floor(s / 60))} min left`;
    if (s < 48 * 3600) return `${Math.floor(s / 3600)} h left`;
    return `${Math.floor(s / 86400)} days left`;
}

// ---------- "Start escrow": which normal form opens, and what is filled in ----------
/** Buyers get the offer form, sellers the private-deal form. Only the item, the other wallet and the
 *  agreed price are filled in; the person still checks everything and signs in their wallet. */
export function escrowPrefill(role: 'buyer' | 'seller', gram: string, item: string, other: string):
    { form: 'offer'; item: string; price: string } | { form: 'private'; item: string; buyer: string; price: string } {
    return role === 'buyer' ? { form: 'offer', item, price: gram } : { form: 'private', item, buyer: other, price: gram };
}

// ---------- ownership safety stop and the chain status line (item 23) ----------
export type Holding =
    | { state: 'checking' }
    | { state: 'unknown' }                                   // the blockchain could not be read just now
    | { state: 'ok'; where: 'wallet' | 'listing' | 'deal' }  // the seller still holds it (maybe locked in their own Twinseal trade)
    | { state: 'stopped'; why: 'moved' | 'other-deal' };

/**
 * Does the chat's seller still hold the item? Only the item's current owner (read from the NFT
 * itself) and verified Twinseal trades count. If it sits in the seller's own open listing, or in an
 * open private deal between exactly these two people, it still counts as theirs. Anything else
 * turns "Start escrow" off, so nobody locks GRAM for an item the other side can't deliver.
 */
export function holding(owner: string | null | undefined, chat: { nft: string; seller: string; buyer: string }, trades: TradeLite[]): Holding {
    if (owner === undefined) return { state: 'checking' };
    if (owner === null) return { state: 'unknown' };
    if (owner === chat.seller) return { state: 'ok', where: 'wallet' };
    const t = trades.find((x) => x.address === owner && x.nft === chat.nft && x.open);
    if (t?.kind === 'listing' && t.seller === chat.seller) return { state: 'ok', where: 'listing' };
    if (t?.kind === 'deal' && t.seller === chat.seller) {
        return t.buyer === chat.buyer ? { state: 'ok', where: 'deal' } : { state: 'stopped', why: 'other-deal' };
    }
    return { state: 'stopped', why: 'moved' };
}

const EVENT_WORD: Record<TradeLite['kind'], string> = { listing: 'Listing', offer: 'Offer', deal: 'Private deal' };

/** "Last confirmed blockchain event" for this chat, from verified trades only (never from chat text). */
export function lastChainEvent(trades: TradeLite[]): { text: string; at: number } | null {
    const newest = [...trades].sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!newest) return null;
    return { text: `${EVENT_WORD[newest.kind]} at ${gramText(newest.priceNano)} GRAM, ${newest.stage.toLowerCase()}`, at: newest.createdAt };
}


/**
 * Locked chat pin (item 67 review, parts 10-11 debate D2 + R4): what this phone remembers about a chat,
 * so the server can't quietly turn a locked chat back into a plain one (by leaving out lockedChat) or
 * swap who is in it (other wallet, role, item) between two refreshes.
 */
/** One locked message in a report: its text with the sender's signature, or a gap this device couldn't open (D3). */
export type ReportItem = { seq: number; text: string; kind: number; innerSig: string } | { seq: number; unreadable: true };

/**
 * Builds a report from the newest locked rows (oldest first in the result): one unbroken stretch, as the
 * server requires. A row this device can't open becomes a gap instead of ending the stretch (D3), so one
 * bad row can't hide the messages before it. Stops at maxChars of text. Gaps at the old end are dropped.
 */
export function buildReport(rows: { seq: number }[], opened: { seq: number; text: string; kind: number; innerSig: string }[], maxChars = 350_000): { items: ReportItem[]; gaps: number } {
    const bySeq = new Map(opened.map((g) => [g.seq, g]));
    const out: ReportItem[] = [];
    let chars = 0;
    for (let i = rows.length - 1; i >= 0; i--) {
        const g = bySeq.get(rows[i].seq);
        if (!g) { out.unshift({ seq: rows[i].seq, unreadable: true }); continue; }
        if (chars + g.text.length > maxChars) break;
        chars += g.text.length;
        out.unshift(g);
    }
    while (out.length && 'unreadable' in out[0]) out.shift();
    if (!out.some((x) => !('unreadable' in x))) return { items: [], gaps: 0 };
    return { items: out, gaps: out.filter((x) => 'unreadable' in x).length };
}

export interface ChatPin { item: string; role: string; me?: string; otherRaw?: string; locked: boolean }

/** Why a fresh server answer doesn't match what this phone pinned for the chat, or null when it matches. */
export function pinCheck(pin: ChatPin | undefined, d: ChatDetail): string | null {
    if (!pin) return null;
    const changed = (a: string | undefined, b: string | undefined) => !!a && !!b && a !== b;
    // The item and the role are in every answer: once pinned, one that goes missing counts as changed too, so a
    // server can't get past this check by leaving them out (whole-picture review, Meta W3). The wallets may be
    // left out (applyPin then uses the pinned ones).
    const gone = (a: string | undefined, b: string | undefined) => !!a && !b;
    if (changed(pin.item, d.item) || changed(pin.role, d.role) || gone(pin.item, d.item) || gone(pin.role, d.role)
        || changed(pin.me, d.me) || changed(pin.otherRaw, d.otherRaw)) {
        return "Locked chat stopped: this chat's details changed on the server. Nothing was sent. Close the chat and open it again; if this stays, report it.";
    }
    return null;
}

/** The pin after this answer: once locked, always locked; the wallets are kept the first time they are seen. */
export function pinFrom(d: ChatDetail, old?: ChatPin): ChatPin {
    return {
        item: old?.item || d.item,
        role: old?.role || d.role,
        me: old?.me || d.me,
        otherRaw: old?.otherRaw || d.otherRaw,
        locked: !!old?.locked || d.lockedChat === true || d.messages.some((m) => m.locked),
    };
}

/** The answer the screen uses: a pinned-locked chat stays locked even if the server leaves the fields out. */
export function applyPin(d: ChatDetail, pin: ChatPin): ChatDetail {
    if (!pin.locked) return d;
    return { ...d, lockedChat: true, me: d.me ?? pin.me, otherRaw: d.otherRaw ?? pin.otherRaw };
}

/**
 * Which locked rows were already opened: seq AND envelope, so a row the server swaps at a seq we
 * already saw is opened again instead of hidden (item 67 review, parts 10-11 debate D1/A1).
 */
export const rowKey = (m: { seq: number; envelope?: string }) => `${m.seq}|${m.envelope ?? ''}`;
