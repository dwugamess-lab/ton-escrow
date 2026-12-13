// New-listing alerts (item 39): only genuine, active, allowed listings reach a message; filters and
// timing; no message when nothing is new; Stop alerts; the webhook secret; the bot must be allowed to
// message the person; and one run stays inside the free plan's outside-request limit.
// Fake keys, fake Telegram, a real SQLite database in memory.
import { readFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Address, toNano, contractAddress } from '@ton/core';
import { createServer, cleanup, webhookSecret, ALERTS_CRON, Env, D1, D1Stmt } from '../chat-server/src/server';
import { ChainReads, NftInfo, SALE_CODE_HASH } from '../chat-server/src/chain';
import {
    Deploy, ListingReads, checkListing, parseChoice, telemintLabel, digestText, KIND, TG_USERNAMES as S_USERNAMES, TG_NUMBERS as S_NUMBERS, STOP_DATA, RUN_BUDGET,
} from '../chat-server/src/listings';
import { telemintLabel as appLabel, TG_USERNAMES, TG_NUMBERS } from '../app/src/telegramItems';
import { TON_DNS } from '../app/src/tonDomains';
import { Sale, SaleState } from '../build/Marketplace/Marketplace_Sale';
import { Offer, OfferState } from '../build/Marketplace/Marketplace_Offer';
import { Deal, DealState } from '../build/Marketplace/Marketplace_Deal';
import { recapText, RECAP_STOP, offerCodeHash } from '../chat-server/src/sales';
import { parseTestWallets, testWalletsKey } from '../chat-server/src/stats';
import { cleanMaxPrice, itemFromStart } from '../app/src/chatCore';

function d1(db: DatabaseSync): D1 {
    const stmt = (sql: string, args: any[] = []): D1Stmt => ({
        bind: (...a: unknown[]) => stmt(sql, a as any[]),
        first: async () => (db.prepare(sql).get(...args) as any) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) as any[] }),
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    return {
        prepare: (sql) => stmt(sql),
        batch: async (stmts) => {
            db.exec('BEGIN');
            try { for (const s of stmts) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
        },
    };
}

const BOT = '123456:FAKE-BOT-TOKEN-FOR-TESTS';
const ORIGIN = 'https://twinseal.pages.dev';
const addr = (b: string) => Address.parseRaw('0:' + b.repeat(32));
const REGISTRY = addr('11');
const OTHER_REGISTRY = addr('12');
const USERNAMES = Address.parse(TG_USERNAMES);
const NUMBERS = Address.parse(TG_NUMBERS);
const GIFTS = addr('24');
const NOT_ALLOWED = addr('25');
const SELLER = addr('33');

function initData(userId: number, authDate = Math.floor(Date.now() / 1000)): string {
    const fields: Record<string, string> = { auth_date: String(authDate), query_id: 'q' + userId, user: JSON.stringify({ id: userId, first_name: 'U' + userId }) };
    const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(BOT).digest();
    const hash = createHmac('sha256', secret).update(check).digest('hex');
    return new URLSearchParams({ ...fields, hash }).toString();
}

// ---------- fake blockchain ----------
const nfts = new Map<string, NftInfo>();
const confirmed = new Set<string>();
const sales = new Map<string, SaleState>();
const names = new Map<string, string>();
const domainNames = new Map<string, string>();
const offers = new Map<string, OfferState>();
const deals = new Map<string, DealState>();
let history: Deploy[] = []; // older registry transactions, for the sales recap's look back
let deploys: Deploy[] = [];
let lt = 1000n;
const reads: string[] = [];
const fakeReads: ChainReads & ListingReads = {
    nftData: async (a) => { reads.push('nft'); return nfts.get(a.toRawString()) ?? null; },
    nftAddressByIndex: async (c, i) => {
        reads.push('index');
        for (const [raw, info] of nfts) if (info.collection?.equals(c) && info.index === i && confirmed.has(raw)) return Address.parseRaw(raw);
        return null;
    },
    codeHash: async () => { reads.push('code'); return null; },
    saleState: async (a) => { reads.push('sale'); return sales.get(a.toRawString()) ?? null; },
    dealState: async (a) => { reads.push('deal'); return deals.get(a.toRawString()) ?? null; },
    offerState: async (a) => { reads.push('offer'); return offers.get(a.toRawString()) ?? null; },
    registryPage: async (_r, before) => {
        reads.push('page');
        const older = [...history, ...deploys].filter((x) => !before || BigInt(x.lt) < BigInt(before.lt)).sort((a, b) => Number(BigInt(b.lt) - BigInt(a.lt))).slice(0, 50);
        const last = older[older.length - 1];
        return { deploys: older, last: last ? { lt: last.lt, hash: last.hash! } : null, count: older.length };
    },
    publicKey: async () => { reads.push('key'); return null; },
    registryDeploys: async () => { reads.push('registry'); return deploys.slice(-50).reverse(); },
    tokenName: async (a) => { reads.push('name'); return names.get(a.toRawString()) ?? null; },
    domainName: async (a) => { reads.push('domain'); return domainNames.get(a.toRawString()) ?? null; },
};

let nextIndex = 1n;
/** A listing deployed by the registry, as genuine as the real thing unless told otherwise. */
async function newListing(opts: {
    collection?: Address; price?: string; token?: string; active?: boolean; closed?: boolean; registry?: Address;
    confirm?: boolean; itemElsewhere?: boolean; fakeAddress?: boolean; seenAt?: number; domain?: string;
} = {}) {
    const index = nextIndex++;
    const nft = addr((Number(index) + 0x40).toString(16).padStart(2, '0'));
    const collection = opts.collection ?? USERNAMES;
    const registry = opts.registry ?? REGISTRY;
    const cfg = {
        $$type: 'SaleConfig' as const, seller: SELLER, nft, collection, price: toNano(opts.price ?? '10'),
        feeBps: 0n, royaltyBps: 0n, royaltyAddr: SELLER, feeWallet: SELLER, maxPrice: toNano('500'),
    };
    const init = await Sale.init(registry, index, cfg);
    const real = contractAddress(0, init);
    // A copy: our code with hand-made data, sitting at another address than the registry would derive.
    const sale = opts.fakeAddress ? addr('99') : real;
    const active = opts.active ?? true;
    sales.set(sale.toRawString(), { $$type: 'SaleState', registry, id: index, cfg, deployed: true, active, closed: opts.closed ?? false, nftTo: null, price: cfg.price });
    nfts.set(nft.toRawString(), { index, collection, owner: active && !opts.itemElsewhere ? sale : SELLER });
    if (opts.confirm ?? true) confirmed.add(nft.toRawString());
    if (opts.token) names.set(nft.toRawString(), opts.token);
    if (opts.domain) domainNames.set(nft.toRawString(), opts.domain);
    lt += 10n;
    deploys.push({ lt: lt.toString(), hash: 'h' + lt, now: opts.seenAt ?? Math.floor(Date.now() / 1000), address: real, codeHash: SALE_CODE_HASH, init });
    return { sale, nft, real };
}
function activate(sale: Address) {
    const st = sales.get(sale.toRawString())!;
    st.active = true;
    nfts.get(st.cfg.nft.toRawString())!.owner = sale;
}

// ---------- fake Telegram ----------
let tgStatus: (method: string, body: any) => number = () => 200;
const tgCalls: { method: string; body: any }[] = [];
let outside = 0;
const server = createServer((_env, hooks) => {
    // count every read the server really makes (the server's wrapper also counts them against its budget)
    const wrapped: any = {};
    for (const [k, f] of Object.entries(fakeReads)) wrapped[k] = (...a: any[]) => { outside++; return (f as any)(...a); };
    void hooks;
    return wrapped;
}, {
    fetch: async (url, init) => {
        outside++;
        const method = url.split('/').pop()!;
        const body = JSON.parse(String(init.body));
        tgCalls.push({ method, body });
        const status = tgStatus(method, body);
        const result = method === 'getWebhookInfo' ? { url: '' } : true;
        return new Response(JSON.stringify(status === 200 ? { ok: true, result } : { ok: false, error_code: status }), { status });
    },
});

let db: DatabaseSync;
let env: Env;
beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
    env = {
        DB: d1(db), BOT_TOKEN: BOT, MSG_KEY: Buffer.alloc(32, 7).toString('base64'), TON_NETWORK: 'mainnet',
        FRONTEND_DOMAIN: 'twinseal.pages.dev', FRONTEND_ORIGINS: ORIGIN, REGISTRY: REGISTRY.toString(),
        COLLECTIONS: [USERNAMES, NUMBERS, GIFTS].map((a) => a.toString()).join(','), BOT_USERNAME: 'TwinsealBot',
        PUBLIC_URL: 'https://chat.example',
    };
    deploys = [];
    history = [];
    tgCalls.length = 0;
    reads.length = 0;
    tgStatus = () => 200;
});

async function call(user: number | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers };
    if (user !== null) h['X-Init-Data'] = initData(user);
    const res = await server.fetch(new Request('https://chat.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: res.status, data: (await res.json().catch(() => null)) as any };
}
const on = (user: number, extra: Record<string, unknown> = {}) =>
    call(user, 'POST', '/api/listing-alerts', { on: true, every: 4, kinds: ['username', 'number', 'gift'], maxPrice: null, ...extra });
const H = 3600;
const sendsTo = (user: number) => tgCalls.filter((c) => c.method === 'sendMessage' && c.body.chat_id === user);
async function tgUpdate(update: unknown, secret?: string) {
    const s = secret ?? await webhookSecret(BOT);
    const res = await server.fetch(new Request('https://chat.example/tg/webhook', {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': s }, body: JSON.stringify(update),
    }), env);
    return res.status;
}

describe('listing alerts: names and choices', () => {
    it('labels items exactly like the app, and uses the same Telegram collections', () => {
        for (const t of ['durov', '88801234567', 'plushpepe-1081', 'Bad Name!', '', 'a-b-c', 'x'.repeat(70)]) expect(telemintLabel(t)).toBe(appLabel(t));
        expect(S_USERNAMES).toBe(TG_USERNAMES);
        expect(S_NUMBERS).toBe(TG_NUMBERS);
    });

    it('accepts only the offered choices', () => {
        expect(parseChoice({ every: 4, kinds: ['gift'], maxPrice: '12.5' })).toEqual({ every: 4, kinds: KIND.gift, maxPrice: toNano('12.5') });
        expect(parseChoice({ every: 24, kinds: ['username', 'number'], maxPrice: null })).toEqual({ every: 24, kinds: 3, maxPrice: null });
        expect(parseChoice({ every: 8, kinds: ['username', 'number', 'gift', 'domain'], maxPrice: null })).toEqual({ every: 8, kinds: 15, maxPrice: null });
        for (const bad of [
            { every: 5, kinds: ['gift'] }, { every: '4', kinds: ['gift'] }, { every: 4, kinds: [] }, { every: 4, kinds: ['art'] },
            { every: 4, kinds: 'gift' }, { every: 4, kinds: ['gift'], maxPrice: '-1' }, { every: 4, kinds: ['gift'], maxPrice: '0' },
            { every: 4, kinds: ['gift'], maxPrice: 5 }, { every: 4, kinds: ['gift'], maxPrice: '1e9' }, { every: 4, kinds: ['gift'], maxPrice: '200000' }, { every: 4, kinds: ['toString'] }, { every: 4, kinds: ['__proto__'] },
        ]) expect(typeof parseChoice(bad)).toBe('string');
    });

    it('writes a plain summary with a line limit', () => {
        const items = Array.from({ length: 11 }, (_, i) => ({ address: addr('11').toRawString(), label: `@name${i}`, kind: KIND.username, price: Number(toNano('2.5')) }));
        const t = digestText(items, 14, 24);
        expect(t).toMatch(/^14 new items on Twinseal/);
        expect(t).toContain('• @name0: 2.5 GRAM');
        expect(t).toContain('…and 4 more');
        expect(t).toContain('once a day');
        expect(t).not.toMatch(/TON\b/);
    });
});

describe('listing alerts: which listings count', () => {
    const allowed = [USERNAMES, NUMBERS, GIFTS];
    it('accepts a genuine, active listing of an allowed, confirmed item, with its on-chain name', async () => {
        const { sale } = await newListing({ token: 'durov', price: '25' });
        expect(await checkListing(fakeReads, sale, REGISTRY, allowed)).toMatchObject({ ok: true, kind: KIND.username, label: '@durov', price: toNano('25') });
        const g = await newListing({ collection: GIFTS, token: 'plushpepe-1081' });
        expect(await checkListing(fakeReads, g.sale, REGISTRY, allowed)).toMatchObject({ ok: true, kind: KIND.gift, label: 'Plushpepe #1081' });
    });

    it('names a .ton domain from its own on-chain name (item 48), never from a Telegram name', async () => {
        const dns = Address.parse(TON_DNS);
        const d = await newListing({ collection: dns, domain: 'alexbecker', token: 'durov' });
        expect(await checkListing(fakeReads, d.sale, REGISTRY, [...allowed, dns])).toMatchObject({ ok: true, kind: KIND.domain, label: 'alexbecker.ton' });
        const odd = await newListing({ collection: dns, domain: 'Bad Name!' });
        expect(await checkListing(fakeReads, odd.sale, REGISTRY, [...allowed, dns])).toMatchObject({ ok: true, kind: KIND.domain, label: null });
        // Not allowed unless the server's COLLECTIONS lists it.
        const off = await newListing({ collection: dns, domain: 'alexbecker' });
        expect(await checkListing(fakeReads, off.sale, REGISTRY, allowed)).toEqual({ ok: false, wait: false });
    });

    it('refuses copies, closed listings, other registries, other collections and unconfirmed items', async () => {
        const cases = [
            await newListing({ fakeAddress: true }),
            await newListing({ closed: true }),
            await newListing({ registry: OTHER_REGISTRY }),
            await newListing({ collection: NOT_ALLOWED }),
            await newListing({ confirm: false }),
            await newListing({ itemElsewhere: true }),
        ];
        for (const c of cases) expect(await checkListing(fakeReads, c.sale, REGISTRY, allowed)).toEqual({ ok: false, wait: false });
    });

    it('waits while the item has not arrived yet', async () => {
        const { sale } = await newListing({ active: false });
        expect(await checkListing(fakeReads, sale, REGISTRY, allowed)).toEqual({ ok: false, wait: true });
    });
});

describe('listing alerts: turning on and off', () => {
    it('is off by default and sends a confirmation when turned on', async () => {
        expect((await call(501, 'GET', '/api/listing-alerts')).data).toMatchObject({ on: false, every: 24, available: true });
        const r = await on(501, { every: 8, kinds: ['gift'], maxPrice: '50' });
        expect(r.status).toBe(200);
        expect(r.data).toMatchObject({ on: true, every: 8, kinds: ['gift'], maxPrice: '50' });
        expect(sendsTo(501)).toHaveLength(1);
        expect(sendsTo(501)[0].body.text).toContain('gifts, up to 50 GRAM, every 8 hours');
        expect(JSON.stringify(sendsTo(501)[0].body.reply_markup)).toContain(STOP_DATA);
        expect((await call(501, 'POST', '/api/listing-alerts', { on: false })).data.on).toBe(false);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts').get()).toEqual({ n: 0 });
    });

    it('saves nothing when the bot may not message the person', async () => {
        tgStatus = () => 403;
        const r = await on(502);
        expect(r.status).toBe(409);
        expect(r.data.error).toMatch(/press Start/);
        tgStatus = () => 500;
        expect((await on(502)).status).toBe(503);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts').get()).toEqual({ n: 0 });
    });

    it('needs a real Telegram login, refuses bad choices and limits changes', async () => {
        expect((await call(null, 'POST', '/api/listing-alerts', { on: true, every: 4, kinds: ['gift'] })).status).toBe(401);
        expect((await on(503, { every: 3 })).status).toBe(400);
        expect((await on(503)).status).toBe(200);
        let last = 200;
        for (let i = 0; i < 25 && last === 200; i++) last = (await on(503, { every: i % 2 ? 8 : 12 })).status;
        expect(last).toBe(429);
        expect(sendsTo(503)).toHaveLength(1); // changes never message again
    });

    it('refuses to turn on while alerts or chat are switched off', async () => {
        env.ALERTS = '0';
        expect((await on(504)).status).toBe(503);
        env.ALERTS = '1'; env.CHAT_PAUSED = '1';
        expect((await on(504)).status).toBe(503);
        expect(tgCalls).toHaveLength(0);
    });
});

describe('listing alerts: the summaries', () => {
    it('sends new listings that match, and nothing when nothing is new', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await on(601, { every: 4 });
        await on(602, { every: 4, kinds: ['gift'] });
        await on(603, { every: 4, maxPrice: '5' });
        tgCalls.length = 0;
        await server.alertsRun(env, t0 + 60); // first run: only notes where to start (and sets up the webhook)
        expect(tgCalls.map((c) => c.method)).toEqual(['getWebhookInfo', 'setWebhook']);
        expect(tgCalls[1].body).toMatchObject({ url: 'https://chat.example/tg/webhook', secret_token: await webhookSecret(BOT) });
        tgCalls.length = 0;

        const a = await newListing({ token: 'coolname', price: '20' });
        await newListing({ fakeAddress: true, token: 'fake' });
        await newListing({ collection: NOT_ALLOWED, token: 'notallowed' });
        const late = await newListing({ active: false, token: 'later', price: '3' });
        await server.alertsRun(env, t0 + 2 * H); // notes and checks them; nobody is due yet
        expect(tgCalls).toHaveLength(0);
        activate(late.sale);
        await server.alertsRun(env, t0 + 3 * H); // the late one is checked again 15 minutes later
        await server.alertsRun(env, t0 + 4 * H + 60); // everyone due
        const m1 = sendsTo(601);
        expect(m1).toHaveLength(1);
        expect(m1[0].body.text).toMatch(/^2 new items/);
        expect(m1[0].body.text).toContain('@coolname: 20 GRAM');
        expect(m1[0].body.text).toContain('@later: 3 GRAM');
        expect(m1[0].body.text).not.toMatch(/fake|notallowed/);
        const buttons = JSON.stringify(m1[0].body.reply_markup);
        expect(buttons).toContain(`startapp=item_${a.sale.toString({ urlSafe: true, bounceable: true })}`);
        expect(buttons).toContain(STOP_DATA);
        expect(sendsTo(602)).toHaveLength(0); // gifts only: nothing new, no message
        expect(sendsTo(603)).toHaveLength(1); // up to 5 GRAM: only the 3 GRAM one
        expect(sendsTo(603)[0].body.text).toMatch(/^1 new item on Twinseal/);
        expect(sendsTo(603)[0].body.text).not.toContain('coolname');

        tgCalls.length = 0;
        await server.alertsRun(env, t0 + 9 * H); // nothing new since
        expect(tgCalls).toHaveLength(0);
        await newListing({ collection: GIFTS, token: 'swisswatch-25486', price: '80' });
        await server.alertsRun(env, t0 + 9 * H + 900);
        await server.alertsRun(env, t0 + 13 * H);
        expect(sendsTo(602)).toHaveLength(1);
        expect(sendsTo(602)[0].body.text).toContain('Swisswatch #25486: 80 GRAM');
        expect(sendsTo(601)).toHaveLength(1);
        expect(sendsTo(601)[0].body.text).not.toContain('coolname'); // only new ones
    });

    it('stops for good when the person blocked the bot', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await on(701, { every: 4 });
        await server.alertsRun(env, t0 + 60);
        await newListing({ token: 'abc' });
        tgStatus = (m, b) => (m === 'sendMessage' && b.chat_id === 701 ? 403 : 200);
        await server.alertsRun(env, t0 + 5 * H);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts').get()).toEqual({ n: 0 });
    });

    it('sends nothing while alerts are switched off, but still notes listings', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await on(702, { every: 4 });
        await server.alertsRun(env, t0 + 60);
        tgCalls.length = 0;
        await newListing({ token: 'paused' });
        env.CHAT_PAUSED = '1';
        await server.alertsRun(env, t0 + 5 * H);
        expect(tgCalls).toHaveLength(0);
        env.CHAT_PAUSED = '0';
        await server.alertsRun(env, t0 + 5 * H + 900);
        expect(sendsTo(702)[0].body.text).toContain('@paused');
    });

    it('drops a listing whose item never arrives', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await server.alertsRun(env, t0);
        await newListing({ active: false, seenAt: t0 + 10 });
        for (let i = 1; i <= 30; i++) await server.alertsRun(env, t0 + i * 900);
        expect(db.prepare('SELECT state FROM listings').all()).toEqual([{ state: 'no' }]);
    });

    it('a busy stretch (more than one page of new listings) is read in full (whole-system review, 13 Dec 2026)', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await server.alertsRun(env, t0);                  // first run: only marks where to start
        const firstIndex = nextIndex;
        for (let i = 0; i < 70; i++) await newListing({ seenAt: t0 + 10 });
        nextIndex = firstIndex;                           // item addresses have room for a limited number of indexes
        await server.alertsRun(env, t0 + 900);
        expect((db.prepare('SELECT COUNT(*) AS n FROM listings').get() as any).n).toBe(70);
        expect(reads.filter((r) => r === 'page').length).toBeGreaterThanOrEqual(1);
    });

    it('one listing row it cannot handle is dropped, and the checks after it still run (whole-system review, 13 Dec 2026)', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await server.alertsRun(env, t0);
        db.prepare("INSERT INTO listings (address, seen_at, state, checks, next_check) VALUES ('not-an-address', ?, 'wait', 0, 0)").run(t0);
        await newListing({ seenAt: t0 + 10 });
        for (let i = 1; i <= 3; i++) await server.alertsRun(env, t0 + i * 900);
        const rows = db.prepare('SELECT address, state FROM listings ORDER BY address').all() as any[];
        expect(rows.find((r) => r.address === 'not-an-address').state).toBe('no');
        expect(rows.filter((r) => r.address !== 'not-an-address').map((r) => r.state)).toEqual(['ok']);
    });

    it('stays inside the free plan: at most RUN_BUDGET outside requests in one run', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        for (let u = 0; u < 80; u++) db.prepare('INSERT INTO listing_alerts (tg_id, every_h, kinds, max_price, since, next_at, created_at) VALUES (?, 4, 7, NULL, ?, ?, ?)').run(9000 + u, t0, t0, t0);
        await server.alertsRun(env, t0);
        for (let i = 0; i < 20; i++) await newListing({ token: 'bulk' + i });
        tgCalls.length = 0;
        outside = 0;
        const r = await server.alertsRun(env, t0 + 5 * H);
        expect(RUN_BUDGET).toBeLessThanOrEqual(45);
        expect(outside).toBeLessThanOrEqual(RUN_BUDGET);
        expect(r.outside).toBe(outside);
        expect(r.sent).toBeGreaterThan(0);
        // the rest are sent in the next runs
        let total = r.sent;
        for (let i = 1; i < 10; i++) { outside = 0; total += (await server.alertsRun(env, t0 + 5 * H + i * 900)).sent; expect(outside).toBeLessThanOrEqual(RUN_BUDGET); }
        expect(total).toBe(80);
    });

    it('the clean-up forgets listings after a week', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        db.prepare("INSERT INTO listings (address, seen_at, state, checks, next_check) VALUES ('x', ?, 'ok', 0, 0)").run(t0 - 8 * 86400);
        db.prepare("INSERT INTO listings (address, seen_at, state, checks, next_check) VALUES ('y', ?, 'ok', 0, 0)").run(t0 - 86400);
        await cleanup(env, t0);
        expect(db.prepare('SELECT address FROM listings').all()).toEqual([{ address: 'y' }]);
    });

    it('runs from the 15-minute cron, and the daily cron still cleans up', async () => {
        const jobs: Promise<unknown>[] = [];
        await server.scheduled({ cron: ALERTS_CRON }, env, { waitUntil: (p) => jobs.push(p) });
        await Promise.all(jobs);
        expect(db.prepare("SELECT key FROM meta WHERE key = 'scan_lt'").get()).toBeTruthy();
        const wrangler = readFileSync(__dirname + '/../chat-server/wrangler.toml', 'utf8');
        expect(wrangler).toContain(`"${ALERTS_CRON}"`);
    });
});

describe('listing alerts: the bot webhook', () => {
    it('refuses calls without the secret', async () => {
        expect(await tgUpdate({ message: { chat: { id: 5, type: 'private' }, from: { id: 5 }, text: '/stop' } }, 'wrong')).toBe(403);
        expect(await tgUpdate({}, '')).toBe(403);
        expect(tgCalls).toHaveLength(0);
    });

    it('Stop alerts button and /stop turn alerts off for the person who tapped', async () => {
        await on(801);
        await on(802);
        tgCalls.length = 0;
        expect(await tgUpdate({ callback_query: { id: 'cb1', from: { id: 801 }, data: STOP_DATA } })).toBe(200);
        expect(tgCalls[0]).toMatchObject({ method: 'answerCallbackQuery', body: { callback_query_id: 'cb1' } });
        expect(db.prepare('SELECT tg_id FROM listing_alerts').all()).toEqual([{ tg_id: 802 }]);
        expect(await tgUpdate({ message: { chat: { id: 802, type: 'private' }, from: { id: 802 }, text: '/stop' } })).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts').get()).toEqual({ n: 0 });
        expect(sendsTo(802)[0].body.text).toMatch(/alerts and the daily sales recap are off/);
        expect(sendsTo(802)[0].body.text).toMatch(/Messages from people you chat with still arrive/);
    });

    it('stopping works even over the reply limit (whole-system review, 13 Dec 2026)', async () => {
        await on(806);
        tgCalls.length = 0;
        for (let i = 0; i < 12; i++) await tgUpdate({ message: { chat: { id: 806, type: 'private' }, from: { id: 806 }, text: '/start' } });
        expect(sendsTo(806)).toHaveLength(10);                      // limit used up
        expect(await tgUpdate({ message: { chat: { id: 806, type: 'private' }, from: { id: 806 }, text: '/stop' } })).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts WHERE tg_id = 806').get()).toEqual({ n: 0 });
        expect(sendsTo(806)).toHaveLength(10);                      // no extra reply, but stopped
        await on(806);
        expect(await tgUpdate({ callback_query: { id: 'cb9', from: { id: 806 }, data: STOP_DATA } })).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts WHERE tg_id = 806').get()).toEqual({ n: 0 });
    });

    it('answers /start with a welcome, ignores groups and other text, and limits replies', async () => {
        await tgUpdate({ message: { chat: { id: 803, type: 'private' }, from: { id: 803 }, text: '/start' } });
        expect(sendsTo(803)[0].body.text).toMatch(/^Welcome to Twinseal/);
        await tgUpdate({ message: { chat: { id: -100, type: 'group' }, from: { id: 804 }, text: '/stop' } });
        await tgUpdate({ message: { chat: { id: 804, type: 'private' }, from: { id: 804 }, text: 'hello' } });
        expect(tgCalls).toHaveLength(1);
        for (let i = 0; i < 15; i++) await tgUpdate({ message: { chat: { id: 805, type: 'private' }, from: { id: 805 }, text: '/start' } });
        expect(sendsTo(805)).toHaveLength(10);
    });

    it('does not take over a webhook the bot already sends elsewhere', async () => {
        const other = createServer(() => fakeReads, {
            fetch: async (url, init) => {
                const method = url.split('/').pop()!;
                tgCalls.push({ method, body: JSON.parse(String(init.body)) });
                return new Response(JSON.stringify({ ok: true, result: method === 'getWebhookInfo' ? { url: 'https://elsewhere.example/hook' } : true }));
            },
        });
        await other.alertsRun(env);
        expect(tgCalls.map((c) => c.method)).toEqual(['getWebhookInfo']);
    });
});

describe('listing alerts: app helpers (item 40)', () => {
    it('reads only well-formed listing links', () => {
        const a = addr('11').toString({ urlSafe: true, bounceable: true });
        expect(itemFromStart(`item_${a}`)).toBe(a);
        for (const bad of [null, undefined, '', 'item_', `deal_${a}`, `item_${a}x`, 'item_<script>', `item_${a.slice(1)}`]) expect(itemFromStart(bad as any)).toBeNull();
    });

    it('accepts the same max prices as the server', () => {
        expect(cleanMaxPrice('')).toBeNull();
        expect(cleanMaxPrice(' 50 ')).toBe('50');
        expect(cleanMaxPrice('12,5')).toBe('12.5');
        for (const bad of ['abc', '0', '-1', '1e3', '200000', '1.0000000001']) expect(cleanMaxPrice(bad)).toBe('bad');
        for (const ok of ['50', '12.5', '0.1', '100000']) expect(typeof parseChoice({ every: 4, kinds: ['gift'], maxPrice: cleanMaxPrice(ok) })).toBe('object');
    });
});

// ---------- daily sales recap (item 42) ----------
const BUYER = addr('44');
function sell(sale: Address, to: Address = BUYER) {
    const st = sales.get(sale.toRawString())!;
    st.closed = true; st.active = false; st.nftTo = to;
    nfts.get(st.cfg.nft.toRawString())!.owner = to;
}
async function newOffer(opts: { token?: string; price?: string; collection?: Address; buyer?: Address } = {}) {
    const index = nextIndex++;
    const nft = addr((Number(index) + 0x40).toString(16).padStart(2, '0'));
    const collection = opts.collection ?? USERNAMES;
    nfts.set(nft.toRawString(), { index, collection, owner: SELLER });
    confirmed.add(nft.toRawString());
    if (opts.token) names.set(nft.toRawString(), opts.token);
    const cfg = { $$type: 'OfferConfig' as const, buyer: opts.buyer ?? BUYER, nft, collection, price: toNano(opts.price ?? '7'), feeBps: 0n, royaltyBps: 0n, royaltyAddr: SELLER, feeWallet: SELLER, expiry: 0n };
    const init = await Offer.init(REGISTRY, index, cfg);
    const a = contractAddress(0, init);
    offers.set(a.toRawString(), { $$type: 'OfferState', registry: REGISTRY, id: index, cfg, deployed: true, closed: false, nftTo: null });
    lt += 10n;
    deploys.push({ lt: lt.toString(), hash: 'h' + lt, now: Math.floor(Date.now() / 1000), address: a, codeHash: await offerCodeHash(), init });
    return a;
}
async function newDeal(opts: { token?: string; price?: string } = {}) {
    const index = nextIndex++;
    const nft = addr((Number(index) + 0x40).toString(16).padStart(2, '0'));
    nfts.set(nft.toRawString(), { index, collection: USERNAMES, owner: SELLER });
    confirmed.add(nft.toRawString());
    if (opts.token) names.set(nft.toRawString(), opts.token);
    const cfg = { $$type: 'DealConfig' as const, seller: SELLER, buyer: BUYER, nft, collection: USERNAMES, price: toNano(opts.price ?? '3'), fee: 0n, royaltyBps: 0n, royaltyAddr: SELLER, feeWallet: SELLER, expiry: 0n };
    const init = await Deal.init(REGISTRY, index, cfg);
    const a = contractAddress(0, init);
    deals.set(a.toRawString(), { $$type: 'DealState', registry: REGISTRY, id: index, cfg, deployed: true, committed: false, buyerPaid: false, closed: false, nftTo: null, buyerExtra: 0n } as any);
    lt += 10n;
    const { DEAL_CODE_HASH } = await import('../chat-server/src/chain');
    deploys.push({ lt: lt.toString(), hash: 'h' + lt, now: Math.floor(Date.now() / 1000), address: a, codeHash: DEAL_CODE_HASH, init });
    return a;
}
const recapOn = (user: number) => call(user, 'POST', '/api/sales-recap', { on: true });

describe('sales recap', () => {
    it('counts bought listings, accepted offers and paid deals, and nothing else', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        expect((await recapOn(901)).data).toMatchObject({ recap: true, on: false });
        expect(sendsTo(901)[0].body.text).toMatch(/^Daily sales recap is on/);
        tgCalls.length = 0;
        await server.alertsRun(env, t0 + 60);
        const bought = await newListing({ token: 'soldname', price: '40' });
        const cancelled = await newListing({ token: 'cancelled', price: '9' });
        const fake = await newListing({ collection: NOT_ALLOWED, token: 'notallowed', price: '5' });
        const offer = await newOffer({ token: 'offered', price: '7' });
        const refundedOffer = await newOffer({ token: 'refunded' });
        const deal = await newDeal({ token: 'dealt', price: '3' });
        await server.alertsRun(env, t0 + 900); // all seen open
        sell(bought.sale);
        sell(cancelled.sale, SELLER);
        sell(fake.sale);
        const o = offers.get(offer.toRawString())!; o.closed = true; o.nftTo = BUYER;
        const r = offers.get(refundedOffer.toRawString())!; r.closed = true;
        const dl = deals.get(deal.toRawString())! as any; dl.closed = true; dl.nftTo = BUYER;
        for (let i = 2; i < 12; i++) await server.alertsRun(env, t0 + i * 3600);
        expect(db.prepare("SELECT label FROM trades WHERE state = 'sold' ORDER BY label").all()).toEqual([{ label: '@dealt' }, { label: '@offered' }, { label: '@soldname' }]);
        tgCalls.length = 0;
        await server.alertsRun(env, t0 + 25 * 3600);
        const m = sendsTo(901);
        expect(m).toHaveLength(1);
        expect(m[0].body.text).toMatch(/^3 items sold on Twinseal in the last day, 50 GRAM in total/);
        expect(m[0].body.text).toContain('@soldname: 40 GRAM');
        expect(m[0].body.text).not.toMatch(/cancelled|notallowed|refunded/);
        // never a wallet address
        for (const w of [SELLER, BUYER]) {
            expect(m[0].body.text).not.toContain(w.toString());
            expect(m[0].body.text).not.toContain(w.toRawString().slice(2, 12));
        }
        expect(JSON.stringify(m[0].body.reply_markup)).toContain(RECAP_STOP);
        tgCalls.length = 0;
        await server.alertsRun(env, t0 + 50 * 3600); // nothing sold since: no message
        expect(sendsTo(901)).toHaveLength(0);
    });

    it('does not count trades that had already closed before the server saw them open', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        // an old listing that sold long ago, and an old one still open, both from before alerts started
        const oldSold = await newListing({ token: 'oldsold' });
        const oldOpen = await newListing({ token: 'oldopen', price: '12' });
        sell(oldSold.sale);
        history = deploys; deploys = [];
        const now = await newListing({ token: 'newone' });
        void now;
        await recapOn(902);
        await server.alertsRun(env, t0); // first run: start point + look back
        await server.alertsRun(env, t0 + 900);
        expect(db.prepare('SELECT COUNT(*) AS n FROM trades').get()).toEqual({ n: 3 });
        sell(oldOpen.sale);
        for (let i = 1; i < 6; i++) await server.alertsRun(env, t0 + i * 3600);
        expect(db.prepare("SELECT label FROM trades WHERE state = 'sold'").all()).toEqual([{ label: '@oldopen' }]);
    });

    it('Stop daily recap and /stop turn it off; the message format is plain', async () => {
        await recapOn(903);
        await on(903);
        tgCalls.length = 0;
        await tgUpdate({ callback_query: { id: 'cb9', from: { id: 903 }, data: RECAP_STOP } });
        expect(db.prepare('SELECT COUNT(*) AS n FROM sales_recap').get()).toEqual({ n: 0 });
        expect(db.prepare('SELECT COUNT(*) AS n FROM listing_alerts').get()).toEqual({ n: 1 });
        await recapOn(903);
        await tgUpdate({ message: { chat: { id: 903, type: 'private' }, from: { id: 903 }, text: '/stop' } });
        expect(db.prepare('SELECT (SELECT COUNT(*) FROM sales_recap) + (SELECT COUNT(*) FROM listing_alerts) AS n').get()).toEqual({ n: 0 });
        const text = recapText([{ label: null, item_kind: KIND.gift, price: Number(toNano('1.5')) }], 1, Number(toNano('1.5')));
        expect(text).toMatch(/^1 item sold on Twinseal in the last day, 1.5 GRAM:/);
        expect(text).toContain('• A Telegram gift: 1.5 GRAM');
    });

    it('refuses the recap when the bot may not message the person', async () => {
        tgStatus = () => 403;
        expect((await recapOn(904)).status).toBe(409);
        expect(db.prepare('SELECT COUNT(*) AS n FROM sales_recap').get()).toEqual({ n: 0 });
    });

    it('stays inside 45 outside requests per run with many open trades', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        await server.alertsRun(env, t0);
        const list = [];
        for (let i = 0; i < 30; i++) list.push(await newListing({ token: 'many' + i }));
        for (let i = 1; i < 6; i++) { outside = 0; await server.alertsRun(env, t0 + i * 900); expect(outside).toBeLessThanOrEqual(RUN_BUDGET); }
        list.forEach((x) => sell(x.sale));
        for (let i = 6; i < 30; i++) { outside = 0; await server.alertsRun(env, t0 + i * 900); expect(outside).toBeLessThanOrEqual(RUN_BUDGET); }
        expect(db.prepare("SELECT COUNT(*) AS n FROM trades WHERE state = 'sold'").get()).toEqual({ n: 30 });
    });
});

describe('public trade counter (item 44)', () => {
    const TESTW = addr('55');
    const stats = async () => {
        const res = await server.fetch(new Request('https://chat.example/api/stats', { method: 'GET' }), env);
        expect(res.headers.get('Cache-Control')).toBe('public, max-age=600');
        return (await res.json()) as any;
    };
    const counted = () => (db.prepare('SELECT COUNT(*) AS n FROM trade_stats').get() as any).n;

    it('counts bought listings, accepted offers and paid deals once each, and nothing else', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        expect(await stats()).toEqual({ completed: 0, gram: '0', updated: null }); // nothing counted yet
        await server.alertsRun(env, t0);
        const bought = await newListing({ token: 'sold1', price: '40' });
        const cancelled = await newListing({ token: 'cancel1' });
        const wrong = await newListing({ collection: NOT_ALLOWED, token: 'wrong1' });
        const fake = await newListing({ token: 'fake1', fakeAddress: true });
        const offer = await newOffer({ token: 'offer1', price: '7' });
        const refunded = await newOffer({ token: 'refund1' });
        const deal = await newDeal({ token: 'deal1', price: '3' });
        await server.alertsRun(env, t0 + 900);
        sell(bought.sale); sell(cancelled.sale, SELLER); sell(wrong.sale); sell(fake.sale);
        const o = offers.get(offer.toRawString())!; o.closed = true; o.nftTo = BUYER;
        offers.get(refunded.toRawString())!.closed = true;
        const dl = deals.get(deal.toRawString())! as any; dl.closed = true; dl.nftTo = BUYER;
        for (let i = 1; i < 12; i++) await server.alertsRun(env, t0 + 900 + i * 3600);
        const s = await stats();
        expect(s).toEqual({ completed: 3, gram: '50', updated: expect.any(Number) });
        expect(Object.keys(s).sort()).toEqual(['completed', 'gram', 'updated']); // numbers only: no names, no wallets
        // seen again and again: still counted once
        for (let i = 12; i < 20; i++) await server.alertsRun(env, t0 + 900 + i * 3600);
        expect(counted()).toBe(3);
    });

    it('one trade whose state cannot be read does not stop the count or the recap for the others', async () => {
        // Eight-AI cross-check (14 Dec 2026): an unexpected error on one row used to stop the whole run,
        // and the same row came first again on every later run.
        const t0 = Math.floor(Date.now() / 1000);
        await recapOn(905);
        await server.alertsRun(env, t0);
        const broken = await newListing({ token: 'broken1', price: '30' });
        const good = await newListing({ token: 'good1', price: '4' });
        await server.alertsRun(env, t0 + 900);
        sell(broken.sale); sell(good.sale);
        const raw = broken.sale.toRawString();
        const real = sales.get(raw)!;
        sales.set(raw, new Proxy(real, { get: () => { throw new Error('an answer we cannot read'); } }) as SaleState);
        for (let i = 1; i < 12; i++) await server.alertsRun(env, t0 + 900 + i * 3600);
        expect(await stats()).toMatchObject({ completed: 1, gram: '4' });
        expect(db.prepare("SELECT label FROM trades WHERE state = 'sold'").all()).toEqual([{ label: '@good1' }]);
        // once it can be read again it is counted too
        sales.set(raw, real);
        for (let i = 12; i < 20; i++) await server.alertsRun(env, t0 + 900 + i * 3600);
        expect(await stats()).toMatchObject({ completed: 2, gram: '34' });
    });

    it('counts trades that completed before the server started (lifetime count), unlike the recap', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        const oldSold = await newListing({ token: 'oldsold', price: '12' });
        const oldCancel = await newListing({ token: 'oldcancel' });
        const oldOpen = await newListing({ token: 'oldopen', price: '2' });
        sell(oldSold.sale); sell(oldCancel.sale, SELLER);
        history = deploys; deploys = [];
        await newListing({ token: 'newone' });
        for (let i = 0; i < 4; i++) await server.alertsRun(env, t0 + i * 900);
        expect((await stats()).completed).toBe(1);
        expect(db.prepare("SELECT COUNT(*) AS n FROM trades WHERE state = 'sold'").get()).toEqual({ n: 0 }); // recap unchanged
        sell(oldOpen.sale); // still open during the count: counted when it completes
        for (let i = 1; i < 6; i++) await server.alertsRun(env, t0 + 3600 + i * 3600);
        expect(await stats()).toMatchObject({ completed: 2, gram: '14' });
    });

    it("leaves out the owner's test trades (TEST_WALLETS), and recounts when the list changes", async () => {
        const t0 = Math.floor(Date.now() / 1000);
        env.TEST_WALLETS = ` ${TESTW.toString()}, not-an-address `;
        await server.alertsRun(env, t0);
        const real = await newListing({ token: 'real1', price: '5' });
        const toTest = await newListing({ token: 'totest', price: '6' });
        const testOffer = await newOffer({ token: 'testoffer', buyer: TESTW, price: '8' });
        const realOffer = await newOffer({ token: 'realoffer', price: '9' });
        await server.alertsRun(env, t0 + 900);
        sell(real.sale); sell(toTest.sale, TESTW);
        for (const a of [testOffer, realOffer]) { const o = offers.get(a.toRawString())!; o.closed = true; o.nftTo = o.cfg.buyer; }
        for (let i = 1; i < 10; i++) await server.alertsRun(env, t0 + 900 + i * 3600);
        expect(await stats()).toMatchObject({ completed: 2, gram: '14' }); // real listing + real offer
        // the secret is never stored: only a hash of it
        const metaText = JSON.stringify(db.prepare('SELECT * FROM meta').all());
        expect(metaText).not.toContain(TESTW.toRawString().slice(2));
        expect(metaText).toContain(await testWalletsKey(parseTestWallets(env.TEST_WALLETS)));
        // the seller of every listing here is now a test wallet too: the whole count is redone
        env.TEST_WALLETS = `${TESTW.toString()},${SELLER.toString()}`;
        for (let i = 0; i < 10; i++) await server.alertsRun(env, t0 + 20 * 3600 + i * 900);
        expect(await stats()).toMatchObject({ completed: 1, gram: '9' }); // only the real offer is left
        expect(parseTestWallets('x, ,')).toEqual([]);
    });

    it('reads a long history inside 45 outside requests per run', async () => {
        const t0 = Math.floor(Date.now() / 1000);
        for (let i = 0; i < 70; i++) { const l = await newListing({ token: 'hist' + i, price: '1' }); sell(l.sale); }
        history = deploys; deploys = [];
        let runs = 0;
        while ((await stats()).updated === null && runs < 60) {
            outside = 0;
            await server.alertsRun(env, t0 + runs * 900);
            expect(outside).toBeLessThanOrEqual(RUN_BUDGET);
            runs++;
        }
        expect(await stats()).toMatchObject({ completed: 70, gram: '70' });
    });
});
