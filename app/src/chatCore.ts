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
    preview?: string;
}
export interface ChatMessage { id: string; seq: number; mine: boolean; text: string; at: number; hasLink: boolean }
export interface ChatDetail extends ChatSummary { messages: ChatMessage[]; theyReadUpTo: number; blockedByMe: boolean; paused: boolean }
export interface TonProofItem { timestamp: number; domain: { lengthBytes: number; value: string }; payload: string; signature: string }

export class ChatError extends Error {
    constructor(public status: number, message: string) { super(message); }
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

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<any> }>;

export function chatClient(base: string, initData: () => string, fetchImpl: FetchLike) {
    const root = base.replace(/\/$/, '');
    async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
        let res;
        try {
            res = await fetchImpl(root + path, {
                method,
                headers: { 'Content-Type': 'application/json', 'X-Init-Data': initData() },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch { throw new ChatError(0, 'unreachable'); }
        let data: any = null;
        try { data = await res.json(); } catch { /* not JSON */ }
        if (res.status !== 200) throw new ChatError(res.status, data?.error || 'Something went wrong');
        return data as T;
    }
    return {
        health: () => call<{ ok: boolean; paused: boolean; network: string }>('GET', '/health'),
        me: () => call<{ wallet: string | null; network: string; paused: boolean }>('GET', '/api/me'),
        proofPayload: () => call<{ payload: string }>('GET', '/api/proof/payload'),
        link: (address: string, proof: TonProofItem, network?: string) => call<{ wallet: string }>('POST', '/api/wallet/link', { address, proof, network }),
        open: (item: string) => call<ChatSummary>('POST', '/api/chats', { item }),
        list: () => call<{ chats: ChatSummary[] }>('GET', '/api/chats'),
        get: (id: string, after = 0) => call<ChatDetail>('GET', `/api/chats/${encodeURIComponent(id)}${after ? `?after=${after}` : ''}`),
        send: (id: string, text: string) => call<{ id: string; seq: number; at: number; hasLink: boolean }>('POST', `/api/chats/${encodeURIComponent(id)}/messages`, { text }),
        block: (id: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/block`, {}),
        unblock: (id: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/unblock`, {}),
        report: (id: string, reason: string) => call<{ ok: true }>('POST', `/api/chats/${encodeURIComponent(id)}/report`, { reason }),
    };
}
export type ChatClient = ReturnType<typeof chatClient>;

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
