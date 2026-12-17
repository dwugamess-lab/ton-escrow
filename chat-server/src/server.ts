// Twinseal deal chat server (Cloudflare Worker). Buyer and seller of one item talk in a private chat.
// Chat can never move GRAM or items: it has no wallet, no keys and sends no blockchain messages.
import { Address } from '@ton/core';
import {
    rawAddress, friendly, validateInitData, verifyTonProof, checkTonProofShape, chainHash, GENESIS, sha256hex,
    encryptText, decryptText, hex, TgUser, TonProof, cleanText, messageFlags,
} from './lib';
import { ChainReads, ChainCheckError, ChainUnavailable, ReadHooks, resolveItem, sellerStillHolds } from './chain';
import {
    ListingReads, RUN_BUDGET, STOP_DATA, confirmText, kindNames, listingCleanup, parseChoice, runListingAlerts, setMeta, RunResult,
} from './listings';
import { RECAP_CONFIRM, RECAP_STOP, tradesCleanup } from './sales';
import { parseTestWallets, statsSummary } from './stats';
import { fromNano } from '@ton/core';

// ---------- the database, as Cloudflare D1 offers it ----------
import { visitsDaily, visitsNow, visitsMove, ownerId } from './visits';
import { keyRoutes, checkLockedSend, checkAck, checkLockedReport, e2eeOn, loadLog, makeDailyRoot, rootFile, REPORT_MAX_MESSAGES } from './keys';
import { LEGACY_LABEL, LegacyItem, sealLegacy } from '../../app/src/e2ee/legacy';
import { b64url, fromB64url } from '../../app/src/e2ee/keylog';

export interface D1Stmt {
    bind(...args: unknown[]): D1Stmt;
    first<T = any>(): Promise<T | null>;
    all<T = any>(): Promise<{ results: T[] }>;
    run(): Promise<{ meta: { changes: number } }>;
}
export interface D1 { prepare(sql: string): D1Stmt; batch(stmts: D1Stmt[]): Promise<unknown> }

export interface Env {
    DB: D1;
    BOT_TOKEN: string;          // secret: @TwinsealBot token: checks Telegram logins and sends "new message" alerts
    MSG_KEY: string;            // secret: 32 random bytes, base64, encrypts messages at rest
    TON_NETWORK?: string;       // "mainnet" | "testnet"
    FRONTEND_DOMAIN: string;    // domain the wallet proof must name, e.g. twinseal.pages.dev
    FRONTEND_ORIGINS: string;   // comma list of app origins allowed to call the server
    REGISTRY: string;           // Twinseal registry address for this network
    COLLECTIONS: string;        // comma list of collections chat is allowed for
    CHAT_PAUSED?: string;       // "1" = kill switch: nobody can send or start chats
    CHAT_ANY_ITEM?: string;     // "1" = buyers may open a chat about ANY item in COLLECTIONS. Default: only items in a genuine open Twinseal listing.
    TONCENTER_API_KEY?: string; // secret, optional
    MAX_NEW_CHATS_PER_DAY?: string;
    MAX_MESSAGES_PER_MINUTE?: string;
    MAX_MESSAGES_PER_DAY?: string;
    MAX_WALLET_LINKS_PER_DAY?: string; // different wallets one Telegram account may confirm per day (default 3)
    INIT_DATA_MAX_AGE?: string; // seconds a Telegram login stays valid (default 86400 = 24 h, Telegram's usual value)
    WALLET_MOVE_HOURS?: string; // a wallet already used by another Telegram account moves only after this wait (default 24)
    MAX_CHAIN_READS_PER_MINUTE?: string; // all toncenter requests together, retries included, for everyone (default 120): keeps the shared key usable
    MAX_CHAIN_READS_PER_ACCOUNT_MINUTE?: string; // the part of that one Telegram account may use (default 30)
    MAX_DECRYPTS_PER_HOUR?: string; // messages and previews decrypted for one Telegram account per hour (default 5000)
    REPORT_HOLD_DAYS?: string;  // a reported chat is kept at most this long after the report (default 180), then normal deletion applies
    BOT_USERNAME?: string;      // e.g. "TwinsealBot": alerts link to t.me/<bot>?startapp=chat_<id>. Empty = no alerts.
    ALERTS?: string;            // "0" turns all alerts off
    ALERT_GAP_MINUTES?: string; // at most one alert per chat per person in this time (default 10)
    ARCHIVE_DAYS?: string;      // a chat with no new message for this many days shows as archived (default 30); still readable
    RETENTION_DAYS?: string;    // delete a chat this many days after its last message (default 365); reported chats are kept
    TESTERS?: string;           // secret, optional: comma list of Telegram user ids. Set = only these people can use chat (testing phase). Empty = open to all.
    REPORTS_TO?: string;        // secret, optional: the owner's Telegram user id. The bot tells them when a chat is reported (never the chat text).
    PUBLIC_URL?: string;        // this server's own address, e.g. https://twinseal-chat.dwu-gamess.workers.dev: where Telegram sends button taps (/tg/webhook)
    MAX_LISTING_ALERT_USERS?: string; // most people who can have new-listing alerts on at once (default 2000; what the free plan can send)
    TEST_WALLETS?: string;      // secret, optional: comma list of the owner's own test wallets. Their trades are left out of the public trade count (GET /api/stats).
    E2EE?: string;              // "1" = locked (end-to-end encrypted) chat switched on. Default off until the owner's phone test (item 66).
    E2EE_TESTERS?: string;      // secret, optional (item 66): comma list of Telegram user ids. While E2EE is "0", locked chat is on
                                // for these people only (their signed Telegram sign-in is checked first). Empty = nobody.
    E2EE_REVOKE?: string;       // optional: the on-chain removal address (the app's VITE_E2EE_REVOKE). Lets the server refuse a waiting device removed on-chain (item 67 review, N7).
    LEGACY_CONVERT_AFTER?: string; // item 64: unix time. Before it, chats show a notice (copy your old messages). From it, plain
                                   // messages are refused and old ones are locked to each person's own key, then wiped here.
    LEGACY_DONE?: string;       // item 64: "1" once the owner destroyed MSG_KEY: the server never decrypts anything again.
    KEYS_DB?: D1;               // optional own database for locked-chat keys (falls back to DB)
    SITE_DB?: D1;               // optional own database of the website (visits, /check counters), bound as VISITS there (owner setting 3, 16 Dec 2026); falls back to DB
}

/** What a Worker hands to fetch(): lets work (like an alert) finish after the reply is sent. */
export interface Ctx { waitUntil(p: Promise<unknown>): void }
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const DAY = 86400;

/** Never let the bot token reach a log line (it sits in every Telegram API URL). */
export const redact = (s: unknown) => String(s ?? '').replace(/bot\d+:[A-Za-z0-9_-]+/g, 'bot<hidden>');

/**
 * Daily clean-up (Cloudflare cron). Quiet chats are archived (see ARCHIVE_DAYS), not deleted. A chat is
 * deleted with all its messages RETENTION_DAYS after its last message, unless someone reported it: those wait until the owner handles the report.
 * Also removed: old one-time login codes and rate-limit counters, Telegram accounts with no wallet
 * linked, wallet links with no chat left that were made more than RETENTION_DAYS ago, reports older
 * than REPORT_HOLD_DAYS, and expired wallet-move requests.
 */
export async function cleanup(env: Env, t = Math.floor(Date.now() / 1000)): Promise<{ chats: number; users: number }> {
    const cutoff = t - num(env.RETENTION_DAYS, 365) * DAY;
    // A report holds its chat at most REPORT_HOLD_DAYS (default 180), so reporting can't keep a chat forever
    // (security review, 11 Dec 2026). The owner handles a report sooner by deleting its row in the D1 console.
    await env.DB.prepare('DELETE FROM reports WHERE created_at < ?').bind(t - num(env.REPORT_HOLD_DAYS, 180) * DAY).run();
    await env.DB.prepare('DELETE FROM report_messages WHERE created_at < ? OR report_id NOT IN (SELECT id FROM reports)').bind(t - num(env.REPORT_HOLD_DAYS, 180) * DAY).run();
    const old = `SELECT id FROM chats WHERE last_at < ?1 AND id NOT IN (SELECT chat_id FROM reports)`;
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${old})`).bind(cutoff).first<{ n: number }>();
    const gone = `SELECT tg_id FROM users WHERE (wallet IS NULL AND created_at < ?1)
        OR (wallet IS NOT NULL AND linked_at < ?2 AND NOT EXISTS (SELECT 1 FROM chats c WHERE c.seller = users.wallet OR c.buyer = users.wallet))`;
    // Chats first, so a wallet whose last chat is deleted today is released today too.
    await env.DB.batch([
        env.DB.prepare(`DELETE FROM messages WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM reads WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM alerts WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM locked_chats WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM locked_counters WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM locked_acks WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM locked_waiting WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM legacy_sections WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM chats WHERE id IN (${old})`).bind(cutoff),
        env.DB.prepare('DELETE FROM proof_payloads WHERE expires_at < ?').bind(t),
        env.DB.prepare('DELETE FROM limits WHERE at < ?').bind(t - 2 * DAY),
        env.DB.prepare('DELETE FROM holds WHERE at < ?').bind(t - DAY),
        env.DB.prepare('DELETE FROM pending_links WHERE at < ?').bind(t - (num(env.WALLET_MOVE_HOURS, 24) * 3600 + MOVE_WINDOW)),
        listingCleanup(env.DB, t),
        tradesCleanup(env.DB, t),
    ]);
    // Locked chat (items 58, 61): old join requests and waiting devices nobody finished.
    const kdb = env.KEYS_DB ?? env.DB;
    await kdb.batch([
        kdb.prepare('DELETE FROM pair_requests WHERE at < ?').bind(t - 600),
        kdb.prepare('DELETE FROM key_pending WHERE ready_at < ?').bind(t - 7 * DAY),
    ]);
    const u = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${gone})`).bind(t - DAY, cutoff).first<{ n: number }>();
    await env.DB.batch([
        env.DB.prepare(`DELETE FROM settings WHERE tg_id IN (${gone})`).bind(t - DAY, cutoff),
        env.DB.prepare(`DELETE FROM users WHERE tg_id IN (${gone})`).bind(t - DAY, cutoff),
        env.DB.prepare('DELETE FROM settings WHERE tg_id NOT IN (SELECT tg_id FROM users)'),
        // Blocks made more than RETENTION_DAYS ago by a wallet that is no longer linked to anyone (its
        // link was cleaned up above): nobody can use them any more, and they hold a Telegram ID.
        env.DB.prepare('DELETE FROM tg_blocks WHERE created_at < ?1 AND blocker NOT IN (SELECT wallet FROM users WHERE wallet IS NOT NULL)').bind(cutoff),
        env.DB.prepare('DELETE FROM blocks WHERE created_at < ?1 AND blocker NOT IN (SELECT wallet FROM users WHERE wallet IS NOT NULL)').bind(cutoff),
    ]);
    return { chats: n?.n ?? 0, users: u?.n ?? 0 };
}

export const MAX_LEN = 2000;
const MAX_LIST = 60;       // chats per page of the list (newest first); bounds the work of one request. ?before= gives older pages.
const HOLD_OK_TTL = 120;   // a "seller still holds the item" answer is reused for 2 minutes (the app re-checks every 30 s)
const HOLD_NO_TTL = 60;    // a "no" for 1 minute (so moving the item back works again soon)
const MOVE_WINDOW = 7 * DAY; // after the wait, the new account has a week to confirm the wallet again
const VERIFY_PAGE = 500;   // messages checked per history-check request
const FREE_DECRYPTS = 2;    // a load that decrypts more than this counts in full against LIMITS.decrypt (the usual refresh: 0 to 2)
const PROOF_TTL = 900;
const MAX_BODY = 16_000;
const MAX_REPORT_BODY = 520_000; // a locked-chat report carries up to 200 messages (item 63)
// Small fixed limits for actions that only write a row (they could otherwise burn the free plan's daily writes).
const LIMITS = {
    payload: { n: 10, per: PROOF_TTL },  // wallet sign-in codes per Telegram account per 15 minutes
    settings: { n: 20, per: 3600 },      // alert switch changes per Telegram account per hour
    block: { n: 30, per: DAY },          // block + unblock per Telegram account per day
    open: { n: 30, per: 3600 },          // "open a chat" requests per Telegram account per hour, counted BEFORE the
                                         // blockchain lookup, so a loop can't use up the toncenter allowance
    verify: { n: 10, per: 3600 },        // history checks per Telegram account per hour
    decrypt: { n: 5000, per: 3600 },     // messages + previews decrypted per Telegram account per hour (MAX_DECRYPTS_PER_HOUR)
    chainTg: { n: 30, per: 60 },         // toncenter requests one Telegram account may cause per minute (a quarter of the shared budget; MAX_CHAIN_READS_PER_ACCOUNT_MINUTE)
    listingAlerts: { n: 20, per: 3600 }, // new-listing alert changes per Telegram account per hour (turning on sends one confirmation)
    bot: { n: 10, per: 3600 },           // replies to /start, /stop and button taps per Telegram account per hour
    lockedReport: { n: 20, per: DAY },   // reports WITH locked messages per wallet per day, repeats included (their signature checks cost work)
};
/** The cron that runs the new-listing alerts (wrangler.toml). Any other cron is the daily clean-up. */
export const ALERTS_CRON = '*/15 * * * *';

// ---------- old (server-readable) messages, item 64 ----------
const legacyAfter = (env: Env) => { const n = Number(env.LEGACY_CONVERT_AFTER || 0); return Number.isSafeInteger(n) && n > 0 ? n : null; };
/** Plain (server-readable) sending is over: after the switch date, or once MSG_KEY is gone. */
const plainClosed = (env: Env, t: number) => env.LEGACY_DONE === '1' || (e2eeOn(env) && legacyAfter(env) !== null && t >= legacyAfter(env)!);
const PLAIN = `iv NOT IN ('e2ee', 'moved')`;
const LEGACY_LEFT_TTL = 300;

/**
 * How many chats still hold old readable messages (for /health, so the owner knows when to set LEGACY_DONE).
 * Counting means reading the whole messages table, and /health needs no sign-in, so the answer is kept for
 * 5 minutes: calling /health in a loop can't burn the database's daily read allowance (security review, 13 Dec 2026).
 */
async function legacyChatsLeft(env: Env, t: number): Promise<number> {
    const hit = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'legacy_left'`).first<{ value: string }>();
    const m = hit ? /^(\d+)\|(\d+)$/.exec(hit.value) : null;
    if (m && t - Number(m[1]) < LEGACY_LEFT_TTL && t >= Number(m[1])) return Number(m[2]);
    const n = (await env.DB.prepare(`SELECT COUNT(DISTINCT chat_id) AS n FROM messages WHERE ${PLAIN}`).first<{ n: number }>())?.n ?? 0;
    await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('legacy_left', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1`).bind(`${t}|${n}`).run();
    return n;
}

/**
 * Lock old messages, a few chats per run: read them one last time, seal them to each person's current
 * account key (only for people who set up locked chat), and wipe the readable copy (ciphertext emptied,
 * iv = 'moved'; the hash chain fields stay so the tamper check still links). Atomic per chat.
 */
/**
 * Moves one chat's old messages into sealed sections. Returns false (and changes nothing) when any old
 * message can't be decrypted: a wrong or missing MSG_KEY must never turn the history into
 * "[could not be read]" and then wipe the only copy (whole-system review, 13 Dec 2026). Only the rows
 * read here are wiped, so a message saved while this ran is never lost without a copy.
 */
async function convertChat(env: Env, id: string, t: number): Promise<boolean> {
    const c = await env.DB.prepare('SELECT * FROM chats WHERE id = ?').bind(id).first<any>();
    const rows = (await env.DB.prepare(`SELECT id, seq, from_wallet, ciphertext, iv, created_at FROM messages WHERE chat_id = ? AND ${PLAIN} ORDER BY seq`).bind(id).all<any>()).results;
    if (!rows.length) return false;
    const items: LegacyItem[] = [];
    for (const m of rows) {
        let text: string;
        try { text = await decryptText(m.ciphertext, m.iv, env.MSG_KEY); } catch {
            console.log('legacy convert: a message could not be decrypted, chat left as it is', id);
            return false;
        }
        items.push({ seq: m.seq, from: m.from_wallet, text, at: m.created_at });
    }
    const stmts = [];
    for (const wallet of c ? [c.seller, c.buyer] : []) {
        const { state } = await loadLog(env, wallet);
        if (!state.account) continue; // never set up locked chat: their copy ends here (they had the notice)
        const blob = await sealLegacy(crypto.subtle, fromB64url(state.account.pk), { v: 1, chat: id, items });
        stmts.push(env.DB.prepare('INSERT OR REPLACE INTO legacy_sections (chat_id, wallet, account_pk, blob, created_at) VALUES (?, ?, ?, ?, ?)')
            .bind(id, wallet, state.account.pk, b64url(blob), t));
    }
    const lastSeq = rows[rows.length - 1].seq;
    stmts.push(env.DB.prepare(`UPDATE messages SET ciphertext = '', iv = 'moved' WHERE chat_id = ? AND seq <= ? AND ${PLAIN}`).bind(id, lastSeq));
    await env.DB.batch(stmts);
    return true;
}

export async function convertLegacy(env: Env, t: number, limit = 20): Promise<number> {
    const after = legacyAfter(env);
    if (!e2eeOn(env) || env.LEGACY_DONE === '1' || after === null || t < after) return 0;
    const { results } = await env.DB.prepare(`SELECT DISTINCT chat_id FROM messages WHERE ${PLAIN} LIMIT ?`).bind(limit).all<{ chat_id: string }>();
    let done = 0;
    for (const { chat_id: id } of results) {
        // One chat that fails must not stop the others (whole-system review, 13 Dec 2026): it stays as it is
        // (plain sending is already closed) and is tried again on the next run.
        try { if (await convertChat(env, id, t)) done++; } catch (e: any) { console.log('legacy convert failed', id, String(e?.message || e).slice(0, 120)); }
    }
    return done;
}

const now = () => Math.floor(Date.now() / 1000);
const newId = () => hex(crypto.getRandomValues(new Uint8Array(12)));
const testnet = (env: Env) => (env.TON_NETWORK || 'testnet') !== 'mainnet';
const show = (env: Env, raw: string) => friendly(raw, testnet(env));
const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? parseInt(v, 10) : d);
const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const moveWait = (env: Env) => num(env.WALLET_MOVE_HOURS, 24) * 3600;
const hoursText = (sec: number) => { const h = Math.max(1, Math.ceil(sec / 3600)); return h === 1 ? '1 hour' : `${h} hours`; };

/** The secret Telegram sends with every webhook call: made from the bot token, so it is never stored. */
export async function webhookSecret(botToken: string): Promise<string> {
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(botToken), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode('twinseal-webhook-v1')));
}
/** Compares two strings in the same time whatever they hold (no hints from timing). */
function safeEqual(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
}

export class HttpError extends Error {
    constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Telegram ids allowed while chat is in its testing phase, or null when chat is open to everyone. */
export function testers(env: Env): Set<string> | null {
    const ids = String(env.TESTERS || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
    return ids.length ? new Set(ids) : null;
}

/**
 * Item 66 (owner's real-phone test): locked chat on for the listed Telegram accounts only, while E2EE stays "0"
 * for everyone else. The id is taken only from a sign-in whose Telegram signature checks out; anything else
 * leaves the switch off. Returns the same env when nothing changes.
 */
export async function e2eeFor(req: Request, env: Env): Promise<Env> {
    if (env.E2EE === '1') return env;
    const ids = String(env.E2EE_TESTERS || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
    if (!ids.length) return env;
    const data = initDataOf(req);
    if (!data) return env;
    try {
        const tg = await validateInitData(data, env.BOT_TOKEN, num(env.INIT_DATA_MAX_AGE, DAY));
        return ids.includes(String(tg.id)) ? { ...env, E2EE: '1' } : env;
    } catch { return env; }
}

function cors(env: Env, req: Request): Record<string, string> {
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.FRONTEND_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const h: Record<string, string> = {
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Init-Data',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        // Browsers may reuse a preflight answer for this long (Chrome caps it at 2 h, Safari at 10 min).
        // Without it every call costs two Worker requests out of the free plan's 100,000 a day.
        'Access-Control-Max-Age': '7200',
        'Vary': 'Origin',
    };
    if (allowed.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
    return h;
}

const json = (env: Env, req: Request, data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors(env, req) },
    });

async function readCapped(req: Request, max: number): Promise<string> {
    if (!req.body) return '';
    const reader = req.body.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > max * 4) { await reader.cancel().catch(() => {}); throw new HttpError(413, 'Request is too large'); }
        parts.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) { all.set(p, at); at += p.byteLength; }
    const text = new TextDecoder().decode(all);
    if (text.length > max) throw new HttpError(413, 'Request is too large');
    return text;
}

async function body(req: Request, max = MAX_BODY): Promise<any> {
    // Refuse big bodies before reading them, when the size is announced.
    if (Number(req.headers.get('Content-Length') || 0) > max) throw new HttpError(413, 'Request is too large');
    // A body sent without a size (chunked) is read only up to the limit, never whole (whole-system review, 13 Dec 2026).
    const text = await readCapped(req, max);
    try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'Bad request'); }
}

function paused(env: Env) {
    if (env.CHAT_PAUSED === '1') throw new HttpError(503, 'Chat is paused for maintenance. Your trades are not affected.');
}

/**
 * Counts an action (cost = how many units it uses, normally 1) against a small fixed-window limit, in
 * one database statement (so parallel requests can't slip past it). Over the limit it writes nothing
 * and returns false. Like any fixed window, someone can use one window's allowance at its very end and
 * the next one's at the start, so short bursts can reach twice the limit; the limits are set with that in mind.
 */
async function allow(env: Env, key: string, limit: number, windowSec: number, t = now(), cost = 1): Promise<boolean> {
    if (limit <= 0 || cost > limit) return false;
    const win = Math.floor(t / windowSec);
    const r = await env.DB.prepare(
        `INSERT INTO limits (key, win, n, at) SELECT ?1, ?2, ?5, ?4 WHERE ?5 <= ?3
         ON CONFLICT(key) DO UPDATE SET n = CASE WHEN limits.win = ?2 THEN limits.n + ?5 ELSE ?5 END, win = ?2, at = ?4
         WHERE limits.win != ?2 OR limits.n + ?5 <= ?3`,
    ).bind(key, win, limit, t, cost).run();
    return r.meta.changes > 0;
}

// ---------- who is calling ----------
interface Me { tg: TgUser; wallet: string | null }

/** Telegram's signed login data. "Authorization: tma <initData>" (Telegram's own convention, and
 *  Cloudflare's logs hide headers named like that), or the older X-Init-Data header. */
/**
 * All toncenter requests together, for everyone: at most MAX_CHAIN_READS_PER_MINUTE (default 120) a
 * minute, retries included. The per-person limits stop one account; this stops many accounts together
 * from using up the shared toncenter key (security review, 11 Dec 2026). A check books its reads before
 * it starts (so "busy" is said before anything is used up); each retry of a failed read books one more
 * (see readsFor), and when none is left the read gives up. Over the limit: "try again in a minute".
 */
const CHAIN_READS = { link: 1, open: 4, holds: 3 }; // the most reads each check makes on its first try
const chainLimit = (env: Env) => num(env.MAX_CHAIN_READS_PER_MINUTE, 120);
const accountChainLimit = (env: Env) => num(env.MAX_CHAIN_READS_PER_ACCOUNT_MINUTE, LIMITS.chainTg.n);
const chainKeys = (tgId: number): [string, number][] => [[`chain:${tgId}`, LIMITS.chainTg.per], ['chain', 60]];
async function chainBudget(env: Env, reads: number, tgId: number): Promise<number> {
    const t = now();
    // One account first, so no single account can use up everyone's budget (Gemini, round 4).
    if (!(await allow(env, `chain:${tgId}`, accountChainLimit(env), LIMITS.chainTg.per, t, reads))) {
        throw new HttpError(429, 'Too many checks right now. Wait a minute, then try again.');
    }
    if (!(await allow(env, 'chain', chainLimit(env), 60, t, reads))) {
        await giveBack(env, chainKeys(tgId).slice(0, 1), t, reads);
        throw new HttpError(503, 'Chat is busy right now. Try again in a minute.', 'busy');
    }
    return t;
}

/** Returns booked units that were not used (only within the window they were booked in). */
async function giveBack(env: Env, keys: [string, number][], t: number, n: number) {
    if (n <= 0) return;
    try {
        await env.DB.batch(keys.map(([key, per]) => env.DB.prepare('UPDATE limits SET n = MAX(0, n - ?3) WHERE key = ?1 AND win = ?2').bind(key, Math.floor(t / per), n)));
    } catch (e: any) { console.log('budget give-back failed', String(e?.message || e).slice(0, 120)); }
}

/**
 * Decrypting costs CPU (10 ms per request on the free plan), so every load that decrypts more than
 * FREE_DECRYPTS messages or previews counts them all against MAX_DECRYPTS_PER_HOUR (default 5000) per
 * Telegram account. The usual refresh (new messages only) stays free. Before 11 Dec 2026 (round 4) only
 * loads above a threshold counted, so a loop of loads just under it escaped (DeepSeek, Gemini).
 */
async function decryptBudget(env: Env, tgId: number, n: number) {
    if (n > FREE_DECRYPTS && !(await allow(env, `dec:${tgId}`, num(env.MAX_DECRYPTS_PER_HOUR, LIMITS.decrypt.n), LIMITS.decrypt.per, now(), n))) {
        throw new HttpError(429, 'Too many chat loads. Wait a few minutes, then try again.');
    }
}

function initDataOf(req: Request): string | null {
    const a = req.headers.get('Authorization') || '';
    if (/^tma\s+/i.test(a)) return a.replace(/^tma\s+/i, '');
    return req.headers.get('X-Init-Data');
}

async function auth(req: Request, env: Env): Promise<Me> {
    let tg: TgUser;
    try { tg = await validateInitData(initDataOf(req), env.BOT_TOKEN, num(env.INIT_DATA_MAX_AGE, DAY)); } catch (e: any) { throw new HttpError(401, e.message); }
    // Testing phase: people not on the list are turned away before anything about them is stored.
    const list = testers(env);
    if (list && !list.has(String(tg.id))) throw new HttpError(403, 'Chat is still being tested and is not open yet.', 'not-tester');
    // Nothing is stored here: a Telegram account is saved only when it links a wallet (security review,
    // 11 Dec 2026: before, everyone who opened the app got a row, against the Privacy page).
    const row = await env.DB.prepare('SELECT wallet FROM users WHERE tg_id = ?').bind(tg.id).first<{ wallet: string | null }>();
    return { tg, wallet: row?.wallet ?? null };
}

function needWallet(me: Me): string {
    if (!me.wallet) throw new HttpError(403, 'Connect and confirm your wallet first', 'no-wallet');
    return me.wallet;
}

interface ChatRow { id: string; nft: string; collection: string; seller: string; buyer: string; listing: string | null; created_at: number; last_at: number }

async function chatFor(env: Env, id: string, wallet: string): Promise<ChatRow> {
    const c = await env.DB.prepare('SELECT * FROM chats WHERE id = ?').bind(id).first<ChatRow>();
    // Same answer for "no such chat" and "not yours", so nobody can probe chat ids.
    if (!c || (c.seller !== wallet && c.buyer !== wallet)) throw new HttpError(404, 'Chat not found');
    return c;
}

const other = (c: ChatRow, w: string) => (c.seller === w ? c.buyer : c.seller);

async function isBlocked(env: Env, blocker: string, blocked: string) {
    return !!(await env.DB.prepare('SELECT 1 AS x FROM blocks WHERE blocker = ? AND blocked = ?').bind(blocker, blocked).first());
}

/**
 * Has `blocker` blocked this person? Checks the wallet AND the Telegram account behind it, so a
 * blocked person can't come back by confirming a different wallet (security review, 11 Dec 2026).
 */
async function blockedBy(env: Env, blocker: string, me: Me & { wallet: string }) {
    if (await isBlocked(env, blocker, me.wallet)) return true;
    return !!(await env.DB.prepare('SELECT 1 AS x FROM tg_blocks WHERE blocker = ? AND blocked_tg = ?').bind(blocker, me.tg.id).first());
}

// ---------- handlers ----------
export function createServer(makeReads: (env: Env, hooks?: ReadHooks) => ChainReads & Partial<ListingReads>, opts: { fetch?: FetchLike } = {}) {
    const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));
    /**
     * Blockchain reads for one request: each retry of a failed read books one more unit, from this account's
     * budget and from everyone's (ChatGPT, round 5: retries used to count only for everyone, so one account
     * whose checks kept failing could use far more than its share). Retry units are never given back.
     */
    const readsFor = (env: Env, tgId: number) => makeReads(env, {
        beforeRetry: async () => {
            const t = now();
            if (!(await allow(env, `chain:${tgId}`, accountChainLimit(env), LIMITS.chainTg.per, t))) return false;
            if (await allow(env, 'chain', chainLimit(env), 60, t)) return true;
            await giveBack(env, chainKeys(tgId).slice(0, 1), t, 1);
            return false;
        },
    });

    /**
     * Runs a blockchain check: books the most reads it may make (for this account and for everyone), counts
     * the reads it really makes, and gives back the rest afterwards. So the budget follows real toncenter
     * requests, and a check that stops early (a made-up item, an expired code) costs only what it read
     * (ChatGPT, round 4). Retries book their own units through readsFor (both budgets).
     */
    async function withChain<T>(env: Env, tgId: number, reads: number, f: (r: ChainReads) => Promise<T>): Promise<T> {
        const t = await chainBudget(env, reads, tgId);
        const base = readsFor(env, tgId);
        let used = 0;
        const counted = {} as ChainReads;
        for (const k of Object.keys(base) as (keyof ChainReads)[]) {
            (counted as any)[k] = (...a: unknown[]) => { used++; return (base[k] as (...x: unknown[]) => unknown)(...a); };
        }
        try { return await f(counted); } finally { await giveBack(env, chainKeys(tgId), t, reads - used); }
    }

    async function alertsOn(env: Env, tgId: number) {
        const r = await env.DB.prepare('SELECT alerts FROM settings WHERE tg_id = ?').bind(tgId).first<{ alerts: number }>();
        return r ? r.alerts === 1 : true;
    }

    /** One message from @TwinsealBot. Errors are logged without the token and never break the request. */
    async function botSay(env: Env, chatId: number, text: string, button?: { text: string; url: string }) {
        try {
            const res = await doFetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: chatId, text, disable_web_page_preview: true,
                    ...(button ? { reply_markup: { inline_keyboard: [[button]] } } : {}),
                }),
            });
            if (!res.ok) console.log('bot message not delivered', res.status);
        } catch (e: any) {
            console.log('bot message failed', redact(e?.message));
        }
    }
    const later = (ctx: Ctx | undefined, job: Promise<unknown>) => (ctx ? ctx.waitUntil(job) : job);

    async function me(req: Request, env: Env) {
        const m = await auth(req, env);
        // Has another Telegram account asked to take this wallet? Then the app asks this person to confirm it again.
        const asked = m.wallet
            ? await env.DB.prepare('SELECT at FROM pending_links WHERE wallet = ? AND tg_id != ? AND at > ?').bind(m.wallet, m.tg.id, now() - moveWait(env) - MOVE_WINDOW).first<{ at: number }>()
            : null;
        return {
            wallet: m.wallet ? show(env, m.wallet) : null, network: testnet(env) ? 'testnet' : 'mainnet', paused: env.CHAT_PAUSED === '1',
            alerts: await alertsOn(env, m.tg.id),
            moveAsked: !!asked,
        };
    }

    async function settings(req: Request, env: Env) {
        const m = await auth(req, env);
        needWallet(m);
        const { alerts } = await body(req);
        if (typeof alerts !== 'boolean') throw new HttpError(400, 'Bad request');
        if ((await alertsOn(env, m.tg.id)) === alerts) return { alerts }; // nothing to change, nothing written
        if (!(await allow(env, `set:${m.tg.id}`, LIMITS.settings.n, LIMITS.settings.per))) throw new HttpError(429, 'Too many changes. Try again in an hour.');
        await env.DB.prepare('INSERT INTO settings (tg_id, alerts) VALUES (?1, ?2) ON CONFLICT(tg_id) DO UPDATE SET alerts = ?2').bind(m.tg.id, alerts ? 1 : 0).run();
        return { alerts };
    }

    /**
     * "New message" alert through the bot. It never contains the message text (no scam links in
     * notifications, and less to leak), only a button that opens the chat inside Twinseal.
     * Skipped when alerts are off (for everyone or for this person), chat is paused, or this person
     * was alerted about this chat in the last few minutes. Telegram errors are ignored: the message is saved anyway.
     */
    async function alert(env: Env, chatId: string, to: string) {
        try {
            if (env.ALERTS === '0' || env.CHAT_PAUSED === '1' || !env.BOT_USERNAME || !env.BOT_TOKEN) return;
            const user = await env.DB.prepare('SELECT tg_id FROM users WHERE wallet = ?').bind(to).first<{ tg_id: number }>();
            if (!user || !(await alertsOn(env, user.tg_id))) return;
            const t = now();
            const gap = num(env.ALERT_GAP_MINUTES, 10) * 60;
            const claimed = await env.DB.prepare(
                `INSERT INTO alerts (chat_id, wallet, last_at) VALUES (?1, ?2, ?3)
                 ON CONFLICT(chat_id, wallet) DO UPDATE SET last_at = ?3 WHERE last_at <= ?3 - ?4`,
            ).bind(chatId, to, t, gap).run();
            if (!claimed.meta.changes) return;
            await botSay(env, user.tg_id,
                'You have a new message in a Twinseal deal chat.\n\nOpen it in the app to read it. Twinseal never asks you to send GRAM or sign anything outside the app. You can turn these alerts off in Chats.',
                { text: 'Open chat', url: `https://t.me/${env.BOT_USERNAME}?startapp=chat_${chatId}` });
        } catch (e: any) {
            console.log('alert failed', redact(e?.message));
        }
    }

    // ---------- new-listing alerts (item 39) ----------
    /** One Telegram Bot API call. Returns the HTTP status (0 = Telegram could not be reached) and the answer. */
    async function tgCall(env: Env, method: string, payload: unknown): Promise<{ status: number; data: any }> {
        try {
            const res = await doFetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
            });
            if (res.status !== 200) console.log('telegram', method, 'answered', res.status);
            return { status: res.status, data: await res.json().catch(() => null) };
        } catch (e: any) {
            console.log('telegram', method, 'failed', redact(e?.message));
            return { status: 0, data: null };
        }
    }

    const alertsAvailable = (env: Env) => env.ALERTS !== '0' && env.CHAT_PAUSED !== '1' && !!env.BOT_USERNAME && !!env.BOT_TOKEN;
    const ALERT_DEFAULTS = { on: false, every: 24, kinds: ['username', 'number', 'gift'], maxPrice: null as string | null };

    async function listingAlertsView(env: Env, tgId: number) {
        const r = await env.DB.prepare('SELECT every_h, kinds, max_price FROM listing_alerts WHERE tg_id = ?').bind(tgId)
            .first<{ every_h: number; kinds: number; max_price: number | null }>();
        const base = r
            ? { on: true, every: r.every_h, kinds: kindNames(r.kinds), maxPrice: r.max_price === null ? null : fromNano(BigInt(r.max_price)) }
            : ALERT_DEFAULTS;
        const recap = !!(await env.DB.prepare('SELECT 1 AS x FROM sales_recap WHERE tg_id = ?').bind(tgId).first());
        return { ...base, recap, available: alertsAvailable(env), bot: env.BOT_USERNAME || null };
    }

    async function listingAlertsGet(req: Request, env: Env) {
        const m = await auth(req, env);
        return listingAlertsView(env, m.tg.id);
    }

    /**
     * Turn new-listing alerts on, change them or turn them off. No wallet needed: alerts only go to the
     * Telegram account that asked, in its own chat with the bot. Turning on sends a confirmation first;
     * if Telegram says the bot can't message this person (never started it, or blocked it), nothing is saved.
     * Turning off deletes the row (nothing about the person is kept).
     */
    async function listingAlertsSet(req: Request, env: Env) {
        const m = await auth(req, env);
        const b = await body(req);
        if (typeof b?.on !== 'boolean') throw new HttpError(400, 'Bad request');
        const id = m.tg.id;
        const cur = await env.DB.prepare('SELECT every_h, kinds, max_price, since FROM listing_alerts WHERE tg_id = ?').bind(id)
            .first<{ every_h: number; kinds: number; max_price: number | null; since: number }>();
        if (!b.on) {
            if (cur) await env.DB.prepare('DELETE FROM listing_alerts WHERE tg_id = ?').bind(id).run();
            return listingAlertsView(env, id);
        }
        const c = parseChoice(b);
        if (typeof c === 'string') throw new HttpError(400, c);
        const maxPrice = c.maxPrice === null ? null : Number(c.maxPrice);
        if (cur && cur.every_h === c.every && cur.kinds === c.kinds && cur.max_price === maxPrice) return listingAlertsView(env, id);
        if (!(await allow(env, `la:${id}`, LIMITS.listingAlerts.n, LIMITS.listingAlerts.per))) throw new HttpError(429, 'Too many changes. Try again in an hour.');
        const t = now();
        if (cur) {
            const next = Math.max(t, cur.since + c.every * 3600);
            await env.DB.prepare('UPDATE listing_alerts SET every_h = ?2, kinds = ?3, max_price = ?4, next_at = ?5 WHERE tg_id = ?1')
                .bind(id, c.every, c.kinds, maxPrice, next).run();
            return listingAlertsView(env, id);
        }
        if (!alertsAvailable(env)) throw new HttpError(503, 'Alerts are paused right now. Try again later.', 'alerts-paused');
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM listing_alerts').first<{ n: number }>();
        if ((n?.n ?? 0) >= num(env.MAX_LISTING_ALERT_USERS, 2000)) throw new HttpError(503, 'Alerts are full right now. Please try again in a few days.', 'alerts-full');
        // The confirmation proves the bot may message this person. Only then is anything saved.
        const r = await tgCall(env, 'sendMessage', {
            chat_id: id, text: confirmText(c), disable_web_page_preview: true,
            reply_markup: { inline_keyboard: [[{ text: 'Stop alerts', callback_data: STOP_DATA }]] },
        });
        if (r.status === 403 || r.status === 400) {
            throw new HttpError(409, `@${env.BOT_USERNAME} can't message you yet. Open @${env.BOT_USERNAME} in Telegram, press Start, then try again.`, 'bot-cant-message');
        }
        if (r.status !== 200) throw new HttpError(503, "Couldn't reach Telegram just now. Try again in a minute.");
        await env.DB.prepare(`INSERT INTO listing_alerts (tg_id, every_h, kinds, max_price, since, next_at, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?5)
            ON CONFLICT(tg_id) DO UPDATE SET every_h = ?2, kinds = ?3, max_price = ?4`).bind(id, c.every, c.kinds, maxPrice, t, t + c.every * 3600).run();
        return listingAlertsView(env, id);
    }

    /** Daily sales recap (item 42) on or off. Same rules as listing alerts: a confirmation first, nothing saved if the bot can't message the person. */
    async function salesRecapSet(req: Request, env: Env) {
        const m = await auth(req, env);
        const b = await body(req);
        if (typeof b?.on !== 'boolean') throw new HttpError(400, 'Bad request');
        const id = m.tg.id;
        const cur = await env.DB.prepare('SELECT 1 AS x FROM sales_recap WHERE tg_id = ?').bind(id).first();
        if (!b.on) {
            if (cur) await env.DB.prepare('DELETE FROM sales_recap WHERE tg_id = ?').bind(id).run();
            return listingAlertsView(env, id);
        }
        if (cur) return listingAlertsView(env, id);
        if (!(await allow(env, `la:${id}`, LIMITS.listingAlerts.n, LIMITS.listingAlerts.per))) throw new HttpError(429, 'Too many changes. Try again in an hour.');
        if (!alertsAvailable(env)) throw new HttpError(503, 'Alerts are paused right now. Try again later.', 'alerts-paused');
        const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM sales_recap').first<{ n: number }>();
        if ((n?.n ?? 0) >= num(env.MAX_LISTING_ALERT_USERS, 2000)) throw new HttpError(503, 'The recap is full right now. Please try again in a few days.', 'alerts-full');
        const r = await tgCall(env, 'sendMessage', {
            chat_id: id, text: RECAP_CONFIRM, disable_web_page_preview: true,
            reply_markup: { inline_keyboard: [[{ text: 'Stop daily recap', callback_data: RECAP_STOP }]] },
        });
        if (r.status === 403 || r.status === 400) {
            throw new HttpError(409, `@${env.BOT_USERNAME} can't message you yet. Open @${env.BOT_USERNAME} in Telegram, press Start, then try again.`, 'bot-cant-message');
        }
        if (r.status !== 200) throw new HttpError(503, "Couldn't reach Telegram just now. Try again in a minute.");
        const t = now();
        await env.DB.prepare('INSERT OR IGNORE INTO sales_recap (tg_id, since, next_at, created_at) VALUES (?1, ?2, ?3, ?2)').bind(id, t, t + 86400).run();
        return listingAlertsView(env, id);
    }

    /**
     * Telegram calls this when someone taps "Stop alerts" or sends /start or /stop to the bot. Only calls
     * that carry the webhook secret (made from the bot token, never stored) are accepted. Telegram always
     * gets 200 back for accepted calls, so it does not repeat them.
     */
    async function telegramUpdate(req: Request, env: Env): Promise<Response> {
        const ok = () => new Response('ok', { status: 200 });
        if (!env.BOT_TOKEN || !safeEqual(req.headers.get('X-Telegram-Bot-Api-Secret-Token') || '', await webhookSecret(env.BOT_TOKEN))) {
            return new Response('Forbidden', { status: 403 });
        }
        let u: any;
        try { u = await body(req); } catch { return ok(); }
        const bot = env.BOT_USERNAME || 'TwinsealBot';
        const cq = u?.callback_query;
        if (cq && typeof cq.id === 'string' && Number.isSafeInteger(cq.from?.id)) {
            // Stopping always works, even over the reply limit: only the reply is skipped (whole-system review, 13 Dec 2026).
            const replyOk = await allow(env, `bot:${cq.from.id}`, LIMITS.bot.n, LIMITS.bot.per);
            if (cq.data === STOP_DATA) await env.DB.prepare('DELETE FROM listing_alerts WHERE tg_id = ?').bind(cq.from.id).run();
            if (cq.data === RECAP_STOP) await env.DB.prepare('DELETE FROM sales_recap WHERE tg_id = ?').bind(cq.from.id).run();
            if (!replyOk) return ok();
            if (cq.data === STOP_DATA) {
                await tgCall(env, 'answerCallbackQuery', { callback_query_id: cq.id, show_alert: true, text: 'New-listing alerts are off. You can turn them on again in the app: Market → Alerts.' });
            } else if (cq.data === RECAP_STOP) {
                await tgCall(env, 'answerCallbackQuery', { callback_query_id: cq.id, show_alert: true, text: 'The daily sales recap is off. You can turn it on again in the app: Market → Alerts.' });
            } else {
                await tgCall(env, 'answerCallbackQuery', { callback_query_id: cq.id });
            }
            return ok();
        }
        const msg = u?.message;
        if (msg?.chat?.type !== 'private' || !Number.isSafeInteger(msg.from?.id) || msg.chat.id !== msg.from.id || typeof msg.text !== 'string') return ok();
        const cmd = /^\/(start|stop|visits)(?:@\w+)?(?:\s|$)/i.exec(msg.text.trim())?.[1]?.toLowerCase();
        if (!cmd) return ok();
        if (cmd === 'stop') {
            // As above: /stop always stops; only the reply counts against the limit.
            const a = await env.DB.prepare('DELETE FROM listing_alerts WHERE tg_id = ?').bind(msg.from.id).run();
            const r = await env.DB.prepare('DELETE FROM sales_recap WHERE tg_id = ?').bind(msg.from.id).run();
            if (!(await allow(env, `bot:${msg.from.id}`, LIMITS.bot.n, LIMITS.bot.per))) return ok();
            await tgCall(env, 'sendMessage', {
                chat_id: msg.from.id,
                text: a.meta.changes || r.meta.changes
                    ? 'New-listing alerts and the daily sales recap are off. You can turn them on again in the app: Market → Alerts. (Messages from people you chat with still arrive.)'
                    : 'You have no new-listing alerts or daily recap on.',
            });
            return ok();
        }
        if (!(await allow(env, `bot:${msg.from.id}`, LIMITS.bot.n, LIMITS.bot.per))) return ok();
        if (cmd === 'visits') {
            // Private website visitor count (item 50): only the owner (secret REPORTS_TO) gets numbers.
            const owner = ownerId(env.REPORTS_TO);
            const text = owner === msg.from.id
                ? await visitsNow(env.SITE_DB ?? env.DB, now())
                : owner === null
                    ? `Website visit numbers go only to the Twinseal owner. Owner: save ${msg.from.id} (your Telegram user ID) as the secret REPORTS_TO on the twinseal-chat worker in Cloudflare, then send /visits again.`
                    : 'This command is only for the Twinseal team.';
            await tgCall(env, 'sendMessage', { chat_id: msg.from.id, text, disable_web_page_preview: true });
        } else {
            await tgCall(env, 'sendMessage', {
                chat_id: msg.from.id, disable_web_page_preview: true,
                text: 'Welcome to Twinseal: buy and sell Telegram usernames, numbers and gifts with on-chain escrow.\n\n'
                    + 'Tap Open Twinseal to start. Want to hear about new listings? Turn on alerts in the app: Market → Alerts.\n\n'
                    + 'Twinseal never asks you to send GRAM or sign anything outside the app.',
                reply_markup: { inline_keyboard: [[{ text: 'Open Twinseal', url: `https://t.me/${bot}?startapp=market` }]] },
            });
        }
        return ok();
    }

    /**
     * Points the bot's webhook at this server, once (remembered by a fingerprint, never the secret). If the
     * bot already sends its updates somewhere else, it is left alone and the log says so.
     */
    async function ensureWebhook(env: Env, tg: (method: string, payload: unknown) => Promise<{ status: number; data: any }>) {
        if (!env.PUBLIC_URL || !env.BOT_TOKEN || !/^https:\/\/[a-z0-9.-]+$/i.test(env.PUBLIC_URL.replace(/\/$/, ''))) return;
        const url = env.PUBLIC_URL.replace(/\/$/, '') + '/tg/webhook';
        const secret = await webhookSecret(env.BOT_TOKEN);
        const mark = await sha256hex(url + '|' + secret);
        const have = await env.DB.prepare('SELECT value FROM meta WHERE key = \'webhook\'').first<{ value: string }>();
        if (have?.value === mark) return;
        const info = await tg('getWebhookInfo', {});
        const current = info.data?.result?.url;
        if (info.status !== 200 || typeof current !== 'string') return;
        if (current && current !== url) { console.log('listing alerts: the bot already has another webhook; left as it is'); return; }
        const r = await tg('setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'callback_query'], max_connections: 5 });
        if (r.status === 200 && r.data?.ok) await setMeta(env.DB, 'webhook', mark);
    }

    /** One run of the new-listing alerts (every 15 minutes). Never more than RUN_BUDGET outside requests. */
    async function alertsRun(env: Env, t = now()): Promise<RunResult> {
        const budget = { left: RUN_BUDGET };
        const take = () => (budget.left > 0 ? (budget.left--, true) : false);
        let booked = 0, used = 0;
        const tg = async (method: string, payload: unknown) => (take() ? tgCall(env, method, payload) : { status: 0, data: null });
        if (alertsAvailable(env)) await ensureWebhook(env, tg);
        const base = makeReads(env, { beforeRetry: async () => take() && allow(env, 'chain', chainLimit(env), 60, t) });
        const reads = {} as ChainReads & Partial<ListingReads>;
        for (const k of Object.keys(base) as (keyof typeof base)[]) {
            (reads as any)[k] = (...a: unknown[]) => {
                if (!take()) throw new ChainUnavailable();
                used++;
                return (base[k] as (...x: unknown[]) => unknown)(...a);
            };
        }
        try {
            return await runListingAlerts({
                db: env.DB, reads, registry: Address.parse(env.REGISTRY),
                collections: String(env.COLLECTIONS || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => Address.parse(s)),
                tg: async (method, payload) => (await tg(method, payload)).status,
                chainBook: async (n) => { if (await allow(env, 'chain', chainLimit(env), 60, t, n)) { booked += n; return true; } return false; },
                bot: env.BOT_USERNAME || 'TwinsealBot', testnet: testnet(env), sending: alertsAvailable(env), budget,
                testWallets: parseTestWallets(env.TEST_WALLETS),
            }, t);
        } finally {
            await giveBack(env, [['chain', 60]], t, booked - used);
        }
    }

    async function proofPayload(req: Request, env: Env) {
        const m = await auth(req, env);
        if (!(await allow(env, `pay:${m.tg.id}`, LIMITS.payload.n, LIMITS.payload.per))) {
            throw new HttpError(429, 'Too many sign-in attempts. Wait 15 minutes, then try again.');
        }
        const payload = newId() + newId();
        await env.DB.batch([
            env.DB.prepare('DELETE FROM proof_payloads WHERE expires_at < ?').bind(now()),
            env.DB.prepare('INSERT INTO proof_payloads (payload, tg_id, expires_at) VALUES (?, ?, ?)').bind(payload, m.tg.id, now() + PROOF_TTL),
        ]);
        return { payload };
    }

    async function linkWallet(req: Request, env: Env, ctx?: Ctx) {
        paused(env);
        const m = await auth(req, env);
        const { address, proof, network } = await body(req);
        const want = testnet(env) ? '-3' : '-239';
        if (network !== undefined && String(network) !== want) throw new HttpError(400, `Please switch your wallet to ${testnet(env) ? 'testnet' : 'mainnet'}`);
        const p = proof as TonProof;
        // Cheap checks first (shape, website, time, address), then the one-time code, and only then
        // the blockchain read: a junk request never costs a toncenter call (security review, 11 Dec 2026).
        try { checkTonProofShape(p, env.FRONTEND_DOMAIN); } catch (e: any) { throw new HttpError(400, e.message); }
        let raw: string;
        try { raw = rawAddress(address); } catch (e: any) { throw new HttpError(400, e.message); }
        const expired = () => new HttpError(400, 'Sign-in request expired, try again');
        if (!(await env.DB.prepare('SELECT 1 AS x FROM proof_payloads WHERE payload = ? AND tg_id = ? AND expires_at >= ?').bind(p.payload, m.tg.id, now()).first())) throw expired();
        // The read is booked before the code is used up, so "busy" doesn't cost the person their code.
        const key = await withChain(env, m.tg.id, CHAIN_READS.link, async (r) => {
            // Single use: the code is deleted whether or not the proof checks out.
            const del = await env.DB.prepare('DELETE FROM proof_payloads WHERE payload = ? AND tg_id = ? AND expires_at >= ?').bind(p.payload, m.tg.id, now()).run();
            if (del.meta.changes !== 1) throw expired();
            return r.publicKey(Address.parseRaw(raw));
        });
        if (!key) throw new HttpError(400, 'This wallet is not active yet. Send any transaction from it once, then try again.');
        try { await verifyTonProof({ address: raw, proof: p, publicKeyHex: key, expectedDomain: env.FRONTEND_DOMAIN }); } catch (e: any) { throw new HttpError(400, e.message); }
        // One Telegram account can't hop between many wallets (each new wallet would get fresh daily
        // limits and a clean block list). Counted only for a proven, different wallet.
        if (raw !== m.wallet && !(await allow(env, `link:${m.tg.id}`, num(env.MAX_WALLET_LINKS_PER_DAY, 3), DAY))) {
            throw new HttpError(429, 'You confirmed several wallets today. Try again tomorrow.');
        }
        const t = now();
        const shown = short(show(env, raw));
        const bot = '@' + (env.BOT_USERNAME || 'TwinsealBot');
        const prev = await env.DB.prepare('SELECT tg_id FROM users WHERE wallet = ? AND tg_id != ?').bind(raw, m.tg.id).first<{ tg_id: number }>();
        if (prev) {
            // The wallet is already used by another Telegram account. A wallet signature proves control of the
            // wallet, but it can be tricked out of someone on a look-alike site (TON Connect can't stop that).
            // So the move waits WALLET_MOVE_HOURS (24): the other account is told at once and stops the move by
            // confirming the wallet again, and this account must confirm once more after the wait
            // (security review, 11 Dec 2026; before, the wallet and its chats moved at once).
            const wait = moveWait(env);
            const asked = await env.DB.prepare('SELECT tg_id, at FROM pending_links WHERE wallet = ?').bind(raw).first<{ tg_id: number; at: number }>();
            if (!asked || asked.tg_id !== m.tg.id || t - asked.at > wait + MOVE_WINDOW) {
                await env.DB.prepare('INSERT INTO pending_links (wallet, tg_id, at) VALUES (?1, ?2, ?3) ON CONFLICT(wallet) DO UPDATE SET tg_id = ?2, at = ?3')
                    .bind(raw, m.tg.id, t).run();
                if (env.BOT_TOKEN) {
                    later(ctx, botSay(env, prev.tg_id,
                        `Security notice: someone confirmed your wallet ${shown} for Twinseal chat from a different Telegram account. They can move its chats there in ${hoursText(wait)}.\n\n` +
                        `If that was you, ignore this. If not: open Twinseal from ${bot}, go to Chats and tap "Confirm again" at the bottom to stop it, and never connect your wallet on a site you reached from a link. Chat can never move your GRAM or items.`));
                }
                throw new HttpError(409, `This wallet is already used for chat by another Telegram account. For your safety it can move to this account after ${hoursText(wait)}, and that account was told. Confirm the wallet here again after that to finish.`, 'wallet-moving');
            }
            if (t - asked.at < wait) {
                throw new HttpError(409, `This wallet is moving to this Telegram account. For your safety that takes ${hoursText(wait)}. Confirm the wallet here again in about ${hoursText(wait - (t - asked.at))}.`, 'wallet-moving');
            }
        }
        // One transaction, and every step re-checks what was decided above, so a "Confirm again" from the
        // other account at the same moment can't be overwritten (Grok, round 3): the other account's link is
        // released only while this account's move request is still there and old enough, and this account
        // gets the wallet only if nobody else holds it at that point.
        await env.DB.batch([
            env.DB.prepare(
                `UPDATE users SET wallet = NULL WHERE wallet = ?1 AND tg_id != ?2 AND ?4 = 1
                   AND EXISTS (SELECT 1 FROM pending_links WHERE wallet = ?1 AND tg_id = ?2 AND at <= ?3)`,
            ).bind(raw, m.tg.id, t - moveWait(env), prev ? 1 : 0),
            env.DB.prepare(
                `INSERT INTO users (tg_id, wallet, linked_at, created_at) SELECT ?1, ?2, ?3, ?3
                   WHERE NOT EXISTS (SELECT 1 FROM users WHERE wallet = ?2 AND tg_id != ?1)
                 ON CONFLICT(tg_id) DO UPDATE SET wallet = ?2, linked_at = ?3`,
            ).bind(m.tg.id, raw, t),
            // Holding the wallet now cancels any pending move of it to another account (or ends a finished one).
            env.DB.prepare('DELETE FROM pending_links WHERE wallet = ?1 AND EXISTS (SELECT 1 FROM users WHERE tg_id = ?2 AND wallet = ?1)').bind(raw, m.tg.id),
        ]);
        const got = await env.DB.prepare('SELECT wallet FROM users WHERE tg_id = ?').bind(m.tg.id).first<{ wallet: string | null }>();
        if (got?.wallet !== raw) throw new HttpError(409, 'Another Telegram account confirmed this wallet at the same moment. Try again.', 'wallet-moving');
        if (prev && env.BOT_TOKEN) {
            later(ctx, botSay(env, prev.tg_id,
                `Your wallet ${shown} now chats on Twinseal from a different Telegram account (asked at least ${hoursText(moveWait(env))} ago, and you were told).\n\n` +
                `If that was not you: open Twinseal from ${bot}, go to Chats and tap "Confirm wallet" to take it back, and never connect your wallet on a site you reached from a link. Chat can never move your GRAM or items.`));
        }
        return { wallet: show(env, raw) };
    }

    function chatView(env: Env, c: ChatRow, w: string, extra: Record<string, unknown> = {}) {
        return {
            id: c.id,
            item: show(env, c.nft),
            collection: show(env, c.collection),
            listing: c.listing ? show(env, c.listing) : null,
            role: c.seller === w ? 'seller' : 'buyer',
            other: show(env, other(c, w)),
            createdAt: c.created_at,
            lastAt: c.last_at,
            // Quiet chats move to "Archived" in the app. Nothing is deleted; a new message brings the chat back.
            archived: c.last_at < now() - num(env.ARCHIVE_DAYS, 30) * DAY,
            ...extra,
        };
    }

    async function openChat(req: Request, env: Env) {
        paused(env);
        const m = await auth(req, env);
        const buyer = needWallet(m);
        const { item } = await body(req);
        if (!(await allow(env, `open:${m.tg.id}`, LIMITS.open.n, LIMITS.open.per))) {
            throw new HttpError(429, 'Too many chat requests. Wait a few minutes, then try again.');
        }
        // A made-up item is refused before any blockchain read is booked (DeepSeek, round 4).
        try { Address.parse(String(item || '')); } catch { throw new HttpError(400, 'Not a valid item address'); }
        let resolved;
        try {
            resolved = await withChain(env, m.tg.id, CHAIN_READS.open, (r) => resolveItem(r, String(item || ''), {
                registry: Address.parse(env.REGISTRY),
                collections: String(env.COLLECTIONS || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => Address.parse(s)),
            }));
        } catch (e: any) {
            if (e instanceof ChainCheckError) throw new HttpError(400, e.message);
            throw e;
        }
        if (resolved.seller === buyer) throw new HttpError(400, 'This is your own item');
        const existing = await env.DB.prepare('SELECT * FROM chats WHERE nft = ? AND seller = ? AND buyer = ?')
            .bind(resolved.nft, resolved.seller, buyer).first<ChatRow>();
        if (existing) return chatView(env, existing, buyer);
        // New chats start from a Twinseal listing (as in the app), so nobody can message every owner
        // of a username or number through the API. CHAT_ANY_ITEM = "1" allows any item again.
        if (!resolved.listing && env.CHAT_ANY_ITEM !== '1') throw new HttpError(400, 'Chat starts from a Twinseal listing, and this item is not listed right now.', 'not-listed');
        if (await blockedBy(env, resolved.seller, { ...m, wallet: buyer })) throw new HttpError(403, 'The seller does not accept chats from you');
        const limit = num(env.MAX_NEW_CHATS_PER_DAY, 20);
        const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM chats WHERE buyer = ? AND created_at > ?').bind(buyer, now() - DAY).first<{ n: number }>();
        if ((today?.n ?? 0) >= limit) throw new HttpError(429, 'You started many chats today. Try again tomorrow.');
        // The same daily limit also per Telegram account, so switching wallets doesn't reset it.
        if (!(await allow(env, `new:${m.tg.id}`, limit, DAY))) throw new HttpError(429, 'You started many chats today. Try again tomorrow.');
        const t = now();
        // The limit is checked again inside the insert itself, so parallel requests can't exceed it.
        await env.DB.prepare(
            `INSERT OR IGNORE INTO chats (id, nft, collection, seller, buyer, listing, created_at, last_at)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7
             WHERE (SELECT COUNT(*) FROM chats WHERE buyer = ?5 AND created_at > ?7 - ${DAY}) < ?8`,
        ).bind(newId(), resolved.nft, resolved.collection, resolved.seller, buyer, resolved.listing, t, limit).run();
        const c = await env.DB.prepare('SELECT * FROM chats WHERE nft = ? AND seller = ? AND buyer = ?').bind(resolved.nft, resolved.seller, buyer).first<ChatRow>();
        if (!c) throw new HttpError(429, 'You started many chats today. Try again tomorrow.');
        return chatView(env, c, buyer);
    }

    async function lastMessage(env: Env, chatId: string) {
        return env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY seq DESC LIMIT 1').bind(chatId).first<any>();
    }

    // One query for the whole list, last message included (security review, 11 Dec 2026: one query per
    // chat broke the list past ~45 chats, because D1's free plan allows 50 queries per request).
    // A buyer's chat shows up for the seller only once the buyer has written something.
    async function listChats(req: Request, env: Env, url: URL) {
        const m = await auth(req, env);
        const w = needWallet(m);
        // ?since=<newest lastAt the app already has>: previews are decrypted only for chats that changed since
        // then (the app keeps its copy of the others), so the 20-second refresh costs almost no CPU.
        const since = Math.min(Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0), 2_000_000_000);
        // ?before=<lastAt>.<id> (the "next" of the previous page): the next page of older chats ("Show older chats").
        const before = url.searchParams.get('before');
        const page = before ? /^(\d{1,10})\.([A-Za-z0-9]{1,40})$/.exec(before) : null;
        if (before && !page) throw new HttpError(400, 'Bad list page');
        const { results } = await env.DB.prepare(
            `SELECT c.*, lm.ciphertext AS last_ct, lm.iv AS last_iv, lm.from_wallet AS last_from,
               (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.from_wallet != ?1
                  AND m.seq > COALESCE((SELECT last_seq FROM reads r WHERE r.chat_id = c.id AND r.wallet = ?1), 0)) AS unread
             FROM chats c
             LEFT JOIN messages lm ON lm.chat_id = c.id AND lm.seq = (SELECT MAX(seq) FROM messages x WHERE x.chat_id = c.id)
             WHERE (c.seller = ?1 OR c.buyer = ?1) AND (lm.id IS NOT NULL OR c.seller != ?1)
               ${page ? 'AND (c.last_at < ?2 OR (c.last_at = ?2 AND c.id < ?3))' : ''}
             ORDER BY c.last_at DESC, c.id DESC LIMIT ${MAX_LIST + 1}`,
        ).bind(w, ...(page ? [parseInt(page[1], 10), page[2]] : [])).all<ChatRow & { unread: number; last_ct: string | null; last_iv: string | null; last_from: string | null }>();
        const more = results.length > MAX_LIST; // the app then offers "Show older chats"
        if (more) results.length = MAX_LIST;
        const next = more ? `${results[MAX_LIST - 1].last_at}.${results[MAX_LIST - 1].id}` : null;
        await decryptBudget(env, m.tg.id, results.filter((c) => c.last_ct && c.last_iv !== 'e2ee' && c.last_iv !== 'moved' && !(since && c.last_at < since)).length);
        const chats = [];
        for (const c of results) {
            let preview: string | null = '';
            if (since && c.last_at < since) preview = null; // unchanged: the app keeps the preview it has
            else if (c.last_iv === 'e2ee') {
                preview = 'Locked message'; // the server can't read it; the app shows the real text once opened
                if (c.last_from === w) preview = 'You: ' + preview;
            } else if (c.last_iv === 'moved' || (c.last_ct && env.LEGACY_DONE === '1')) {
                preview = 'Older message';
            } else if (c.last_ct && c.last_iv) {
                try { preview = [...(await decryptText(c.last_ct, c.last_iv, env.MSG_KEY))].slice(0, 80).join(''); } catch { preview = '…'; }
                if (c.last_from === w) preview = 'You: ' + preview;
            }
            const { last_ct: _ct, last_iv: _iv, last_from: _from, ...row } = c;
            chats.push(chatView(env, row, w, { unread: c.unread, preview }));
        }
        return { chats, more, next };
    }

    async function getChat(req: Request, env: Env, id: string, url: URL) {
        const m0 = await auth(req, env);
        const w = needWallet(m0);
        const c = await chatFor(env, id, w);
        const after = Math.min(Math.max(0, parseInt(url.searchParams.get('after') || '0', 10) || 0), 2_000_000_000);
        // Opening a long chat is fine; doing it in a loop is not (each load decrypts up to 500 messages).
        // The usual 5-second refresh asks only for new messages and is not counted.
        const top = await env.DB.prepare('SELECT MAX(seq) AS s FROM messages WHERE chat_id = ?').bind(id).first<{ s: number | null }>();
        await decryptBudget(env, m0.tg.id, Math.min(500, Math.max(0, (top?.s ?? 0) - after)));
        const { results } = await env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? AND seq > ? ORDER BY seq ASC LIMIT 500').bind(id, after).all<any>();
        const messages = [];
        for (const m of results) {
            if (m.iv === 'e2ee') {
                // Locked: the app opens and checks it on the phone (item 60).
                messages.push({ id: m.id, seq: m.seq, mine: m.from_wallet === w, envelope: m.ciphertext, at: m.created_at, locked: true });
                continue;
            }
            // Moved into the "Older messages" section (item 64), or MSG_KEY is gone: never decrypted here.
            if (m.iv === 'moved' || env.LEGACY_DONE === '1') continue;
            let text: string;
            try { text = await decryptText(m.ciphertext, m.iv, env.MSG_KEY); } catch { text = '[could not decrypt]'; }
            messages.push({ id: m.id, seq: m.seq, mine: m.from_wallet === w, text, at: m.created_at, ...messageFlags(text) });
        }
        // "Read" only covers messages this reply really delivered (a made-up ?after= can't mark
        // unseen messages as read), and nothing is written when it did not move forward.
        // Also only from where this person had already read: a load that skips older messages (?after= in the
        // middle) can't mark the skipped ones as read (DeepSeek, round 5).
        if (results.length) {
            await env.DB.prepare(
                `INSERT INTO reads (chat_id, wallet, last_seq)
                   SELECT ?1, ?2, ?3 WHERE ?4 = 0 OR EXISTS (SELECT 1 FROM reads WHERE chat_id = ?1 AND wallet = ?2)
                 ON CONFLICT(chat_id, wallet) DO UPDATE SET last_seq = excluded.last_seq
                   WHERE excluded.last_seq > reads.last_seq AND ?4 <= reads.last_seq`,
            ).bind(id, w, results[results.length - 1].seq, after).run();
        }
        const theirRead = await env.DB.prepare('SELECT last_seq FROM reads WHERE chat_id = ? AND wallet = ?').bind(id, other(c, w)).first<{ last_seq: number }>();
        return chatView(env, c, w, {
            messages,
            theyReadUpTo: theirRead?.last_seq ?? 0,
            blockedByMe: await isBlocked(env, w, other(c, w)),
            paused: env.CHAT_PAUSED === '1',
            ...(e2eeOn(env) ? await lockedExtras(env, c, w) : {}),
            ...(e2eeOn(env) ? await legacyExtras(env, c.id, w) : {}),
        });
    }

    /** Item 64: the switch date (notice) and whether this chat has a locked "Older messages" section for me. */
    async function legacyExtras(env: Env, id: string, w: string) {
        const after = legacyAfter(env);
        const t = now();
        const section = await env.DB.prepare('SELECT 1 AS x FROM legacy_sections WHERE chat_id = ? AND wallet = ?').bind(id, w).first();
        return { legacyNotice: after !== null && t < after && env.LEGACY_DONE !== '1' ? after : undefined, legacySection: !!section };
    }

    /** Item 64: my locked copy of this chat's old messages (only I can open it, with my account key). */
    async function legacyGet(req: Request, env: Env, id: string) {
        if (!e2eeOn(env)) throw new HttpError(404, 'Not found');
        const m0 = await auth(req, env);
        const w = needWallet(m0);
        await chatFor(env, id, w);
        const r = await env.DB.prepare('SELECT account_pk, blob FROM legacy_sections WHERE chat_id = ? AND wallet = ?').bind(id, w).first<{ account_pk: string; blob: string }>();
        return { label: LEGACY_LABEL, section: r ? { accountPk: r.account_pk, blob: r.blob } : null };
    }

    /** Locked chat extras for one chat view: signed read receipts, and who is waiting for keys. */
    async function lockedExtras(env: Env, c: ChatRow, w: string) {
        const o = other(c, w);
        const [locked, acks, waiting] = await Promise.all([
            env.DB.prepare('SELECT 1 AS x FROM locked_chats WHERE chat_id = ?').bind(c.id).first(),
            env.DB.prepare('SELECT wallet, ack, sig, at FROM locked_acks WHERE chat_id = ?').bind(c.id).all<{ wallet: string; ack: string; sig: string; at: number }>(),
            env.DB.prepare('SELECT wallet, at FROM locked_waiting WHERE chat_id = ?').bind(c.id).all<{ wallet: string; at: number }>(),
        ]);
        return {
            lockedChat: !!locked,
            me: w,           // raw addresses: locked messages name the two wallets this way
            otherRaw: o,
            acks: acks.results.map((a) => ({ mine: a.wallet === w, ack: a.ack, sig: a.sig, at: a.at })),
            theyWaitForMe: waiting.results.some((x) => x.wallet === o),
            iWait: waiting.results.some((x) => x.wallet === w),
        };
    }

    async function lockedAck(req: Request, env: Env, id: string) {
        if (!e2eeOn(env)) throw new HttpError(404, 'Not found');
        const m = await auth(req, env);
        const w = needWallet(m);
        await chatFor(env, id, w);
        if (!(await allow(env, `ack:${m.tg.id}`, 600, 3600))) throw new HttpError(429, 'Too many read receipts. Wait a few minutes.');
        const { ack, sig } = await body(req);
        const t = now();
        let info;
        try { info = await checkAck(env, { ack, sig, chatId: id, wallet: w, at: t }); } catch (e: any) { throw new HttpError(e?.status ?? 400, e?.message ?? 'Bad read receipt', e?.code); }
        await env.DB.prepare(`INSERT INTO locked_acks (chat_id, device, wallet, ack, sig, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
            ON CONFLICT(chat_id, device) DO UPDATE SET ack = ?4, sig = ?5, at = ?6, wallet = ?3`).bind(id, info.device, w, ack, sig, t).run();
        return { ok: true };
    }

    /** First contact: the other person has no locked-chat keys yet. They get one bot alert; the message waits on the sender's phone. */
    async function lockedWait(req: Request, env: Env, id: string, ctx?: Ctx) {
        if (!e2eeOn(env)) throw new HttpError(404, 'Not found');
        paused(env);
        const m = await auth(req, env);
        const w = needWallet(m);
        const c = await chatFor(env, id, w);
        const o = other(c, w);
        if (await blockedBy(env, o, { ...m, wallet: w })) throw new HttpError(403, 'This person does not accept messages from you');
        if (!(await allow(env, `wait:${m.tg.id}`, 20, DAY))) throw new HttpError(429, 'Too many requests today. Try again tomorrow.');
        const r = await env.DB.prepare('INSERT INTO locked_waiting (chat_id, wallet, at) VALUES (?, ?, ?) ON CONFLICT(chat_id, wallet) DO NOTHING').bind(id, w, now()).run();
        if (r.meta.changes) later(ctx, alert(env, id, o));
        return { ok: true };
    }

    /** sellerStillHolds, with the answer reused for a few minutes so a busy chat costs few blockchain reads. */
    async function sellerHolds(env: Env, c: ChatRow, tgId: number): Promise<boolean> {
        const t = now();
        const hit = await env.DB.prepare('SELECT ok, at FROM holds WHERE chat_id = ?').bind(c.id).first<{ ok: number; at: number }>();
        if (hit && t - hit.at < (hit.ok ? HOLD_OK_TTL : HOLD_NO_TTL)) return hit.ok === 1;
        const ok = await withChain(env, tgId, CHAIN_READS.holds, (r) => sellerStillHolds(r, c, Address.parse(env.REGISTRY)));
        await env.DB.prepare('INSERT INTO holds (chat_id, ok, at) VALUES (?1, ?2, ?3) ON CONFLICT(chat_id) DO UPDATE SET ok = ?2, at = ?3')
            .bind(c.id, ok ? 1 : 0, t).run();
        return ok;
    }

    async function send(req: Request, env: Env, id: string, ctx?: Ctx) {
        paused(env);
        const m = await auth(req, env);
        const w = needWallet(m);
        const c = await chatFor(env, id, w);
        const { text, envelope } = await body(req);
        const o = other(c, w);
        const lockedChat = !!(await env.DB.prepare('SELECT 1 AS x FROM locked_chats WHERE chat_id = ?').bind(id).first());
        const isLocked = envelope !== undefined;
        if (isLocked && !e2eeOn(env)) throw new HttpError(400, 'Locked chat is not switched on yet');
        if (!isLocked && lockedChat) throw new HttpError(400, 'This chat is locked. Update Twinseal to keep writing.', 'locked-only');
        if (!isLocked && plainClosed(env, now())) throw new HttpError(410, 'Chat is end-to-end encrypted now. Update Twinseal and turn on locked chat to keep writing.', 'plain-off');
        const msg = isLocked ? '' : cleanText(String(text ?? ''));
        if (!isLocked && !msg) throw new HttpError(400, 'Message is empty');
        if (msg.length > MAX_LEN) throw new HttpError(400, `Message is too long (max ${MAX_LEN} characters)`);
        if (await blockedBy(env, o, { ...m, wallet: w })) throw new HttpError(403, 'This person does not accept messages from you');
        if (await isBlocked(env, w, o)) throw new HttpError(403, 'You blocked this person. Unblock them to write.');
        if (w === c.seller && !(await sellerHolds(env, c, m.tg.id))) {
            throw new HttpError(403, "You no longer hold this item (it is not in your wallet, your Twinseal listing or a Twinseal deal), so you can't write in this chat.", 'not-holder');
        }
        const t = now();
        const perMinute = num(env.MAX_MESSAGES_PER_MINUTE, 15);
        const perDay = num(env.MAX_MESSAGES_PER_DAY, 500);
        const tooFast = async () => ((await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_wallet = ? AND created_at > ?').bind(w, t - 60).first<{ n: number }>())?.n ?? 0) >= perMinute;
        const tooMany = async () => ((await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_wallet = ? AND created_at > ?').bind(w, t - DAY).first<{ n: number }>())?.n ?? 0) >= perDay;
        const limited = async () => {
            if (await tooFast()) throw new HttpError(429, 'Slow down a little, then try again');
            if (await tooMany()) throw new HttpError(429, 'Daily message limit reached. Try again tomorrow.');
        };
        await limited();
        // The daily limit also per Telegram account, so switching wallets doesn't reset it.
        if (!(await allow(env, `msg:${m.tg.id}`, perDay, DAY))) throw new HttpError(429, 'Daily message limit reached. Try again tomorrow.');

        let ciphertext: string, iv: string, bodyHash: string;
        let lockedInfo: { device: string; counter: number } | null = null;
        if (isLocked) {
            // Locked (item 60): the server can't read it. It stores the signed envelope as it came.
            let info;
            try {
                info = await checkLockedSend(env, { envelope, chatId: id, from: w, to: o, at: t, lastCounter: null });
                const prevCounter = await env.DB.prepare('SELECT counter FROM locked_counters WHERE chat_id = ? AND device = ?').bind(id, info.device).first<{ counter: number }>();
                if (prevCounter && info.counter <= prevCounter.counter) throw Object.assign(new Error('This locked message was already sent (or is out of order)'), { status: 400, code: 'locked-replay' });
            } catch (e: any) {
                throw new HttpError(e?.status ?? 400, e?.message ?? 'Bad locked message', e?.code);
            }
            lockedInfo = info;
            ciphertext = String(envelope);
            iv = 'e2ee';
            bodyHash = await sha256hex(ciphertext);
        } else {
            ({ ciphertext, iv } = await encryptText(msg, env.MSG_KEY));
            bodyHash = await sha256hex(msg);
        }
        const msgId = newId();
        for (let attempt = 0; attempt < 5; attempt++) {
            const last = await lastMessage(env, id);
            const seq = (last?.seq ?? 0) + 1;
            const prevHash = last?.hash ?? GENESIS;
            const hash = await chainHash({ prevHash, id: msgId, chatId: id, seq, from: w, createdAt: t, bodyHash });
            try {
                // The limits are checked again inside the insert, so parallel requests can't slip past
                // them; the other two writes only happen if the message was really saved.
                await env.DB.batch([
                    env.DB.prepare(
                        `INSERT INTO messages (id, chat_id, seq, from_wallet, ciphertext, iv, body_hash, prev_hash, hash, created_at)
                         SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
                         WHERE (SELECT COUNT(*) FROM messages WHERE from_wallet = ?4 AND created_at > ?10 - 60) < ?11
                           AND (SELECT COUNT(*) FROM messages WHERE from_wallet = ?4 AND created_at > ?10 - ${DAY}) < ?12
                           -- In the same statement (whole-system review, 13 Dec 2026): no plain message after a locked one,
                           -- and a locked message's counter must be new, even when two requests race.
                           AND (?13 = 1 OR NOT EXISTS (SELECT 1 FROM locked_chats WHERE chat_id = ?2))
                           AND (?13 = 0 OR NOT EXISTS (SELECT 1 FROM locked_counters WHERE chat_id = ?2 AND device = ?14 AND counter >= ?15))`,
                    ).bind(msgId, id, seq, w, ciphertext, iv, bodyHash, prevHash, hash, t, perMinute, perDay,
                        lockedInfo ? 1 : 0, lockedInfo?.device ?? '', lockedInfo?.counter ?? 0),
                    env.DB.prepare('UPDATE chats SET last_at = ?1 WHERE id = ?2 AND EXISTS (SELECT 1 FROM messages WHERE id = ?3)').bind(t, id, msgId),
                    env.DB.prepare(
                        `INSERT INTO reads (chat_id, wallet, last_seq) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM messages WHERE id = ?4)
                         ON CONFLICT(chat_id, wallet) DO UPDATE SET last_seq = MAX(last_seq, excluded.last_seq)`,
                    ).bind(id, w, seq, msgId),
                    ...(lockedInfo ? [
                        env.DB.prepare('INSERT INTO locked_chats (chat_id, since) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM messages WHERE id = ?3) ON CONFLICT(chat_id) DO NOTHING').bind(id, t, msgId),
                        env.DB.prepare(`INSERT INTO locked_counters (chat_id, device, counter) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM messages WHERE id = ?4)
                            ON CONFLICT(chat_id, device) DO UPDATE SET counter = MAX(counter, excluded.counter)`).bind(id, lockedInfo.device, lockedInfo.counter, msgId),
                    ] : []),
                ]);
            } catch (e: any) {
                if (!String(e?.message).includes('UNIQUE')) throw e; // someone else took this place in the chat; retry
                continue;
            }
            if (!(await env.DB.prepare('SELECT 1 AS x FROM messages WHERE id = ?').bind(msgId).first())) {
                // Not saved: a parallel request locked the chat, sent this same locked message, or used up the limit.
                if (!lockedInfo && (await env.DB.prepare('SELECT 1 AS x FROM locked_chats WHERE chat_id = ?').bind(id).first())) {
                    throw new HttpError(400, 'This chat is locked. Update Twinseal to keep writing.', 'locked-only');
                }
                if (lockedInfo && (await env.DB.prepare('SELECT 1 AS x FROM locked_counters WHERE chat_id = ? AND device = ? AND counter >= ?').bind(id, lockedInfo.device, lockedInfo.counter).first())) {
                    throw new HttpError(400, 'This locked message was already sent (or is out of order)', 'locked-replay');
                }
                await limited(); // a parallel request used up the limit
                throw new HttpError(429, 'Slow down a little, then try again');
            }
            if (lockedInfo) await env.DB.prepare('DELETE FROM locked_waiting WHERE chat_id = ? AND wallet = ?').bind(id, w).run();
            later(ctx, alert(env, id, o));
            return { id: msgId, seq, at: t, ...(lockedInfo ? { locked: true } : messageFlags(msg)) };
        }
        throw new HttpError(503, 'Chat is busy, please try again');
    }

    async function action(req: Request, env: Env, id: string, act: string, ctx?: Ctx) {
        const m = await auth(req, env);
        const w = needWallet(m);
        const c = await chatFor(env, id, w);
        const o = other(c, w);
        if (act === 'block' || act === 'unblock') {
            if (!(await allow(env, `blk:${m.tg.id}`, LIMITS.block.n, LIMITS.block.per))) throw new HttpError(429, 'Too many changes today. Try again tomorrow.'); // per Telegram account, not per wallet
        }
        if (act === 'block') {
            await env.DB.batch([
                env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)').bind(w, o, now()),
                // Also the Telegram account behind that wallet (kept on the server only, never shown to anyone).
                env.DB.prepare('INSERT OR IGNORE INTO tg_blocks (blocker, blocked_tg, wallet, created_at) SELECT ?1, tg_id, ?3, ?2 FROM users WHERE wallet = ?3').bind(w, now(), o),
            ]);
        } else if (act === 'unblock') {
            await env.DB.batch([
                env.DB.prepare('DELETE FROM blocks WHERE blocker = ? AND blocked = ?').bind(w, o),
                // By the blocked wallet, so it also works after that person moved on to another wallet.
                env.DB.prepare('DELETE FROM tg_blocks WHERE blocker = ?1 AND (wallet = ?2 OR blocked_tg IN (SELECT tg_id FROM users WHERE wallet = ?2))').bind(w, o),
            ]);
        } else if (act === 'report') {
            const { reason, locked } = await body(req, MAX_REPORT_BODY);
            const t = now();
            // The daily cap first, before any signature checks (whole-system review, 13 Dec 2026).
            const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter = ? AND created_at > ?').bind(w, t - DAY).first<{ n: number }>();
            if ((recent?.n ?? 0) >= 20) throw new HttpError(429, 'Too many reports today');
            // Already reported this chat today and nothing new is shared: accept again at once, so plain
            // repeats cost the server nothing (eight-AI cross-check, 14 Dec 2026). A repeat that shares
            // messages is still checked, because it may carry new evidence.
            if (locked === undefined && await env.DB.prepare('SELECT 1 AS x FROM reports WHERE chat_id = ? AND reporter = ? AND created_at > ?').bind(id, w, t - DAY).first()) return { ok: true };
            // Locked chat (item 63): the reporter shows the messages themselves; each one is checked
            // against its sender's own signature before anything is stored. No master key exists.
            let lockedData: string | null = null;
            if (locked !== undefined) {
                if (!e2eeOn(env)) throw new HttpError(404, 'Not found');
                // A repeat report the same day stores no new report row, so it never reached the cap above; one
                // that carries messages still costs signature checks, so it counts here (item 67 review, W-23 follow-up).
                if (!(await allow(env, `lrep:${w}`, LIMITS.lockedReport.n, LIMITS.lockedReport.per, t))) throw new HttpError(429, 'Too many reports today');
                const seqs = Array.isArray(locked) ? locked.map((x: any) => x?.seq).filter((x: unknown) => Number.isSafeInteger(x)) as number[] : [];
                if (!seqs.length || seqs.length > REPORT_MAX_MESSAGES) throw new HttpError(400, `A report holds 1 to ${REPORT_MAX_MESSAGES} messages`);
                // A report covers one unbroken stretch, so the stretch can't be longer than the report: refuse a
                // huge gap BEFORE reading rows (item 67 review, P9-X1: seq 1 and seq 10,000,000 made the server
                // load every locked message in between).
                // Plain (not locked) messages can sit between locked ones, so the stretch may be longer than the report,
                // but never more than 10 times as long (whole-picture review, W-D: a dense-seq rule refused real reports).
                // A locked message left out in the middle is still caught below: every locked row in the stretch must be in it.
                if (Math.max(...seqs) - Math.min(...seqs) + 1 > REPORT_MAX_MESSAGES * 10) throw new HttpError(400, 'The report leaves out locked messages in the middle. Report a whole stretch of the chat.');
                const { results } = await env.DB.prepare(`SELECT seq, from_wallet, ciphertext, created_at FROM messages WHERE chat_id = ? AND iv = 'e2ee' AND seq BETWEEN ? AND ? ORDER BY seq LIMIT ${REPORT_MAX_MESSAGES + 1}`)
                    .bind(id, Math.min(...seqs), Math.max(...seqs)).all();
                try {
                    const checked = await checkLockedReport(env, { chatId: id, items: locked, rows: results as any[] });
                    lockedData = JSON.stringify({ v: 1, ...checked, note: 'Each message was checked against its sender\'s signature. This proves who wrote them, not that nothing else was said.' });
                } catch (e: any) {
                    throw new HttpError(e?.status ?? 400, e?.message ?? 'Bad report', e?.code);
                }
            }
            // One report per chat per person per day is enough; a repeat is accepted but not stored again.
            const reportId = newId();
            const r = await env.DB.prepare(
                `INSERT INTO reports (id, chat_id, reporter, reason, created_at) SELECT ?1, ?2, ?3, ?4, ?5
                 WHERE NOT EXISTS (SELECT 1 FROM reports WHERE chat_id = ?2 AND reporter = ?3 AND created_at > ?5 - ${DAY})`,
            ).bind(reportId, id, w, cleanText(String(reason ?? '')).slice(0, 500), t).run();
            if (r.meta.changes && lockedData) {
                await env.DB.prepare('INSERT INTO report_messages (report_id, chat_id, data, created_at) VALUES (?, ?, ?, ?)').bind(reportId, id, lockedData, t).run();
            } else if (!r.meta.changes && lockedData) {
                // A repeat report the same day: if today's report has no messages yet, these checked messages are
                // kept with it (item 67 review, P9-C1: they used to be dropped while the app said it was sent).
                const today = await env.DB.prepare(`SELECT id FROM reports WHERE chat_id = ? AND reporter = ? AND created_at > ? ORDER BY created_at DESC LIMIT 1`)
                    .bind(id, w, t - DAY).first<{ id: string }>();
                const kept = today ? await env.DB.prepare('SELECT COUNT(*) AS n FROM report_messages WHERE report_id = ?').bind(today.id).first<{ n: number }>() : null;
                if (today && !(kept?.n)) {
                    await env.DB.prepare('INSERT OR IGNORE INTO report_messages (report_id, chat_id, data, created_at) VALUES (?, ?, ?, ?)').bind(today.id, id, lockedData, t).run();
                }
            }
            const owner = String(env.REPORTS_TO || '').trim();
            if (r.meta.changes && /^\d+$/.test(owner) && env.BOT_TOKEN) {
                later(ctx, botSay(env, Number(owner), `A Twinseal deal chat was reported (chat ${id}). Read the report in the Cloudflare D1 console (table reports${lockedData ? '; the signed messages are in table report_messages' : ''}). The chat is kept until the report row is deleted.`));
            }
        }
        return { ok: true };
    }

    /**
     * Recomputes a chat's hash chain, VERIFY_PAGE messages per request (pass ?after=<count>&head=<hash>
     * from the previous answer to continue). What it can show: a message that was edited, taken out of
     * the middle or moved, by someone who did not also rebuild the chain. What it can NOT show: that the
     * newest messages were deleted, or a chain rebuilt by someone with write access to the database.
     * It is a tamper hint, not proof (security review, 11 Dec 2026). The app does not call it yet.
     */
    async function verify(req: Request, env: Env, id: string, url: URL) {
        const m0 = await auth(req, env);
        const w = needWallet(m0);
        await chatFor(env, id, w);
        if (!(await allow(env, `ver:${m0.tg.id}`, LIMITS.verify.n, LIMITS.verify.per))) throw new HttpError(429, 'Too many checks. Try again in an hour.');
        const after = Math.min(Math.max(0, parseInt(url.searchParams.get('after') || '0', 10) || 0), 2_000_000_000);
        const head = url.searchParams.get('head') || '';
        if (after > 0 && !/^[0-9a-f]{64}$/.test(head)) throw new HttpError(400, 'Pass head= from the previous check');
        const { results } = await env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?')
            .bind(id, after, VERIFY_PAGE + 1).all<any>();
        const page = results.slice(0, VERIFY_PAGE);
        let prev = after > 0 ? head : GENESIS;
        let n = after;
        for (const m of page) {
            n++;
            if (m.seq !== n || m.prev_hash !== prev) return { ok: false, count: n - 1, problem: `Message ${n} is missing or out of place` };
            let text: string;
            if (m.iv === 'e2ee') text = m.ciphertext;
            else if (m.iv === 'moved' || env.LEGACY_DONE === '1') {
                // Its text moved to the locked "Older messages" section: the link in the chain is still checked.
                const h = await chainHash({ prevHash: prev, id: m.id, chatId: id, seq: m.seq, from: m.from_wallet, createdAt: m.created_at, bodyHash: m.body_hash });
                if (h !== m.hash) return { ok: false, count: n - 1, problem: `Message ${n} was altered` };
                prev = m.hash;
                continue;
            } else try { text = await decryptText(m.ciphertext, m.iv, env.MSG_KEY); } catch { return { ok: false, count: n - 1, problem: `Message ${n} was altered` }; }
            if ((await sha256hex(text)) !== m.body_hash) return { ok: false, count: n - 1, problem: `Message ${n} was altered` };
            const h = await chainHash({ prevHash: prev, id: m.id, chatId: id, seq: m.seq, from: m.from_wallet, createdAt: m.created_at, bodyHash: m.body_hash });
            if (h !== m.hash) return { ok: false, count: n - 1, problem: `Message ${n} was altered` };
            prev = m.hash;
        }
        return { ok: true, count: n, head: prev, more: results.length > VERIFY_PAGE };
    }

    // Locked chat key log (item 58). Answers 404 unless E2EE is "1".
    const keys = keyRoutes<Env>({
        auth, allow: (env, key, limit, per) => allow(env, key, limit, per), withChain, botSay: (env, id, text) => botSay(env, id, text), later, body,
        fail: (status, message, code) => new HttpError(status, message, code), now, show,
    });

    async function route(req: Request, env0: Env, ctx?: Ctx): Promise<Response> {
        const env = await e2eeFor(req, env0);
        const url = new URL(req.url);
        const p = url.pathname;
        const M = req.method;
        if (M === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
        try {
            let m: RegExpExecArray | null;
            if (p === '/health' && M === 'GET') return json(env, req, { ok: true, paused: env.CHAT_PAUSED === '1', network: testnet(env) ? 'testnet' : 'mainnet', testersOnly: !!testers(env), e2ee: env0.E2EE === '1', e2eeTestersOnly: env0.E2EE !== '1' && !!String(env0.E2EE_TESTERS || '').trim(), ...(legacyAfter(env) ? { legacyAfter: legacyAfter(env), legacyChatsLeft: await legacyChatsLeft(env, now()) } : {}) });
            if (p === '/api/stats' && M === 'GET') {
                // Public totals for the website's trade counter (item 44): numbers only, no names, no wallets.
                const res = json(env, req, await statsSummary(env.DB));
                res.headers.set('Cache-Control', 'public, max-age=600');
                return res;
            }
            if (p === '/api/me' && M === 'GET') return json(env, req, await me(req, env));
            if (p === '/api/proof/payload' && M === 'GET') return json(env, req, await proofPayload(req, env));
            if (p === '/api/wallet/link' && M === 'POST') return json(env, req, await linkWallet(req, env, ctx));
            if (p === '/api/settings' && M === 'POST') return json(env, req, await settings(req, env));
            if (p === '/api/listing-alerts' && M === 'GET') return json(env, req, await listingAlertsGet(req, env));
            if (p === '/api/listing-alerts' && M === 'POST') return json(env, req, await listingAlertsSet(req, env));
            if (p === '/api/sales-recap' && M === 'POST') return json(env, req, await salesRecapSet(req, env));
            if (p === '/tg/webhook' && M === 'POST') return await telegramUpdate(req, env);
            // Public map file of the daily key check (item 62): anyone can rebuild the root posted on TON.
            if ((m = /^\/keyroot\/(latest|[1-9]\d{0,9})\.json$/.exec(p)) && M === 'GET') {
                const f = await rootFile(env, m[1] === 'latest' ? null : Number(m[1]));
                return new Response(JSON.stringify(f ?? { error: 'Not found' }), { status: f ? 200 : 404, headers: {
                    'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff',
                } });
            }
            const keyRoute = p.startsWith('/api/keys') ? keys.match(p, M) : null;
            if (keyRoute) return json(env, req, await keyRoute(req, env, ctx));
            if (p === '/api/chats' && M === 'GET') return json(env, req, await listChats(req, env, url));
            if (p === '/api/chats' && M === 'POST') return json(env, req, await openChat(req, env));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})$/.exec(p)) && M === 'GET') return json(env, req, await getChat(req, env, m[1], url));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/messages$/.exec(p)) && M === 'POST') return json(env, req, await send(req, env, m[1], ctx));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/verify$/.exec(p)) && M === 'GET') return json(env, req, await verify(req, env, m[1], url));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/legacy$/.exec(p)) && M === 'GET') return json(env, req, await legacyGet(req, env, m[1]));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/ack$/.exec(p)) && M === 'POST') return json(env, req, await lockedAck(req, env, m[1]));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/wait$/.exec(p)) && M === 'POST') return json(env, req, await lockedWait(req, env, m[1], ctx));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/(block|unblock|report)$/.exec(p)) && M === 'POST') return json(env, req, await action(req, env, m[1], m[2], ctx));
            return json(env, req, { error: 'Not found' }, 404);
        } catch (e: any) {
            // A blockchain read that failed is "try again", never a verdict about the item or wallet.
            if (e instanceof ChainUnavailable) return json(env, req, { error: e.message, code: 'chain-unavailable' }, 503);
            const status = e instanceof HttpError ? e.status : 500;
            if (status === 500) console.log('error', redact(e?.stack || e?.message));
            const code = e instanceof HttpError && e.code ? { code: e.code } : {};
            return json(env, req, { error: status === 500 ? 'Something went wrong, please try again' : e.message, ...code }, status);
        }
    }

    return {
        fetch: route,
        // Daily clean-up, run by the cron trigger in wrangler.toml.
        scheduled: async (event: { cron?: string } | undefined, env: Env, ctx: Ctx) => {
            if (event?.cron === ALERTS_CRON) {
                ctx.waitUntil(alertsRun(env).then((r) => console.log('listing alerts', r)).catch((e) => console.log('listing alerts failed', redact(e?.stack || e?.message))));
                // Item 64: after the switch date, lock old messages a few chats at a time.
                ctx.waitUntil(convertLegacy(env, now()).then((n) => { if (n) console.log('old messages locked in chats:', n); }).catch((e) => console.log('old messages failed', redact(e?.message))));
            } else {
                ctx.waitUntil(cleanup(env).then((r) => console.log('cleanup', r)));
                // Daily key check (item 62): today's root; the GitHub publisher job posts it on TON.
                ctx.waitUntil(makeDailyRoot(env, now()).then((r) => console.log('key root', r ? r.n : 'not due')).catch((e) => console.log('key root failed', redact(e?.message))));
                // Private website visitor count (item 50): sum up yesterday and send the owner one line.
                ctx.waitUntil(visitsMove(env.DB, env.SITE_DB, now()).then(() => visitsDaily(env.SITE_DB ?? env.DB, now(), env.BOT_TOKEN ? ownerId(env.REPORTS_TO) : null, async (chatId, text) =>
                    (await tgCall(env, 'sendMessage', { chat_id: chatId, text, disable_web_page_preview: true })).status === 200))
                    .then((sent) => console.log('website visits', sent ? 'sent' : 'not sent'))
                    .catch((e) => console.log('website visits failed', redact(e?.message))));
            }
        },
        alertsRun,
    };
}
