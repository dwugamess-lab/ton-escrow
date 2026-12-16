// End-to-end encrypted deal chat: removing a device ON-CHAIN (item 61, design part 6).
//
// Removing a device is a small transaction from the person's OWN wallet to the revocation address,
// with the text comment "twinseal-revoke v1 <device key>". The person pays the small fee (owner
// decision 5 default). Nobody else can make such a transaction from their wallet, and Twinseal's
// server can't hide it: other people's apps read the wallet's transactions straight from two public
// providers (toncenter and tonapi), page by page back to a start time, and both must agree. If they
// disagree or a read fails, the check fails visibly (chat stops), never silently.

import { Address, Cell, beginCell } from '@ton/core';
import type { FetchLike, Providers } from './peer';
import { KEY32_RE } from './keylog';

export const REVOKE_PREFIX = 'twinseal-revoke v1 ';
export const REVOKE_GRAM = '0.01';
export const MAX_PAGES = 40;
const PAGE = 100;

export class RevocationError extends Error {}

export type Tx = { lt: string; utime: number; to: string | null; comment: string | null; ok: boolean };

export function revokeComment(deviceSignPk: string): string {
    if (!KEY32_RE.test(deviceSignPk)) throw new RevocationError('bad device key');
    return REVOKE_PREFIX + deviceSignPk;
}

/** The body must be exactly a text comment "twinseal-revoke v1 <key>" (op 0), nothing else:
 *  a 43-char device key, no references, no extra bits. Checked by rebuilding the canonical cell
 *  and comparing hashes, so any other encoding of the same text is refused too. */
export function isRevokePayload(boc: string): boolean {
    try {
        const c = Cell.fromBase64(boc);
        if (c.refs.length) return false;
        const sl = c.beginParse();
        if (sl.loadUint(32) !== 0) return false;
        const text = sl.loadStringTail();
        if (!text.startsWith(REVOKE_PREFIX)) return false;
        const key = text.slice(REVOKE_PREFIX.length);
        if (!/^[A-Za-z0-9_-]{43}$/.test(key)) return false;
        return Cell.fromBase64(revokePayloadBoc(key)).hash().equals(c.hash());
    } catch { return false; }
}

/** The TON Connect message body: a plain text comment (op 0 + text). */
export function revokePayloadBoc(deviceSignPk: string): string {
    return beginCell().storeUint(0, 32).storeStringTail(revokeComment(deviceSignPk)).endCell().toBoc().toString('base64');
}

function rawOrNull(a: unknown): string | null {
    if (typeof a !== 'string' || !a) return null;
    try { return Address.parse(a).toRawString(); } catch { return null; }
}

/** Is this decoded body a plain text comment? toncenter writes the kind as "@type" (and sometimes also "type"). */
function textOf(decoded: any): string | null {
    if (!decoded || (decoded['@type'] !== 'text_comment' && decoded.type !== 'text_comment')) return null;
    return typeof decoded.comment === 'string' ? decoded.comment : null;
}

/**
 * The wallet's OWN outgoing messages since `since`, newest first (whole-picture review W-3). Only messages the
 * wallet itself sent are read, so anyone sending the wallet thousands of tiny transfers can't push its removals
 * past the page limit and stop the check. The limit (MAX_PAGES x 100) now counts only the wallet's own sends;
 * past it the check still fails visibly ("too many"), never silently.
 *
 * toncenter v3: /messages?source=<wallet>. Every answer is checked to really come from that wallet.
 */
export async function toncenterTxs(fetchFn: FetchLike, base: string, wallet: string, since: number, to?: string): Promise<Tx[]> {
    const v3 = base.replace(/\/api\/v2$/, '/api/v3');
    const me = rawOrNull(wallet);
    if (!me) throw new RevocationError('bad wallet address');
    // Only sends to `to` (the removal address, or the publisher itself for the daily root): a bounce the wallet
    // sends back to someone who flooded it is not counted either (whole-picture review round 2, Mistral).
    const dest = to === undefined ? null : rawOrNull(to);
    if (to !== undefined && !dest) throw new RevocationError('bad address');
    const out: Tx[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
        const url = `${v3}/messages?source=${encodeURIComponent(wallet)}${dest ? `&destination=${encodeURIComponent(dest)}` : ''}&start_utime=${since}&limit=${PAGE}&offset=${page * PAGE}&sort=desc`;
        const res = await fetchFn(url, { method: 'GET' });
        if (!res.ok) throw new RevocationError('toncenter ' + res.status);
        const j: any = await res.json();
        const msgs: any[] = Array.isArray(j?.messages) ? j.messages : null as any;
        if (!msgs) throw new RevocationError('toncenter answer not understood');
        for (const m of msgs) {
            if (rawOrNull(m?.source) !== me || (dest && rawOrNull(m?.destination) !== dest)) throw new RevocationError('toncenter answer not understood');
            const utime = Number(m.created_at);
            if (!(utime >= since)) continue;
            out.push({ lt: String(m.created_lt), utime, to: rawOrNull(m.destination), comment: textOf(m?.message_content?.decoded), ok: true });
        }
        if (msgs.length < PAGE) return out;
    }
    throw new RevocationError('too many transactions to check');
}

/**
 * tonapi v2: /accounts/<wallet>/events?initiator=true, i.e. only what the wallet itself started (whole-picture
 * review W-3), newest first, paged with before_lt. Each action must be sent by this wallet; an action that is
 * not a plain GRAM transfer can't be a removal and is kept without a comment.
 */
export async function tonapiTxs(fetchFn: FetchLike, base: string, wallet: string, since: number): Promise<Tx[]> {
    const me = rawOrNull(wallet);
    if (!me) throw new RevocationError('bad wallet address');
    const out: Tx[] = [];
    const seen = new Set<string>();
    let before = '';
    for (let page = 0; page < MAX_PAGES; page++) {
        const url = `${base}/accounts/${encodeURIComponent(wallet)}/events?initiator=true&limit=${PAGE}&start_date=${since}${before ? `&before_lt=${before}` : ''}`;
        const res = await fetchFn(url, { method: 'GET' });
        if (!res.ok) throw new RevocationError('tonapi ' + res.status);
        const j: any = await res.json();
        const evs: any[] = Array.isArray(j?.events) ? j.events : null as any;
        if (!evs) throw new RevocationError('tonapi answer not understood');
        for (const e of evs) {
            const id = String(e?.event_id ?? e?.lt);
            if (seen.has(id)) continue;
            seen.add(id);
            if (rawOrNull(e?.account?.address) !== me) throw new RevocationError('tonapi answer not understood');
            const utime = Number(e.timestamp);
            if (!(utime >= since)) continue;
            for (const a of Array.isArray(e.actions) ? e.actions : []) {
                const t = a?.type === 'TonTransfer' ? a.TonTransfer : null;
                if (!t || rawOrNull(t?.sender?.address) !== me) { out.push({ lt: String(e.lt), utime, to: null, comment: null, ok: false }); continue; }
                // An action still in progress isn't final yet: treat it as not done (the two sources may then
                // disagree for a few seconds, which the retries in scanRevocations allow for).
                out.push({ lt: String(e.lt), utime, to: rawOrNull(t.recipient?.address), comment: typeof t.comment === 'string' ? t.comment : null, ok: a.status === 'ok' && !e.in_progress });
            }
        }
        const next = j?.next_from;
        if (evs.length < PAGE || !next || String(next) === '0') return out;
        before = String(next);
    }
    throw new RevocationError('too many transactions to check');
}

/** The removals in one list of transactions: device key → earliest time it was removed. */
export function revocationsIn(txs: Tx[], revokeAddress: string): Map<string, number> {
    const target = Address.parse(revokeAddress).toRawString();
    const m = new Map<string, number>();
    for (const t of txs) {
        if (!t.ok || t.to !== target || !t.comment || !t.comment.startsWith(REVOKE_PREFIX)) continue;
        const key = t.comment.slice(REVOKE_PREFIX.length).trim();
        if (!KEY32_RE.test(key)) continue;
        if (!m.has(key) || m.get(key)! > t.utime) m.set(key, t.utime);
    }
    return m;
}

/**
 * Devices this wallet removed on-chain since `since` (seconds). Both providers must give the same
 * answer; anything else throws RevocationError (shown as "can't check, chat stopped for safety").
 */
export const DISAGREE_RETRIES = 3;
export const DISAGREE_WAIT_MS = 2000;

/**
 * As scanOnce, but a disagreement between the two sources is checked again a few times with growing waits
 * (one source may simply be a few seconds behind) before the hard stop (item 67 review, N6).
 */
export async function scanRevocations(fetchFn: FetchLike, p: Providers, wallet: string, revokeAddress: string, since: number,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<Map<string, number>> {
    for (let i = 0; ; i++) {
        try {
            return await scanOnce(fetchFn, p, wallet, revokeAddress, since);
        } catch (e) {
            if (!(e instanceof RevocationError && /disagree/.test(e.message)) || i >= DISAGREE_RETRIES) throw e;
            await sleep(DISAGREE_WAIT_MS * 2 ** i);
        }
    }
}

async function scanOnce(fetchFn: FetchLike, p: Providers, wallet: string, revokeAddress: string, since: number): Promise<Map<string, number>> {
    let a: Tx[], b: Tx[];
    try {
        [a, b] = await Promise.all([toncenterTxs(fetchFn, p.toncenter, wallet, since, revokeAddress), tonapiTxs(fetchFn, p.tonapi, wallet, since)]);
    } catch (e) {
        throw new RevocationError(e instanceof RevocationError ? `Can't check removed devices right now (${e.message}).` : "Can't check removed devices right now.");
    }
    const ra = revocationsIn(a, revokeAddress);
    const rb = revocationsIn(b, revokeAddress);
    const same = ra.size === rb.size && [...ra].every(([k, t]) => rb.get(k) === t);
    if (!same) throw new RevocationError('Two blockchain sources disagree about removed devices. Chat stopped for safety.');
    return ra;
}

type KV = { getItem(k: string): string | null; setItem(k: string, v: string): void };
export const PAID_KEEP_S = 7 * 86400;
/**
 * Removals already paid on-chain from this phone (target device key -> time), kept 7 days (item 67 review M18, part 22 review):
 * a retry after a failed log step must not ask for the 0.01 GRAM again. Storage trouble only means asking again.
 */
export function paidMemory(store: () => KV | null, key: string, clock = () => Math.floor(Date.now() / 1000)) {
    const read = (): Record<string, number> => {
        try { const v = JSON.parse(store()?.getItem(key) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
    };
    return {
        has(target: string): boolean {
            const t = read()[target], now = clock();
            return typeof t === 'number' && now >= t && now - t < PAID_KEEP_S;
        },
        mark(target: string, on: boolean): void {
            try {
                const all = read(), now = clock();
                for (const k of Object.keys(all)) if (typeof all[k] !== 'number' || now - all[k] >= PAID_KEEP_S) delete all[k];
                if (on) all[target] = now; else delete all[target];
                store()?.setItem(key, JSON.stringify(all));
            } catch { /* storage unavailable */ }
        },
    };
}
