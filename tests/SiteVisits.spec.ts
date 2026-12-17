// Private website visitor count (item 50). The website (site/_worker.js, on Cloudflare's server) counts
// home-page views and a rough number of different visitors per Singapore day, with no script and no
// cookie, and never stores an IP address or browser name. The chat server sums up each day, deletes the
// one-day codes and salts, and tells only the owner. Real SQLite in memory, fake Telegram.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createServer, webhookSecret, Env, D1, D1Stmt } from '../chat-server/src/server';
import { visitsRollup, visitsReport, visitsDaily, visitsNow, visitsMove, sgDay, ownerId } from '../chat-server/src/visits';

const SITE = __dirname + '/../site/';
const src = readFileSync(SITE + '_worker.js', 'utf8');
const html = readFileSync(SITE + 'index.html', 'utf8');
function loadWorker() {
    const mod: any = { exports: {} };
    new Function('module', src.replace('export default', 'module.exports =') + '\nmodule.exports.__t = { countVisit, sgDay, SEEN_CAP, HARD_CAP };')(mod);
    return mod.exports;
}

function d1(db: DatabaseSync, fail = false): D1 {
    let lock: Promise<unknown> = Promise.resolve(); // a real D1 batch is one transaction; jobs here may overlap
    const stmt = (sql: string, args: any[] = []): D1Stmt => ({
        bind: (...a: unknown[]) => stmt(sql, a as any[]),
        first: async () => { if (fail) throw new Error('D1 down'); return (db.prepare(sql).get(...args) as any) ?? null; },
        all: async () => { if (fail) throw new Error('D1 down'); return { results: db.prepare(sql).all(...args) as any[] }; },
        run: async () => { if (fail) throw new Error('D1 down'); return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
    });
    return {
        prepare: (sql) => stmt(sql),
        batch: (stmts) => (lock = lock.catch(() => {}).then(async () => {
            db.exec('BEGIN');
            try { for (const s of stmts) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
        })),
    };
}

let db: DatabaseSync;
beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
});
const all = (sql: string) => db.prepare(sql).all() as any[];
const realFetch = global.fetch;
afterAll(() => { global.fetch = realFetch; });

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const TG_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36 Telegram-Android/11.5.3';
const req = (ua: string | null, ip = '203.0.113.7', extra: Record<string, string> = {}) => {
    const h: Record<string, string> = { 'CF-Connecting-IP': ip, ...extra };
    if (ua !== null) h['User-Agent'] = ua;
    return new Request('https://twinseal.app/', { headers: h });
};
// 11 Dec 2026, 15:30 UTC = 23:30 Singapore; 16:30 UTC = 00:30 on 12 Dec in Singapore.
const T = Date.parse('2026-12-11T15:30:00Z');

describe('website visit counter (site/_worker.js)', () => {
    it('counts a view and a visitor; the same person twice is one visitor; another person is another', async () => {
        const { __t } = loadWorker();
        const env = { VISITS: d1(db) };
        expect(await __t.countVisit(req(PHONE), env, T)).toBe('visitor');
        expect(await __t.countVisit(req(PHONE), env, T)).toBe('visitor');
        expect(await __t.countVisit(req(PHONE, '198.51.100.4'), env, T)).toBe('visitor');
        expect(await __t.countVisit(req(TG_ANDROID, '198.51.100.9'), env, T)).toBe('visitor'); // Telegram's in-app browser is a person
        expect(all('SELECT day, views, bots, visitors FROM visit_days')).toEqual([{ day: '2026-12-11', views: 4, bots: 0, visitors: null }]);
        expect(all('SELECT COUNT(*) AS c FROM visit_seen')[0].c).toBe(3);
    });

    it('uses Singapore days', async () => {
        const { __t } = loadWorker();
        expect(__t.sgDay(T)).toBe('2026-12-11');
        expect(__t.sgDay(Date.parse('2026-12-11T16:30:00Z'))).toBe('2026-12-12');
        expect(sgDay(Date.parse('2026-12-11T16:30:00Z') / 1000)).toBe('2026-12-12');
    });

    it('never stores the IP address or the browser name, only a short one-day code', async () => {
        const { __t } = loadWorker();
        await __t.countVisit(req(PHONE, '203.0.113.77'), { VISITS: d1(db) }, T);
        const dump = JSON.stringify([all('SELECT * FROM visit_days'), all('SELECT * FROM visit_seen'), all('SELECT * FROM visit_salt')]);
        expect(dump).not.toContain('203.0.113');
        expect(dump).not.toContain('iPhone');
        expect(all('SELECT h FROM visit_seen')[0].h).toMatch(/^[0-9a-f]{32}$/);
    });

    it('counts bots and link previews apart, and skips prefetches', async () => {
        const { __t } = loadWorker();
        const env = { VISITS: d1(db) };
        for (const ua of ['TelegramBot (like TwitterBot)', 'Twitterbot/1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)', 'curl/8.5.0', 'WhatsApp/2.24.1', 'Mozilla/5.0 HeadlessChrome/131', '', null]) {
            expect(await __t.countVisit(req(ua), env, T)).toBe('bot');
        }
        expect(await __t.countVisit(req(PHONE, '1.2.3.4', { 'Sec-Purpose': 'prefetch' }), env, T)).toBe('prefetch');
        expect(all('SELECT views, bots FROM visit_days')).toEqual([{ views: 0, bots: 8 }]);
        expect(all('SELECT COUNT(*) AS c FROM visit_seen')[0].c).toBe(0);
    });

    it('stops counting visitors after SEEN_CAP views and stops writing after HARD_CAP, so the free plan is safe', async () => {
        const { __t } = loadWorker();
        const env = { VISITS: d1(db) };
        db.prepare('INSERT INTO visit_days (day, views, bots) VALUES (?, ?, 0)').run('2026-12-11', __t.SEEN_CAP);
        expect(await __t.countVisit(req(PHONE), env, T)).toBe('view');
        expect(all('SELECT COUNT(*) AS c FROM visit_seen')[0].c).toBe(0);
        db.prepare('UPDATE visit_days SET views = ?').run(__t.HARD_CAP - 1);
        expect(await __t.countVisit(req(PHONE), env, T)).toBe('view');      // this view reaches the cap
        const before = all('SELECT views FROM visit_days')[0].views;
        expect(await __t.countVisit(req(PHONE), env, T)).toBe('capped');
        expect(all('SELECT views FROM visit_days')[0].views).toBe(before);
        // a fresh copy of the worker (its own empty memory) writes nothing either
        expect(await loadWorker().__t.countVisit(req(PHONE), env, T)).toBe('capped');
        expect(all('SELECT views FROM visit_days')[0].views).toBe(before);
    });

    it('does nothing without the binding or when the database fails, and the page is still exactly the same', async () => {
        const w = loadWorker();
        expect(await w.__t.countVisit(req(PHONE), {}, T)).toBe('off');
        expect(await w.__t.countVisit(req(PHONE), { VISITS: d1(db, true) }, T)).toBe('error');
        (global as any).fetch = async () => new Response('{}', { status: 503 }); // chat server down: no trade counter
        const jobs: Promise<unknown>[] = [];
        for (const VISITS of [undefined, d1(db, true), d1(db)]) {
            const env = { VISITS, ASSETS: { fetch: async () => new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }) } };
            const res: Response = await w.fetch(req(PHONE), env, { waitUntil: (p: Promise<unknown>) => jobs.push(p) });
            const text = await res.text();
            expect(text).toBe(html);
            expect(text.match(/<script/gi)).toBeNull();
            expect(res.headers.get('Set-Cookie')).toBeNull();
        }
        expect(await Promise.all(jobs)).toEqual(['off', 'error', 'visitor']); // counted after the page was sent
    });

    it('counts only home-page GETs', async () => {
        const w = loadWorker();
        let n = 0;
        const env = {
            VISITS: d1(db),
            ASSETS: { fetch: async (r: Request) => new Response(new URL(r.url).pathname === '/' ? html : 'body{}', { headers: { 'Content-Type': new URL(r.url).pathname === '/' ? 'text/html' : 'text/css' } }) },
        };
        (global as any).fetch = async () => new Response('{}', { status: 503 });
        const ctx = { waitUntil: () => { n++; } };
        await w.fetch(new Request('https://twinseal.app/style.css', { headers: { 'User-Agent': PHONE } }), env, ctx);
        await w.fetch(new Request('https://twinseal.app/', { method: 'HEAD', headers: { 'User-Agent': PHONE } }), env, ctx);
        expect(n).toBe(0);
    });
});

// ---------- chat server: daily sum-up, owner's line, /visits ----------
const BOT = '123456:FAKE-BOT-TOKEN-FOR-TESTS';
const OWNER = 777001;
const tgCalls: { method: string; body: any }[] = [];
let tgStatus = 200;
const server = createServer(() => ({} as any), {
    fetch: async (url, init) => {
        const method = url.split('/').pop()!;
        tgCalls.push({ method, body: JSON.parse(String(init.body)) });
        return new Response(JSON.stringify({ ok: tgStatus === 200, result: true }), { status: tgStatus });
    },
});
const envFor = (reportsTo?: string): Env => ({
    DB: d1(db), BOT_TOKEN: BOT, MSG_KEY: Buffer.alloc(32, 7).toString('base64'), TON_NETWORK: 'mainnet',
    FRONTEND_DOMAIN: 'twinseal.pages.dev', FRONTEND_ORIGINS: 'https://twinseal.pages.dev', BOT_USERNAME: 'TwinsealBot',
    ...(reportsTo !== undefined ? { REPORTS_TO: reportsTo } : {}),
} as Env);
beforeEach(() => { tgCalls.length = 0; tgStatus = 200; });

async function seed() {
    const { __t } = loadWorker();
    const env = { VISITS: d1(db) };
    const day1 = Date.parse('2026-12-10T03:00:00Z');
    for (const ip of ['10.0.0.1', '10.0.0.1', '10.0.0.2']) await __t.countVisit(req(PHONE, ip), env, day1);
    await __t.countVisit(req('Twitterbot/1.0'), env, day1);
    for (const ip of ['10.0.0.1', '10.0.0.3']) await __t.countVisit(req(PHONE, ip), env, T); // 11 Dec
}
const S = (iso: string) => Date.parse(iso) / 1000;

describe('chat server: daily sum-up and the owner\'s line', () => {
    it('sums up finished days, then deletes the codes and salts; today is left alone', async () => {
        await seed();
        expect(await visitsRollup(d1(db), S('2026-12-11T05:00:00Z'))).toBe(1);
        expect(all('SELECT day, views, bots, visitors FROM visit_days ORDER BY day')).toEqual([
            { day: '2026-12-10', views: 3, bots: 1, visitors: 2 },
            { day: '2026-12-11', views: 2, bots: 0, visitors: null },
        ]);
        expect(all('SELECT DISTINCT day FROM visit_seen')).toEqual([{ day: '2026-12-11' }]);
        expect(all('SELECT day FROM visit_salt')).toEqual([{ day: '2026-12-11' }]);
    });

    it('drops the website\'s old daily /check fair-use counters, keeps today\'s and everything else (security review 13 Dec 2026)', async () => {
        for (const [k, v] of [['lookups:2026-12-09', '7'], ['lookups:2026-12-10', '9'], ['lookups:2026-12-11', '2'], ['lookups:minute', '202612110500|3'], ['checks:2026-12-10', '4'], ['checks:total', '4']]) {
            db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(k, v);
        }
        await visitsRollup(d1(db), S('2026-12-11T05:00:00Z'));
        expect(all("SELECT key FROM meta WHERE key LIKE 'lookups:%' OR key LIKE 'checks:%' ORDER BY key").map((r) => r.key))
            .toEqual(['checks:2026-12-10', 'checks:total', 'lookups:2026-12-11', 'lookups:minute']);
    });

    it('writes a plain line about yesterday, with no IPs', async () => {
        await seed();
        const t = S('2026-12-12T03:17:00Z');
        await visitsRollup(d1(db), t);
        const text = (await visitsReport(d1(db), t))!;
        expect(text).toContain('Fri 11 Dec (Singapore time): 2 page views by about 2 people.');
        expect(text).toContain('Last 7 days: 5 views, about 4 daily visitors added up.');
        expect(text).toContain('Since Thu 10 Dec: 5 views.');
        expect(text).not.toMatch(/10\.0\.0|iPhone/);
        expect(await visitsReport(d1(db), S('2026-12-10T05:00:00Z'))).toBeNull(); // nothing finished yet
        expect(text).toContain('.ton checks (/check) Fri 11 Dec: 0. All time: 0.');
        db.exec("INSERT INTO meta (key, value) VALUES ('checks:2026-12-11', '7'), ('checks:2026-12-12', '2'), ('checks:total', '9')");
        expect((await visitsReport(d1(db), t))!).toContain('.ton checks (/check) Fri 11 Dec: 7. All time: 9.');
        expect(await visitsNow(d1(db), t)).toContain('.ton checks (/check) today so far: 2. All time: 9.');
    });

    it('sends the daily line only to REPORTS_TO, once per day, and tries again if Telegram failed', async () => {
        await seed();
        const jobs: Promise<unknown>[] = [];
        const run = async (env: Env) => { jobs.length = 0; await server.scheduled({ cron: '17 3 * * *' }, env, { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs); };
        await run(envFor());                                  // no owner set: nothing sent, still summed up
        expect(tgCalls).toHaveLength(0);
        const say = async (chatId: number, text: string) => { tgCalls.push({ method: 'sendMessage', body: { chat_id: chatId, text } }); return tgStatus === 200; };
        const t = S('2026-12-12T03:17:00Z');
        tgStatus = 500;
        expect(await visitsDaily(d1(db), t, OWNER, say)).toBe(false);
        tgStatus = 200;
        expect(await visitsDaily(d1(db), t, OWNER, say)).toBe(true);
        expect(await visitsDaily(d1(db), t, OWNER, say)).toBe(false); // already sent today
        expect(tgCalls.filter((c) => c.body.chat_id !== OWNER)).toHaveLength(0);
        expect(ownerId(' 777001 ')).toBe(OWNER);
        for (const bad of ['', 'abc', '-5', '0', '1e9', undefined]) expect(ownerId(bad)).toBeNull();
    });

    it('/visits answers numbers to the owner only', async () => {
        await seed();
        const secret = await webhookSecret(BOT);
        const send = async (env: Env, from: number) => {
            tgCalls.length = 0;
            const res = await server.fetch(new Request('https://chat.example/tg/webhook', {
                method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': secret },
                body: JSON.stringify({ message: { chat: { id: from, type: 'private' }, from: { id: from }, text: '/visits' } }),
            }), env);
            expect(res.status).toBe(200);
            return tgCalls.find((c) => c.method === 'sendMessage')!.body;
        };
        const mine = await send(envFor(String(OWNER)), OWNER);
        expect(mine.chat_id).toBe(OWNER);
        expect(mine.text).toMatch(/Website visits today so far/);
        const stranger = await send(envFor(String(OWNER)), 555);
        expect(stranger.text).toBe('This command is only for the Twinseal team.');
        expect(stranger.text).not.toMatch(/\d+ page view/);
        const unset = await send(envFor(), 555);
        expect(unset.text).toContain('save 555 (your Telegram user ID) as the secret REPORTS_TO');
        expect(unset.text).not.toMatch(/page view/);
        expect(await visitsNow(d1(new DatabaseSync(':memory:')), 0).catch(() => 'failed')).toBe('failed'); // the server answers 200 anyway (tested above)
    });
});

// Owner setting 3 (16 Dec 2026): the website gets its own database, so /check floods can't use up the chat's.
describe('website database moved apart from the chat database', () => {
    const siteDb = () => { const s = new DatabaseSync(':memory:'); s.exec(readFileSync(__dirname + '/../chat-server/site-schema.sql', 'utf8')); return s; };
    const rowsOf = (d: DatabaseSync, sql: string) => d.prepare(sql).all().map((r) => ({ ...r }));

    it('site-schema.sql has exactly the tables the website writes, and the same columns as schema.sql', () => {
        const s = siteDb();
        const names = rowsOf(s, "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r: any) => r.name);
        expect(names).toEqual(['meta', 'visit_days', 'visit_salt', 'visit_seen']);
        for (const t of names) expect(rowsOf(s, `PRAGMA table_info(${t})`)).toEqual(rowsOf(db, `PRAGMA table_info(${t})`));
        for (const t of names) expect(src).toContain(t === 'meta' ? 'INTO meta' : t); // the website really uses them
    });

    it('does nothing until the website writes to its own database, so the public /check total never drops', async () => {
        await seed();
        db.exec("INSERT INTO meta (key, value) VALUES ('checks:total', '120'), ('checks:2026-12-10', '7')");
        const site = siteDb();
        expect(await visitsMove(d1(db), d1(site), S('2026-12-11T05:00:00Z'))).toBe(0);
        expect(rowsOf(site, 'SELECT * FROM visit_days')).toEqual([]);
        expect(all("SELECT value FROM meta WHERE key = 'checks:total'")).toEqual([{ value: '120' }]);
        expect(await visitsMove(d1(db), undefined, S('2026-12-11T05:00:00Z'))).toBe(0);  // no SITE_DB: nothing
    });

    it('once switched, moves finished days and the /check counts over, adding them up, and leaves today alone', async () => {
        await seed();
        db.exec("INSERT INTO meta (key, value) VALUES ('checks:total', '120'), ('checks:2026-12-10', '7'), ('checks:2026-12-11', '3'), ('visits_sent', '2026-12-09')");
        const site = siteDb();
        const { __t } = loadWorker();
        await __t.countVisit(req(PHONE, '10.9.9.9'), { VISITS: d1(site) }, T);   // the website now counts into its own database (11 Dec)
        site.exec("INSERT INTO meta (key, value) VALUES ('checks:total', '2'), ('checks:2026-12-11', '2')");
        site.exec("INSERT INTO visit_days (day, views, bots, visitors) VALUES ('2026-12-10', 1, 0, 1)");
        const t = S('2026-12-11T05:00:00Z');
        expect(await visitsMove(d1(db), d1(site), t)).toBe(3);   // 10 Dec + checks:2026-12-10 + checks:total
        expect(rowsOf(site, 'SELECT day, views, bots, visitors FROM visit_days ORDER BY day')).toEqual([
            { day: '2026-12-10', views: 4, bots: 1, visitors: 3 },
            { day: '2026-12-11', views: 1, bots: 0, visitors: null },
        ]);
        expect(rowsOf(site, "SELECT key, value FROM meta ORDER BY key")).toEqual([
            { key: 'checks:2026-12-10', value: '7' }, { key: 'checks:2026-12-11', value: '2' }, { key: 'checks:total', value: '122' },
        ]);
        // the chat database keeps only today's rows (moved tomorrow) and its own keys
        expect(all('SELECT day FROM visit_days')).toEqual([{ day: '2026-12-11' }]);
        expect(all("SELECT key FROM meta WHERE key LIKE 'checks:%' OR key = 'visits_sent' ORDER BY key")).toEqual([{ key: 'checks:2026-12-11' }, { key: 'visits_sent' }]);
        expect(await visitsMove(d1(db), d1(site), t)).toBe(0);   // running again counts nothing twice
        expect(rowsOf(site, "SELECT value FROM meta WHERE key = 'checks:total'")).toEqual([{ value: '122' }]);
        // next day: the rest arrives
        __t.countVisit(req(PHONE, '10.9.9.9'), { VISITS: d1(site) }, Date.parse('2026-12-12T03:00:00Z'));
        await new Promise((r) => setTimeout(r, 0));
        expect(await visitsMove(d1(db), d1(site), S('2026-12-12T05:00:00Z'))).toBe(2);
        expect(rowsOf(site, "SELECT views FROM visit_days WHERE day = '2026-12-11'")).toEqual([{ views: 3 }]);
        expect(rowsOf(site, "SELECT value FROM meta WHERE key = 'checks:2026-12-11'")).toEqual([{ value: '5' }]);
    });

    it('the chat server reads the owner\'s numbers from SITE_DB when it is bound', () => {
        const s = readFileSync(__dirname + '/../chat-server/src/server.ts', 'utf8');
        expect(s).toContain('visitsNow(env.SITE_DB ?? env.DB, now())');
        expect(s).toContain('visitsMove(env.DB, env.SITE_DB, now()).then(() => visitsDaily(env.SITE_DB ?? env.DB,');
        expect(readFileSync(__dirname + '/../chat-server/scripts/deploy.mjs', 'utf8')).toContain("'--file=site-schema.sql'");
    });
});
