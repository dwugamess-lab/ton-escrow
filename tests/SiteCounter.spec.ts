// Website trade counter (item 45): site/_worker.js runs on Cloudflare's servers and writes the lifetime
// count of completed trades into the home page, only when more than 10 trades completed. The page itself
// never gets a script, and when anything is unclear the page is served exactly as it is.
import { readFileSync } from 'node:fs';

const SITE = __dirname + '/../site/';
const src = readFileSync(SITE + '_worker.js', 'utf8');
const html = readFileSync(SITE + 'index.html', 'utf8');
// Load the worker as plain JS (it is an ES module for Cloudflare): no named exports, so add a test hook.
const mod: any = { exports: {} };
new Function('module', src.replace('export default', 'module.exports =') + '\nmodule.exports.__t = { readStats, withCounter, formatGram, SECURITY_HEADERS, SHOW_ABOVE, statsDown };')(mod);
const worker = mod.exports;
const { readStats, withCounter, formatGram, SECURITY_HEADERS, statsDown } = worker.__t;

let stats: unknown = { completed: 11, gram: '123.4', updated: 1797000000 };
let statsStatus = 200;
let statsCalls = 0;
const realFetch = global.fetch;
beforeEach(() => {
    stats = { completed: 11, gram: '123.4', updated: 1797000000 };
    statsStatus = 200;
    statsCalls = 0;
    statsDown.until = 0;
    (global as any).fetch = async (url: string) => {
        statsCalls++;
        if (statsStatus === 0) throw new Error('network down');
        expect(url).toBe('https://twinseal-chat.dwu-gamess.workers.dev/api/stats');
        return new Response(JSON.stringify(stats), { status: statsStatus });
    };
});
afterAll(() => { global.fetch = realFetch; });

const env = {
    ASSETS: {
        fetch: async (req: Request) => {
            const p = new URL(req.url).pathname;
            if (p === '/' || p === '/index.html') return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
            if (p === '/style.css') return new Response('body{}', { headers: { 'Content-Type': 'text/css' } });
            return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } });
        },
    },
};
const get = async (path: string) => {
    const res: Response = await worker.fetch(new Request('https://twinseal.app' + path), env, { waitUntil() {} });
    return { res, text: await res.text() };
};

describe('website trade counter (item 45)', () => {
    it('shows nothing while 10 or fewer trades completed: the page is exactly site/index.html', async () => {
        stats = { completed: 10, gram: '99', updated: 1797000000 };
        const { text } = await get('/');
        expect(text).toBe(html);
        expect(text).not.toContain('class="live"');
    });

    it('shows the count from 11 trades, and the track record line follows it', async () => {
        const { res, text } = await get('/');
        expect(text).toContain('<b>11</b> trades completed on-chain');
        expect(text).toContain('<b>123</b> GRAM traded');
        expect(text).toContain('https://t.me/TwinsealBot?startapp=record');
        expect(text).toContain('11 trades completed on mainnet so far, counted from the blockchain, including our own early test trades.');
        expect(text).not.toMatch(/real users|real trades|different people/i);
        expect(text).not.toContain('4 completed sales');
        expect(text).not.toContain('<!--trade-counter-->');
        expect(res.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
        stats = { completed: 1234567, gram: '98765.5', updated: 1797000000 };
        expect((await get('/index.html')).text).toContain('<b>1,234,567</b> trades completed on-chain');
    });

    it('never adds a script, whatever the server answers', async () => {
        stats = { completed: 50, gram: '<script>alert(1)</script>', updated: 1797000000 };
        expect((await get('/')).text).toBe(html);
        stats = { completed: 50, gram: '12.5', updated: 1797000000 };
        const { text } = await get('/');
        expect(text.match(/<script/gi)).toBeNull();
        expect(html.match(/<script/gi)).toBeNull();
    });

    it('serves the page unchanged when the chat server is down, slow, odd or still counting', async () => {
        for (const s of [
            { completed: 50, gram: '1', updated: null },          // first count not finished
            { completed: 50.5, gram: '1', updated: 1 },
            { completed: -1, gram: '1', updated: 1 },
            { completed: '50', gram: '1', updated: 1 },
            { completed: 50, gram: 1, updated: 1 },
            null, 'nonsense',
        ]) {
            stats = s;
            expect((await get('/')).text).toBe(html);
        }
        statsStatus = 503;
        expect((await get('/')).text).toBe(html);
        statsStatus = 0;
        statsDown.until = 0;
        expect((await get('/')).text).toBe(html);
    });

    it('when the chat server is down, the next views do not wait for it again for a minute', async () => {
        statsStatus = 503;
        expect((await get('/')).text).toBe(html);
        const calls = statsCalls;
        statsStatus = 200;
        expect((await get('/')).text).toBe(html);          // still within the minute: not asked again
        expect(statsCalls).toBe(calls);
        statsDown.until = Date.now() - 1;                 // the minute is over
        expect((await get('/')).text).toContain('trades completed on-chain');
    });

    it('only the home page is touched, and every response carries the same security headers as site/_headers', async () => {
        const css = await get('/style.css');
        expect(css.text).toBe('body{}');
        expect(statsCalls).toBe(0);
        const headersFile = readFileSync(SITE + '_headers', 'utf8');
        for (const [k, v] of Object.entries(SECURITY_HEADERS as Record<string, string>)) {
            expect(headersFile).toContain(`  ${k}: ${v}`);
            expect(css.res.headers.get(k)).toBe(v);
        }
        expect(headersFile.split('\n').filter((l) => /^ {2}\S+:/.test(l))).toHaveLength(Object.keys(SECURITY_HEADERS).length);
        expect((await get('/nope')).res.status).toBe(404);
    });

    it('formats numbers plainly and reads only well-formed answers', () => {
        expect(formatGram('1.4')).toBe('1.4');
        expect(formatGram('12.345')).toBe('12.35');
        expect(formatGram('99.999')).toBe('100');
        expect(formatGram('100.5')).toBe('101');
        expect(formatGram('1234567.2')).toBe('1,234,567');
        expect(readStats({ completed: 11, gram: '1', updated: 5 })).toEqual({ completed: 11, gram: '1' });
        expect(readStats({ completed: 11, gram: '1', updated: 0 })).toBeNull();
        expect(withCounter('x<!--trade-counter-->', { completed: 10, gram: '1' })).toBe('x<!--trade-counter-->');
    });
});

describe('own domain twinseal.app (item 8)', () => {
    const at = (u: string) => worker.fetch(new Request(u), env, { waitUntil() {} }) as Promise<Response>;

    it('sends the old address and www to https://twinseal.app, keeping the path and the query', async () => {
        for (const u of ['https://twinseal-home.pages.dev/', 'https://www.twinseal.app/', 'https://TWINSEAL-HOME.pages.dev/']) {
            const res = await at(u);
            expect(res.status).toBe(301);
            expect(res.headers.get('Location')).toBe('https://twinseal.app/');
            expect(res.headers.get('Content-Security-Policy')).toBe(SECURITY_HEADERS['Content-Security-Policy']);
        }
        const res = await at('https://twinseal-home.pages.dev/check?d=foundation.ton');
        expect(res.status).toBe(301);
        expect(res.headers.get('Location')).toBe('https://twinseal.app/check?d=foundation.ton');
    });

    it('a redirected /check never reaches toncenter or the counter (so the per-IP limit on twinseal.app cannot be dodged)', async () => {
        statsCalls = 0;
        await at('https://twinseal-home.pages.dev/check?d=foundation.ton');
        await at('https://twinseal-home.pages.dev/');
        expect(statsCalls).toBe(0);
    });

    it('serves the site normally on twinseal.app and on preview copies', async () => {
        for (const u of ['https://twinseal.app/', 'https://claude-test.twinseal-home.pages.dev/']) {
            const res = await at(u);
            expect(res.status).toBe(200);
            expect(await res.text()).toContain('Twinseal');
        }
    });
});
