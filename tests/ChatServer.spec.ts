// Deal chat server (chat-server/): login checks, who can read what, limits, kill switch,
// tamper evidence, and the blockchain check that decides who the seller is.
// Fake keys and fake tokens only. Uses a real SQLite database in memory.
import '@ton/test-utils';
import { readFileSync } from 'node:fs';
import { createHmac, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Address, toNano, contractAddress } from '@ton/core';
import { keyPairFromSeed, sign, KeyPair } from '@ton/crypto';
import { createServer, cleanup, redact, Env, D1, D1Stmt } from '../chat-server/src/server';
import {
    ChainReads, NftInfo, resolveItem, knownSaleCodeHash, ChainCheckError, SALE_CODE_HASH, DEAL_CODE_HASH,
    readWithRetry, clientReads, ChainUnavailable, sellerStillHolds, ReadHooks,
} from '../chat-server/src/chain';
import { validateInitData, verifyTonProof, rawAddress, cleanText, messageFlags } from '../chat-server/src/lib';
import { Sale, SaleState } from '../build/Marketplace/Marketplace_Sale';
import { Deal, DealState } from '../build/Marketplace/Marketplace_Deal';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { setup, createSale, transferNft } from './helpers';
import { chatClient, chatErrorText, chatIdFromStart, mergeMessages, ChatError, chatLink, chatAccess } from '../app/src/chatCore';

// ---------- a D1-shaped wrapper around node:sqlite ----------
let dbQueries = 0; // statements run, to check a request stays far below D1's 50-per-request limit (free plan)
function d1(db: DatabaseSync): D1 {
    const stmt = (sql: string, args: any[] = []): D1Stmt => ({
        bind: (...a: unknown[]) => stmt(sql, a as any[]),
        first: async () => { dbQueries++; return (db.prepare(sql).get(...args) as any) ?? null; },
        all: async () => { dbQueries++; return { results: db.prepare(sql).all(...args) as any[] }; },
        run: async () => { dbQueries++; return { meta: { changes: Number(db.prepare(sql).run(...args).changes) } }; },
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
const DOMAIN = 'twinseal.pages.dev';
const ORIGIN = 'https://twinseal.pages.dev';
const addr = (b: string) => Address.parseRaw('0:' + b.repeat(32));
const REGISTRY = addr('11');
const COLLECTION = addr('22');
const OTHER_COLLECTION = addr('23');

// ---------- Telegram logins (signed like Telegram does) ----------
function initData(userId: number, authDate = Math.floor(Date.now() / 1000), token = BOT): string {
    const fields: Record<string, string> = { auth_date: String(authDate), query_id: 'q' + userId, user: JSON.stringify({ id: userId, first_name: 'U' + userId }) };
    const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(token).digest();
    const hash = createHmac('sha256', secret).update(check).digest('hex');
    return new URLSearchParams({ ...fields, hash }).toString();
}

// ---------- wallets and TON Connect proofs (independent of the server's code) ----------
interface W { addr: Address; raw: string; kp: KeyPair }
async function wallet(b: string): Promise<W> {
    const kp = keyPairFromSeed(createHash('sha256').update('seed' + b).digest());
    const a = addr(b);
    return { addr: a, raw: a.toRawString(), kp };
}
function tonProof(w: W, payload: string, opts: { domain?: string; ts?: number; signer?: KeyPair } = {}) {
    const domain = opts.domain ?? DOMAIN;
    const ts = opts.ts ?? Math.floor(Date.now() / 1000);
    const wc = Buffer.alloc(4); wc.writeInt32BE(w.addr.workChain);
    const dl = Buffer.alloc(4); dl.writeUInt32LE(Buffer.byteLength(domain));
    const tsb = Buffer.alloc(8); tsb.writeBigUInt64LE(BigInt(ts));
    const msg = Buffer.concat([Buffer.from('ton-proof-item-v2/'), wc, w.addr.hash, dl, Buffer.from(domain), tsb, Buffer.from(payload)]);
    const full = Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), createHash('sha256').update(msg).digest()]);
    const sig = sign(createHash('sha256').update(full).digest(), (opts.signer ?? w.kp).secretKey);
    return { timestamp: ts, domain: { lengthBytes: Buffer.byteLength(domain), value: domain }, payload, signature: sig.toString('base64') };
}

// ---------- fake blockchain ----------
const nfts = new Map<string, NftInfo>();
const pubkeys = new Map<string, string>();
const confirmByCollection = new Set<string>(); // "collection|index" pairs that the collection confirms
const codes = new Map<string, string>();       // contract address → code hash
const sales = new Map<string, SaleState>();    // Twinseal listings (state as the Sale contract reports it)
const deals = new Map<string, DealState>();    // Twinseal private deals
const chainReads: string[] = [];               // every blockchain read the server makes
const fakeReads: ChainReads = {
    nftData: async (a) => { chainReads.push('nft'); return nfts.get(a.toRawString()) ?? null; },
    nftAddressByIndex: async (c, i) => {
        chainReads.push('index');
        for (const [raw, info] of nfts) if (info.collection?.equals(c) && info.index === i && confirmByCollection.has(raw)) return Address.parseRaw(raw);
        return null;
    },
    codeHash: async (a) => { chainReads.push('code'); return codes.get(a.toRawString()) ?? null; },
    saleState: async (a) => { chainReads.push('sale'); return sales.get(a.toRawString()) ?? null; },
    dealState: async (a) => { chainReads.push('deal'); return deals.get(a.toRawString()) ?? null; },
    publicKey: async (a) => { chainReads.push('key'); return pubkeys.get(a.toRawString()) ?? null; },
};
function addItem(b: string, owner: Address, index: bigint, collection = COLLECTION, confirmed = true) {
    const a = addr(b);
    nfts.set(a.toRawString(), { index, collection, owner });
    if (confirmed) confirmByCollection.add(a.toRawString());
    return a;
}
/** Puts an item into a Twinseal listing that looks exactly like a genuine one (right code, registry, address). */
async function listItem(b: string, sellerAddr: Address, index: bigint, registry = REGISTRY) {
    const nft = addr(b);
    const cfg = {
        $$type: 'SaleConfig' as const, seller: sellerAddr, nft, collection: COLLECTION, price: toNano('10'),
        feeBps: 0n, royaltyBps: 0n, royaltyAddr: sellerAddr, feeWallet: sellerAddr, maxPrice: toNano('500'),
    };
    const sale = contractAddress(0, await Sale.init(registry, 1n, cfg));
    codes.set(sale.toRawString(), SALE_CODE_HASH);
    sales.set(sale.toRawString(), { $$type: 'SaleState', registry, id: 1n, cfg, deployed: true, active: true, closed: false, nftTo: null, price: cfg.price });
    addItem(b, sale, index);
    return { nft, sale };
}

// ---------- the server under test ----------
let db: DatabaseSync;
let env: Env;
// Bot messages (security notices) go nowhere in tests; alertServer below captures them instead.
const plainServer = createServer(() => fakeReads, { fetch: async () => new Response('{"ok":true}') });
let server = plainServer;
// Telegram Bot API calls the server makes (alerts), captured instead of sent.
const sent: { url: string; body: any }[] = [];
const alertServer = createServer(() => fakeReads, { fetch: async (url, init) => { sent.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{"ok":true}'); } });

async function call(user: number | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { 'Content-Type': 'application/json', Origin: ORIGIN, ...headers };
    if (user !== null) h['X-Init-Data'] = initData(user);
    const res = await server.fetch(new Request('https://chat.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: res.status, data: (await res.json().catch(() => null)) as any, headers: res.headers };
}

async function link(user: number, w: W, proofOpts: Parameters<typeof tonProof>[2] = {}) {
    const { data } = await call(user, 'GET', '/api/proof/payload');
    return call(user, 'POST', '/api/wallet/link', { address: w.addr.toString(), proof: tonProof(w, data.payload, proofOpts), network: '-239' });
}

let seller: W, buyer: W, stranger: W;
const SELLER = 1001, BUYER = 1002, STRANGER = 1003;
let item: Address;

beforeAll(async () => {
    seller = await wallet('aa');
    buyer = await wallet('bb');
    stranger = await wallet('cc');
    for (const w of [seller, buyer, stranger]) pubkeys.set(w.raw, w.kp.publicKey.toString('hex'));
    item = addItem('dd', seller.addr, 7n);
});

beforeEach(() => {
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
    env = {
        DB: d1(db), BOT_TOKEN: BOT, MSG_KEY: Buffer.alloc(32, 7).toString('base64'), TON_NETWORK: 'mainnet',
        FRONTEND_DOMAIN: DOMAIN, FRONTEND_ORIGINS: ORIGIN, REGISTRY: REGISTRY.toString(), COLLECTIONS: COLLECTION.toString(),
        // Most tests chat about an item that is not listed. The "only from a listing" rule has its own tests.
        CHAT_ANY_ITEM: '1',
    };
});

async function readyChat() {
    expect((await link(SELLER, seller)).status).toBe(200);
    expect((await link(BUYER, buyer)).status).toBe(200);
    expect((await link(STRANGER, stranger)).status).toBe(200);
    const r = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
    expect(r.status).toBe(200);
    return r.data.id as string;
}

describe('chat server: Telegram login', () => {
    it('accepts a real Telegram login and refuses forged, missing or old ones', async () => {
        await expect(validateInitData(initData(5), BOT)).resolves.toMatchObject({ id: 5 });
        await expect(validateInitData(initData(5, undefined, '999:OTHER'), BOT)).rejects.toThrow('login check failed');
        await expect(validateInitData(initData(5, Math.floor(Date.now() / 1000) - 2 * 86400), BOT)).rejects.toThrow('expired');
        await expect(validateInitData(initData(5).replace('id%22%3A5', 'id%22%3A6'), BOT)).rejects.toThrow('login check failed');
        expect((await call(null, 'GET', '/api/me')).status).toBe(401);
        expect((await call(null, 'GET', '/api/chats', undefined, { 'X-Init-Data': 'hash=00&auth_date=1' })).status).toBe(401);
    });
});

describe('chat server: wallet proof', () => {
    it('links a wallet with a valid proof', async () => {
        const r = await link(BUYER, buyer);
        expect(r.status).toBe(200);
        expect(r.data.wallet).toBe(buyer.addr.toString({ bounceable: false }));
        expect((await call(BUYER, 'GET', '/api/me')).data.wallet).toBe(r.data.wallet);
    });

    it('refuses a forged proof (signed by another key)', async () => {
        const r = await link(STRANGER, buyer, { signer: stranger.kp });
        expect(r.status).toBe(400);
        expect(r.data.error).toMatch(/signature/);
        expect((await call(STRANGER, 'GET', '/api/me')).data.wallet).toBeNull();
    });

    it('refuses a proof for another website, an old proof, and a reused code', async () => {
        expect((await link(BUYER, buyer, { domain: 'evil.example' })).data.error).toMatch(/another website/);
        expect((await link(BUYER, buyer, { ts: Math.floor(Date.now() / 1000) - 3600 })).data.error).toMatch(/expired/);
        const { data } = await call(BUYER, 'GET', '/api/proof/payload');
        const proof = tonProof(buyer, data.payload);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof })).status).toBe(200);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof })).data.error).toMatch(/expired/);
    });

    it("refuses a code issued to another Telegram user", async () => {
        const { data } = await call(STRANGER, 'GET', '/api/proof/payload');
        const r = await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof: tonProof(buyer, data.payload) });
        expect(r.status).toBe(400);
    });

    it('refuses the wrong network and wallets that are not active', async () => {
        const { data } = await call(BUYER, 'GET', '/api/proof/payload');
        const r = await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof: tonProof(buyer, data.payload), network: '-3' });
        expect(r.data.error).toMatch(/switch your wallet to mainnet/);
        const ghost = await wallet('ee');
        expect((await link(BUYER, ghost)).data.error).toMatch(/not active/);
    });

    it('the proof check itself rejects a tampered payload or address', async () => {
        const p = tonProof(buyer, 'abc');
        const key = buyer.kp.publicKey.toString('hex');
        await expect(verifyTonProof({ address: buyer.raw, proof: p, publicKeyHex: key, expectedDomain: DOMAIN })).resolves.toBeUndefined();
        await expect(verifyTonProof({ address: buyer.raw, proof: { ...p, payload: 'abd' }, publicKeyHex: key, expectedDomain: DOMAIN })).rejects.toThrow();
        await expect(verifyTonProof({ address: seller.raw, proof: p, publicKeyHex: key, expectedDomain: DOMAIN })).rejects.toThrow();
        await expect(verifyTonProof({ address: buyer.raw, proof: { ...p, signature: 'AAAA' }, publicKeyHex: key, expectedDomain: DOMAIN })).rejects.toThrow();
    });

    it('moving a wallet to a new Telegram account waits 24 hours, then releases the old link', async () => {
        expect((await link(BUYER, buyer)).status).toBe(200);
        const first = await link(STRANGER, buyer);
        expect(first.status).toBe(409);
        expect(first.data.code).toBe('wallet-moving');
        expect((await call(BUYER, 'GET', '/api/me')).data.wallet).not.toBeNull();
        const real = Date.now();
        jest.spyOn(Date, 'now').mockImplementation(() => real + 25 * 3600 * 1000);
        try {
            expect((await link(STRANGER, buyer)).status).toBe(200);
            expect((await call(BUYER, 'GET', '/api/me')).data.wallet).toBeNull();
        } finally { jest.restoreAllMocks(); }
    });
});

describe('chat server: who can open and read a chat', () => {
    it('buyer and seller can talk; the seller comes from the blockchain', async () => {
        const id = await readyChat();
        const sent = await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'Hi, would you take 40 GRAM?' });
        expect(sent.status).toBe(200);
        const s = await call(SELLER, 'GET', `/api/chats/${id}`);
        expect(s.status).toBe(200);
        expect(s.data.role).toBe('seller');
        expect(s.data.other).toBe(buyer.addr.toString({ bounceable: false }));
        expect(s.data.messages.map((m: any) => m.text)).toEqual(['Hi, would you take 40 GRAM?']);
        expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: '45 and it is yours' })).status).toBe(200);
        const b = await call(BUYER, 'GET', `/api/chats/${id}`);
        expect(b.data.messages.map((m: any) => [m.mine, m.text])).toEqual([[true, 'Hi, would you take 40 GRAM?'], [false, '45 and it is yours']]);
        expect(b.data.theyReadUpTo).toBe(2);
    });

    it('a stranger cannot read, write, block, report or verify a chat', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'secret' });
        for (const [m, p] of [['GET', ''], ['POST', '/messages'], ['POST', '/block'], ['POST', '/report'], ['GET', '/verify']]) {
            const r = await call(STRANGER, m, `/api/chats/${id}${p}`, m === 'POST' ? { text: 'x' } : undefined);
            expect(r.status).toBe(404);
            expect(JSON.stringify(r.data)).not.toContain('secret');
        }
        expect((await call(STRANGER, 'GET', '/api/chats')).data.chats).toEqual([]);
        // A user without a linked wallet can't see anything either.
        expect((await call(4242, 'GET', `/api/chats/${id}`)).status).toBe(403);
    });

    it('nobody can pick the seller: a chat is always with the item\'s real owner', async () => {
        await readyChat();
        // The stranger asks about the same item: the chat is with the seller, not with anyone they name.
        const r = await call(STRANGER, 'POST', '/api/chats', { item: item.toString(), seller: buyer.raw });
        expect(r.status).toBe(200);
        expect(r.data.other).toBe(seller.addr.toString({ bounceable: false }));
        expect(r.data.role).toBe('buyer');
    });

    it('one chat per item, seller and buyer', async () => {
        const id = await readyChat();
        const again = await call(BUYER, 'POST', '/api/chats', { item: item.toRawString() });
        expect(again.data.id).toBe(id);
        expect((db.prepare('SELECT COUNT(*) AS n FROM chats').get() as any).n).toBe(1);
    });

    it('the seller sees a chat only once the buyer has written', async () => {
        const id = await readyChat();
        expect((await call(SELLER, 'GET', '/api/chats')).data.chats).toEqual([]);
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hello' });
        const list = (await call(SELLER, 'GET', '/api/chats')).data.chats;
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ id, unread: 1, role: 'seller', preview: 'hello' });
        await call(SELLER, 'GET', `/api/chats/${id}`);
        expect((await call(SELLER, 'GET', '/api/chats')).data.chats[0].unread).toBe(0);
    });

    it('refuses items that are not real, not ours to chat about, or your own', async () => {
        await readyChat();
        const fakeItem = addItem('f1', seller.addr, 8n, COLLECTION, false); // claims the collection, collection disagrees
        expect((await call(BUYER, 'POST', '/api/chats', { item: fakeItem.toString() })).data.error).toMatch(/does not confirm/);
        const other = addItem('f2', seller.addr, 9n, OTHER_COLLECTION);
        expect((await call(BUYER, 'POST', '/api/chats', { item: other.toString() })).data.error).toMatch(/items Twinseal supports/);
        expect((await call(BUYER, 'POST', '/api/chats', { item: addr('f3').toString() })).data.error).toMatch(/Could not find/);
        expect((await call(BUYER, 'POST', '/api/chats', { item: 'nonsense' })).data.error).toMatch(/Not a valid/);
        expect((await call(SELLER, 'POST', '/api/chats', { item: item.toString() })).data.error).toMatch(/your own item/);
    });

    it('chat ids that are not ours look the same as ones that do not exist', async () => {
        await readyChat();
        expect((await call(STRANGER, 'GET', '/api/chats/' + '0'.repeat(24))).status).toBe(404);
        expect((await call(STRANGER, 'GET', '/api/chats/not-an-id')).status).toBe(404);
    });
});

describe('chat server: safety', () => {
    it('block stops messages both ways until unblocked; report is stored', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'pay me outside the app' });
        expect((await call(SELLER, 'POST', `/api/chats/${id}/block`, {})).status).toBe(200);
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hello?' })).status).toBe(403);
        expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' })).data.error).toMatch(/You blocked/);
        // A blocked buyer can't start a new chat with this seller about another item.
        const item2 = addItem('d2', seller.addr, 10n);
        expect((await call(BUYER, 'POST', '/api/chats', { item: item2.toString() })).status).toBe(403);
        expect((await call(SELLER, 'POST', `/api/chats/${id}/report`, { reason: 'asked to pay outside' })).status).toBe(200);
        expect((db.prepare('SELECT reporter, reason FROM reports').get() as any)).toMatchObject({ reporter: seller.raw, reason: 'asked to pay outside' });
        expect((await call(SELLER, 'POST', `/api/chats/${id}/unblock`, {})).status).toBe(200);
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'sorry' })).status).toBe(200);
    });

    it('kill switch stops new chats and messages, reading still works', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'before' });
        env.CHAT_PAUSED = '1';
        const r = await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'after' });
        expect(r.status).toBe(503);
        expect(r.data.error).toMatch(/trades are not affected/);
        expect((await call(STRANGER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(503);
        const read = await call(SELLER, 'GET', `/api/chats/${id}`);
        expect(read.data.messages).toHaveLength(1);
        expect(read.data.paused).toBe(true);
        expect((await call(null, 'GET', '/health')).data.paused).toBe(true);
    });

    it('limits: empty, too long, too fast, too many new chats', async () => {
        const id = await readyChat();
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: '   ' })).status).toBe(400);
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'x'.repeat(2001) })).status).toBe(400);
        env.MAX_MESSAGES_PER_MINUTE = '3';
        for (let i = 0; i < 3; i++) expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'm' + i })).status).toBe(200);
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'one more' })).status).toBe(429);
        env.MAX_NEW_CHATS_PER_DAY = '1';
        const item3 = addItem('d3', seller.addr, 11n);
        expect((await call(BUYER, 'POST', '/api/chats', { item: item3.toString() })).status).toBe(429);
    });

    it('messages are stored encrypted, and links are flagged', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'see https://twlnseal.example/claim' });
        const row = db.prepare('SELECT ciphertext FROM messages').get() as any;
        expect(row.ciphertext).not.toContain('twlnseal');
        expect((await call(SELLER, 'GET', `/api/chats/${id}`)).data.messages[0].hasLink).toBe(true);
    });

    it('the hash chain detects a changed or deleted message', async () => {
        const id = await readyChat();
        for (const t of ['a', 'b', 'c']) await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: t });
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify`)).data).toMatchObject({ ok: true, count: 3 });
        const second = db.prepare('SELECT * FROM messages WHERE seq = 2').get() as any;
        db.prepare('UPDATE messages SET from_wallet = ? WHERE seq = 2').run(seller.raw);
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify`)).data.ok).toBe(false);
        db.prepare('UPDATE messages SET from_wallet = ? WHERE seq = 2').run(second.from_wallet);
        db.prepare('DELETE FROM messages WHERE seq = 2').run();
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify`)).data).toMatchObject({ ok: false, problem: 'Message 2 is missing or out of place' });
    });

    it('only the Twinseal app can call the server from a browser', async () => {
        const ok = await call(null, 'GET', '/health');
        expect(ok.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
        const bad = await call(null, 'GET', '/health', undefined, { Origin: 'https://evil.example' });
        expect(bad.headers.get('Access-Control-Allow-Origin')).toBeNull();
    });

    it('address parsing accepts any wallet form and nothing else', () => {
        expect(rawAddress(buyer.addr.toString())).toBe(buyer.raw);
        expect(rawAddress(buyer.addr.toString({ bounceable: false }))).toBe(buyer.raw);
        expect(rawAddress(buyer.raw)).toBe(buyer.raw);
        expect(() => rawAddress('UQ' + 'A'.repeat(46))).toThrow();
        expect(() => rawAddress('')).toThrow();
    });
});

// ---------- security review, 11 Dec 2026 (Claude + ChatGPT, Gemini, Grok, DeepSeek) ----------
// Each test is an attack or a leak found in the review; it failed (or could not be written) before the fix.
describe('chat server: security review 11 Dec 2026', () => {
    const quiet = () => jest.spyOn(console, 'log').mockImplementation(() => {});
    const count = (sql: string, ...args: any[]) => (db.prepare(sql).get(...args) as any).n as number;
    const settle = () => new Promise((r) => setTimeout(r, 20));
    afterEach(() => { jest.restoreAllMocks(); server = plainServer; sent.length = 0; });

    it('login data works in the Authorization header; nothing is saved about someone who only looks', async () => {
        const viaHeader = await call(null, 'GET', '/api/me', undefined, { Authorization: `tma ${initData(BUYER)}` });
        expect(viaHeader.status).toBe(200);
        expect(viaHeader.data.wallet).toBeNull();
        await call(STRANGER, 'GET', '/api/chats');
        const set = await call(BUYER, 'POST', '/api/settings', { alerts: false });
        expect(set.status).toBe(403);
        expect(set.data.code).toBe('no-wallet');
        expect(count('SELECT COUNT(*) AS n FROM users')).toBe(0);
        expect(count('SELECT COUNT(*) AS n FROM settings')).toBe(0);
        // Error logs never show the bot token.
        expect(redact('POST https://api.telegram.org/bot123456:AAH-secret_part/sendMessage failed')).toBe('POST https://api.telegram.org/bot<hidden>/sendMessage failed');
    });

    it('browsers may send the Authorization header, and their pre-check is cached', async () => {
        const res = await server.fetch(new Request('https://chat.example/api/chats', { method: 'OPTIONS', headers: { Origin: ORIGIN, 'Access-Control-Request-Headers': 'authorization' } }), env);
        expect(res.status).toBe(204);
        expect(res.headers.get('Access-Control-Allow-Headers')).toMatch(/Authorization/);
        expect(res.headers.get('Access-Control-Max-Age')).toBe('7200');
    });

    it('"read" ticks cover only messages really delivered, and never go back', async () => {
        const id = await readyChat();
        for (const text of ['one', 'two', 'three']) await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text });
        const theyRead = async () => (await call(BUYER, 'GET', `/api/chats/${id}`)).data.theyReadUpTo;
        await call(SELLER, 'GET', `/api/chats/${id}?after=999999`); // a made-up position delivers nothing
        expect(await theyRead()).toBe(0);
        await call(SELLER, 'GET', `/api/chats/${id}?after=2`); // skipping the older messages doesn't mark them read
        expect(await theyRead()).toBe(0);
        await call(SELLER, 'GET', `/api/chats/${id}`);
        expect(await theyRead()).toBe(3);
        await call(SELLER, 'GET', `/api/chats/${id}?after=999999`);
        expect(await theyRead()).toBe(3);
        // The usual refresh goes on from where the person read: new messages are marked read.
        for (const text of ['four', 'five']) await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text });
        await call(SELLER, 'GET', `/api/chats/${id}?after=4`); // skips "four": no
        expect(await theyRead()).toBe(3);
        await call(SELLER, 'GET', `/api/chats/${id}?after=3`);
        expect(await theyRead()).toBe(5);
    });

    it('many messages at once cannot get past the per-minute limit', async () => {
        const id = await readyChat();
        env.MAX_MESSAGES_PER_MINUTE = '3';
        const results = await Promise.all(Array.from({ length: 10 }, (_, i) => call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'spam ' + i })));
        expect(results.filter((r) => r.status === 200)).toHaveLength(3);
        expect(count('SELECT COUNT(*) AS n FROM messages')).toBe(3);
    });

    it('many new chats at once cannot get past the daily limit', async () => {
        await readyChat(); // one chat today already
        env.MAX_NEW_CHATS_PER_DAY = '3';
        const items = ['e1', 'e2', 'e3', 'e4', 'e5'].map((b, i) => addItem(b, seller.addr, 100n + BigInt(i)));
        const results = await Promise.all(items.map((it) => call(BUYER, 'POST', '/api/chats', { item: it.toString() })));
        expect(results.filter((r) => r.status === 200)).toHaveLength(2);
        expect(count('SELECT COUNT(*) AS n FROM chats')).toBe(3);
    });

    it('sign-in codes: 10 per 15 minutes per Telegram account', async () => {
        for (let i = 0; i < 10; i++) expect((await call(BUYER, 'GET', '/api/proof/payload')).status).toBe(200);
        expect((await call(BUYER, 'GET', '/api/proof/payload')).status).toBe(429);
        expect((await call(SELLER, 'GET', '/api/proof/payload')).status).toBe(200); // nobody else is affected
    });

    it('a junk wallet proof never costs a blockchain read', async () => {
        chainReads.length = 0;
        const { data } = await call(BUYER, 'GET', '/api/proof/payload');
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof: tonProof(buyer, data.payload, { domain: 'evil.example' }) })).status).toBe(400);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof: tonProof(buyer, data.payload, { ts: 1 }) })).status).toBe(400);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: 'not an address', proof: tonProof(buyer, data.payload) })).status).toBe(400);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof: tonProof(buyer, 'made-up-code') })).status).toBe(400);
        expect(chainReads).toEqual([]);
    });

    it("a block also covers the blocked person's other wallets", async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' });
        expect((await call(SELLER, 'POST', `/api/chats/${id}/block`)).status).toBe(200);
        const second = await wallet('ab');
        pubkeys.set(second.raw, second.kp.publicKey.toString('hex'));
        expect((await link(BUYER, second)).status).toBe(200);
        expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(403);
        expect((await call(SELLER, 'POST', `/api/chats/${id}/unblock`)).status).toBe(200);
        expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(200);
        // Block changes are counted per Telegram account, so switching wallets doesn't reset the count.
        expect(count('SELECT n FROM limits WHERE key = ?', `blk:${SELLER}`)).toBe(2);
        expect(count("SELECT COUNT(*) AS n FROM limits WHERE key LIKE 'blk:%' AND key != ?", `blk:${SELLER}`)).toBe(0);
    });

    it('one Telegram account can confirm at most 3 different wallets a day', async () => {
        const ws = await Promise.all(['a1', 'a2', 'a3', 'a4'].map((b) => wallet(b)));
        for (const w of ws) pubkeys.set(w.raw, w.kp.publicKey.toString('hex'));
        for (const w of ws.slice(0, 3)) expect((await link(STRANGER, w)).status).toBe(200);
        expect((await link(STRANGER, ws[3])).status).toBe(429);
        expect((await link(STRANGER, ws[2])).status).toBe(200); // confirming the current wallet again is fine
    });

    it('a wallet moves to another Telegram account only after 24 hours; the first account is told and can stop it', async () => {
        server = alertServer;
        expect((await link(BUYER, buyer)).status).toBe(200);
        const ask = await link(STRANGER, buyer);
        expect(ask.status).toBe(409);
        expect(ask.data.code).toBe('wallet-moving');
        await settle();
        expect(sent.map((m) => m.body.chat_id)).toEqual([BUYER]);
        expect(sent[0].body.text).toMatch(/Security notice/);
        expect((await call(BUYER, 'GET', '/api/me')).data.moveAsked).toBe(true);
        expect((await link(STRANGER, buyer)).data.error).toMatch(/in about 24 hours/);
        // The first account confirms its wallet again: the move is cancelled.
        expect((await link(BUYER, buyer)).status).toBe(200);
        expect((await call(BUYER, 'GET', '/api/me')).data.moveAsked).toBe(false);
        const real = Date.now();
        jest.spyOn(Date, 'now').mockImplementation(() => real + 25 * 3600 * 1000);
        expect((await link(STRANGER, buyer)).status).toBe(409); // a new request: a new 24 hours
        expect((await call(BUYER, 'GET', '/api/me')).data.wallet).toBe(buyer.addr.toString({ bounceable: false }));
        expect(count('SELECT COUNT(*) AS n FROM pending_links')).toBe(1);
        await cleanup(env, Math.floor(Date.now() / 1000) + 9 * 86400);
        expect(count('SELECT COUNT(*) AS n FROM pending_links')).toBe(0);
    });

    it('a wallet move and a "Confirm again" at the same moment never leave two holders', async () => {
        expect((await link(BUYER, buyer)).status).toBe(200);
        expect((await link(STRANGER, buyer)).status).toBe(409);
        const real = Date.now();
        jest.spyOn(Date, 'now').mockImplementation(() => real + 25 * 3600 * 1000);
        const [mover, holder] = await Promise.all([link(STRANGER, buyer), link(BUYER, buyer)]);
        const holders = db.prepare('SELECT tg_id FROM users WHERE wallet = ?').all(buyer.raw).map((r: any) => r.tg_id);
        expect(holders).toHaveLength(1);
        expect([mover.status, holder.status].filter((x) => x === 200)).toHaveLength(1);
        expect(holders[0]).toBe(mover.status === 200 ? STRANGER : BUYER);
        // Any move request left over belongs to the account that lost, and it starts a new 24 hours.
        const loser = holders[0] === STRANGER ? BUYER : STRANGER;
        for (const r of db.prepare('SELECT tg_id FROM pending_links').all() as any[]) expect(r.tg_id).toBe(loser);
    });

    it('a seller who no longer holds the item cannot write; the buyer still can', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'is it still for sale?' });
        const info = nfts.get(item.toRawString())!;
        const holdsNow = async (owner: Address) => { nfts.set(item.toRawString(), { ...info, owner }); db.prepare('DELETE FROM holds').run(); };
        try {
            await holdsNow(stranger.addr); // sold or given to someone else
            const r = await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'yes, pay me directly' });
            expect(r.status).toBe(403);
            expect(r.data.code).toBe('not-holder');
            expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hello?' })).status).toBe(200);
            // In someone else's Twinseal listing: no. In the seller's own listing: yes.
            const theirs = contractAddress(0, await Sale.init(REGISTRY, 5n, { $$type: 'SaleConfig', seller: stranger.addr, nft: item, collection: COLLECTION, price: 1n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: stranger.addr, feeWallet: stranger.addr, maxPrice: 1n }));
            const ownCfg = { $$type: 'SaleConfig' as const, seller: seller.addr, nft: item, collection: COLLECTION, price: 1n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: seller.addr, feeWallet: seller.addr, maxPrice: 1n };
            const own = contractAddress(0, await Sale.init(REGISTRY, 6n, ownCfg));
            const theirCfg = { ...ownCfg, seller: stranger.addr, royaltyAddr: stranger.addr, feeWallet: stranger.addr };
            for (const [a, id_, cfg] of [[theirs, 5n, theirCfg], [own, 6n, ownCfg]] as const) {
                codes.set(a.toRawString(), SALE_CODE_HASH);
                sales.set(a.toRawString(), { $$type: 'SaleState', registry: REGISTRY, id: id_, cfg, deployed: true, active: true, closed: false, nftTo: null, price: 1n });
            }
            await holdsNow(theirs);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(403);
            await holdsNow(own);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'listed it' })).status).toBe(200);
            // In a genuine Twinseal private deal between these two people: still the seller.
            const dealCfg = {
                $$type: 'DealConfig' as const, seller: seller.addr, buyer: buyer.addr, nft: item, collection: COLLECTION, price: 1n,
                fee: 0n, royaltyBps: 0n, royaltyAddr: seller.addr, feeWallet: seller.addr, expiry: 0n,
            };
            const dealState = (cfg: typeof dealCfg): DealState => ({
                $$type: 'DealState', registry: REGISTRY, id: 9n, cfg, deployed: true, sellerDeposited: true,
                buyerCommitted: false, buyerPaid: false, closed: false, nftTo: null, buyerExtra: 0n,
            });
            const putDeal = async (at: Address, cfg: typeof dealCfg) => { codes.set(at.toRawString(), DEAL_CODE_HASH); deals.set(at.toRawString(), dealState(cfg)); await holdsNow(at); };
            await putDeal(contractAddress(0, await Deal.init(REGISTRY, 9n, dealCfg)), dealCfg);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'deal started' })).status).toBe(200);
            // A deal with someone else, or a hand-made copy of our deal contract: no.
            const withOther = { ...dealCfg, buyer: stranger.addr };
            await putDeal(contractAddress(0, await Deal.init(REGISTRY, 9n, withOther)), withOther);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(403);
            await putDeal(addr('df'), dealCfg);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(403);
            // A finished or cancelled deal that still holds the item (on its way out): no (Grok, DeepSeek, round 4).
            const dealAt = contractAddress(0, await Deal.init(REGISTRY, 9n, dealCfg));
            await putDeal(dealAt, dealCfg);
            deals.set(dealAt.toRawString(), { ...dealState(dealCfg), closed: true, nftTo: buyer.addr });
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(403);
            // An offer, even a genuine one from this buyer: no. It holds the item only while passing it on,
            // and it doesn't record who accepted it (DeepSeek, round 4).
            const offerCfg = {
                $$type: 'OfferConfig' as const, buyer: buyer.addr, nft: item, collection: COLLECTION, price: 1n,
                feeBps: 0n, royaltyBps: 0n, royaltyAddr: seller.addr, feeWallet: seller.addr, expiry: 0n,
            };
            const offerInit = await Offer.init(REGISTRY, 3n, offerCfg);
            const offer = contractAddress(0, offerInit);
            codes.set(offer.toRawString(), offerInit.code.hash().toString('hex'));
            await holdsNow(offer);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(403);
            // Trade done, the buyer has it: still fine to say thanks.
            await holdsNow(buyer.addr);
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'thanks!' })).status).toBe(200);
            // The answer is reused for a few minutes, so a busy chat costs few blockchain reads.
            chainReads.length = 0;
            expect((await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'one more' })).status).toBe(200);
            expect(chainReads).toEqual([]);
        } finally { nfts.set(item.toRawString(), info); }
    });

    it('new chats start only from a genuine Twinseal listing (unless CHAT_ANY_ITEM = "1")', async () => {
        delete env.CHAT_ANY_ITEM;
        await link(SELLER, seller);
        await link(BUYER, buyer);
        const unlisted = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        expect(unlisted.status).toBe(400);
        expect(unlisted.data.code).toBe('not-listed');
        const { nft, sale } = await listItem('d1', seller.addr, 200n);
        const r = await call(BUYER, 'POST', '/api/chats', { item: nft.toString() });
        expect(r.status).toBe(200);
        expect(r.data.listing).toBe(sale.toString({ bounceable: false }));
        expect(r.data.other).toBe(seller.addr.toString({ bounceable: false }));
        // A copy of our contract under another registry is not a listing.
        const fake = await listItem('d2', seller.addr, 201n, addr('12'));
        expect((await call(BUYER, 'POST', '/api/chats', { item: fake.nft.toString() })).status).toBe(400);
        // A chat that exists can always be reopened, listed or not.
        env.CHAT_ANY_ITEM = '1';
        const old = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        delete env.CHAT_ANY_ITEM;
        expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).data.id).toBe(old.data.id);
    });

    it('when the blockchain cannot be read the answer is "try again", and nothing is created', async () => {
        quiet();
        let down = false;
        const flaky: ChainReads = { ...fakeReads, nftData: async (a) => { if (down) throw new ChainUnavailable(); return fakeReads.nftData(a); } };
        server = createServer(() => flaky);
        await link(SELLER, seller);
        await link(BUYER, buyer);
        down = true;
        const r = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        expect(r.status).toBe(503);
        expect(r.data.code).toBe('chain-unavailable');
        expect(count('SELECT COUNT(*) AS n FROM chats')).toBe(0);
        // The toncenter reader: a contract's own answer means "not there"; a network failure is never an answer.
        const answered = clientReads({ runMethod: async () => { throw new Error('Unable to execute get method. Got exit_code: -13'); } } as any);
        await expect(answered.nftData(item)).resolves.toBeNull();
        const broken = clientReads({ runMethod: async () => { throw new Error('fetch failed'); } } as any);
        await expect(broken.nftData(item)).rejects.toBeInstanceOf(ChainUnavailable);
    }, 30000);

    it('message text: direction tricks are removed; links, wallet addresses and .ton names are flagged', async () => {
        expect(cleanText('price 100‮0 GRAM')).toBe('price 1000 GRAM');
        expect(cleanText('a\r\nb\u0007c\n\n\n\n\nd')).toBe('a\nbc\n\n\nd');
        expect(cleanText('\u{1F468}‍\u{1F469}‍\u{1F467} ok')).toBe('\u{1F468}‍\u{1F469}‍\u{1F467} ok'); // joined emoji survive
        for (const t of ['see https://x.example', 'ton://transfer/abc', 'tg://resolve?domain=x', 't​.me/scam', 'ｔ.ｍｅ/scam', 'www.example.org', 'go to evil.xyz now']) {
            expect([t, messageFlags(t).hasLink]).toEqual([t, true]);
        }
        const friendlyAddr = buyer.addr.toString({ bounceable: false });
        for (const t of [`pay ${friendlyAddr}`, `send to ${buyer.raw}`, 'send it to alice.ton']) {
            expect([t, messageFlags(t).hasAddress]).toEqual([t, true]);
        }
        for (const t of ['e.g. 1.5 GRAM', 'my @username', 'deal at 12.30', 'UQ' + 'A'.repeat(46)]) {
            expect([t, messageFlags(t)]).toEqual([t, { hasLink: false, hasAddress: false }]);
        }
        const id = await readyChat();
        const r = await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: `pay here ${friendlyAddr}` });
        expect(r.data.hasAddress).toBe(true);
        expect((await call(SELLER, 'GET', `/api/chats/${id}`)).data.messages[0].hasAddress).toBe(true);
    });

    it('a request body over 16 KB is refused, announced or not', async () => {
        const id = await readyChat();
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'x'.repeat(20000) })).status).toBe(413);
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' }, { 'Content-Length': '999999' })).status).toBe(413);
        // Sent in pieces with no size announced: reading stops at the limit instead of taking it all in
        // (whole-system review, 13 Dec 2026).
        let pulled = 0;
        const piece = new TextEncoder().encode('x'.repeat(16_000));
        const endless = new ReadableStream<Uint8Array>({ pull(c) { pulled++; if (pulled > 1000) c.close(); else c.enqueue(piece); } });
        const res = await server.fetch(new Request(`https://chat.example/api/chats/${id}/messages`, {
            method: 'POST', body: endless, duplex: 'half',
            headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Init-Data': initData(BUYER) },
        } as any), env);
        expect(res.status).toBe(413);
        expect(pulled).toBeLessThan(10);
    });

    it('reports: one per chat per person per day, and the owner gets a note without the chat text', async () => {
        server = alertServer;
        env.REPORTS_TO = '777';
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'pay me at evil.example' });
        await settle();
        sent.length = 0;
        expect((await call(SELLER, 'POST', `/api/chats/${id}/report`, { reason: 'scam link' })).status).toBe(200);
        expect((await call(SELLER, 'POST', `/api/chats/${id}/report`, { reason: 'again' })).status).toBe(200);
        await settle();
        expect(count('SELECT COUNT(*) AS n FROM reports')).toBe(1);
        expect(sent.map((m) => m.body.chat_id)).toEqual([777]);
        expect(JSON.stringify(sent[0].body)).not.toMatch(/evil|scam/);
    });

    it('the chat list costs the same few database queries however many chats there are', async () => {
        env.MAX_CHAIN_READS_PER_ACCOUNT_MINUTE = '100'; // this test opens many chats in a few milliseconds
        await readyChat();
        const items = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'].map((b, i) => addItem(b, seller.addr, 300n + BigInt(i)));
        for (const it of items) {
            const c = await call(BUYER, 'POST', '/api/chats', { item: it.toString() });
            await call(BUYER, 'POST', `/api/chats/${c.data.id}/messages`, { text: 'hi there' });
        }
        dbQueries = 0;
        const list = await call(SELLER, 'GET', '/api/chats');
        expect(dbQueries).toBeLessThanOrEqual(3);
        expect(list.data.chats).toHaveLength(7); // the chat with no message yet is not shown to the seller
        expect(list.data.chats.every((c: any) => c.preview === 'hi there' && c.unread === 1)).toBe(true);
        expect((await call(BUYER, 'GET', '/api/chats')).data.chats).toHaveLength(8);
        // The app's refresh passes the newest time it has: unchanged chats come back without a preview (no decrypting).
        const newest = Math.max(...list.data.chats.map((c: any) => c.lastAt));
        const later = await call(SELLER, 'GET', `/api/chats?since=${newest + 1}`);
        expect(later.data.chats.map((c: any) => c.preview)).toEqual(Array(7).fill(null));
        expect(later.data.chats.every((c: any) => c.unread === 1)).toBe(true);
        expect((await call(SELLER, 'GET', `/api/chats?since=${newest}`)).data.chats.some((c: any) => c.preview === 'hi there')).toBe(true);
        expect(list.data.more).toBe(false);
        // Past 60 chats the list comes in pages of 60, newest first ("Show older chats" in the app).
        const t0 = Math.floor(Date.now() / 1000) - 3600;
        for (let i = 0; i < 60; i++) {
            db.prepare('INSERT INTO chats (id, nft, collection, seller, buyer, listing, created_at, last_at) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)')
                .run(`old${String(i).padStart(2, '0')}`, `0:${String(i).padStart(64, 'a')}`, '0:' + 'c'.repeat(64), seller.raw, buyer.raw, t0 - Math.floor(i / 2), t0 - Math.floor(i / 2));
        }
        dbQueries = 0;
        const big = await call(BUYER, 'GET', '/api/chats');
        expect(dbQueries).toBeLessThanOrEqual(3);
        expect(big.data.chats).toHaveLength(60);
        expect(big.data.more).toBe(true);
        expect(big.data.chats.slice(0, 8).every((c: any) => !c.id.startsWith('old'))).toBe(true); // newest first
        const rest = await call(BUYER, 'GET', `/api/chats?before=${encodeURIComponent(big.data.next)}`);
        expect(rest.data.more).toBe(false);
        const ids = [...big.data.chats, ...rest.data.chats].map((c: any) => c.id);
        expect(ids).toHaveLength(68); // every chat exactly once, even with two chats in the same second
        expect(new Set(ids).size).toBe(68);
        expect((await call(BUYER, 'GET', '/api/chats?before=nonsense')).status).toBe(400);
    });

    it('the history check is limited, goes page by page, and refuses a made-up starting point', async () => {
        const id = await readyChat();
        for (const text of ['a', 'b', 'c']) await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text });
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify`)).data).toMatchObject({ ok: true, count: 3, more: false });
        const head2 = (db.prepare('SELECT hash FROM messages WHERE chat_id = ? AND seq = 2').get(id) as any).hash;
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify?after=2&head=${head2}`)).data).toMatchObject({ ok: true, count: 3 });
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify?after=2&head=${'0'.repeat(64)}`)).data.ok).toBe(false);
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify?after=2`)).status).toBe(400);
        for (let i = 0; i < 6; i++) await call(SELLER, 'GET', `/api/chats/${id}/verify`);
        expect((await call(SELLER, 'GET', `/api/chats/${id}/verify`)).status).toBe(429);
    });

    it('chat-open requests are limited per Telegram account before any blockchain read', async () => {
        await readyChat();
        for (let i = 0; i < 29; i++) await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        chainReads.length = 0;
        expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(429);
        expect(chainReads).toEqual([]);
    });

    it('all blockchain reads together are capped per minute, for everyone; a check books what it may read and gives back the rest', async () => {
        const fixed = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(fixed);
        const shared = () => count("SELECT n FROM limits WHERE key = 'chain'");
        await readyChat(); // 3 wallet checks (1 read each) + 1 chat open (books 4; this item makes 3 reads)
        const used = shared();
        expect(used).toBe(3 * 1 + 3);
        // A real-looking item that does not exist: one read, the other 3 come back.
        chainReads.length = 0;
        expect((await call(BUYER, 'POST', '/api/chats', { item: addr('9e').toString() })).status).toBe(400);
        expect(chainReads).toEqual(['nft']);
        expect(shared()).toBe(used + 1);
        env.MAX_CHAIN_READS_PER_MINUTE = String(used + 1 + 4 + 2);
        expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(200); // books 4, uses 3
        expect(shared()).toBe(used + 1 + 3);
        const r = await call(STRANGER, 'POST', '/api/chats', { item: item.toString() }); // needs 4, only 3 left
        expect(r.status).toBe(503);
        expect(r.data.code).toBe('busy');
        expect(shared()).toBe(used + 1 + 3); // a refused check books nothing...
        expect(count('SELECT n FROM limits WHERE key = ?', `chain:${STRANGER}`)).toBe(1); // ...not even from its own account
        delete env.MAX_CHAIN_READS_PER_MINUTE;
    });

    it('retries of a failed blockchain read count against the same budget, and stop when it is used up', async () => {
        const fixed = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(fixed);
        let hooks: ReadHooks | undefined;
        server = createServer((_e, h) => { hooks = h; return fakeReads; });
        await readyChat();
        const used = count("SELECT n FROM limits WHERE key = 'chain'");
        const mine = () => count('SELECT n FROM limits WHERE key = ?', `chain:${BUYER}`); // the last check was BUYER's chat open
        const mine0 = mine();
        expect(await hooks!.beforeRetry!()).toBe(true); // the server's hook books one read per retry...
        expect(count("SELECT n FROM limits WHERE key = 'chain'")).toBe(used + 1);
        expect(mine()).toBe(mine0 + 1); // ...from everyone's budget and from the account's own (ChatGPT, round 5)
        env.MAX_CHAIN_READS_PER_MINUTE = String(used + 1);
        expect(await hooks!.beforeRetry!()).toBe(false);
        expect(mine()).toBe(mine0 + 1); // refused: the account's unit is given back
        delete env.MAX_CHAIN_READS_PER_MINUTE;
        env.MAX_CHAIN_READS_PER_ACCOUNT_MINUTE = String(mine0 + 1);
        expect(await hooks!.beforeRetry!()).toBe(false); // the account's own share is used up
        expect(count("SELECT n FROM limits WHERE key = 'chain'")).toBe(used + 1);
        delete env.MAX_CHAIN_READS_PER_ACCOUNT_MINUTE;
        // The toncenter reader asks before every extra try, and gives up when told to.
        quiet();
        let tries = 0;
        const busy = { runMethod: async () => { tries++; throw Object.assign(new Error('Too Many Requests'), { status: 429 }); } } as any;
        await expect(clientReads(busy, { waits: [0, 0], beforeRetry: async () => false }).nftData(item)).rejects.toBeInstanceOf(ChainUnavailable);
        expect(tries).toBe(1);
        tries = 0;
        let asked = 0;
        await expect(clientReads(busy, { waits: [0, 0], beforeRetry: async () => { asked++; return true; } }).nftData(item)).rejects.toBeInstanceOf(ChainUnavailable);
        expect([tries, asked]).toEqual([3, 2]);
    });

    it('"busy" does not use up the sign-in code', async () => {
        env.MAX_CHAIN_READS_PER_MINUTE = '0';
        const { data } = await call(BUYER, 'GET', '/api/proof/payload');
        const proof = tonProof(buyer, data.payload);
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof })).status).toBe(503);
        delete env.MAX_CHAIN_READS_PER_MINUTE;
        expect((await call(BUYER, 'POST', '/api/wallet/link', { address: buyer.raw, proof })).status).toBe(200);
    });

    it('decrypting is counted per Telegram account: long loads in a loop are limited, the usual refresh is not', async () => {
        const fixed = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(fixed);
        const id = await readyChat();
        env.MAX_MESSAGES_PER_MINUTE = '100';
        for (let i = 0; i < 51; i++) await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'm' + i });
        env.MAX_DECRYPTS_PER_HOUR = '160';
        for (let i = 0; i < 3; i++) expect((await call(SELLER, 'GET', `/api/chats/${id}`)).status).toBe(200); // 3 x 51 = 153
        const r = await call(SELLER, 'GET', `/api/chats/${id}`);
        expect(r.status).toBe(429);
        // The usual refresh (0 to 2 new messages) is not counted...
        for (const after of [49, 50, 51]) expect((await call(SELLER, 'GET', `/api/chats/${id}?after=${after}`)).status).toBe(200);
        // ...but any bigger page counts in full, so a loop of pages just under some threshold can't escape it.
        expect((await call(SELLER, 'GET', `/api/chats/${id}?after=48`)).status).toBe(200); // 3 more: 156
        expect((await call(SELLER, 'GET', `/api/chats/${id}?after=46`)).status).toBe(429);  // 5 more: over 160
        expect((await call(BUYER, 'GET', `/api/chats/${id}`)).status).toBe(200); // someone else is not affected
        delete env.MAX_DECRYPTS_PER_HOUR;
    });

    it('one Telegram account can use at most a quarter of the shared blockchain budget a minute', async () => {
        const fixed = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(fixed);
        await readyChat();
        const mine = () => count('SELECT n FROM limits WHERE key = ?', `chain:${BUYER}`);
        expect(mine()).toBe(1 + 3); // wallet check + chat open (3 real reads)
        // Text that is not an item address is refused before anything is booked.
        expect((await call(BUYER, 'POST', '/api/chats', { item: 'not-an-item' })).status).toBe(400);
        expect(mine()).toBe(4);
        // Each open books 4 and uses 3: 8 more fit under 30 (the last one starts at 25 + 4 = 29).
        for (let i = 0; i < 8; i++) expect((await call(BUYER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(200);
        expect(mine()).toBe(28);
        const shared = count("SELECT n FROM limits WHERE key = 'chain'");
        const r = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        expect(r.status).toBe(429);
        expect(count("SELECT n FROM limits WHERE key = 'chain'")).toBe(shared); // nothing taken from everyone's budget
        expect((await call(STRANGER, 'POST', '/api/chats', { item: item.toString() })).status).toBe(200); // others still fine
    });

    it('the app sends Telegram login data only where needed, in the Authorization header', async () => {
        const calls: { path: string; headers: Record<string, string> }[] = [];
        const fake = async (url: string, init: any) => {
            calls.push({ path: url.replace('https://chat.example', ''), headers: init.headers });
            return { status: 200, json: async () => ({ ok: true, testersOnly: false, wallet: null }) };
        };
        const c = chatClient('https://chat.example', () => 'signed-login', fake);
        expect(await chatAccess(c, true)).toBe('yes');
        expect(calls.map((x) => x.path)).toEqual(['/health']);
        expect(calls[0].headers.Authorization).toBeUndefined();
        await c.me();
        expect(calls[1].headers.Authorization).toBe('tma signed-login');
        // The chat list: the refresh asks only for changes; "Show older chats" asks for the next page.
        await c.list(1700000000);
        await c.list(0, '1700000000.ab12');
        expect(calls.slice(2).map((x) => x.path)).toEqual(['/api/chats?since=1700000000', '/api/chats?before=1700000000.ab12']);
    });

    it('the deal contract fingerprint matches the build', async () => {
        const z = addr('00');
        const d = await Deal.init(z, 0n, { $$type: 'DealConfig', seller: z, buyer: z, nft: z, collection: z, price: 0n, fee: 0n, royaltyBps: 0n, royaltyAddr: z, feeWallet: z, expiry: 0n });
        expect(d.code.hash().toString('hex')).toBe(DEAL_CODE_HASH);
    });
});

describe('chat server: listed items (real contracts in a sandbox)', () => {
    it('a genuine Twinseal listing makes its seller the chat seller; other registries are refused', async () => {
        const e = await setup();
        const { sale } = await createSale(e, toNano('5'));
        await transferNft(e.nft, e.seller, sale.address);
        const codeOf = async (a: Address) => {
            const st = (await e.chain.getContract(a)).accountState;
            return st?.type === 'active' && st.state.code ? st.state.code.hash().toString('hex') : null;
        };
        expect(await codeOf(sale.address)).toBe(await knownSaleCodeHash());
        expect(SALE_CODE_HASH).toBe(await knownSaleCodeHash());
        const reads: ChainReads = {
            nftData: async () => ({ index: 0n, collection: e.collection.address, owner: sale.address }),
            nftAddressByIndex: async () => e.nft.address,
            codeHash: codeOf,
            saleState: async (a) => e.chain.openContract(Sale.fromAddress(a)).getState(),
            dealState: async () => null,
            publicKey: async () => null,
        };
        const opts = { registry: e.market.address, collections: [e.collection.address] };
        const r = await resolveItem(reads, e.nft.address.toString(), opts);
        expect(r.seller).toBe(e.seller.address.toRawString());
        expect(r.listing).toBe(sale.address.toRawString());
        await expect(resolveItem(reads, e.nft.address.toString(), { ...opts, registry: e.stranger.address })).rejects.toThrow(ChainCheckError);
        // The "may the seller still write" check follows the same listing rules.
        const chat = { nft: e.nft.address.toRawString(), seller: e.seller.address.toRawString(), buyer: e.stranger.address.toRawString() };
        expect(await sellerStillHolds(reads, chat, e.market.address)).toBe(true);
        expect(await sellerStillHolds(reads, { ...chat, seller: e.stranger.address.toRawString(), buyer: addr('98').toRawString() }, e.market.address)).toBe(false);
        expect(await sellerStillHolds(reads, chat, e.stranger.address)).toBe(false);
        // A listing that holds a different item is refused.
        const other = addr('99');
        await expect(resolveItem({ ...reads, nftAddressByIndex: async () => other }, other.toString(), opts)).rejects.toThrow(ChainCheckError);
    });
});

// ---------- the app's chat client (app/src/chatCore.ts) talking to the real server code ----------

describe('chat server: blockchain reads retry', () => {
    const quiet = () => jest.spyOn(console, 'log').mockImplementation(() => {});
    it('retries "too many requests" and network errors, then succeeds', async () => {
        const log = quiet();
        let n = 0;
        const r = await readWithRetry('t', async () => { n++; if (n < 3) throw Object.assign(new Error('429'), { response: { status: 429 } }); return 'ok'; }, [1, 1]);
        expect(r).toBe('ok');
        expect(n).toBe(3);
        log.mockRestore();
    });
    it('gives up after 3 tries, and does not retry a real get-method answer or a 4xx', async () => {
        const log = quiet();
        let n = 0;
        await expect(readWithRetry('t', async () => { n++; throw new Error('offline'); }, [1, 1])).rejects.toThrow('offline');
        expect(n).toBe(3);
        n = 0;
        await expect(readWithRetry('t', async () => { n++; throw new Error('Unable to execute get method. Got exit_code: -13'); }, [1, 1])).rejects.toThrow();
        expect(n).toBe(1);
        n = 0;
        await expect(readWithRetry('t', async () => { n++; throw Object.assign(new Error('bad'), { response: { status: 400 } }); }, [1, 1])).rejects.toThrow();
        expect(n).toBe(1);
        log.mockRestore();
    });
});

describe('chat server: testers-only phase', () => {
    it('only listed Telegram accounts get in; nothing is stored about the others', async () => {
        env.TESTERS = ` ${BUYER}, ${SELLER} ,junk`;
        expect((await call(null, 'GET', '/health')).data.testersOnly).toBe(true);
        expect((await link(SELLER, seller)).status).toBe(200);
        expect((await link(BUYER, buyer)).status).toBe(200);
        const r = await call(STRANGER, 'GET', '/api/me');
        expect(r.status).toBe(403);
        expect(r.data).toEqual({ error: 'Chat is still being tested and is not open yet.', code: 'not-tester' });
        expect((await call(STRANGER, 'POST', '/api/chats', { item: item.toString() })).data.code).toBe('not-tester');
        expect((await call(STRANGER, 'GET', '/api/proof/payload')).status).toBe(403);
        expect(db.prepare('SELECT tg_id FROM users ORDER BY tg_id').all().map((u: any) => Number(u.tg_id))).toEqual([SELLER, BUYER]);
        // Testers chat normally.
        const c = await call(BUYER, 'POST', '/api/chats', { item: item.toString() });
        expect(c.status).toBe(200);
        expect((await call(BUYER, 'POST', `/api/chats/${c.data.id}/messages`, { text: 'hi' })).status).toBe(200);
        // A forged login is still refused as before, not told about the testers list.
        expect((await call(null, 'GET', '/api/me')).status).toBe(401);
    });

    it('no list (or an empty one) means chat is open to everyone', async () => {
        for (const v of [undefined, '', ' , ']) {
            env.TESTERS = v;
            expect((await call(null, 'GET', '/health')).data.testersOnly).toBe(false);
            expect((await call(STRANGER, 'GET', '/api/me')).status).toBe(200);
        }
    });

    it('the app hides chat only for people the server turns away', async () => {
        env.TESTERS = String(BUYER);
        const asUser = (user: number | null) => chatClient('https://chat.example/', () => (user === null ? '' : initData(user)), async (url, init) => {
            const res = await server.fetch(new Request(url, { ...init, headers: { ...init.headers, Origin: ORIGIN } }), env);
            return { status: res.status, json: () => res.json() };
        });
        expect(await chatAccess(asUser(BUYER), true)).toBe('yes');
        expect(await chatAccess(asUser(STRANGER), true)).toBe('no');
        expect(await chatAccess(asUser(null), false)).toBe('no'); // outside Telegram, testers phase: hidden
        env.TESTERS = '';
        expect(await chatAccess(asUser(STRANGER), true)).toBe('yes');
        expect(await chatAccess(asUser(null), false)).toBe('yes'); // open phase: shown, with "open inside Telegram"
        // Server down or other errors: chat stays visible so the person sees a clear error, not a vanished feature.
        const down = chatClient('https://chat.example/', () => '', async () => { throw new Error('offline'); });
        expect(await chatAccess(down, true)).toBe('yes');
    });
});

describe('app chat client against the chat server', () => {
    const asUser = (user: number | null) => chatClient('https://chat.example/', () => (user === null ? '' : initData(user)), async (url, init) => {
        const res = await server.fetch(new Request(url, { ...init, headers: { ...init.headers, Origin: ORIGIN } }), env);
        return { status: res.status, json: () => res.json() };
    });

    it('buyer opens a chat from the item, seller answers, stranger is refused with plain words', async () => {
        for (const [u, w] of [[SELLER, seller], [BUYER, buyer], [STRANGER, stranger]] as const) expect((await link(u, w)).status).toBe(200);
        const b = asUser(BUYER), s = asUser(SELLER), x = asUser(STRANGER);
        expect((await b.me()).wallet).toBe(buyer.addr.toString({ bounceable: false }));
        const chat = await b.open(item.toString());
        expect(chat.role).toBe('buyer');
        await b.send(chat.id, 'Is 40 GRAM ok?');
        const list = await s.list();
        expect(list.chats[0]).toMatchObject({ id: chat.id, role: 'seller', unread: 1 });
        const seen = await s.get(chat.id);
        expect(seen.messages.map((m) => m.text)).toEqual(['Is 40 GRAM ok?']);
        const r = await s.send(chat.id, 'Make it 45');
        // Polling with ?after= returns only the new message.
        const fresh = await b.get(chat.id, 1);
        expect(fresh.messages.map((m) => m.seq)).toEqual([r.seq]);
        await expect(x.get(chat.id)).rejects.toThrow('Chat not found');
        await expect(x.send(chat.id, 'hi')).rejects.toThrow('Chat not found');
        await expect(asUser(null).list()).rejects.toThrow('Open Twinseal from Telegram');
        await b.block(chat.id);
        await expect(s.send(chat.id, 'hello?')).rejects.toBeInstanceOf(ChatError);
        await b.report(chat.id, 'test');
        await b.unblock(chat.id);
    });

    it('helpers: chat links, merging new messages, error wording', () => {
        expect(chatIdFromStart('chat_0123456789abcdef01234567')).toBe('0123456789abcdef01234567');
        expect(chatIdFromStart('chat_../../x')).toBeNull();
        expect(chatIdFromStart('deal_EQabc')).toBeNull();
        expect(chatIdFromStart(undefined)).toBeNull();
        expect(chatLink('TwinsealBot', 'ab')).toBe('https://t.me/TwinsealBot?startapp=chat_ab');
        const m = (seq: number) => ({ id: String(seq), seq, mine: false, text: 't' + seq, at: seq, hasLink: false });
        expect(mergeMessages([m(1), m(2)], [m(2), m(4), m(3)]).map((x) => x.seq)).toEqual([1, 2, 3, 4]);
        expect(chatErrorText(new ChatError(0, 'x'))).toMatch(/unreachable/);
        expect(chatErrorText(new ChatError(500, 'stack trace'))).toMatch(/problem on our side/);
        expect(chatErrorText(new ChatError(503, 'Chat is paused for maintenance. Your trades are not affected.'))).toMatch(/paused/);
        expect(chatErrorText(new ChatError(403, 'The seller does not accept chats from you'))).toBe('The seller does not accept chats from you');
        expect(chatErrorText(new Error('boom'))).toMatch(/unreachable/);
    });
});

describe('chat server: item 24 alerts, settings, clean-up, kill switch', () => {
    beforeEach(() => { server = alertServer; sent.length = 0; env.BOT_USERNAME = 'TwinsealBot'; });
    afterEach(() => { server = plainServer; });

    it('a new message alerts the other person once, with no message text, and a button into the chat', async () => {
        const id = await readyChat();
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'pay me at evil.example' })).status).toBe(200);
        expect(sent).toHaveLength(1);
        expect(sent[0].url).toBe(`https://api.telegram.org/bot${BOT}/sendMessage`);
        expect(sent[0].body.chat_id).toBe(SELLER);
        expect(JSON.stringify(sent[0].body)).not.toMatch(/evil/);
        expect(sent[0].body.reply_markup.inline_keyboard[0][0].url).toBe(`https://t.me/TwinsealBot?startapp=chat_${id}`);
        // A busy chat: no second alert within the gap, and never an alert to the sender.
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hello?' });
        expect(sent).toHaveLength(1);
        await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' });
        expect(sent).toHaveLength(2);
        expect(sent[1].body.chat_id).toBe(BUYER);
        // After the gap, alerts again.
        db.prepare('UPDATE alerts SET last_at = last_at - 3600').run();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'still there?' });
        expect(sent).toHaveLength(3);
    });

    it('each person can turn alerts off and on; the owner can turn them all off', async () => {
        const id = await readyChat();
        expect((await call(SELLER, 'GET', '/api/me')).data.alerts).toBe(true);
        expect((await call(SELLER, 'POST', '/api/settings', { alerts: false })).status).toBe(200);
        expect((await call(SELLER, 'GET', '/api/me')).data.alerts).toBe(false);
        expect((await call(SELLER, 'POST', '/api/settings', { alerts: 'no' })).status).toBe(400);
        expect((await call(null, 'POST', '/api/settings', { alerts: true })).status).toBe(401);
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'one' });
        expect(sent).toHaveLength(0);
        await call(SELLER, 'POST', '/api/settings', { alerts: true });
        env.ALERTS = '0';
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'two' });
        expect(sent).toHaveLength(0);
        env.ALERTS = '1';
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'three' });
        expect(sent).toHaveLength(1);
    });

    it('a failing Telegram call never loses the message', async () => {
        const broken = createServer(() => fakeReads, { fetch: async () => { throw new Error('telegram down'); } });
        server = broken;
        const id = await readyChat();
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'still saved' })).status).toBe(200);
        expect((await call(SELLER, 'GET', `/api/chats/${id}`)).data.messages[0].text).toBe('still saved');
    });

    it('kill switch: no new messages and no alerts', async () => {
        const id = await readyChat();
        env.CHAT_PAUSED = '1';
        expect((await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'x' })).status).toBe(503);
        expect(sent).toHaveLength(0);
    });

    it('quiet chats show as archived after ARCHIVE_DAYS, and a new message brings them back', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' });
        expect((await call(BUYER, 'GET', '/api/chats')).data.chats[0].archived).toBe(false);
        db.prepare('UPDATE chats SET last_at = last_at - 31 * 86400').run();
        expect((await call(BUYER, 'GET', '/api/chats')).data.chats[0].archived).toBe(true);
        const old = await call(SELLER, 'GET', `/api/chats/${id}`);
        expect(old.data.archived).toBe(true);
        expect(old.data.messages[0].text).toBe('hi'); // archived, not deleted
        await call(SELLER, 'POST', `/api/chats/${id}/messages`, { text: 'back' });
        expect((await call(BUYER, 'GET', '/api/chats')).data.chats[0].archived).toBe(false);
    });

    it('clean-up deletes chats after RETENTION_DAYS, keeps reported (up to REPORT_HOLD_DAYS) and recent ones', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'old chat' });
        const item2 = addItem('ee', seller.addr, 8n);
        const id2 = (await call(BUYER, 'POST', '/api/chats', { item: item2.toString() })).data.id;
        await call(BUYER, 'POST', `/api/chats/${id2}/messages`, { text: 'reported chat' });
        await call(SELLER, 'POST', `/api/chats/${id2}/report`, { reason: 'scam' });
        const t = Math.floor(Date.now() / 1000);
        env.REPORT_HOLD_DAYS = '400';
        expect((await cleanup(env, t)).chats).toBe(0); // nothing is old yet
        const later = t + 366 * 86400;
        expect((await cleanup(env, later)).chats).toBe(1);
        expect(db.prepare('SELECT id FROM chats').all().map((r: any) => r.id)).toEqual([id2]);
        expect((db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?').get(id) as any).n).toBe(0);
        expect((db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?').get(id2) as any).n).toBe(1);
        expect((db.prepare('SELECT COUNT(*) AS n FROM proof_payloads').get() as any).n).toBe(0);
        env.RETENTION_DAYS = '500';
        await call(BUYER, 'POST', `/api/chats/${id2}/messages`, { text: 'x' });
        expect((await cleanup(env, later)).chats).toBe(0);
        // A report holds its chat at most REPORT_HOLD_DAYS (default 180), so reporting can't keep a chat forever.
        delete env.RETENTION_DAYS;
        delete env.REPORT_HOLD_DAYS;
        expect((await cleanup(env, later)).chats).toBe(1);
        expect((db.prepare('SELECT COUNT(*) AS n FROM reports').get() as any).n).toBe(0);
        expect((db.prepare('SELECT COUNT(*) AS n FROM chats').get() as any).n).toBe(0);
    });

    it('clean-up removes old blocks once the wallet that blocked is no longer linked to anyone', async () => {
        const id = await readyChat();
        await call(BUYER, 'POST', `/api/chats/${id}/messages`, { text: 'hi' });
        await call(SELLER, 'POST', `/api/chats/${id}/block`);
        expect((db.prepare('SELECT COUNT(*) AS n FROM tg_blocks').get() as any).n).toBe(1);
        const t = Math.floor(Date.now() / 1000);
        await cleanup(env, t + 200 * 86400); // the seller is still linked: blocks stay
        expect((db.prepare('SELECT COUNT(*) AS n FROM blocks').get() as any).n).toBe(1);
        await cleanup(env, t + 400 * 86400); // chats and links older than a year are gone, so are the blocks
        expect((db.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n).toBe(0);
        expect((db.prepare('SELECT COUNT(*) AS n FROM blocks').get() as any).n).toBe(0);
        expect((db.prepare('SELECT COUNT(*) AS n FROM tg_blocks').get() as any).n).toBe(0);
    });
});
