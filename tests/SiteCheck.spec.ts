// Free .ton lookup on the website (/check, 12 Dec 2026). site/_worker.js builds the answer page on
// Cloudflare's server from toncenter's public API, so the page still runs no scripts. These tests use a
// fake toncenter whose answers have the same shape as real mainnet answers (checked 12 Dec 2026).
import { readFileSync } from 'node:fs';
import { Address, beginCell } from '@ton/core';
import { DatabaseSync } from 'node:sqlite';

const SITE = __dirname + '/../site/';
const src = readFileSync(SITE + '_worker.js', 'utf8');
const html = readFileSync(SITE + 'index.html', 'utf8');
const mod: any = { exports: {} };
new Function('module', src.replace('export default', 'module.exports =') + '\nmodule.exports.__t = { parseQuery, domainIndex, lookup, SECURITY_HEADERS, TON_DNS_RAW, DNS_ONE_YEAR, countCheck, checksLine, lookupAllowed, lookupStop, bocAddress, LOOKUPS_PER_MINUTE, LOOKUPS_PER_DAY, CHECKS_CAP, toncenterNext };')(mod);
const worker = mod.exports;
const { parseQuery, domainIndex, lookup, SECURITY_HEADERS, TON_DNS_RAW, DNS_ONE_YEAR, countCheck, checksLine, lookupAllowed, lookupStop, bocAddress, LOOKUPS_PER_MINUTE, LOOKUPS_PER_DAY, CHECKS_CAP, toncenterNext } = worker.__t;

const ITEM = '0:F1E336111A112CABA4666B33CB311DF529E3B1BCBDE9FE7715F2E171346729DE';
const ITEM_F = 'EQDx4zYRGhEsq6RmazPLMR31KeOxvL3p_ncV8uFxNGcp3m59';
const OWNER = '0:632AAB6158113A18472A6FF7A94D116B4359E24BA67567530733047E9A701846';
const OWNER_F = 'UQBjKqthWBE6GEcqb_epTRFrQ1niS6Z1Z1MHMwR-mnAYRoYr';
const OLD = '0:E3B784E74846DC548A13DD8145D5FD5E4F008947D4A7CDB64329EB6F66241D8E';
const FAKE_COLL = '0:1111111111111111111111111111111111111111111111111111111111111111';
const NOW = 1797000000;                      // 11 Dec 2026
const LAST_FILL = 1782372661;                // 25 Jun 2026 (real value of the example item)

type Item = Record<string, any> | null;
let item: Item;
let lastFill: string;
let auction: any[];
let fail: number | null;
let calls: string[];
let tooMany: number;
let confirmAt: string;  // the address the TON DNS collection names for the item's index
const bocOf = (raw: string, opts?: any) => beginCell().storeAddress(Address.parse(raw)).endCell().toBoc(opts).toString('base64');
const IDX: Record<string, string> = {};   // the real TON DNS index of each test name (hash of the name)
beforeAll(async () => { for (const d of ['sexcontact', 'other', 'foundation']) IDX[d + '.ton'] = await domainIndex(d); });
function dnsItem(domain = 'sexcontact.ton'): Item {
    return {
        address: ITEM, init: true, index: IDX[domain] ?? '1', collection_address: TON_DNS_RAW, owner_address: OWNER,
        content: { domain }, code_hash: 'i1/8nr/TkGTY1fVuRlnIJrt1k5I/XKSHKL5NYK9vUfk=', on_sale: false, real_owner: OWNER,
    };
}
const book = {
    [OWNER]: { user_friendly: OWNER_F, interfaces: ['wallet_v4r2'] },
    [ITEM]: { user_friendly: ITEM_F, interfaces: ['dns', 'nft_item'] },
    [TON_DNS_RAW]: { user_friendly: 'EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz', interfaces: ['dns', 'nft_collection'] },
};
const transfers = [
    { transaction_hash: 'HANNW9lEVp96tw0wwI0UbUuOcdMUsVhWR87fKt8usgs=', transaction_now: 1702148664, transaction_aborted: false, old_owner: OLD, new_owner: OWNER },
    { transaction_hash: 'D1lIcOlOQtThycHMsN86A9zE0d9/BBtucTwIIvDKjxE=', transaction_now: 1691056114, transaction_aborted: true, old_owner: OWNER, new_owner: OLD },
];
beforeEach(() => {
    item = dnsItem(); lastFill = '0x' + LAST_FILL.toString(16);
    auction = [{ type: 'list', value: [] }, { type: 'num', value: '0x0' }, { type: 'num', value: '0x0' }];
    fail = null; calls = []; tooMany = 0; confirmAt = ITEM;
    lookupStop.minute = ''; lookupStop.day = '';
});
const fakeFetch = async (url: string, init: any = {}) => {
    calls.push(url.replace('https://toncenter.com/api/v3', '') + (init.body ? ' ' + JSON.parse(init.body).method : ''));
    if (tooMany > 0) { tooMany--; return new Response('{}', { status: 429 }); }
    if (fail) return new Response('{}', { status: fail });
    const u = new URL(url);
    if (u.pathname.endsWith('/nft/items')) return Response.json({ nft_items: item ? [item] : [], address_book: book, metadata: {} });
    if (u.pathname.endsWith('/nft/transfers')) return Response.json({ nft_transfers: transfers, address_book: { [OLD]: { user_friendly: 'UQDjt4TnSEbcVIoT3YFF1f1eTwCJR9SnzbZDKetvZiQdjnOv' }, ...book } });
    if (u.pathname.endsWith('/runGetMethod')) {
        const m = JSON.parse(init.body).method;
        if (m === 'get_last_fill_up_time') return Response.json({ exit_code: 0, stack: [{ type: 'num', value: lastFill }] });
        if (m === 'get_auction_info') return Response.json({ exit_code: 0, stack: auction });
        if (m === 'get_nft_address_by_index') return Response.json({ exit_code: 0, stack: [{ type: 'slice', value: bocOf(confirmAt) }] });
    }
    return new Response('nope', { status: 404 });
};
const env = { TONCENTER_API_KEY: 'test-key', ASSETS: { fetch: async () => new Response(html, { headers: { 'Content-Type': 'text/html' } }) } };
const page = async (q: string) => {
    const realFetch = global.fetch;
    (global as any).fetch = fakeFetch;
    try {
        const res: Response = await worker.fetch(new Request('https://twinseal-home.pages.dev/check' + q), env, { waitUntil() {} });
        return { res, text: await res.text() };
    } finally { global.fetch = realFetch; }
};

describe('free .ton lookup (/check)', () => {
    it('finds the official item by the same index the TON DNS collection uses', async () => {
        for (const label of ['sexcontact', 'alexbecker', 'a-b-c', 'x'.repeat(126)]) {
            const h = beginCell().storeBuffer(Buffer.from(label)).endCell().hash();
            expect(await domainIndex(label)).toBe(BigInt('0x' + h.toString('hex')).toString());
        }
        // Real mainnet pair, checked 12 Dec 2026.
        expect(await domainIndex('sexcontact')).toBe('243888483260932203507286670066710751810584302796194698527687689304245627');
    });

    it('reads names, pasted links and addresses, and refuses anything else', () => {
        expect(parseQuery('  AlexBecker.TON ')).toMatchObject({ kind: 'name', name: 'alexbecker.ton', label: 'alexbecker' });
        expect(parseQuery('alexbecker')).toMatchObject({ name: 'alexbecker.ton' });
        expect(parseQuery('https://tonviewer.com/alexbecker.ton')).toMatchObject({ name: 'alexbecker.ton' });
        expect(parseQuery('https://dns.ton.org/#alexbecker')).toMatchObject({ name: 'alexbecker.ton' });
        expect(parseQuery(ITEM_F)).toMatchObject({ kind: 'address', address: ITEM_F });
        expect(parseQuery(ITEM.toLowerCase())).toMatchObject({ kind: 'address', address: ITEM });
        for (const bad of ['<script>', 'a b', '-ab', 'ab-', 'foo.bar.ton', 'x'.repeat(127), 'é.ton', 'x'.repeat(201)]) expect(parseQuery(bad)).toEqual({ kind: 'bad' });
        expect(parseQuery('')).toBeNull();
        expect(parseQuery(null)).toBeNull();
    });

    it('shows the facts card for an official domain, with the limits line and a Share on X link', async () => {
        const { res, text } = await page('?d=sexcontact.ton');
        expect(res.status).toBe(200);
        // The collection is asked first which item holds the name; then only that item is read (eight-AI cross-check, 14 Dec 2026).
        expect(calls[0]).toBe('/runGetMethod get_nft_address_by_index');
        expect(calls[1]).toBe('/nft/items?address=' + encodeURIComponent(ITEM) + '&limit=1');
        expect(text).toContain('<h3>sexcontact.ton</h3>');
        expect(text).toContain('<span class="ok">Yes.</span>');
        expect(text).toContain(`href="https://tonviewer.com/${OWNER_F}"`);
        expect(text).toContain('Wallet <a');
        expect(text).toContain(`Due by 26 Jun 2027, in ${Math.floor((LAST_FILL + DNS_ONE_YEAR - Math.floor(Date.now() / 1000)) / 86400)} days`);
        expect(text).toContain('9 Dec 2023');                    // the transfer
        expect(text).toContain('https://tonviewer.com/transaction/1c034d5bd944569f7ab70d30c08d146d4b8e71d314b1585647cedf2adf2eb20b');
        expect(text).not.toContain('5 Aug 2023');                // the aborted one is left out
        expect(text).toContain('What this check does not prove');
        expect(text).toContain('does not prove that a seller, a buyer or a deal is safe');
        const share = text.match(/href="(https:\/\/x\.com\/intent\/post\?[^"]+)"/)![1].replace(/&amp;/g, '&');
        const sp = new URL(share).searchParams;
        expect(sp.get('text')).toBe('I checked sexcontact.ton on the blockchain with the free @TwinsealApp lookup: official .ton domain, renewal due 26 Jun 2027.');
        expect(sp.get('url')).toBe('https://twinseal-home.pages.dev/check?d=sexcontact.ton');
        expect(text).not.toMatch(/\bsafe to buy\b|\bworth\b|\bestimated? price\b|\bverdict\b/i);
        expect(text).not.toMatch(/<script/i);
        expect(text).toContain('og:title" content="sexcontact.ton: facts from the blockchain');
        expect(res.headers.get('Cache-Control')).toBe('public, max-age=300');
        for (const [k, v] of Object.entries(SECURITY_HEADERS as Record<string, string>)) expect(res.headers.get(k)).toBe(v);
        expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
        expect(res.headers.get('Content-Security-Policy')).toContain("form-action 'self'");
    });

    it('warns plainly about renewals that are overdue or close, and about auctions', async () => {
        lastFill = '0x' + (Math.floor(Date.now() / 1000) - DNS_ONE_YEAR - 5 * 86400).toString(16);
        expect((await page('?d=sexcontact')).text).toContain('Overdue since');
        lastFill = '0x' + (Math.floor(Date.now() / 1000) - DNS_ONE_YEAR + 20 * 86400).toString(16);
        expect((await page('?d=sexcontact')).text).toMatch(/class="ckr warn"><dt>Renewal<\/dt><dd>Due by .*, in (19|20) days/);
        item = { ...dnsItem(), owner_address: null };
        const nowS = Math.floor(Date.now() / 1000);
        const bidAt = (end: number) => [{ type: 'slice', value: 'x' }, { type: 'num', value: '0x' + (12n * 10n ** 9n + 5n * 10n ** 8n).toString(16) }, { type: 'num', value: '0x' + end.toString(16) }];
        auction = bidAt(nowS + 86400);
        expect((await page('?d=sexcontact')).text).toMatch(/In a TON DNS auction: highest bid 12\.5 GRAM, ends \d{1,2} [A-Z][a-z]{2} \d{4}\./);
        // an auction whose time is over is not shown as still running (eight-AI cross-check, 14 Dec 2026)
        auction = bidAt(nowS - 86400);
        const ended = (await page('?d=sexcontact')).text;
        expect(ended).toMatch(/A TON DNS auction ended \d{1,2} [A-Z][a-z]{2} \d{4} \(highest bid 12\.5 GRAM\) and is waiting to be closed\./);
        expect(ended).not.toContain('In a TON DNS auction');
    });

    it('a transfer time the page cannot show is left out instead of breaking the page', async () => {
        const realTr = transfers.slice();
        transfers.unshift({ transaction_hash: 'HANNW9lEVp96tw0wwI0UbUuOcdMUsVhWR87fKt8usgs=', transaction_now: 9_000_000_000_000_000, transaction_aborted: false, old_owner: OLD, new_owner: OWNER });
        try {
            const r = await page('?d=sexcontact.ton');
            expect(r.res.status).toBe(200);
            expect(r.text).toContain('in the official TON DNS collection');
        } finally { transfers.splice(0, transfers.length, ...realTr); }
    });

    it('names the seller when a sale contract holds the domain', async () => {
        item = { ...dnsItem(), owner_address: OLD, on_sale: true, real_owner: OWNER };
        const { text } = await page('?d=sexcontact.ton');
        expect(text).toContain('A sale contract');
        expect(text).toContain(`The contract says it was put there by <a class="mono" href="https://tonviewer.com/${OWNER_F}"`);
    });

    it('says clearly when a pasted NFT is not from the official collection', async () => {
        item = { ...dnsItem('sexcontact.ton'), collection_address: FAKE_COLL };
        const { text } = await page('?d=' + ITEM_F);
        expect(text).toContain('Not an official .ton domain.');
        expect(text).toContain('Anyone can make an NFT that looks like a .ton name.');
        expect(text).not.toContain('<span class="ok">Yes.</span>');
        item = { ...dnsItem(), code_hash: 'other' };
        expect((await page('?d=' + ITEM_F)).text).toContain('Treat it as unconfirmed');
    });

    it('handles unclaimed names, odd input and a down service without guessing', async () => {
        item = null;
        let r = await page('?d=freename');
        expect(r.text).toContain("freename.ton isn't in the official .ton collection.");
        r = await page('?d=' + ITEM_F);
        expect(r.text).toContain('No NFT found at this address.');
        calls = [];
        r = await page('?d=%3Cscript%3Ealert(1)%3C%2Fscript%3E');
        expect(r.text).toContain("That doesn't look like a .ton name.");
        expect(r.text).not.toContain('<script>');
        expect(r.text).toContain('value="&lt;script&gt;');           // the form shows what was typed, escaped
        expect(calls).toHaveLength(0);
        item = dnsItem();
        fail = 500;
        r = await page('?d=sexcontact.ton');
        expect(r.text).toContain("We couldn't reach the blockchain service.");
        expect(r.res.headers.get('Cache-Control')).toBe('no-store');
        fail = null;
        item = dnsItem('other.ton');                                    // indexer answer for a different name
        expect((await page('?d=sexcontact.ton')).text).toContain("We couldn't reach the blockchain service.");
        r = await page('');
        expect(r.text).toContain('Check a .ton domain.');
        expect(r.res.headers.get('X-Robots-Tag')).toBeNull();                   // the empty form can be found
        expect((await page('?d=sexcontact.ton')).res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow'); // answers can't
        expect(r.text).toContain('looked up through toncenter.com, which sees it');
        expect(r.text).not.toContain('ckcard');
    });

    it('waits and tries again when toncenter says "too many requests"', async () => {
        tooMany = 1;
        expect((await page('?d=sexcontact.ton')).text).toContain('<span class="ok">Yes.</span>');
    }, 15000);

    it('the home page has the form, sending only to /check, and still no scripts', () => {
        expect(html).toContain('<form class="ckf" action="/check" method="get"');
        expect(html).toContain('id="check"');
        expect(html).toContain("form-action 'self'");
        expect(html).not.toMatch(/<script/i);
        expect(readFileSync(SITE + '_routes.json', 'utf8')).toContain('"/check"');
    });

    it('lookup() returns facts only: no price or verdict fields', async () => {
        const realFetch = global.fetch;
        const r = await lookup(parseQuery('sexcontact.ton'), { TONCENTER_API_KEY: 'k' }, fakeFetch, NOW);
        global.fetch = realFetch;
        expect(r.status).toBe('official');
        expect(Object.keys(r).sort()).toEqual(['auctionEnd', 'bid', 'expiresAt', 'inAuction', 'item', 'moreTransfers', 'name', 'nowSec', 'owner', 'ownerIsWallet', 'seller', 'status', 'transfers'].sort());
        expect(r.expiresAt).toBe(LAST_FILL + DNS_ONE_YEAR);
    });

    it('counts answered checks per day (numbers only), skips bots and odd input, and shows the total from 100', async () => {
        const db = new DatabaseSync(':memory:');
        db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
        const d1 = { prepare: (sql: string) => { const st = (args: any[]) => ({
            bind: (...a: any[]) => st(a),
            first: async () => (db.prepare(sql).get(...args) as any) ?? null,
            run: async () => db.prepare(sql).run(...args),
            all: async () => ({ results: db.prepare(sql).all(...args) }),
        }); return st([]); } };
        const waits: Promise<unknown>[] = [];
        const envDb = { ...env, VISITS: d1 };
        const realFetch = global.fetch;
        (global as any).fetch = fakeFetch;
        const go = async (q: string, ua = 'Mozilla/5.0 (iPhone)') => {
            const res: Response = await worker.fetch(new Request('https://twinseal-home.pages.dev/check' + q, { headers: { 'User-Agent': ua } }), envDb, { waitUntil: (p: Promise<unknown>) => waits.push(p) });
            const text = await res.text();
            await Promise.all(waits.splice(0));
            return text;
        };
        try {
            await go('?d=sexcontact.ton');
            await go('?d=sexcontact.ton');
            await go('?d=sexcontact.ton', 'TelegramBot (like TwitterBot)');   // link preview: not counted
            await go('?d=%3Cnope%3E');                                         // not a name: not counted
            await go('');                                                      // empty form: not counted
            fail = 500;
            await go('?d=sexcontact.ton');                                     // service down: not counted
            fail = null;
            const rows = db.prepare("SELECT key, value FROM meta WHERE key LIKE 'checks:%' ORDER BY key").all() as any[];
            expect(rows).toHaveLength(2);
            expect(rows.find((r) => r.key === 'checks:total').value).toBe('2');
            expect(rows.find((r) => r.key !== 'checks:total').key).toMatch(/^checks:\d{4}-\d{2}-\d{2}$/);
            // Nothing about the name is stored anywhere.
            expect(JSON.stringify(db.prepare('SELECT * FROM meta').all())).not.toContain('sexcontact');
            // Hidden below 100, shown from 100 (the total is re-read at most every 10 minutes).
            expect(checksLine(99)).toBe('');
            expect(checksLine(1234)).toContain('<b>1,234</b> checks run so far');
            expect(await countCheck(new Request('https://x/check'), {})).toBe('off');
            // At the day's cap nothing more is written, not even by a fresh copy of the worker (its own memory).
            const dayKey = rows.find((r) => r.key !== 'checks:total').key;
            db.prepare('UPDATE meta SET value = ? WHERE key = ?').run(String(CHECKS_CAP), dayKey);
            const ua = { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } };
            const T = Date.parse(dayKey.slice(7) + 'T04:00:00Z');
            expect(await countCheck(new Request('https://x/check', ua), envDb, T)).toBe('capped');
            expect((db.prepare("SELECT value FROM meta WHERE key = 'checks:total'").get() as any).value).toBe('2');
        } finally { global.fetch = realFetch; }
    });

    // Security review 13 Dec 2026: fresh lookups are capped for the whole website, so made-up names
    // can't use up the toncenter key. Cached answers are never limited, and no name is stored.
    it('caps fresh lookups per minute and per day, never cached ones, and stores no names', async () => {
        const db = new DatabaseSync(':memory:');
        db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
        const d1 = { prepare: (sql: string) => { const st = (args: any[]) => ({
            bind: (...a: any[]) => st(a),
            first: async () => (db.prepare(sql).get(...args) as any) ?? null,
            run: async () => db.prepare(sql).run(...args),
            all: async () => ({ results: db.prepare(sql).all(...args) }),
        }); return st([]); } };
        const T = Date.UTC(2026, 11, 13, 5, 30, 10);
        for (let i = 0; i < LOOKUPS_PER_MINUTE; i++) expect(await lookupAllowed({ VISITS: d1 }, T + i)).toBe(true);
        expect(await lookupAllowed({ VISITS: d1 }, T + 500)).toBe(false);          // 41st in the same minute
        // a new copy of the worker (empty memory) is refused too, and a refusal writes nothing
        const minuteRow = () => (db.prepare("SELECT value FROM meta WHERE key = 'lookups:minute'").get() as any).value;
        const was = minuteRow();
        lookupStop.minute = ''; lookupStop.day = '';
        expect(await lookupAllowed({ VISITS: d1 }, T + 600)).toBe(false);
        expect(minuteRow()).toBe(was);
        expect(await lookupAllowed({ VISITS: d1 }, T + 60_000)).toBe(true);        // next minute: allowed again
        db.prepare("UPDATE meta SET value = ? WHERE key LIKE 'lookups:____-__-__'").run(String(LOOKUPS_PER_DAY));
        expect(await lookupAllowed({ VISITS: d1 }, T + 120_000)).toBe(false);      // daily cap reached
        // Once over the cap, no more database writes that day (a flood can't burn the write allowance).
        const dayCount = () => (db.prepare("SELECT value FROM meta WHERE key LIKE 'lookups:____-__-__'").get() as any).value;
        const before = dayCount();
        for (let i = 0; i < 5; i++) expect(await lookupAllowed({ VISITS: d1 }, T + 180_000 + i)).toBe(false);
        expect(dayCount()).toBe(before);
        lookupStop.day = '';
        expect(await lookupAllowed({}, T)).toBe(true);                             // no database: as before
        expect(await lookupAllowed({ VISITS: { prepare: () => { throw new Error('D1 down'); } } }, T + 600_000)).toBe(true);
        const keys = (db.prepare("SELECT key FROM meta WHERE key LIKE 'lookups:%' ORDER BY key").all() as any[]).map((r) => r.key);
        expect(keys).toEqual(['lookups:2026-12-13', 'lookups:minute']);

        // Through the page: once capped, the visitor gets a plain "try again" page and toncenter is not called.
        const envDb = { ...env, VISITS: d1 };
        const realFetch = global.fetch;
        (global as any).fetch = fakeFetch;
        try {
            calls = [];
            // The page uses the real clock, so cap the real Singapore day too (the test failed after midnight SGT).
            const realDay = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
            db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run('lookups:' + realDay, String(LOOKUPS_PER_DAY));
            const res: Response = await worker.fetch(new Request('https://twinseal-home.pages.dev/check?d=madeup123.ton', { headers: { 'User-Agent': 'Mozilla/5.0 (iPhone)' } }), envDb, { waitUntil: () => {} });
            expect(res.status).toBe(429);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
            expect(await res.text()).toContain('Lots of checks right now.');
            expect(calls).toEqual([]);
            expect(JSON.stringify(db.prepare('SELECT * FROM meta').all())).not.toContain('madeup123');
        } finally { global.fetch = realFetch; }
    });
});

describe('/check only calls a domain official when the TON DNS collection confirms it (security review, 13 Dec 2026)', () => {
    it('reads the address from the collection answer in every bag-of-cells form', () => {
        for (const opts of [undefined, { idx: true }, { crc32: true }, { idx: true, crc32: true }]) expect(bocAddress(bocOf(ITEM, opts))).toBe(ITEM);
        expect(bocAddress(bocOf('-1:' + 'ab'.repeat(32)))).toBeNull();          // masterchain: never
        expect(bocAddress('not base64 at all')).toBeNull();
        // The real toncenter v3 answer (13 Dec 2026) for get_nft_address_by_index of foundation.ton: type 'cell', with crc32.
        expect(bocAddress('te6cckEBAQEAJAAAQ4APG/yoUz+vZ3bBjvOr4F50bhkgWHHRv+5JgVD0A/7IdHDv33XM'))
            .toBe('0:78DFE54299FD7B3BB60C779D5F02F3A370C902C38E8DFF724C0A87A01FF643A3');
        expect(bocAddress(beginCell().storeUint(5, 8).endCell().toBoc().toString('base64'))).toBeNull();
    });

    it('a copy with the same code and a collection field naming TON DNS is not shown as official', async () => {
        confirmAt = '0:' + '12'.repeat(32);   // the collection says another item holds this index
        const { text } = await page('?d=' + ITEM_F);
        expect(text).not.toContain('in the official TON DNS collection');
        expect(text).toContain('This is a copy, not the real domain.');       // said plainly, not "couldn't reach"
        expect(text).toContain('Not an official .ton domain.');
        expect(calls.some((c) => c.endsWith('get_nft_address_by_index'))).toBe(true);
    });

    it('an address lookup never shows a name that does not belong to the item', async () => {
        expect((await page('?d=' + ITEM_F)).text).toContain('in the official TON DNS collection');
        item = { ...dnsItem(), content: { domain: 'foundation.ton' } };   // the indexer names another domain
        const { text } = await page('?d=' + ITEM_F);
        expect(text).not.toContain('in the official TON DNS collection');
        expect(text).not.toContain('foundation.ton</');
        expect(text).toContain("We couldn't reach the blockchain service.");
    });
});

describe('/check after the eight-AI debate on parts 10-11 (14 Dec 2026)', () => {
    it('a name is read from the item the collection names, so a copy in the indexer cannot replace it', async () => {
        item = { ...dnsItem(), address: '0:' + '34'.repeat(32) };   // the indexer answers with some other item
        const { text, res } = await page('?d=sexcontact.ton');
        expect(text).not.toContain('<span class="ok">Yes.</span>');
        expect(text).toContain("We couldn't reach the blockchain service.");
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        item = null;                                                 // the collection's item isn't indexed: unclaimed
        expect((await page('?d=freename')).text).toContain('We found no item for this name');
    });

    it('an official answer without a readable renewal date is not cached', async () => {
        lastFill = '0x0';
        const { text, res } = await page('?d=sexcontact.ton');
        expect(text).toContain('Could not read the renewal date.');
        expect(res.headers.get('Cache-Control')).toBe('no-store');
    });

    it('raw addresses keep 8 + 8 characters on the page', async () => {
        const saved = book[OWNER];
        delete (book as any)[OWNER];
        try {
            const { text } = await page('?d=sexcontact.ton');
            expect(text).toContain('>0:632AAB61…9A701846</a>');
        } finally { (book as any)[OWNER] = saved; }
    });

    it('only an all-lowercase 48-letter input is also tried as a name, and the page says so', async () => {
        expect(parseQuery('A'.repeat(48)).alt).toBeNull();                 // a real mixed-case address never becomes a name
        expect(parseQuery('a'.repeat(48)).alt).toMatchObject({ kind: 'name', name: 'a'.repeat(48) + '.ton' });
        IDX['a'.repeat(48) + '.ton'] = await domainIndex('a'.repeat(48));
        item = dnsItem('a'.repeat(48) + '.ton');
        const realFetch = global.fetch;
        (global as any).fetch = async (url: string, init: any) => (new URL(url).searchParams.get('address') === 'a'.repeat(48) ? Response.json({ nft_items: [], address_book: {} }) : fakeFetch(url, init));
        try {
            const res: Response = await worker.fetch(new Request('https://twinseal-home.pages.dev/check?d=' + 'a'.repeat(48)), env, { waitUntil() {} });
            const text = await res.text();
            expect(text).toContain('No NFT has the address you typed, so this is the .ton name spelled the same way.');
        } finally { global.fetch = realFetch; }
        item = dnsItem();
        expect((await page('?d=sexcontact.ton')).text).not.toContain('No NFT has the address you typed');
    });

    it('an owner in an unreadable form is an error, never "Nobody holds it"; a copied code says "claims"', async () => {
        item = { ...dnsItem(), owner_address: 'EQ-not-a-raw-address' };
        const { text } = await page('?d=sexcontact.ton');
        expect(text).not.toContain('Nobody holds it');
        expect(text).toContain("We couldn't reach the blockchain service.");
        item = { ...dnsItem(), code_hash: 'other' };
        expect((await page('?d=' + ITEM_F)).text).toContain('It claims to be in the official TON DNS collection');
    });

    it('a full toncenter queue refuses at once without pushing the queue further back', async () => {
        const saved = toncenterNext.at;
        toncenterNext.at = Date.now() + 9000;            // more than 8 s of calls already waiting
        const before = toncenterNext.at;
        const r = await lookup(parseQuery('sexcontact'), env, fakeFetch);
        expect(r).toMatchObject({ status: 'error', why: 'queue full' });
        expect(toncenterNext.at).toBe(before);
        toncenterNext.at = saved;
    });

    it('lookups at the same moment share one toncenter spacing in a worker copy', async () => {
        const times: number[] = [];
        const spy = async (url: string, init: any) => { times.push(Date.now()); return fakeFetch(url, init); };
        await Promise.all([lookup(parseQuery('sexcontact'), env, spy), lookup(parseQuery('sexcontact'), env, spy)]);
        times.sort((a, b) => a - b);
        for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(100);
    });

    it('a bag of cells whose root is not one of its cells is refused', () => {
        const b = Buffer.from(bocOf(ITEM), 'base64');
        expect(b[6]).toBe(1);   // one cell, size 1 byte; byte 10 is the root index
        b[10] = 5;
        expect(bocAddress(b.toString('base64'))).toBeNull();
    });

    it('when the database is down, each worker copy still keeps the per-minute cap', async () => {
        const down = { VISITS: { prepare: () => { throw new Error('D1 down'); } } };
        const T = Date.UTC(2026, 11, 14, 3, 7, 1);
        let yes = 0;
        for (let i = 0; i < LOOKUPS_PER_MINUTE + 5; i++) if (await lookupAllowed(down, T + i)) yes++;
        expect(yes).toBe(LOOKUPS_PER_MINUTE);
        expect(await lookupAllowed(down, T + 61_000)).toBe(true);   // the next minute opens again
    });
});
