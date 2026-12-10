// Twinseal deal chat server (Cloudflare Worker). Buyer and seller of one item talk in a private chat.
// Chat can never move GRAM or items: it has no wallet, no keys and sends no blockchain messages.
import { Address } from '@ton/core';
import {
    rawAddress, friendly, validateInitData, verifyTonProof, chainHash, GENESIS, sha256hex,
    encryptText, decryptText, hex, LINK_RE, TgUser, TonProof,
} from './lib';
import { ChainReads, ChainCheckError, resolveItem } from './chain';

// ---------- the database, as Cloudflare D1 offers it ----------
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
    TONCENTER_API_KEY?: string; // secret, optional
    MAX_NEW_CHATS_PER_DAY?: string;
    MAX_MESSAGES_PER_MINUTE?: string;
    MAX_MESSAGES_PER_DAY?: string;
    BOT_USERNAME?: string;      // e.g. "TwinsealBot": alerts link to t.me/<bot>?startapp=chat_<id>. Empty = no alerts.
    ALERTS?: string;            // "0" turns all alerts off
    ALERT_GAP_MINUTES?: string; // at most one alert per chat per person in this time (default 10)
    ARCHIVE_DAYS?: string;      // a chat with no new message for this many days shows as archived (default 30); still readable
    RETENTION_DAYS?: string;    // delete a chat this many days after its last message (default 365); reported chats are kept
    TESTERS?: string;           // secret, optional: comma list of Telegram user ids. Set = only these people can use chat (testing phase). Empty = open to all.
}

/** What a Worker hands to fetch(): lets work (like an alert) finish after the reply is sent. */
export interface Ctx { waitUntil(p: Promise<unknown>): void }
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

const DAY = 86400;

/**
 * Daily clean-up (Cloudflare cron). Quiet chats are archived (see ARCHIVE_DAYS), not deleted. A chat is
 * deleted with all its messages RETENTION_DAYS after its last message, unless someone reported it: those wait until the owner handles the report.
 * Old one-time login codes are removed too.
 */
export async function cleanup(env: Env, t = Math.floor(Date.now() / 1000)): Promise<{ chats: number }> {
    const cutoff = t - num(env.RETENTION_DAYS, 365) * DAY;
    const old = `SELECT id FROM chats WHERE last_at < ?1 AND id NOT IN (SELECT chat_id FROM reports)`;
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM (${old})`).bind(cutoff).first<{ n: number }>();
    await env.DB.batch([
        env.DB.prepare(`DELETE FROM messages WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM reads WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM alerts WHERE chat_id IN (${old})`).bind(cutoff),
        env.DB.prepare(`DELETE FROM chats WHERE id IN (${old})`).bind(cutoff),
        env.DB.prepare('DELETE FROM proof_payloads WHERE expires_at < ?').bind(t),
    ]);
    return { chats: n?.n ?? 0 };
}

export const MAX_LEN = 2000;
const PROOF_TTL = 900;

const now = () => Math.floor(Date.now() / 1000);
const newId = () => hex(crypto.getRandomValues(new Uint8Array(12)));
const testnet = (env: Env) => (env.TON_NETWORK || 'testnet') !== 'mainnet';
const show = (env: Env, raw: string) => friendly(raw, testnet(env));
const num = (v: string | undefined, d: number) => (v && /^\d+$/.test(v) ? parseInt(v, 10) : d);

export class HttpError extends Error {
    constructor(public status: number, message: string, public code?: string) { super(message); }
}

/** Telegram ids allowed while chat is in its testing phase, or null when chat is open to everyone. */
export function testers(env: Env): Set<string> | null {
    const ids = String(env.TESTERS || '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s));
    return ids.length ? new Set(ids) : null;
}

function cors(env: Env, req: Request): Record<string, string> {
    const origin = req.headers.get('Origin') || '';
    const allowed = String(env.FRONTEND_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const h: Record<string, string> = {
        'Access-Control-Allow-Headers': 'Content-Type, X-Init-Data',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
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

async function body(req: Request): Promise<any> {
    const text = await req.text();
    if (text.length > 16_000) throw new HttpError(413, 'Request is too large');
    try { return JSON.parse(text || '{}'); } catch { throw new HttpError(400, 'Bad request'); }
}

function paused(env: Env) {
    if (env.CHAT_PAUSED === '1') throw new HttpError(503, 'Chat is paused for maintenance. Your trades are not affected.');
}

// ---------- who is calling ----------
interface Me { tg: TgUser; wallet: string | null }

async function auth(req: Request, env: Env): Promise<Me> {
    let tg: TgUser;
    try { tg = await validateInitData(req.headers.get('X-Init-Data'), env.BOT_TOKEN); } catch (e: any) { throw new HttpError(401, e.message); }
    // Testing phase: people not on the list are turned away before anything about them is stored.
    const list = testers(env);
    if (list && !list.has(String(tg.id))) throw new HttpError(403, 'Chat is still being tested and is not open yet.', 'not-tester');
    await env.DB.prepare('INSERT OR IGNORE INTO users (tg_id, created_at) VALUES (?, ?)').bind(tg.id, now()).run();
    const row = await env.DB.prepare('SELECT wallet FROM users WHERE tg_id = ?').bind(tg.id).first<{ wallet: string | null }>();
    return { tg, wallet: row?.wallet ?? null };
}

function needWallet(me: Me): string {
    if (!me.wallet) throw new HttpError(403, 'Connect and confirm your wallet first');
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

// ---------- handlers ----------
export function createServer(makeReads: (env: Env) => ChainReads, opts: { fetch?: FetchLike } = {}) {
    const doFetch: FetchLike = opts.fetch ?? ((url, init) => fetch(url, init));

    async function alertsOn(env: Env, tgId: number) {
        const r = await env.DB.prepare('SELECT alerts FROM settings WHERE tg_id = ?').bind(tgId).first<{ alerts: number }>();
        return r ? r.alerts === 1 : true;
    }

    async function me(req: Request, env: Env) {
        const m = await auth(req, env);
        return {
            wallet: m.wallet ? show(env, m.wallet) : null, network: testnet(env) ? 'testnet' : 'mainnet', paused: env.CHAT_PAUSED === '1',
            alerts: await alertsOn(env, m.tg.id),
        };
    }

    async function settings(req: Request, env: Env) {
        const m = await auth(req, env);
        const { alerts } = await body(req);
        if (typeof alerts !== 'boolean') throw new HttpError(400, 'Bad request');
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
            await doFetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/sendMessage`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: user.tg_id,
                    text: 'You have a new message in a Twinseal deal chat.\n\nOpen it in the app to read it. Twinseal never asks you to send GRAM or sign anything outside the app. You can turn these alerts off in Chats.',
                    reply_markup: { inline_keyboard: [[{ text: 'Open chat', url: `https://t.me/${env.BOT_USERNAME}?startapp=chat_${chatId}` }]] },
                    disable_web_page_preview: true,
                }),
            });
        } catch (e: any) {
            console.log('alert failed', e?.message);
        }
    }

    async function proofPayload(req: Request, env: Env) {
        const m = await auth(req, env);
        const payload = newId() + newId();
        await env.DB.batch([
            env.DB.prepare('DELETE FROM proof_payloads WHERE expires_at < ?').bind(now()),
            env.DB.prepare('INSERT INTO proof_payloads (payload, tg_id, expires_at) VALUES (?, ?, ?)').bind(payload, m.tg.id, now() + PROOF_TTL),
        ]);
        return { payload };
    }

    async function linkWallet(req: Request, env: Env) {
        paused(env);
        const m = await auth(req, env);
        const { address, proof, network } = await body(req);
        const want = testnet(env) ? '-3' : '-239';
        if (network !== undefined && String(network) !== want) throw new HttpError(400, `Please switch your wallet to ${testnet(env) ? 'testnet' : 'mainnet'}`);
        const p = proof as TonProof;
        if (!p || typeof p.payload !== 'string') throw new HttpError(400, 'Missing wallet proof');
        // Single use: the code is deleted whether or not the proof checks out.
        const del = await env.DB.prepare('DELETE FROM proof_payloads WHERE payload = ? AND tg_id = ? AND expires_at >= ?').bind(p.payload, m.tg.id, now()).run();
        if (del.meta.changes !== 1) throw new HttpError(400, 'Sign-in request expired, try again');
        let raw: string;
        try { raw = rawAddress(address); } catch (e: any) { throw new HttpError(400, e.message); }
        const key = await makeReads(env).publicKey(Address.parseRaw(raw));
        if (!key) throw new HttpError(400, 'This wallet is not active yet. Send any transaction from it once, then try again.');
        try { await verifyTonProof({ address: raw, proof: p, publicKeyHex: key, expectedDomain: env.FRONTEND_DOMAIN }); } catch (e: any) { throw new HttpError(400, e.message); }
        // The latest proven owner gets the wallet; an older link to it is released.
        await env.DB.batch([
            env.DB.prepare('UPDATE users SET wallet = NULL WHERE wallet = ? AND tg_id != ?').bind(raw, m.tg.id),
            env.DB.prepare('UPDATE users SET wallet = ?, linked_at = ? WHERE tg_id = ?').bind(raw, now(), m.tg.id),
        ]);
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
        let resolved;
        try {
            resolved = await resolveItem(makeReads(env), String(item || ''), {
                registry: Address.parse(env.REGISTRY),
                collections: String(env.COLLECTIONS || '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => Address.parse(s)),
            });
        } catch (e: any) {
            if (e instanceof ChainCheckError) throw new HttpError(400, e.message);
            throw e;
        }
        if (resolved.seller === buyer) throw new HttpError(400, 'This is your own item');
        const existing = await env.DB.prepare('SELECT * FROM chats WHERE nft = ? AND seller = ? AND buyer = ?')
            .bind(resolved.nft, resolved.seller, buyer).first<ChatRow>();
        if (existing) return chatView(env, existing, buyer);
        if (await isBlocked(env, resolved.seller, buyer)) throw new HttpError(403, 'The seller does not accept chats from you');
        const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM chats WHERE buyer = ? AND created_at > ?').bind(buyer, now() - 86400).first<{ n: number }>();
        if ((today?.n ?? 0) >= num(env.MAX_NEW_CHATS_PER_DAY, 20)) throw new HttpError(429, 'You started many chats today. Try again tomorrow.');
        const t = now();
        await env.DB.prepare('INSERT OR IGNORE INTO chats (id, nft, collection, seller, buyer, listing, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(newId(), resolved.nft, resolved.collection, resolved.seller, buyer, resolved.listing, t, t).run();
        const c = await env.DB.prepare('SELECT * FROM chats WHERE nft = ? AND seller = ? AND buyer = ?').bind(resolved.nft, resolved.seller, buyer).first<ChatRow>();
        return chatView(env, c!, buyer);
    }

    async function lastMessage(env: Env, chatId: string) {
        return env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY seq DESC LIMIT 1').bind(chatId).first<any>();
    }

    async function listChats(req: Request, env: Env) {
        const w = needWallet(await auth(req, env));
        const { results } = await env.DB.prepare(
            `SELECT c.*,
               (SELECT COUNT(*) FROM messages m WHERE m.chat_id = c.id AND m.from_wallet != ?1
                  AND m.seq > COALESCE((SELECT last_seq FROM reads r WHERE r.chat_id = c.id AND r.wallet = ?1), 0)) AS unread
             FROM chats c WHERE c.seller = ?1 OR c.buyer = ?1
             ORDER BY c.last_at DESC LIMIT 200`,
        ).bind(w).all<ChatRow & { unread: number }>();
        const chats = [];
        for (const c of results) {
            const last = await lastMessage(env, c.id);
            // A buyer's chat shows up for the seller only once the buyer has written something.
            if (!last && c.seller === w) continue;
            let preview = '';
            if (last) {
                try { preview = (await decryptText(last.ciphertext, last.iv, env.MSG_KEY)).slice(0, 80); } catch { preview = '…'; }
                if (last.from_wallet === w) preview = 'You: ' + preview;
            }
            chats.push(chatView(env, c, w, { unread: c.unread, preview }));
        }
        return { chats };
    }

    async function getChat(req: Request, env: Env, id: string, url: URL) {
        const w = needWallet(await auth(req, env));
        const c = await chatFor(env, id, w);
        const after = Math.max(0, parseInt(url.searchParams.get('after') || '0', 10) || 0);
        const { results } = await env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? AND seq > ? ORDER BY seq ASC LIMIT 500').bind(id, after).all<any>();
        const messages = [];
        for (const m of results) {
            let text: string;
            try { text = await decryptText(m.ciphertext, m.iv, env.MSG_KEY); } catch { text = '[could not decrypt]'; }
            messages.push({ id: m.id, seq: m.seq, mine: m.from_wallet === w, text, at: m.created_at, hasLink: LINK_RE.test(text) });
        }
        const top = results.length ? results[results.length - 1].seq : after;
        if (top > 0) {
            await env.DB.prepare(
                `INSERT INTO reads (chat_id, wallet, last_seq) VALUES (?1, ?2, ?3)
                 ON CONFLICT(chat_id, wallet) DO UPDATE SET last_seq = MAX(last_seq, ?3)`,
            ).bind(id, w, top).run();
        }
        const theirRead = await env.DB.prepare('SELECT last_seq FROM reads WHERE chat_id = ? AND wallet = ?').bind(id, other(c, w)).first<{ last_seq: number }>();
        return chatView(env, c, w, {
            messages,
            theyReadUpTo: theirRead?.last_seq ?? 0,
            blockedByMe: await isBlocked(env, w, other(c, w)),
            paused: env.CHAT_PAUSED === '1',
        });
    }

    async function send(req: Request, env: Env, id: string, ctx?: Ctx) {
        paused(env);
        const w = needWallet(await auth(req, env));
        const c = await chatFor(env, id, w);
        const { text } = await body(req);
        const msg = String(text ?? '').trim();
        if (!msg) throw new HttpError(400, 'Message is empty');
        if (msg.length > MAX_LEN) throw new HttpError(400, `Message is too long (max ${MAX_LEN} characters)`);
        if (await isBlocked(env, other(c, w), w)) throw new HttpError(403, 'This person does not accept messages from you');
        if (await isBlocked(env, w, other(c, w))) throw new HttpError(403, 'You blocked this person. Unblock them to write.');
        const t = now();
        const perMin = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_wallet = ? AND created_at > ?').bind(w, t - 60).first<{ n: number }>();
        if ((perMin?.n ?? 0) >= num(env.MAX_MESSAGES_PER_MINUTE, 15)) throw new HttpError(429, 'Slow down a little, then try again');
        const perDay = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_wallet = ? AND created_at > ?').bind(w, t - 86400).first<{ n: number }>();
        if ((perDay?.n ?? 0) >= num(env.MAX_MESSAGES_PER_DAY, 500)) throw new HttpError(429, 'Daily message limit reached. Try again tomorrow.');

        const { ciphertext, iv } = await encryptText(msg, env.MSG_KEY);
        const bodyHash = await sha256hex(msg);
        const msgId = newId();
        for (let attempt = 0; attempt < 5; attempt++) {
            const last = await lastMessage(env, id);
            const seq = (last?.seq ?? 0) + 1;
            const prevHash = last?.hash ?? GENESIS;
            const hash = await chainHash({ prevHash, id: msgId, chatId: id, seq, from: w, createdAt: t, bodyHash });
            try {
                await env.DB.batch([
                    env.DB.prepare(
                        `INSERT INTO messages (id, chat_id, seq, from_wallet, ciphertext, iv, body_hash, prev_hash, hash, created_at)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                    ).bind(msgId, id, seq, w, ciphertext, iv, bodyHash, prevHash, hash, t),
                    env.DB.prepare('UPDATE chats SET last_at = ? WHERE id = ?').bind(t, id),
                    env.DB.prepare(
                        `INSERT INTO reads (chat_id, wallet, last_seq) VALUES (?1, ?2, ?3)
                         ON CONFLICT(chat_id, wallet) DO UPDATE SET last_seq = MAX(last_seq, ?3)`,
                    ).bind(id, w, seq),
                ]);
                const job = alert(env, id, other(c, w));
                if (ctx) ctx.waitUntil(job); else await job;
                return { id: msgId, seq, at: t, hasLink: LINK_RE.test(msg) };
            } catch (e: any) {
                if (!String(e?.message).includes('UNIQUE')) throw e; // someone else took this place in the chat; retry
            }
        }
        throw new HttpError(503, 'Chat is busy, please try again');
    }

    async function action(req: Request, env: Env, id: string, act: string) {
        const w = needWallet(await auth(req, env));
        const c = await chatFor(env, id, w);
        const o = other(c, w);
        if (act === 'block') {
            await env.DB.prepare('INSERT OR IGNORE INTO blocks (blocker, blocked, created_at) VALUES (?, ?, ?)').bind(w, o, now()).run();
        } else if (act === 'unblock') {
            await env.DB.prepare('DELETE FROM blocks WHERE blocker = ? AND blocked = ?').bind(w, o).run();
        } else if (act === 'report') {
            const { reason } = await body(req);
            const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM reports WHERE reporter = ? AND created_at > ?').bind(w, now() - 86400).first<{ n: number }>();
            if ((recent?.n ?? 0) >= 20) throw new HttpError(429, 'Too many reports today');
            await env.DB.prepare('INSERT INTO reports (id, chat_id, reporter, reason, created_at) VALUES (?, ?, ?, ?, ?)')
                .bind(newId(), id, w, String(reason ?? '').slice(0, 500), now()).run();
        }
        return { ok: true };
    }

    /** Recomputes the hash chain: proves no message in this chat was changed, removed or reordered. */
    async function verify(req: Request, env: Env, id: string) {
        const w = needWallet(await auth(req, env));
        await chatFor(env, id, w);
        const { results } = await env.DB.prepare('SELECT * FROM messages WHERE chat_id = ? ORDER BY seq ASC').bind(id).all<any>();
        let prev = GENESIS;
        let n = 0;
        for (const m of results) {
            n++;
            if (m.seq !== n || m.prev_hash !== prev) return { ok: false, count: n - 1, problem: `Message ${n} is missing or out of place` };
            let text: string;
            try { text = await decryptText(m.ciphertext, m.iv, env.MSG_KEY); } catch { return { ok: false, count: n - 1, problem: `Message ${n} was altered` }; }
            if ((await sha256hex(text)) !== m.body_hash) return { ok: false, count: n - 1, problem: `Message ${n} was altered` };
            const h = await chainHash({ prevHash: prev, id: m.id, chatId: id, seq: m.seq, from: m.from_wallet, createdAt: m.created_at, bodyHash: m.body_hash });
            if (h !== m.hash) return { ok: false, count: n - 1, problem: `Message ${n} was altered` };
            prev = m.hash;
        }
        return { ok: true, count: n, head: prev };
    }

    async function route(req: Request, env: Env, ctx?: Ctx): Promise<Response> {
        const url = new URL(req.url);
        const p = url.pathname;
        const M = req.method;
        if (M === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, req) });
        try {
            let m: RegExpExecArray | null;
            if (p === '/health' && M === 'GET') return json(env, req, { ok: true, paused: env.CHAT_PAUSED === '1', network: testnet(env) ? 'testnet' : 'mainnet', testersOnly: !!testers(env) });
            if (p === '/api/me' && M === 'GET') return json(env, req, await me(req, env));
            if (p === '/api/proof/payload' && M === 'GET') return json(env, req, await proofPayload(req, env));
            if (p === '/api/wallet/link' && M === 'POST') return json(env, req, await linkWallet(req, env));
            if (p === '/api/settings' && M === 'POST') return json(env, req, await settings(req, env));
            if (p === '/api/chats' && M === 'GET') return json(env, req, await listChats(req, env));
            if (p === '/api/chats' && M === 'POST') return json(env, req, await openChat(req, env));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})$/.exec(p)) && M === 'GET') return json(env, req, await getChat(req, env, m[1], url));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/messages$/.exec(p)) && M === 'POST') return json(env, req, await send(req, env, m[1], ctx));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/verify$/.exec(p)) && M === 'GET') return json(env, req, await verify(req, env, m[1]));
            if ((m = /^\/api\/chats\/([0-9a-f]{24})\/(block|unblock|report)$/.exec(p)) && M === 'POST') return json(env, req, await action(req, env, m[1], m[2]));
            return json(env, req, { error: 'Not found' }, 404);
        } catch (e: any) {
            const status = e instanceof HttpError ? e.status : 500;
            if (status === 500) console.log('error', e?.stack || e?.message);
            const code = e instanceof HttpError && e.code ? { code: e.code } : {};
            return json(env, req, { error: status === 500 ? 'Something went wrong, please try again' : e.message, ...code }, status);
        }
    }

    return {
        fetch: route,
        // Daily clean-up, run by the cron trigger in wrangler.toml.
        scheduled: async (_event: unknown, env: Env, ctx: Ctx) => { ctx.waitUntil(cleanup(env).then((r) => console.log('cleanup', r))); },
    };
}
