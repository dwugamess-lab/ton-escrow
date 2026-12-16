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

// Own domain (item 8, 16 Dec 2026): the website's one address is https://twinseal.app. Requests for the home
// page or /check that arrive at www.twinseal.app or at the old twinseal-home.pages.dev address are sent there
// with a permanent redirect. This also means the per-IP limit on /check (a Cloudflare rule on the twinseal.app
// zone) can't be dodged by using the old address. Preview copies (<branch>.twinseal-home.pages.dev) are not
// redirected, so they can still be tested before a merge.
const SITE_HOST = 'twinseal.app';
const OLD_HOSTS = new Set(['www.twinseal.app', 'twinseal-home.pages.dev']);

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
    'Content-Security-Policy': "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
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

// When the chat server is down or slow, remember it for a minute (per worker copy), so home-page views don't
// each wait the full 2 seconds for it (eight-AI cross-check, 14 Dec 2026).
const STATS_DOWN_MS = 60_000;
const statsDown = { until: 0 };

async function getStats(env, ctx) {
    if (Date.now() < statsDown.until) return null;
    const url = (env && env.STATS_URL) || STATS_URL;
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const key = new Request(url);
    try {
        let res = cache ? await cache.match(key) : undefined;
        if (!res) {
            res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(2000) });
            if (!res.ok) { statsDown.until = Date.now() + STATS_DOWN_MS; return null; }
            const body = await res.text();
            if (body.length > 1000) return null;
            res = new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${CACHE_SECONDS}` } });
            if (cache && ctx) ctx.waitUntil(cache.put(key, res.clone()));
        }
        return readStats(JSON.parse(await res.text()));
    } catch {
        statsDown.until = Date.now() + STATS_DOWN_MS;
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
        // Read before writing: once the day's cap is reached, no copy of the worker writes again (each copy
        // keeps its own memory, so the memory flag alone let every new copy write once; eight-AI cross-check, 14 Dec 2026).
        const before = await db.prepare('SELECT views + bots AS n FROM visit_days WHERE day = ?1').bind(day).first();
        if (before && before.n >= HARD_CAP) { stoppedDay = day; return 'capped'; }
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

// ---------------------------------------------------------------------------------------------------
// Free .ton lookup (/check, owner request 12 Dec 2026, idea 1 of the "bold" growth spar).
//
// Someone types a .ton name (or pastes an NFT address) and gets a facts card from the blockchain:
// is it from the official TON DNS collection, who holds it now, its latest transfers, and when its
// yearly renewal falls due. Still no script in the browser: the form is a plain GET form, and this file
// builds the answer page on Cloudflare's server. No price guesses and no "safe" verdicts, ever.
// We keep nothing about who checks what: no log, no cookie. Cloudflare caches the page for 5 minutes.
//
// Facts (docs/TON_DOMAINS.md and app/src/tonDomains.ts, checked on mainnet 11-12 Dec 2026):
//   - the official collection is EQC3dNle...0Bz; its items share one code hash;
//   - a domain's item index is the hash of a cell holding the name without ".ton" (= SHA-256 of the
//     2 cell descriptor bytes [0, 2 x length] followed by the name's bytes), so the official item for a
//     name is found by asking for that index inside that collection;
//   - renewal is due 366 days after get_last_fill_up_time; every transfer renews it.
// Data comes from toncenter's public API (v3). An optional TONCENTER_API_KEY secret on the Cloudflare
// Pages project makes it faster; without it the calls are spaced out to stay under the free limit.

const TON_DNS_RAW = '0:B774D95EB20543F186C06B371AB88AD704F7E256130CAF96189368A7D0CB6CCF';
const TON_DNS_FRIENDLY = 'EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz';
const TON_DNS_ITEM_CODE_HASH = 'i1/8nr/TkGTY1fVuRlnIJrt1k5I/XKSHKL5NYK9vUfk=';
const DNS_ONE_YEAR = 31_622_400;
const TONCENTER = 'https://toncenter.com/api/v3';
const CHECK_CACHE_SECONDS = 300;
const MAX_TRANSFERS = 10;
const NANO = 1_000_000_000n;

/** What the visitor typed -> a .ton name, an NFT address, or "bad". Empty -> null (show the empty form). */
function parseQuery(raw) {
    if (typeof raw !== 'string') return null;
    let t = raw.trim();
    if (!t) return null;
    if (t.length > 200) return { kind: 'bad' };
    // Raw address "0:<64 hex>" or a user-friendly one (48 base64url characters).
    if (/^0:[0-9a-fA-F]{64}$/.test(t)) return { kind: 'address', address: t.toUpperCase() };
    if (/^[A-Za-z0-9_-]{48}$/.test(t) || /^[A-Za-z0-9+/]{48}$/.test(t)) {
        // 48 letters could also be a long name: if no NFT is found there, it is tried as a name.
        // Only all-lowercase input: a real (mixed-case) address must never turn into a name (eight-AI debate, 14 Dec 2026).
        const alt = /^[a-z0-9-]{48}$/.test(t) ? parseQuery(t + '.ton') : null;
        return { kind: 'address', address: t, alt: alt && alt.kind === 'name' ? alt : null };
    }
    // Pasted links: tonviewer.com/foo.ton, dns.ton.org/#foo, getgems pages ending in the name...
    t = t.toLowerCase().replace(/^https?:\/\//, '').replace(/[?#].*$/, (m) => (m.startsWith('#') ? m.slice(1) : ''));
    t = t.replace(/^.*[\/#]/, '').replace(/^@/, '');
    const label = t.replace(/\.ton$/, '');
    if (!/^[a-z0-9](?:[a-z0-9-]{0,124}[a-z0-9])?$/.test(label)) return { kind: 'bad' };
    return { kind: 'name', label, name: label + '.ton' };
}

/** The index of the official item for a name: the hash of the cell holding the name (no ".ton"). */
async function domainIndex(label) {
    const bytes = new TextEncoder().encode(label);
    const cell = new Uint8Array(bytes.length + 2);
    cell[0] = 0;                 // no references, level 0
    cell[1] = bytes.length * 2;  // whole bytes only
    cell.set(bytes, 2);
    const d = new Uint8Array(await crypto.subtle.digest('SHA-256', cell));
    return BigInt('0x' + [...d].map((b) => b.toString(16).padStart(2, '0')).join('')).toString();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const toncenterNext = { at: 0 };
/** One toncenter call: JSON or throws. Retries twice when the free limit says "too many requests". */
function makeClient(env, fetchImpl = fetch) {
    const key = env && typeof env.TONCENTER_API_KEY === 'string' && env.TONCENTER_API_KEY ? env.TONCENTER_API_KEY : '';
    const base = (env && env.TONCENTER_V3) || TONCENTER;
    // The spacing is shared by every lookup in this copy of the worker, so many lookups at once still go out
    // one gap apart instead of all together (eight-AI debate, 14 Dec 2026).
    const gap = key ? 120 : 1100;    // ~8 calls a second with a key, 1 a second without
    return async function call(path, body) {
        for (let attempt = 0; ; attempt++) {
            const at = Math.max(Date.now(), toncenterNext.at);
            // Too many at once: a plain "try again" page. Checked before reserving, so refused calls don't push the queue back.
            if (at - Date.now() > 8000) throw new Error('queue full');
            toncenterNext.at = at + gap;          // reserve this slot before waiting, so callers queue up (a 429 retry reserves a new one)
            const wait = at - Date.now();
            if (wait > 0) await sleep(wait);
            const headers = { Accept: 'application/json' };
            if (key) headers['X-API-Key'] = key;
            if (body) headers['Content-Type'] = 'application/json';
            const res = await fetchImpl(base + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(6000) });
            if (res.status === 429 && attempt < 2) { await sleep(1200 * (attempt + 1)); continue; }
            if (!res.ok) throw new Error('toncenter ' + res.status);
            const text = await res.text();
            if (text.length > 400_000) throw new Error('answer too big');
            return JSON.parse(text);
        }
    };
}

const FRIENDLY = /^[A-Za-z0-9_-]{48}$/;
const rawOf = (a) => (typeof a === 'string' && /^0:[0-9a-fA-F]{64}$/.test(a) ? a.toUpperCase() : null);
/** A raw address -> its user-friendly form from toncenter's address book (checked), else the raw form. */
function friendly(raw, book) {
    if (!raw) return null;
    const f = book && book[raw] && book[raw].user_friendly;
    return typeof f === 'string' && FRIENDLY.test(f) ? f : raw;
}
const isWallet = (raw, book) => !!(book && book[raw] && Array.isArray(book[raw].interfaces) && book[raw].interfaces.some((i) => typeof i === 'string' && i.startsWith('wallet')));
const num = (item) => (item && item.type === 'num' && typeof item.value === 'string' && /^-?0x[0-9a-fA-F]+$/.test(item.value) ? BigInt(item.value) : null);
function b64ToHex(b64) {
    if (typeof b64 !== 'string' || !/^[A-Za-z0-9+/_-]{43}=?$/.test(b64)) return null;
    const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    return [...bin].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
}
/**
 * The address stored at the start of the root cell of a bag of cells (base64), as raw "0:HEX", or null.
 * Just enough to read the answer of get_nft_address_by_index (a slice holding one address).
 */
function bocAddress(b64) {
    try {
        if (typeof b64 !== 'string' || b64.length > 2000) return null;
        const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
        const b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        if (b.length < 10 || b[0] !== 0xb5 || b[1] !== 0xee || b[2] !== 0x9c || b[3] !== 0x72) return null;
        const hasIdx = (b[4] & 0x80) !== 0;
        const size = b[4] & 0x07, offBytes = b[5];
        if (size < 1 || size > 4 || offBytes < 1 || offBytes > 8) return null;
        let i = 6;
        const rd = (n) => { let v = 0; for (let k = 0; k < n; k++) v = v * 256 + b[i++]; return v; };
        const cells = rd(size), roots = rd(size);
        rd(size); rd(offBytes);                       // absent, total size
        if (roots < 1 || cells < 1) return null;
        const root = rd(size);
        if (root >= cells) return null;               // the root must be one of the cells
        i += (roots - 1) * size;                      // other roots
        if (hasIdx) i += cells * offBytes;
        // cells in order; skip to the root one
        let pos = i;
        for (let c = 0; c < root; c++) { const d1 = b[pos], d2 = b[pos + 1]; pos += 2 + Math.ceil(d2 / 2) + (d1 & 7) * size; }
        const d2 = b[pos + 1];
        const data = b.slice(pos + 2, pos + 2 + Math.ceil(d2 / 2));
        if (d2 < 67 || data.length < 34) return null;  // at least 267 bits: tag 10, no anycast, workchain, hash
        const bit = (n) => (data[n >> 3] >> (7 - (n & 7))) & 1;
        if (bit(0) !== 1 || bit(1) !== 0 || bit(2) !== 0) return null;
        let wc = 0; for (let k = 0; k < 8; k++) wc = wc * 2 + bit(3 + k);
        if (wc !== 0) return null;                    // basechain only
        let hex = '';
        for (let k = 0; k < 64; k++) { let v = 0; for (let j = 0; j < 4; j++) v = v * 2 + bit(11 + k * 4 + j); hex += v.toString(16); }
        return '0:' + hex.toUpperCase();
    } catch {
        return null;
    }
}

/** Asks the TON DNS collection which item holds this index (raw address), or null if it can't be read. */
async function collectionItemAt(call, index) {
    if (typeof index !== 'string' || !/^\d{1,80}$/.test(index)) return null;
    const r = await call('/runGetMethod', { address: TON_DNS_RAW, method: 'get_nft_address_by_index', stack: [{ type: 'num', value: '0x' + BigInt(index).toString(16) }] });
    const top = r && r.exit_code === 0 && Array.isArray(r.stack) ? r.stack[0] : null;
    return top && (top.type === 'slice' || top.type === 'cell') ? bocAddress(top.value) : null;
}
/** 'yes' = the collection names this item for its index; 'no' = it names another item (a copy); 'unknown' = no answer. */
async function confirmedByCollection(call, item, index) {
    const at = await collectionItemAt(call, index);
    return !at ? 'unknown' : at === item ? 'yes' : 'no';
}

const domainOf = (n) => {
    const d = n && n.content && typeof n.content.domain === 'string' ? n.content.domain.toLowerCase() : '';
    const p = parseQuery(d);
    return p && p.kind === 'name' ? p.name : null;
};

/**
 * Looks a name or address up. Returns one of:
 *   { status: 'bad' }                                      not a name we can read
 *   { status: 'none', name }                               the official collection has no item for it
 *   { status: 'notnft', address }                          no NFT at that address
 *   { status: 'other', address, collection, collectionName, claimed }   an NFT, but NOT from TON DNS
 *   { status: 'official', ...facts }                       the real thing
 *   { status: 'error' }                                    toncenter failed: nothing is known
 */
async function lookup(q, env, fetchImpl, nowSec = Math.floor(Date.now() / 1000)) {
    if (!q || q.kind === 'bad') return { status: 'bad' };
    const call = makeClient(env, fetchImpl);
    try {
        let j;
        let at = null;
        if (q.kind === 'name') {
            // Ask the collection itself which item holds this name, then look only at that item. A copy that claims
            // the collection can't take the real item's place in the indexer's answer (eight-AI cross-check, 14 Dec 2026).
            at = await collectionItemAt(call, await domainIndex(q.label));
            if (!at) throw new Error('collection did not answer');
            j = await call(`/nft/items?address=${encodeURIComponent(at)}&limit=1`);
        } else {
            j = await call(`/nft/items?address=${encodeURIComponent(q.address)}&limit=1`);
        }
        const items = j && Array.isArray(j.nft_items) ? j.nft_items : null;
        if (!items) throw new Error('odd answer');
        const n = items[0];
        if (!n && q.kind === 'address' && q.alt) {
            const r = await lookup(q.alt, env, fetchImpl, nowSec);
            return r.status === 'official' || r.status === 'other' ? { ...r, viaName: true } : r;
        }
        if (!n) return q.kind === 'name' ? { status: 'none', name: q.name } : { status: 'notnft', address: q.address };
        const book = j.address_book || {};
        const item = rawOf(n.address);
        const collection = rawOf(n.collection_address);
        if (!item) throw new Error('odd item');
        if (at && item !== at) throw new Error('indexer gave another item');
        const name = domainOf(n);
        if (collection !== TON_DNS_RAW || n.code_hash !== TON_DNS_ITEM_CODE_HASH) {
            const meta = j.metadata && collection && j.metadata[collection];
            const cn = meta && Array.isArray(meta.token_info) && meta.token_info[0] && typeof meta.token_info[0].name === 'string' ? meta.token_info[0].name : '';
            return { status: 'other', address: friendly(item, book), collection: collection ? friendly(collection, book) : null,
                collectionName: cn.replace(/[^\p{L}\p{N} .,'&()+-]/gu, '').trim().slice(0, 60) || null,
                sameCollection: collection === TON_DNS_RAW };
        }
        if (q.kind === 'name' && name !== q.name) throw new Error('name mismatch');
        // A TON DNS item's index is the hash of its own name, so the name we show must hash to the index the
        // collection confirms below; otherwise a wrong name from the indexer can't be shown as official (eight-AI cross-check, 14 Dec 2026).
        // (No name from the indexer: the page says "This domain" and claims no name, so there is nothing to check.)
        if (name && (await domainIndex(parseQuery(name).label)) !== String(n.index)) throw new Error('name not matching index');
        // Same code and a collection field that names TON DNS can still be a copy someone deployed: only the
        // collection's own answer makes it official (security review, 13 Dec 2026). Can't tell = error, never "official".
        if (!at) {
            const c = await confirmedByCollection(call, item, String(n.index));
            // The collection names a different item for this index: this one is a copy, so say so plainly (eight-AI cross-check, 14 Dec 2026).
            if (c === 'no') return { status: 'other', address: friendly(item, book), collection: friendly(collection, book), collectionName: null, sameCollection: true, copy: true };
            if (c !== 'yes') throw new Error('not confirmed by collection');
        }
        const owner = rawOf(n.owner_address);
        // An owner the indexer gives in a form we can't read must not turn into "Nobody holds it" (eight-AI debate, 14 Dec 2026).
        if (!owner && n.owner_address) throw new Error('odd owner');
        const realOwner = rawOf(n.real_owner);
        const lf = await call('/runGetMethod', { address: item, method: 'get_last_fill_up_time', stack: [] });
        const lastFill = lf && lf.exit_code === 0 && Array.isArray(lf.stack) ? num(lf.stack[0]) : null;
        const au = await call('/runGetMethod', { address: item, method: 'get_auction_info', stack: [] });
        const bid = au && au.exit_code === 0 && Array.isArray(au.stack) ? num(au.stack[1]) : null;
        const end = au && au.exit_code === 0 && Array.isArray(au.stack) ? num(au.stack[2]) : null;
        const tr = await call(`/nft/transfers?item_address=${encodeURIComponent(item)}&sort=desc&limit=${MAX_TRANSFERS + 1}`);
        const tbook = (tr && tr.address_book) || {};
        const all = tr && Array.isArray(tr.nft_transfers) ? tr.nft_transfers : [];
        const transfers = all.slice(0, MAX_TRANSFERS).filter((t) => t && !t.transaction_aborted && Number.isSafeInteger(t.transaction_now) && t.transaction_now > 0 && t.transaction_now < 2 ** 40).map((t) => ({
            time: t.transaction_now,
            from: friendly(rawOf(t.old_owner), tbook),
            to: friendly(rawOf(t.new_owner), tbook),
            tx: b64ToHex(t.transaction_hash),
        }));
        const lastFillUp = lastFill !== null && lastFill > 0n && lastFill < 1n << 40n ? Number(lastFill) : null;
        const inAuction = (bid !== null && bid > 0n) || (end !== null && end > 0n);
        return {
            status: 'official', name: name || 'This domain', nowSec,
            item: friendly(item, book),
            owner: owner ? friendly(owner, book) : null,
            ownerIsWallet: owner ? isWallet(owner, book) : false,
            seller: n.on_sale === true && realOwner && realOwner !== owner ? friendly(realOwner, book) : null,
            expiresAt: lastFillUp ? lastFillUp + DNS_ONE_YEAR : null,
            inAuction,
            bid: inAuction && bid !== null && bid > 0n ? bid : null,
            auctionEnd: inAuction && end !== null && end > 0n && end < 1n << 40n ? Number(end) : null,
            transfers,
            moreTransfers: all.length > MAX_TRANSFERS,
        };
    } catch (e) {
        // A short reason goes into an HTML comment on the page (never shown), to help fix problems.
        const why = String((e && (e.name === 'TimeoutError' ? 'timeout' : e.message)) || 'unknown').replace(/[^a-z0-9 ]/gi, '').slice(0, 40);
        return { status: 'error', why };
    }
}

// ---- the page -------------------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "12 Dec 2027" (UTC, so everyone sees the same day). */
const day = (unix) => { const d = new Date(unix * 1000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
// Raw "0:<hex>" addresses keep 8 + 8 characters: 6 + 6 hex characters are cheap to imitate with a look-alike address (eight-AI cross-check, 14 Dec 2026).
const short = (a) => (/^0:/.test(a) ? a.slice(0, 10) + '…' + a.slice(-8) : a.length > 20 ? a.slice(0, 6) + '…' + a.slice(-6) : a);
const tv = (a) => 'https://tonviewer.com/' + encodeURIComponent(a);
const addrLink = (a) => `<a class="mono" href="${esc(tv(a))}" title="${esc(a)}">${esc(short(a))}</a>`;
function gram(nano) {
    const whole = nano / NANO;
    const frac = (nano % NANO).toString().padStart(9, '0').replace(/0+$/, '').slice(0, 2);
    return whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? '.' + frac : '');
}
function inDays(sec) {
    const d = Math.floor(Math.abs(sec) / 86_400);
    return d === 1 ? '1 day' : `${d} days`;
}

function checkForm(value) {
    return `<form class="ckf" action="/check" method="get" role="search">
      <label for="d">A .ton name or an NFT address</label>
      <div><input id="d" name="d" type="text" value="${esc(value || '')}" placeholder="foundation.ton" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="200" required><button class="btn b1" type="submit">Check</button></div>
    </form>`;
}

const LIMITS = `<div class="cknot"><b>What this check does not prove</b><p>It shows facts from the blockchain, nothing more. It does not prove that a seller, a buyer or a deal is safe, that a price is fair, or who is behind a wallet. A scammer can hold a real domain. Always trade through a contract, never by sending first.</p></div>`;

function row(label, body, cls = '') {
    return `<div class="ckr${cls ? ' ' + cls : ''}"><dt>${label}</dt><dd>${body}</dd></div>`;
}

function shareLink(text, url) {
    return 'https://x.com/intent/post?text=' + encodeURIComponent(text) + '&url=' + encodeURIComponent(url);
}

/** The card for a result. Everything shown is escaped; names and addresses were checked above. */
function resultCard(r, origin) {
    const pageUrl = (name) => origin + '/check?d=' + encodeURIComponent(name);
    if (r.status === 'bad') return `<div class="ckmsg" role="status"><b>That doesn't look like a .ton name.</b><p>Type the name, like <span class="mono">foundation.ton</span> (letters, numbers and dashes), or paste an NFT address.</p></div>`;
    if (r.status === 'busy') return `<div class="ckmsg" role="status"><b>Lots of checks right now.</b><p>To keep this free tool fair for everyone, please try again in a few minutes.</p></div>`;
    if (r.status === 'error') return `<!-- ${r.why || ''} --><div class="ckmsg" role="status"><b>We couldn't reach the blockchain service.</b><p>Nothing is known about this name yet, good or bad. Please try again in a minute.</p></div>`;
    if (r.status === 'none') return `<div class="ckmsg" role="status"><b>${esc(r.name)} isn't in the official .ton collection.</b><p>We found no item for this name: nobody has claimed it yet, or it was released. If someone offers you "${esc(r.name)}" as an NFT, it is not a real .ton domain.</p></div>${LIMITS}`;
    if (r.status === 'notnft') return `<div class="ckmsg" role="status"><b>No NFT found at this address.</b><p>Check that you pasted the whole address of the item.</p></div>`;
    if (r.status === 'other') {
        const share = shareLink('I checked an NFT with the free @TwinsealApp .ton lookup: it is NOT an official .ton domain. Check before you buy:', origin + '/check');
        return `<article class="ckcard bad"><header><span class="kick">Result</span><h3>Not an official .ton domain.</h3></header>
      <dl>${row('Collection', r.copy ? 'It claims the official TON DNS collection, but that collection names a different item for this name. This is a copy, not the real domain.' : r.sameCollection ? 'It claims to be in the official TON DNS collection, but its code is not the usual one. Treat it as unconfirmed.' : `${r.collectionName ? 'Named "' + esc(r.collectionName) + '" · ' : ''}${r.collection ? addrLink(r.collection) : 'none'}. This is not the official TON DNS collection (${addrLink(TON_DNS_FRIENDLY)}). Anyone can make an NFT that looks like a .ton name.`, 'warn')}
      ${row('Item', addrLink(r.address))}</dl>${LIMITS}
      <div class="ckact"><a class="btn b2 sm" href="${esc(share)}">Share on X</a></div></article>`;
    }
    // official
    const rows = [];
    rows.push(row('Official?', `<span class="ok">Yes.</span> Item ${addrLink(r.item)} in the official TON DNS collection ${addrLink(TON_DNS_FRIENDLY)}.`));
    if (r.inAuction || !r.owner) {
        const ended = r.auctionEnd && r.auctionEnd <= r.nowSec;
        const auc = !r.inAuction ? 'Nobody holds it right now.'
            : ended ? `A TON DNS auction ended ${day(r.auctionEnd)}${r.bid ? ` (highest bid ${gram(r.bid)} GRAM)` : ''} and is waiting to be closed. The winner gets it then.`
            : `In a TON DNS auction${r.bid ? `: highest bid ${gram(r.bid)} GRAM` : ''}${r.auctionEnd ? `, ends ${day(r.auctionEnd)}` : ''}.`;
        rows.push(row('Held by', auc, 'warn'));
    } else if (r.seller) {
        rows.push(row('Held by', `A sale contract ${addrLink(r.owner)}. The contract says it was put there by ${addrLink(r.seller)}. A sale contract can claim anyone, so trade only through a marketplace you know.`));
    } else {
        rows.push(row('Held by', `${r.ownerIsWallet ? 'Wallet' : 'Contract'} ${addrLink(r.owner)}`));
    }
    if (r.expiresAt) {
        const left = r.expiresAt - r.nowSec;
        const due = left <= 0
            ? row('Renewal', `<b>Overdue since ${day(r.expiresAt)}.</b> Anyone can now start an auction for this name and take it.`, 'warn')
            : row('Renewal', `Due by ${day(r.expiresAt)}, in ${inDays(left)}. A .ton domain must be renewed once a year or it can be auctioned. Every transfer renews it.`, left < 60 * 86_400 ? 'warn' : '');
        rows.push(due);
    } else {
        rows.push(row('Renewal', 'Could not read the renewal date. Try again in a minute.', 'warn'));
    }
    const list = r.transfers.length
        ? `<ol class="cktx">${r.transfers.map((t) => `<li><time datetime="${new Date(t.time * 1000).toISOString()}">${day(t.time)}</time><span>${t.from ? addrLink(t.from) : 'unknown'} → ${t.to ? addrLink(t.to) : 'unknown'}</span>${t.tx ? `<a href="https://tonviewer.com/transaction/${t.tx}">tx ↗</a>` : ''}</li>`).join('')}</ol>${r.moreTransfers ? `<p class="ckfine">Showing the latest ${MAX_TRANSFERS}. <a href="${esc(tv(r.item))}">All on Tonviewer ↗</a></p>` : ''}`
        : 'No transfers since it was claimed.';
    rows.push(row('Past transfers', list));
    const facts = [r.inAuction ? 'in a TON DNS auction' : null, r.expiresAt && r.expiresAt > r.nowSec ? `renewal due ${day(r.expiresAt)}` : r.expiresAt ? 'renewal overdue' : null].filter(Boolean);
    const share = shareLink(`I checked ${r.name} on the blockchain with the free @TwinsealApp lookup: official .ton domain${facts.length ? ', ' + facts.join(', ') : ''}.`, /\.ton$/.test(r.name) ? pageUrl(r.name) : origin + '/check');
    const via = r.viaName ? `<p class="ckfine">No NFT has the address you typed, so this is the .ton name spelled the same way.</p>` : '';
    return `<article class="ckcard"><header><span class="kick">Facts from the blockchain</span><h3>${esc(r.name)}</h3>${via}</header>
      <dl>${rows.join('')}</dl>
      <p class="ckfine">Read from the TON blockchain through toncenter.com on ${day(r.nowSec)}, ${new Date(r.nowSec * 1000).toISOString().slice(11, 16)} UTC. Dates are in UTC.</p>
      ${LIMITS}
      <div class="ckact"><a class="btn b1 sm" href="${esc(share)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.8 3h3.1l-6.8 7.7L22 21h-6.2l-4.9-6.4L5.3 21H2.2l7.2-8.3L1.8 3h6.4l4.4 5.8zm-1.1 16.2h1.7L7.4 4.7H5.6z"/></svg>Share on X</a><a class="btn b2 sm" href="${esc(tv(r.item))}">See it on Tonviewer ↗</a></div>
    </article>`;
}

function checkPage(q, r, origin, typed = '', countLine = '') {
    const title = r && r.status === 'official' ? `${r.name}: facts from the blockchain · Twinseal` : 'Check a .ton domain · Twinseal';
    const desc = r && r.status === 'official'
        ? `Is ${r.name} an official .ton domain, who holds it, its transfers and its renewal date. Free lookup, facts from the TON blockchain.`
        : 'Free lookup: is a .ton domain official, who holds it now, its past transfers and when it needs renewing. Facts from the TON blockchain, no sign-up.';
    const logo = '<svg viewBox="0 0 100 100" aria-hidden="true"><path d="M15 14h26v15h-11v42h11v15H18a3 3 0 0 1-3-3z"/><path d="M85 14H59v15h11v42H59v15h23a3 3 0 0 0 3-3z"/><rect x="40" y="40" width="20" height="20" rx="2" transform="rotate(45 50 50)"/></svg>';
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#000000">
<!-- No scripts at all: this page is built on our server, and your browser runs no code from it. -->
<meta name="referrer" content="strict-origin-when-cross-origin">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary">
<meta name="twitter:site" content="@TwinsealApp">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/style.css">
</head>
<body>
<a class="skip" href="#top">Skip to the content</a>
<header class="nav">
  <div class="w">
    <a class="logo" href="/">${logo}Twinseal</a>
    <nav class="links" aria-label="Sections"><a href="/#story">How it works</a><a href="/#truth">Safety</a><a href="/#faq">FAQ</a></nav>
    <a class="btn b2 sm" href="https://t.me/TwinsealBot">Open in Telegram</a>
  </div>
</header>
<main id="top" class="ck">
  <div class="w">
    <div class="shead"><span class="kick">Free tool</span><h1 class="ckh">Check a .ton domain.</h1><p class="lede">Before you buy, see what the blockchain says: is it the real thing, who holds it, its past transfers and when it must be renewed. Free, no sign-up.</p></div>
    ${checkForm(q && q.kind === 'name' ? q.name : q && q.kind === 'address' ? q.address : typed)}
    ${countLine}
    ${r ? resultCard(r, origin) : ''}
    <p class="ckfine ckpriv">This page runs no scripts and sets no cookies. We don't keep what you check, only how many checks are run each day. To answer, the name or address is looked up through toncenter.com, which sees it. The name is also in the page link, so your browser history keeps it. Usernames and gifts come later.</p>
    <div class="ckcta"><p>Trading a .ton domain? Twinseal swaps it for GRAM in one contract, so neither side has to send first.</p><a class="btn b2 sm" href="https://t.me/TwinsealBot">Open @TwinsealBot</a></div>
  </div>
</main>
<footer class="foot">
  <div class="w"><a class="logo" href="/">${logo}Twinseal</a><p class="fnote">Only @TwinsealBot is ours. We never message you first. <a href="/">Home</a> · <a href="https://x.com/TwinsealApp">X @TwinsealApp</a> · <a href="https://github.com/dwugamess-lab/ton-escrow">Code</a></p></div>
</footer>
</body>
</html>`;
}


// ---- How many checks are run (owner request 12 Dec 2026) -------------------------------------------
// Only a number per Singapore day and a lifetime total, kept in the chat server's `meta` table (the same
// database as the visitor count, bound as VISITS). Never which name or address was checked, never who.
// Bots and link previews are not counted. The owner sees the numbers in @TwinsealBot (/visits and the
// daily line). The page shows the lifetime total only once it reaches SHOW_CHECKS_FROM.
const SHOW_CHECKS_FROM = 100;
const CHECKS_CAP = 5000;           // per day: after this, checks are no longer counted that day (free plan writes; 2 per check)
let checksStoppedDay = '';
let checksTotalCache = { at: 0, n: null };

/** Adds one answered check to today's count and the total. Never throws. */
async function countCheck(request, env, ms = Date.now()) {
    try {
        const db = env && env.VISITS;
        if (!db || typeof db.prepare !== 'function') return 'off';
        const purpose = (request.headers.get('Sec-Purpose') || request.headers.get('Purpose') || '').toLowerCase();
        if (purpose.includes('prefetch') || purpose.includes('prerender')) return 'prefetch';
        const ua = (request.headers.get('User-Agent') || '').slice(0, 400);
        if (!ua || BOT_UA.test(ua)) return 'bot';
        const day = sgDay(ms);
        if (checksStoppedDay === day) return 'capped';
        // Read before writing, so no copy of the worker writes once the day's cap is reached (eight-AI cross-check, 14 Dec 2026).
        const before = await db.prepare('SELECT value FROM meta WHERE key = ?1').bind('checks:' + day).first();
        if (before && Number(before.value) >= CHECKS_CAP) { checksStoppedDay = day; return 'capped'; }
        const add = 'INSERT INTO meta (key, value) VALUES (?1, \'1\') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) RETURNING value';
        const row = await db.prepare(add).bind('checks:' + day).first();
        if (row && Number(row.value) >= CHECKS_CAP) checksStoppedDay = day;
        await db.prepare(add).bind('checks:total').first();
        return 'counted';
    } catch {
        return 'error';
    }
}

/** The lifetime number of checks, read at most every 10 minutes per worker copy. null if unknown. */
async function checksTotal(env, ms = Date.now()) {
    if (ms - checksTotalCache.at < CACHE_SECONDS * 1000) return checksTotalCache.n;
    let n = null;
    try {
        const db = env && env.VISITS;
        if (db && typeof db.prepare === 'function') {
            const row = await db.prepare('SELECT value FROM meta WHERE key = ?1').bind('checks:total').first();
            const v = row && Number(row.value);
            n = Number.isSafeInteger(v) && v >= 0 ? v : 0;
        }
    } catch { n = null; }
    checksTotalCache = { at: ms, n };
    return n;
}

/** "1,234 checks run so far" line, only from SHOW_CHECKS_FROM. Empty otherwise. */
function checksLine(n) {
    if (!Number.isSafeInteger(n) || n < SHOW_CHECKS_FROM) return '';
    return `<p class="ckcount"><i aria-hidden="true"></i><b>${group(String(n))}</b> checks run so far</p>`;
}

// ---- Fair use of the blockchain service (security review, 13 Dec 2026) ----------------------------
// Every fresh lookup (not served from the 5-minute cache) makes up to 5 toncenter requests with our key.
// Without a cap, anyone could send endless made-up names and use up that key's speed limit, which would
// slow the site and anything else sharing the key. So the whole website does at most LOOKUPS_PER_MINUTE
// fresh lookups a minute and LOOKUPS_PER_DAY a day (about 3 toncenter requests a second at most, well
// under a keyed limit of 10). Only two counters are kept, never names, addresses or who asked. Answers
// from the cache are never limited. If the database can't be reached, lookups go on as before.
const LOOKUPS_PER_MINUTE = 40;
const LOOKUPS_PER_DAY = 5000;

/** true = this fresh lookup may run now. Never throws. */
// Once a cap is reached, this copy of the worker stops writing to the database until the minute or day is over,
// so a flood of "busy" answers can't use up the database's daily write allowance (security review, 13 Dec 2026).
const lookupStop = { minute: '', day: '' };
async function lookupAllowed(env, ms = Date.now()) {
    try {
        const db = env && env.VISITS;
        if (!db || typeof db.prepare !== 'function') return localLookupAllowed(ms);
        const minute = new Date(ms).toISOString().slice(0, 16).replace(/\D/g, ''); // YYYYMMDDHHMM (UTC)
        if (lookupStop.minute === minute || lookupStop.day === sgDay(ms)) return false;
        // Read before writing, so requests refused as "busy" cost the database no writes in any copy of the worker.
        const { results } = await db.prepare("SELECT key, value FROM meta WHERE key IN ('lookups:minute', ?1)").bind('lookups:' + sgDay(ms)).all();
        for (const r of results || []) {
            if (r.key === 'lookups:minute' && String(r.value).slice(0, 12) === minute && Number(String(r.value).slice(13)) >= LOOKUPS_PER_MINUTE) { lookupStop.minute = minute; return false; }
            if (r.key !== 'lookups:minute' && Number(r.value) >= LOOKUPS_PER_DAY) { lookupStop.day = sgDay(ms); return false; }
        }
        const m = await db.prepare("INSERT INTO meta (key, value) VALUES ('lookups:minute', ?1 || '|1') ON CONFLICT(key) DO UPDATE SET value = CASE WHEN substr(value, 1, 12) = ?1 THEN ?1 || '|' || (CAST(substr(value, 14) AS INTEGER) + 1) ELSE ?1 || '|1' END RETURNING value").bind(minute).first();
        if (m && Number(String(m.value).slice(13)) > LOOKUPS_PER_MINUTE) { lookupStop.minute = minute; return false; }
        const d = await db.prepare("INSERT INTO meta (key, value) VALUES (?1, '1') ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) RETURNING value").bind('lookups:' + sgDay(ms)).first();
        if (d && Number(d.value) > LOOKUPS_PER_DAY) { lookupStop.day = sgDay(ms); return false; }
        return true;
    } catch {
        return localLookupAllowed(ms);
    }
}
// If the database can't be reached, each copy of the worker still keeps the same caps on its own, so a database
// outage can't turn into unlimited toncenter requests (eight-AI cross-check, 14 Dec 2026).
const localLookups = { minute: '', m: 0, day: '', d: 0 };
function localLookupAllowed(ms = Date.now()) {
    const minute = new Date(ms).toISOString().slice(0, 16), day = sgDay(ms);
    if (localLookups.minute !== minute) { localLookups.minute = minute; localLookups.m = 0; }
    if (localLookups.day !== day) { localLookups.day = day; localLookups.d = 0; }
    if (localLookups.m >= LOOKUPS_PER_MINUTE || localLookups.d >= LOOKUPS_PER_DAY) return false;
    localLookups.m++; localLookups.d++;
    return true;
}

/** GET /check?d=... : the empty form, or the answer for d. Cached by Cloudflare for 5 minutes. */
async function handleCheck(request, env, ctx, fetchImpl = fetch) {
    const url = new URL(request.url);
    const q = parseQuery(url.searchParams.get('d'));
    const later = (p) => { if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(p); };
    // One cache entry per name or address, whatever else is in the link.
    const norm = q && q.kind === 'name' ? q.name : q && q.kind === 'address' ? q.address : '';
    const cache = typeof caches !== 'undefined' ? caches.default : null;
    const key = new Request(url.origin + '/check' + (norm ? '?d=' + encodeURIComponent(norm) : ''));
    if (q && q.kind !== 'bad' && cache) {
        const hit = await cache.match(key).catch(() => undefined);
        if (hit) { if (request.method === 'GET') later(countCheck(request, env)); return hit; }
    }
    const r = !q ? null
        : q.kind !== 'bad' && !(await lookupAllowed(env)) ? { status: 'busy' }
        : await lookup(q, env, fetchImpl);
    // An official answer whose renewal date couldn't be read says "try again", so it isn't kept in the cache either.
    const answered = !!r && r.status !== 'error' && r.status !== 'bad' && r.status !== 'busy' && !(r.status === 'official' && !r.expiresAt);
    const res = new Response(checkPage(q, r, url.origin, (url.searchParams.get('d') || '').slice(0, 200), checksLine(await checksTotal(env))), { status: r && r.status === 'busy' ? 429 : 200, headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': answered ? `public, max-age=${CHECK_CACHE_SECONDS}` : 'no-store',
    } });
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
    // Answer pages stay out of search engines, so nobody can get a page with a name of their choosing indexed
    // on this site (eight-AI cross-check, 14 Dec 2026). The empty form can still be found.
    if (q) res.headers.set('X-Robots-Tag', 'noindex, nofollow');
    if (answered && request.method === 'GET') later(countCheck(request, env));
    if (answered && cache) later(cache.put(key, res.clone()).catch(() => {}));
    return res;
}

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const { pathname } = url;
        if (OLD_HOSTS.has(url.hostname.toLowerCase())) {
            return secure(new Response(null, { status: 301, headers: { Location: 'https://' + SITE_HOST + pathname + url.search, 'Cache-Control': 'public, max-age=86400' } }));
        }
        if ((pathname === '/check' || pathname === '/check/') && (request.method === 'GET' || request.method === 'HEAD')) return handleCheck(request, env, ctx);
        const res = await env.ASSETS.fetch(request);
        const isHome = pathname === '/' || pathname === '/index.html';
        if (!isHome || request.method !== 'GET' || !res.ok || !(res.headers.get('Content-Type') || '').includes('text/html')) return secure(res);
        if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(countVisit(request, env));
        const stats = await getStats(env, ctx);
        const checks = checksLine(await checksTotal(env));
        const showStats = !!stats && stats.completed > SHOW_ABOVE;
        if (!showStats && !checks) return secure(res);
        let html = await res.text();
        if (showStats) html = withCounter(html, stats);
        if (checks) html = html.replace('<!--check-counter-->', checks);
        const out = new Response(html, res);
        out.headers.delete('Content-Length');
        out.headers.delete('ETag');
        out.headers.set('Cache-Control', 'public, max-age=300');
        return secure(out);
    },
};
