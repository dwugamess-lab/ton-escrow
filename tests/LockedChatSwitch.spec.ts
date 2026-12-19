// Switch-on of locked (end-to-end encrypted) chat for everyone: the reviewed switch files must agree with each
// other and with every public text, and the switch cannot merge half-done (no publisher wallet yet).
import { readFileSync } from 'fs';
import { Address } from '@ton/core';

const root = __dirname + '/..';
const read = (p: string) => readFileSync(`${root}/${p}`, 'utf8');
const locked = JSON.parse(read('config/locked-chat.json')) as { on: boolean; revoke: string; publisher: string };
const registry = JSON.parse(read('config/registry.mainnet.json')) as { feeWallet: string; owner: string; registry: string };
const toml = read('chat-server/wrangler.toml');
const tomlVar = (name: string) => { const m = toml.match(new RegExp(`^${name} = "([^"]*)"`, 'm')); return m ? m[1] : undefined; };
const raw = (a: string) => Address.parse(a).toRawString();

describe('locked chat switch files', () => {
    it('the server and the app are switched together', () => {
        expect(tomlVar('E2EE')).toBe(locked.on ? '1' : '0');
    });
    it('device removals go to the fee wallet in the app, the server and the registry config', () => {
        expect(raw(locked.revoke)).toBe(raw(registry.feeWallet));
        expect(raw(tomlVar('E2EE_REVOKE')!)).toBe(raw(registry.feeWallet));
    });
    it('cannot merge switched on without the daily key-check publisher wallet (owner step: create it first)', () => {
        if (!locked.on) return;
        expect(locked.publisher).not.toBe('');
        const p = raw(locked.publisher);
        // A wallet of its own: never the registry, the owner multisig, the fee wallet or the removal address.
        for (const other of [registry.registry, registry.owner, registry.feeWallet, locked.revoke]) expect(p).not.toBe(raw(other));
    });
    it('only the live app may call the chat server: the test copy was removed once its devices had paired the new ones (item 73, 19 Dec 2026)', () => {
        expect(tomlVar('FRONTEND_ORIGINS')).toBe('https://app.twinseal.app,https://twinseal.pages.dev');
        expect(tomlVar('FRONTEND_ORIGINS')).not.toMatch(/claude-|preview/);
    });
    it('the older-messages date is real, and the website and security log name the same day', () => {
        const after = Number(tomlVar('LEGACY_CONVERT_AFTER'));
        expect(Number.isSafeInteger(after) && after > 0).toBe(true);
        const day = new Date((after + 8 * 3600) * 1000); // Singapore time
        const text = `${day.getUTCDate()} ${day.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${day.getUTCFullYear()}`;
        expect(read('site/index.html')).toContain(`until ${text}`);
        expect(read('site/index.html')).toContain(`from ${text}`);
        expect(read('docs/SECURITY_REVIEW.md')).toContain(`from ${text}`);
    });
    it('the live build and the key job read the switch file', () => {
        const b = read('app/scripts/build-mainnet.mjs');
        expect(b).toContain("config/locked-chat.json");
        expect(b).toContain("env.VITE_E2EE = locked.on === true ? '1' : '';");
        expect(b).toContain("env.VITE_E2EE_ROOT = locked.on === true ? String(locked.publisher || '') : '';");
        expect(read('scripts/publishKeyRoot.ts')).toContain('expectedPublisher(net, process.env.EXPECTED_PUBLISHER, readLockedChatFile())');
    });
});

describe('expectedPublisher (daily key job)', () => {
    const { expectedPublisher } = require('../scripts/publishKeyRoot');
    const A = Address.parseRaw('0:' + 'aa'.repeat(32));
    const B = Address.parseRaw('0:' + 'bb'.repeat(32));
    it('on mainnet the reviewed file decides', () => {
        expect(expectedPublisher('mainnet', '', { publisher: A.toString() })).toBe(A.toString());
        expect(expectedPublisher('mainnet', A.toString({ bounceable: false }), { publisher: A.toString() })).toBe(A.toString());
    });
    it('refuses when the repo variable names a different wallet', () => {
        expect(() => expectedPublisher('mainnet', B.toString(), { publisher: A.toString() })).toThrow(/different publishers/);
    });
    it('falls back to the repo variable, or nothing (then the job refuses to post)', () => {
        expect(expectedPublisher('mainnet', B.toString(), { publisher: '' })).toBe(B.toString());
        expect(expectedPublisher('testnet', B.toString(), { publisher: A.toString() })).toBe(B.toString());
        expect(expectedPublisher('mainnet', '', null)).toBeUndefined();
    });
});

describe('public words when locked chat is on', () => {
    const chat = read('app/src/ui/Chat.tsx');
    const terms = read('app/src/ui/Terms.tsx');
    const app = read('app/src/App.tsx');
    const site = read('site/index.html');
    it('every place that said "not end-to-end encrypted" now depends on the switch', () => {
        expect(chat).toMatch(/\{E2EE_ON\s*\?\s*point\(3, 'good', 'End-to-end encrypted \(locked chat\)\.'/);
        expect(terms).toContain('{E2EE_ON && <p id="t-locked">');
        expect(app).toContain('{CHAT_API && E2EE_ON && <div className="small muted2">Locked chat');
        expect(site).not.toContain('Chat is not end-to-end encrypted');
    });
    it('says "not independently audited" and never overclaims', () => {
        for (const t of [chat, terms, app, site]) expect(t).toMatch(/[Nn]ot independently audited yet|isn't independently audited/);
        // "anonymous +888 numbers" is the name of a Telegram product, not a claim about chat.
        const words = [chat, terms, app, site].join('\n').replace(/anonymous (\+888 )?numbers?/gi, '');
        for (const banned of [/\banonymous\b/i, /\buntraceable\b/i, /fully private/i, /fully secure/i, /\bthe first\b[^.]{0,40}encrypt/i]) expect(words).not.toMatch(banned);
    });
});
