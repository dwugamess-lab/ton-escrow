// The app's own address (item 8, 17 Dec 2026): the build, the chat server and the forwarder must agree.
import { readFileSync } from 'fs';

const root = __dirname + '/..';
const read = (p: string) => readFileSync(`${root}/${p}`, 'utf8');
const build = read('app/scripts/build-mainnet.mjs');
const toml = read('chat-server/wrangler.toml');
const tomlVar = (name: string) => toml.match(new RegExp(`^${name} = "([^"]*)"`, 'm'))?.[1];
const liveUrl = build.match(/const LIVE_APP_URL = '([^']+)'/)![1];

describe('app address', () => {
    it('the chat server accepts wallet proofs for exactly the live app address, and its pages may call it', () => {
        expect(liveUrl).toBe('https://app.twinseal.app');
        expect(tomlVar('FRONTEND_DOMAIN')).toBe(new URL(liveUrl).hostname);
        expect(tomlVar('FRONTEND_ORIGINS')!.split(',')[0]).toBe(liveUrl);
        expect(tomlVar('FRONTEND_ORIGINS')!.split(',')).toContain('https://twinseal.pages.dev');
    });
    it('the manifest stays on pages.dev but names the new address', () => {
        expect(build).toContain("const MANIFEST_HOST = 'https://twinseal.pages.dev';");
        expect(build).toContain('VITE_MANIFEST_URL: `${MANIFEST_HOST}/tonconnect-manifest.json`');
        expect(build).toContain('const manifest = { url: appUrl,');
    });
    it('only the page goes through the forwarder', () => {
        expect(JSON.parse(read('app/public/_routes.json'))).toEqual({ version: 1, include: ['/', '/index.html'], exclude: [] });
    });
});

describe('app forwarder (_worker.js)', () => {
    let worker: { fetch: (r: Request, env: any) => Promise<Response> };
    beforeAll(async () => {
        const src = read('app/public/_worker.js').replace('export default', 'module.exports =');
        const m: any = { exports: {} };
        new Function('module', src)(m);
        worker = m.exports;
    });
    const assets = { ASSETS: { fetch: async () => new Response('<html>app</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) } };
    it('sends the old address to the new one, keeping the path and query', async () => {
        const r = await worker.fetch(new Request('https://twinseal.pages.dev/?tgWebAppStartParam=record'), assets);
        expect(r.status).toBe(301);
        expect(r.headers.get('Location')).toBe('https://app.twinseal.app/?tgWebAppStartParam=record');
    });
    it('serves the page at the new address and on preview copies, with the build\'s security headers', async () => {
        for (const u of ['https://app.twinseal.app/', 'https://claude-x.twinseal.pages.dev/']) {
            const r = await worker.fetch(new Request(u), assets);
            expect(r.status).toBe(200);
            expect(await r.text()).toContain('app');
        }
        const r = await worker.fetch(new Request('https://app.twinseal.app/'), assets);
        const headersBlock = build.slice(build.indexOf('_headers'), build.indexOf('`);', build.indexOf('_headers')));
        for (const [k, v] of r.headers) if (k !== 'content-type') expect(headersBlock.toLowerCase()).toContain(`${k}: ${v}`.toLowerCase());
        for (const name of ['x-content-type-options', 'referrer-policy', 'strict-transport-security', 'permissions-policy', 'cache-control']) expect(r.headers.get(name)).toBeTruthy();
    });
});
