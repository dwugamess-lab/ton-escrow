// Twinseal website: live trade counter (item 45, owner idea 11 Dec 2026).
//
// This runs on Cloudflare's servers (Pages "advanced mode"), never in the visitor's browser: the page
// itself still has no scripts at all. For the home page it asks the chat server for the lifetime count
// of completed trades (GET /api/stats, item 44; every completed trade counts, including the owner's own early tests) and writes the number into the HTML, but ONLY when more
// than 10 trades have completed. If the count is 10 or less, still being counted, odd, or the chat
// server can't be reached within 2 seconds, the page is served exactly as it is in site/index.html.
// Everything else (pictures, fonts, CSS) is served unchanged. The answer is cached for 10 minutes.
//
// Private visitor count (item 50, owner request 11 Dec 2026), also on the server, never in the browser: no
// script, no cookie. Each home-page view adds 1 to today's total (Singapore day). To count DIFFERENT visitors
// roughly, it makes a one-day code: part of a SHA-256 of a random salt that changes every day + the IP
// address + the browser name. The IP and browser name themselves are never stored, and the chat server's
// daily clean-up deletes the codes and the salt once the day is summed up, keeping only the totals.
// Bots and link previews are counted apart. It needs the chat server's D1 database bound to this Pages
// project as VISITS; without it, or if anything fails, nothing is counted and the page is the same.
// It runs after the page is sent (waitUntil), so it never slows the page down.

const STATS_URL = 'https://twinseal-chat.dwu-gamess.workers.dev/api/stats';
const RECORD_URL = 'https://t.me/TwinsealBot?startapp=record';
const SHOW_ABOVE = 10;
const CACHE_SECONDS = 600;
// Caps, so the count can never use up the free plan's daily D1 writes (shared with deal chat):
const SEEN_CAP = 10000;   // after this many views in a day, views are still added up but visitors no longer
const HARD_CAP = 30000;   // after this many requests in a day, nothing more is written that day
// Obvious bots, crawlers, uptime checkers and link previews (TelegramBot, Twitterbot, WhatsApp...). Rough on
// purpose. Not 'Telegram' alone: Telegram's own in-app browser on Android says Telegram-Android, and those are people.
const BOT_UA = /bot|crawl|spider|slurp|preview|scrape|curl|wget|python|httpx|axios|okhttp|go-http|java\/|libwww|perl|ruby|php|headless|lighthouse|monitor|uptime|scan|check|facebookexternalhit|^whatsapp|embedly|vkshare|playwright|puppeteer|selenium|phantom/i;

// Same headers as site/_headers (a test checks they match): Cloudflare does not apply _headers to
// responses made by this file, so it sets them itself.
const SECURITY_HEADERS = {
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    'X-Frame-Options': 'DENY',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

/** Checks the chat server's answer. Anything unexpected means "show nothing", never a guess. */
function readStats(x) {
    if (!x || typeof x !== 'object') return null;
    const { completed, gram, updated } = x;
    if (!Number.isSafeInteger(completed) || completed < 0 || completed > 1e9) return null;
    if (typeof gram !== 'string' || !/^\d{1,12}(\.\d{1,9})?$/.test(gram)) return null;
    if (!Number.isSafeInteger(updated) || updated <= 0) return null; // null = the first count isn't finished
    return { completed, gram };
}

const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** 1234 -> "1,234"; GRAM: whole GRAM from 100 up, else at most 2 decimals ("12.5"). */
function formatGram(gram) {
    const [whole, frac = ''] = gram.split('.');
    if (whole.length >= 3) {
        const rounded = BigInt(whole) + (frac && Number(frac[0]) >= 5 ? 1n : 0n);
        return group(rounded.toString());
    }
    const n = Math.round(Number(gram) * 100) / 100;
    return String(n);
}

/** Writes the counter into the page. Returns the page unchanged unless more than 10 trades completed. */
function withCounter(html, stats) {
    if (!stats || stats.completed <= SHOW_ABOVE) return html;
    const n = group(String(stats.completed));
    const counter = `<p class="live"><i aria-hidden="true"></i><span><b>${n}</b> trades completed on-chain</span>`
        + `<span><b>${formatGram(stats.gram)}</b> GRAM traded</span><a href="${RECORD_URL}">See the record ↗</a></p>`;
    const record = `<div class="st"><b>A short track record.</b><p>${n} trades completed on mainnet so far, `
        + 'counted from the blockchain, including our own early test trades. A start, not proof.</p></div>';
    return html
        .replace('<!--trade-counter-->', counter)
        .replace(/<!--track-record-->[\s\S]*?<!--\/track-record-->/, record);
}

async function getStats(env, ctx) {
    const url = (env && env.STATS_URL) || STATS_URL;
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const key = new Request(url);
    try {
        let res = cache ? await cache.match(key) : undefined;
        if (!res) {
            res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(2000) });
            if (!res.ok) return null;
            const body = await res.text();
            if (body.length > 1000) return null;
            res = new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } });
            if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
        }
        return readStats(JSON.parse(await res.text()));
    } catch {
        return null; // chat server down or slow: the page is served as it is
    }
}

/** Today's Singapore date, 'YYYY-MM-DD' (Singapore is UTC+8 all year). */
function sgDay(ms) {
    return new Date(ms + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

async function sha256hex(text) {
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

let saltCache = { day: '', salt: '' };   // per Cloudflare worker copy, saves a read per view
let stoppedDay = '';                       // the day HARD_CAP was reached (this copy writes nothing more)

async function daySalt(db, day) {
    if (saltCache.day === day) return saltCache.salt;
    const fresh = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await db.prepare('INSERT OR IGNORE INTO visit_salt (day, salt) VALUES (?1, ?2)').bind(day, fresh).run();
    const row = await db.prepare('SELECT salt FROM visit_salt WHERE day = ?1').bind(day).first();
    if (!row || typeof row.salt !== 'string') return null;
    saltCache = { day, salt: row.salt };
    return row.salt;
}

/** Adds one home-page view to today's totals. Never throws: a failed count is simply not counted. */
async function countVisit(request, env, ms = Date.now()) {
    try {
        const db = env && env.VISITS;
        if (!db || typeof db.prepare !== 'function') return 'off';
        const purpose = (request.headers.get('Sec-Purpose') || request.headers.get('Purpose') || '').toLowerCase();
        if (purpose.includes('prefetch') || purpose.includes('prerender')) return 'prefetch';
        const day = sgDay(ms);
        if (stoppedDay === day) return 'capped';
        const ua = (request.headers.get('User-Agent') || '').slice(0, 400);
        const bot = !ua || BOT_UA.test(ua);
        const row = await db.prepare(bot
            ? 'INSERT INTO visit_days (day, views, bots) VALUES (?1, 0, 1) ON CONFLICT(day) DO UPDATE SET bots = bots + 1 RETURNING views, bots'
            : 'INSERT INTO visit_days (day, views, bots) VALUES (?1, 1, 0) ON CONFLICT(day) DO UPDATE SET views = views + 1 RETURNING views, bots').bind(day).first();
        if (!row) return 'error';
        if (row.views + row.bots >= HARD_CAP) stoppedDay = day;
        if (bot) return 'bot';
        if (row.views > SEEN_CAP) return 'view';
        const ip = request.headers.get('CF-Connecting-IP') || '';
        if (!ip) return 'view';
        const salt = await daySalt(db, day);
        if (!salt) return 'view';
        const h = (await sha256hex(`${salt}|${ip}|${ua}`)).slice(0, 32);
        await db.prepare('INSERT OR IGNORE INTO visit_seen (day, h) VALUES (?1, ?2)').bind(day, h).run();
        return 'visitor';
    } catch {
        return 'error';
    }
}

function secure(res) {
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
    return out;
}

export default {
    async fetch(request, env, ctx) {
        const res = await env.ASSETS.fetch(request);
        const { pathname } = new URL(request.url);
        const isHome = pathname === '/' || pathname === '/index.html';
        if (!isHome || request.method !== 'GET' || !res.ok || !(res.headers.get('Content-Type') || '').includes('text/html')) return secure(res);
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(countVisit(request, env));
        const stats = await getStats(env, ctx);
        if (!stats || stats.completed <= SHOW_ABOVE) return secure(res);
        const html = withCounter(await res.text(), stats);
        const out = new Response(html, res);
        out.headers.delete('Content-Length');
        out.headers.delete('ETag');
        out.headers.set('Cache-Control', 'public, max-age=300');
        return secure(out);
    },
};
