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

/** toncenter v3: /transactions?account=&end_utime... newest first, pages by offset. */
export async function toncenterTxs(fetchFn: FetchLike, base: string, wallet: string, since: number): Promise<Tx[]> {
    const v3 = base.replace(/\/api\/v2$/, '/api/v3');
    const out: Tx[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
        const url = `${v3}/transactions?account=${encodeURIComponent(wallet)}&start_utime=${since}&limit=${PAGE}&offset=${page * PAGE}&sort=desc`;
        const res = await fetchFn(url, { method: 'GET' });
        if (!res.ok) throw new RevocationError('toncenter ' + res.status);
        const j: any = await res.json();
        const txs: any[] = Array.isArray(j?.transactions) ? j.transactions : null as any;
        if (!txs) throw new RevocationError('toncenter answer not understood');
        for (const t of txs) {
            const ok = !(t?.description?.aborted) && t?.description?.compute_ph?.success !== false;
            for (const m of t.out_msgs ?? []) {
                out.push({ lt: String(t.lt), utime: Number(t.now), to: rawOrNull(m.destination), comment: m?.message_content?.decoded?.type === 'text_comment' ? String(m.message_content.decoded.comment ?? '') : null, ok });
            }
            if (!(t.out_msgs ?? []).length) out.push({ lt: String(t.lt), utime: Number(t.now), to: null, comment: null, ok });
        }
        if (txs.length < PAGE) return out;
    }
    throw new RevocationError('too many transactions to check');
}

/** tonapi v2: /blockchain/accounts/{id}/transactions?before_lt=, newest first. */
export async function tonapiTxs(fetchFn: FetchLike, base: string, wallet: string, since: number): Promise<Tx[]> {
    const out: Tx[] = [];
    let before = '';
    for (let page = 0; page < MAX_PAGES; page++) {
        const url = `${base}/blockchain/accounts/${encodeURIComponent(wallet)}/transactions?limit=${PAGE}${before ? `&before_lt=${before}` : ''}`;
        const res = await fetchFn(url, { method: 'GET' });
        if (!res.ok) throw new RevocationError('tonapi ' + res.status);
        const j: any = await res.json();
        const txs: any[] = Array.isArray(j?.transactions) ? j.transactions : null as any;
        if (!txs) throw new RevocationError('tonapi answer not understood');
        let reachedStart = false;
        for (const t of txs) {
            if (Number(t.utime) < since) { reachedStart = true; break; }
            const ok = t.success !== false && !t.aborted;
            for (const m of t.out_msgs ?? []) {
                const comment = m.decoded_op_name === 'text_comment' ? String(m.decoded_body?.text ?? '') : null;
                out.push({ lt: String(t.lt), utime: Number(t.utime), to: rawOrNull(m.destination?.address), comment, ok });
            }
            if (!(t.out_msgs ?? []).length) out.push({ lt: String(t.lt), utime: Number(t.utime), to: null, comment: null, ok });
        }
        if (reachedStart || txs.length < PAGE) return out;
        before = String(txs[txs.length - 1].lt);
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
        [a, b] = await Promise.all([toncenterTxs(fetchFn, p.toncenter, wallet, since), tonapiTxs(fetchFn, p.tonapi, wallet, since)]);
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
