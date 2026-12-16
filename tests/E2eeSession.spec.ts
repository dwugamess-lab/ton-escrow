// Item 60 (12 Dec 2026): locked messages end to end. Two people, two devices each, talking through the
// REAL chat server code (in-memory SQLite), with the other side's keys checked by the app itself.
// Fake keys and tokens only.
import { readFileSync } from 'node:fs';
import { createHmac, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Address } from '@ton/core';
import { keyPairFromSeed, sign, KeyPair } from '@ton/crypto';
import { createServer, Env, D1, D1Stmt } from '../chat-server/src/server';
import { makeDailyRoot } from '../chat-server/src/keys';
import { convertLegacy } from '../chat-server/src/server';
import { LEGACY_LABEL, openLegacy } from '../app/src/e2ee/legacy';
import { leafKey, mapRoot, verifyProof, checkLogAgainstRoot } from '../app/src/e2ee/keyroot';
import { ChainReads, NftInfo } from '../chat-server/src/chain';
import {
    AccountKey, DeviceKeys, deriveDeviceKeys, e2eeReady, fromB64, newAccountKey, newDeviceSeed, parseEnvelope, softSigner, toB64,
} from '../app/src/e2ee/core';
import { CERT_SECONDS, GENESIS, b64url, canonical, cancelSigMessage, entryHash, entrySigMessage, pairCommit, replayLog, walletPayload, webCryptoFns } from '../app/src/e2ee/keylog';
import { MAINNET_PROVIDERS, PeerEnv, noticeText } from '../app/src/e2ee/peer';
import { DeviceStore, LockedChat, ServerLockedRow, Transport, accountKeysFor } from '../app/src/e2ee/session';
import type { DeviceHandle } from '../app/src/e2ee/keystore';
import { PairApi, answerJoin, forgetHalves, joinCode, joinRows, pairNonce, startJoin } from '../app/src/e2ee/pairing';

function d1(db: DatabaseSync): D1 {
    const stmt = (sql: string, args: any[] = []): D1Stmt => ({
        bind: (...a: unknown[]) => stmt(sql, a as any[]),
        first: async () => (db.prepare(sql).get(...args) as any) ?? null,
        all: async () => ({ results: db.prepare(sql).all(...args) as any[] }),
        run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
    });
    return {
        prepare: (sql) => stmt(sql),
        batch: async (stmts) => { db.exec('BEGIN'); try { for (const s of stmts) await s.run(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; } },
    };
}

const BOT = '123456:FAKE-BOT-TOKEN-FOR-TESTS';
const DOMAIN = 'twinseal.pages.dev';
const ORIGIN = 'https://' + DOMAIN;
const CTX = { network: 'mainnet' as const, origin: ORIGIN };
const C = webCryptoFns();
const addr = (b: string) => Address.parseRaw('0:' + b.repeat(32));
const COLLECTION = addr('22');

function initData(userId: number): string {
    const f: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'q' + userId, user: JSON.stringify({ id: userId, first_name: 'U' }) };
    const check = Object.keys(f).sort().map((k) => `${k}=${f[k]}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(BOT).digest();
    return new URLSearchParams({ ...f, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}
type W = { addr: Address; raw: string; kp: KeyPair };
const wallet = (b: string): W => { const kp = keyPairFromSeed(createHash('sha256').update('seed' + b).digest()); const a = addr(b); return { addr: a, raw: a.toRawString(), kp }; };
function tonProof(w: W, payload: string) {
    const ts = Math.floor(Date.now() / 1000);
    const wc = Buffer.alloc(4); wc.writeInt32BE(0);
    const dl = Buffer.alloc(4); dl.writeUInt32LE(Buffer.byteLength(DOMAIN));
    const tsb = Buffer.alloc(8); tsb.writeBigUInt64LE(BigInt(ts));
    const msg = Buffer.concat([Buffer.from('ton-proof-item-v2/'), wc, w.addr.hash, dl, Buffer.from(DOMAIN), tsb, Buffer.from(payload)]);
    const full = Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), createHash('sha256').update(msg).digest()]);
    return { timestamp: ts, domain: { lengthBytes: Buffer.byteLength(DOMAIN), value: DOMAIN }, payload, signature: sign(createHash('sha256').update(full).digest(), w.kp.secretKey).toString('base64') };
}

const pubkeys = new Map<string, string>();
const nfts = new Map<string, NftInfo>();
const reads = {
    nftData: async (a: Address) => nfts.get(a.toRawString()) ?? null,
    nftAddressByIndex: async (_c: Address, i: bigint) => { for (const [raw, info] of nfts) if (info.index === i) return Address.parseRaw(raw); return null; },
    codeHash: async () => null, saleState: async () => null, dealState: async () => null,
    publicKey: async (a: Address) => pubkeys.get(a.toRawString()) ?? null,
    revocations: async () => onChainRevoked,
} as unknown as ChainReads;
/** Device keys the wallet "removed on-chain" (a wallet removal with one of these is instant, item 67 review H6). */
let onChainRevoked = new Map<string, number>();
const botSent: any[] = [];
const server = createServer(() => reads, { fetch: async (_u, init) => { botSent.push(JSON.parse(String(init.body))); return new Response('{"ok":true}'); } });

let db: DatabaseSync;
let env: Env;
async function call(user: number, method: string, path: string, body?: unknown) {
    const res = await server.fetch(new Request('https://chat.example' + path, {
        method, headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Init-Data': initData(user) }, body: body === undefined ? undefined : JSON.stringify(body),
    }), env);
    const data: any = await res.json().catch(() => null);
    return { status: res.status, data };
}

/** Public RPC, as the app reads it for wallet keys (toncenter + tonapi agree). */
const rpcFetch = async (url: string, init?: RequestInit) => {
    if (url.startsWith(MAINNET_PROVIDERS.toncenter)) {
        const k = pubkeys.get(JSON.parse(String(init!.body)).address);
        return Response.json({ ok: true, result: { exit_code: 0, stack: [['num', '0x' + k]] } });
    }
    const a = decodeURIComponent(url.split('/accounts/')[1].split('/')[0]);
    const k = pubkeys.get(a)!;
    return Response.json({ success: true, exit_code: 0, stack: [{ type: 'num', num: '0x' + k }], decoded: { public_key: k } });
};

function softDevice(k: DeviceKeys, sodium: any): DeviceHandle {
    return {
        kind: 'phone', signer: softSigner(k), boxPk: k.boxPk, createdAt: 0,
        openSeal: async (s) => sodium.crypto_box_seal_open(s, k.boxPk, k.boxSk),
        vault: { seal: async (x) => x, open: async (x) => x },
    };
}
function memStore(): DeviceStore & { m: Map<string, string> } {
    const m = new Map<string, string>();
    return { m, get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); } };
}

let sodium: any;
const pk = (k: Uint8Array) => b64url(k);
const now = () => Math.floor(Date.now() / 1000);

/** One person: Telegram account + wallet + devices + key log helpers. */
class Person {
    devices: DeviceKeys[] = [];
    account: AccountKey | null = null;
    gen = 0;
    constructor(public tg: number, public w: W) {}
    async log() { return (await call(this.tg, 'GET', '/api/keys/' + this.w.raw)).data; }
    async state() { const l = await this.log(); return replayLog('mainnet', this.w.raw, l.entries, C, async () => true); }
    private async step(obj: object, by: DeviceKeys | 'wallet') {
        const l = await this.log();
        const text = canonical({ v: 1, net: 'mainnet', wallet: this.w.raw, seq: l.seq + 1, prev: l.head ?? GENESIS, time: now(), ...obj });
        let auth: any;
        if (by === 'wallet') {
            const { data } = await call(this.tg, 'GET', '/api/keys/nonce');
            auth = { by: 'wallet', proof: tonProof(this.w, walletPayload(data.nonce, await entryHash(text, C))) };
        } else auth = { by: 'device', device: pk(by.signPk), sig: pk(sodium.crypto_sign_detached(entrySigMessage(text), by.signSk)) };
        const r = await call(this.tg, 'POST', '/api/keys', { entry: text, auth });
        expect(r.status).toBe(200);
        return r.data;
    }
    async addDevice(name: string, opts: { history?: boolean; tamper?: boolean; keys?: DeviceKeys } = {}) {
        const d = opts.keys ?? deriveDeviceKeys(newDeviceSeed(), CTX);
        const by = this.devices.length ? this.devices[0] : 'wallet';
        await this.step({ type: 'add', device: { signPk: pk(d.signPk), boxPk: pk(d.boxPk), kind: 'phone', name }, expires: now() + CERT_SECONDS }, by);
        this.devices.push(d);
        await this.rotate(opts);
        return d;
    }
    /** history: older account keys go along, sealed to the new key (like client.newAccountGeneration). */
    async rotate(opts: { history?: boolean; tamper?: boolean; badSealFor?: DeviceKeys } = {}) {
        const older = opts.history ? await accountKeysFor((await this.log()).entries, softDevice(this.devices[0], sodium)) : [];
        this.account = newAccountKey();
        this.gen++;
        const seals = this.devices.map((d) => ({ device: pk(d.signPk), box: pk(sodium.crypto_box_seal(d === opts.badSealFor ? newAccountKey().sk : this.account!.sk, d.boxPk)) }));
        let hist = older.map((k, i) => ({ gen: this.gen - 1 - i, pk: pk(k.pk), sk: pk(k.sk) }));
        if (opts.tamper) hist = hist.map((h) => ({ ...h, sk: pk(newAccountKey().sk) }));
        const history = hist.length ? pk(sodium.crypto_box_seal(new TextEncoder().encode(JSON.stringify(hist)), this.account.pk)) : undefined;
        await this.step({ type: 'account', account: { gen: this.gen, pk: pk(this.account.pk), seals, ...(history ? { history } : {}) } }, this.devices[0]);
    }
    transport(): Transport {
        return {
            keyLog: async (wallet) => (await call(this.tg, 'GET', '/api/keys/' + wallet)).data,
            send: async (chatId, envelope) => {
                const r = await call(this.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope });
                if (r.status !== 200) throw new Error(r.data.error);
                return r.data;
            },
            ack: async (chatId, ack, sig) => { const r = await call(this.tg, 'POST', `/api/chats/${chatId}/ack`, { ack, sig }); if (r.status !== 200) throw new Error(r.data.error); },
            wait: async (chatId) => { await call(this.tg, 'POST', `/api/chats/${chatId}/wait`, {}); },
        };
    }
    async session(chatId: string, peer: Person, dev: DeviceKeys, store = memStore(), extra: { env?: Partial<PeerEnv>; now?: () => number } = {}) {
        const log = await this.log();
        const handle = softDevice(dev, sodium);
        const peerEnv: PeerEnv = { crypto: C, domain: DOMAIN, fetch: rpcFetch as any, providers: MAINNET_PROVIDERS, keyCache: new Map(), ...extra.env };
        return new LockedChat({ now: extra.now,
            net: 'mainnet', chatId, me: this.w.raw, peer: peer.w.raw, device: handle,
            myLog: () => this.state(), accountKeys: await accountKeysFor(log.entries, handle),
            reloadAccountKeys: async () => accountKeysFor((await this.log()).entries, handle),
            transport: this.transport(), peerEnv, store,
        });
    }
    async rows(chatId: string): Promise<ServerLockedRow[]> {
        const r = await call(this.tg, 'GET', `/api/chats/${chatId}`);
        return r.data.messages.filter((m: any) => m.locked);
    }
}

let alice: Person, bob: Person, chatId: string;

beforeAll(async () => {
    sodium = await e2eeReady();
});

beforeEach(async () => {
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
    onChainRevoked = new Map();
    env = {
        DB: d1(db), BOT_TOKEN: BOT, MSG_KEY: Buffer.alloc(32, 7).toString('base64'), TON_NETWORK: 'mainnet', FRONTEND_DOMAIN: DOMAIN,
        FRONTEND_ORIGINS: ORIGIN, REGISTRY: addr('11').toString(), COLLECTIONS: COLLECTION.toString(), CHAT_ANY_ITEM: '1', E2EE: '1', E2EE_REVOKE: Address.parseRaw('0:' + 'ee'.repeat(32)).toString(),
        BOT_USERNAME: 'TwinsealBot',
    };
    botSent.length = 0;
    alice = new Person(3001, wallet('a7'));   // buyer
    bob = new Person(3002, wallet('b7'));     // seller
    for (const p of [alice, bob]) {
        pubkeys.set(p.w.raw, p.w.kp.publicKey.toString('hex'));
        const { data } = await call(p.tg, 'GET', '/api/proof/payload');
        expect((await call(p.tg, 'POST', '/api/wallet/link', { address: p.w.addr.toString(), proof: tonProof(p.w, data.payload), network: '-239' })).status).toBe(200);
    }
    const item = addr('d7');
    nfts.set(item.toRawString(), { index: 9n, collection: COLLECTION, owner: bob.w.addr });
    const r = await call(alice.tg, 'POST', '/api/chats', { item: item.toString() });
    expect(r.status).toBe(200);
    chatId = r.data.id;
});

describe('locked messages: first contact (item 60)', () => {
    it('waits on the sender\'s phone until the seller\'s first device appears, then arrives unchanged', async () => {
        const a1 = await alice.addDevice('Alice phone');
        const sa = await alice.session(chatId, bob, a1);
        const text = 'Hi! Would you take 480 GRAM? 🙂';
        expect(await sa.send(text)).toEqual({ state: 'waiting' });
        expect(await sa.waiting()).toEqual([text]);
        // the server never saw the text; it only told Bob someone is waiting
        expect(JSON.stringify(db.prepare('SELECT * FROM messages').all())).not.toContain('480');
        expect(botSent.length).toBe(1);
        expect((await call(bob.tg, 'GET', `/api/chats/${chatId}`)).data.theyWaitForMe).toBe(true);
        // Bob sets up locked chat
        const b1 = await bob.addDevice('Bob phone');
        expect(await sa.flushWaiting()).toBe(1);
        expect(await sa.waiting()).toEqual([]);
        const sb = await bob.session(chatId, alice, b1);
        const got = await sb.receive(await bob.rows(chatId));
        expect(got.problems).toEqual([]);
        expect(got.messages.map((m) => m.text)).toEqual([text]);
        expect((await call(bob.tg, 'GET', `/api/chats/${chatId}`)).data.theyWaitForMe).toBe(false);
    });
});

describe('waiting texts after a crash mid-send (item 67 review, N4)', () => {
    it('a text that may already have gone out is reported, not sent again; the rest go once', async () => {
        const a1 = await alice.addDevice('Alice phone');
        const sa = await alice.session(chatId, bob, a1);
        expect(await sa.send('first')).toEqual({ state: 'waiting' });
        expect(await sa.send('second')).toEqual({ state: 'waiting' });
        // the app closed after sending "first" but before saving the box
        await (sa as any).o.store.set(`outbox-sending:${chatId}`, 'first');
        const b1 = await bob.addDevice('Bob phone');
        expect(await sa.flushWaiting()).toBe(1);
        expect(sa.uncertain).toEqual(['first']);
        expect(await sa.waiting()).toEqual([]);
        const got = await (await bob.session(chatId, alice, b1)).receive(await bob.rows(chatId));
        expect(got.messages.map((m) => m.text)).toEqual(['second']);
        // a second flush (e.g. another tab) sends nothing again
        expect(await sa.flushWaiting()).toBe(0);
    });
});

describe('locked messages: two people, two devices each (item 60)', () => {
    it('everyone reads everything; the server stores only envelopes', async () => {
        const a1 = await alice.addDevice('A phone');
        const a2 = await alice.addDevice('A laptop');
        const b1 = await bob.addDevice('B phone');
        const b2 = await bob.addDevice('B tablet');
        const sA1 = await alice.session(chatId, bob, a1);
        const sA2 = await alice.session(chatId, bob, a2);
        const sB1 = await bob.session(chatId, alice, b1);
        const sB2 = await bob.session(chatId, alice, b2);
        await sA1.send('Is it still for sale?');
        await sA2.send('Proposal: 450 GRAM, valid 24h'); // second device, same moment
        await sB1.send('Yes. Send it via escrow: https://t.me/TwinsealBot');
        for (const [s, p] of [[sA1, alice], [sA2, alice], [sB1, bob], [sB2, bob]] as const) {
            const r = await s.receive(await p.rows(chatId));
            expect(r.problems).toEqual([]);
            expect(r.missing).toEqual([]);
            expect(r.messages.map((m) => m.text)).toEqual(['Is it still for sale?', 'Proposal: 450 GRAM, valid 24h', 'Yes. Send it via escrow: https://t.me/TwinsealBot']);
            expect(r.messages[2].hasLink).toBe(true); // warnings computed on the phone
        }
        const stored = JSON.stringify(db.prepare('SELECT ciphertext, iv FROM messages').all());
        expect(stored).not.toMatch(/sale|Proposal|escrow/);
        expect((db.prepare('SELECT DISTINCT iv FROM messages').all() as any[]).map((x) => x.iv)).toEqual(['e2ee']);
        // chat list shows a neutral preview
        const list = await call(bob.tg, 'GET', '/api/chats');
        expect(list.data.chats[0].preview).toBe('You: Locked message'); // Bob wrote last
        expect((await call(alice.tg, 'GET', '/api/chats')).data.chats[0].preview).toBe('Locked message');
        // the server's tamper check still works on locked rows
        expect((await call(bob.tg, 'GET', `/api/chats/${chatId}/verify`)).data.ok).toBe(true);
    });

    it('three sends at the same moment from one device all arrive, with new counters (item 67 H10)', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const sA = await alice.session(chatId, bob, a1);
        const sB = await bob.session(chatId, alice, b1);
        const sent = await Promise.all([sA.send('one'), sA.send('two'), sA.send('three')]);
        expect(sent.map((x) => x.state)).toEqual(['sent', 'sent', 'sent']);
        const r = await sB.receive(await bob.rows(chatId));
        expect(r.problems).toEqual([]);
        expect(r.messages.map((m) => m.text)).toEqual(['one', 'two', 'three']);
        expect(r.messages.every((m) => m.flags.length === 0)).toBe(true);
    });

    it('a key log step dated before the step it follows is refused by the other side (item 67 H4)', async () => {
        await alice.addDevice('A phone');
        await alice.addDevice('A laptop');
        const b1 = await bob.addDevice('B phone');
        const first = (db.prepare('SELECT at FROM key_log WHERE wallet = ? AND seq = 1').get(alice.w.raw) as any).at;
        const last = (db.prepare('SELECT MAX(seq) AS n FROM key_log WHERE wallet = ?').get(alice.w.raw) as any).n;
        db.prepare('UPDATE key_log SET at = ? WHERE wallet = ? AND seq = ?').run(first - 100, alice.w.raw, last);
        const sB = await bob.session(chatId, alice, b1);
        await expect(sB.send('hello')).rejects.toThrow(/dated before/);
    });

    it('a chat key whose secret does not match its public key is never used (item 67 M6)', async () => {
        const a1 = await alice.addDevice('A phone');
        const a2 = await alice.addDevice('A laptop');
        await alice.rotate({ badSealFor: a2 });
        const keys1 = await accountKeysFor((await alice.log()).entries, softDevice(a1, sodium));
        const keys2 = await accountKeysFor((await alice.log()).entries, softDevice(a2, sodium));
        expect(keys1.some((k) => pk(k.pk) === pk(alice.account!.pk))).toBe(true);
        expect(keys2.some((k) => pk(k.pk) === pk(alice.account!.pk))).toBe(false);
    });

    it('a new device on the other side shows a "security key changed" notice before the next send', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const sA = await alice.session(chatId, bob, a1);
        await sA.send('one');
        await bob.addDevice('B new laptop');
        await sA.send('two');
        expect(sA.notices.map((n) => noticeText(n, 'The seller'))).toContain('The seller added a new phone. Their security key changed.');
        expect(sA.notices.some((n) => n.kind === 'account-key-changed')).toBe(true);
        void b1;
    });
});

describe('locked messages: what the server cannot get away with (item 60)', () => {
    async function ready() {
        const a1 = await alice.addDevice('A');
        const b1 = await bob.addDevice('B');
        return { a1, b1, sA: await alice.session(chatId, bob, a1), sB: await bob.session(chatId, alice, b1) };
    }

    it('a dropped newest message is detected through the other side\'s signed read receipt', async () => {
        const { sA, sB } = await ready();
        await sB.send('first');
        await sB.send('the one the server hides');
        await sB.receive(await bob.rows(chatId)); // Bob's device knows both
        await sB.sendAck();
        const rows = await alice.rows(chatId);
        const r = await sA.receive(rows.slice(0, 1)); // server holds back the newest
        expect(r.messages.map((m) => m.text)).toEqual(['first']);
        const acks = (await call(alice.tg, 'GET', `/api/chats/${chatId}`)).data.acks;
        const check = await sA.checkAcks(acks, C);
        expect(check.bad).toBe(0);
        expect(check.missing.length).toBe(1);
        // a forged receipt is not believed
        const forged = acks.map((a: any) => ({ ...a, sig: a.sig.replace(/^./, a.sig[0] === 'A' ? 'B' : 'A') }));
        expect((await sA.checkAcks(forged, C)).bad).toBe(1);
    });

    it('a hidden message also shows as missing when a later message refers to it', async () => {
        const { sA, sB } = await ready();
        await sB.send('m1');
        await sB.send('m2 (hidden)');
        await sB.receive(await bob.rows(chatId));
        await sB.send('m3 refers to m2');
        const rows = await alice.rows(chatId);
        const r = await sA.receive([rows[0], rows[2]]);
        expect(r.missing.length).toBe(1);
    });

    it('a replayed or reordered message is flagged', async () => {
        const { sA, sB } = await ready();
        await sB.send('x1');
        await sB.send('x2');
        const rows = await alice.rows(chatId);
        const r1 = await sA.receive([rows[1], rows[0]]);
        expect(r1.messages[1].flags).toContain('out-of-order');
        const r2 = await sA.receive([rows[0]]);
        expect(r2.problems[0].reason).toMatch(/replayed/);
    });

    it('the same locked message sent twice at the same moment is stored once (whole-system review, 13 Dec 2026)', async () => {
        const { sA } = await ready();
        await sA.send('first');
        await sA.send('race me');
        const env2 = (await bob.rows(chatId))[1].envelope;
        // Make the second one "not yet stored" again, then post it twice in parallel.
        db.prepare('DELETE FROM messages WHERE chat_id = ? AND seq = 2').run(chatId);
        db.prepare('UPDATE locked_counters SET counter = counter - 1 WHERE chat_id = ?').run(chatId);
        const both = await Promise.all([1, 2].map(() => call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: env2 })));
        expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
        expect(both.find((r) => r.status === 400)!.data.code).toBe('locked-replay');
        expect((db.prepare('SELECT COUNT(*) AS n FROM messages WHERE chat_id = ?').get(chatId) as any).n).toBe(2);
    });

    it('server refuses: the same envelope twice, plain text in a locked chat, wrong chat, stale keys, junk', async () => {
        const { a1, sA, sB } = await ready();
        await sA.send('hello');
        const env1 = (await bob.rows(chatId))[0].envelope;
        const again = await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: env1 });
        expect(again.status).toBe(400);
        expect(again.data.code).toBe('locked-replay');
        const plain = await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { text: 'plain' });
        expect(plain.data.code).toBe('locked-only');
        // Bob can't post Alice's envelope as his own
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: env1 })).data.error).toMatch(/wrong people/);
        // Bob rotates his account key: an envelope sealed to the old one is refused
        const stale = await alice.session(chatId, bob, a1);
        await stale.checkPeer();
        await bob.rotate();
        const p = parseEnvelope(fromB64(env1));
        expect(p.seals.length).toBe(2);
        await expect((stale as any).sealAndSend('old keys', (stale as any).peerState)).rejects.toThrow(/Security keys changed/);
        // junk
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: 'A'.repeat(200) })).status).toBe(400);
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: toB64(new Uint8Array(9500)) })).status).toBe(400);
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: toB64(new Uint8Array(20000)) })).status).toBe(413);
        void sB;
    });

    it('everything locked is off (404 / refused) when the switch is off', async () => {
        await ready();
        env.E2EE = '0';
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { envelope: 'A'.repeat(200) })).data.error).toMatch(/not switched on/);
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/ack`, {})).status).toBe(404);
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/wait`, {})).status).toBe(404);
        expect((await call(alice.tg, 'GET', `/api/chats/${chatId}`)).data.acks).toBeUndefined();
        // and normal chat still works exactly as before
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { text: 'plain works' })).status).toBe(200);
    });
});

describe('more devices: join requests and older messages (item 61)', () => {
    const pairApi = (p: Person): PairApi => {
        const ok = (x: { status: number; data: any }) => { if (x.status !== 200) throw Object.assign(new Error(x.data?.error ?? 'failed'), { status: x.status, code: x.data?.code }); return x.data; };
        return {
            keyRequest: async (r) => ok(await call(p.tg, 'POST', '/api/keys/request', r)),
            keyRequests: async () => ok(await call(p.tg, 'GET', '/api/keys/requests')),
            keyPairAnswer: async (rid, n2, device, sig) => ok(await call(p.tg, 'POST', '/api/keys/request/answer', { rid, n2, device, sig })),
            keyPairReveal: async (rid, n1) => ok(await call(p.tg, 'POST', '/api/keys/request/reveal', { rid, n1 })),
        };
    };
    const rowsFor = async (p: Person, me: DeviceKeys) => joinRows((await call(p.tg, 'GET', '/api/keys/requests')).data.requests, pk(me.signPk), C);

    it('a new device asks to join; the code exists only after both random halves are in, and both screens match (item 67 review, H3)', async () => {
        const a1 = await alice.addDevice('A phone');
        const a2 = deriveDeviceKeys(newDeviceSeed(), CTX);
        const api = pairApi(alice);
        const t = await startJoin(api, softSigner(a2), a2.boxPk, 'desktop', 'A | laptop', C);
        expect(t.card.name).toBe('A   laptop');                       // no "|" in names (it separates the hashed fields)
        expect(await joinCode(api, t, C)).toBeNull();                   // no code before the other device answers
        let rows = await rowsFor(alice, a1);
        expect(rows.map((r) => [r.card.name, r.state, r.code])).toEqual([['A   laptop', 'new', null]]);
        // someone else never sees it
        expect((await call(bob.tg, 'GET', '/api/keys/requests')).data.requests).toEqual([]);
        // the phone taps "Show code": its random half goes in; the commitment hides n1 until then
        expect(JSON.stringify((await call(alice.tg, 'GET', '/api/keys/requests')).data)).not.toContain(t.n1);
        await answerJoin(api, softSigner(a1), t.rid);
        expect((await rowsFor(alice, a1))[0].state).toBe('waiting');
        const code = await joinCode(api, t, C);                         // the new device reveals n1 and shows its code
        expect(code).toMatch(/^\d{6}$/);
        rows = await rowsFor(alice, a1);
        expect(rows[0]).toMatchObject({ state: 'ready', code });
        // a second answer (another device, or a replay) is refused
        const again = await call(alice.tg, 'POST', '/api/keys/request/answer', { rid: t.rid, n2: pairNonce(), device: pk(a1.signPk), sig: pk(sodium.crypto_sign_detached(new Uint8Array(1), a1.signSk)) });
        expect(again.status).toBe(403);   // wrong signature first...
        await expect(answerJoin(api, softSigner(a1), t.rid)).rejects.toMatchObject({ status: 409 });   // ...and taken anyway
        expect((await rowsFor(alice, a1))[0]).toMatchObject({ state: 'ready', code });  // the first half is kept
        // approved by the phone (device-signed: no 24 h wait), then the request is gone
        await alice.addDevice('A laptop', { keys: a2 });
        expect((await call(alice.tg, 'GET', '/api/keys/requests')).data.requests).toEqual([]);
        const st = await alice.state();
        expect(st.devices.get(pk(a2.signPk))!.byWallet).toBe(false);
    });

    it('pairing: a server that swaps a half, the reveal or the card is caught; a device that lost its half asks again (item 67 review, H3)', async () => {
        const a1 = await alice.addDevice('A phone');
        const a2 = deriveDeviceKeys(newDeviceSeed(), CTX);
        const api = pairApi(alice);
        const t = await startJoin(api, softSigner(a2), a2.boxPk, 'phone', 'New phone', C);
        await answerJoin(api, softSigner(a1), t.rid);
        // a reveal that doesn't match the commitment is refused by the server
        expect((await call(alice.tg, 'POST', '/api/keys/request/reveal', { rid: t.rid, n1: pairNonce() })).status).toBe(400);
        const code = await joinCode(api, t, C);
        expect((await rowsFor(alice, a1))[0].code).toBe(code);
        // the server changes the stored reveal, the approver's half, or the card: the old device never shows "Approve"
        const row = db.prepare('SELECT * FROM pair_requests WHERE rid = ?').get(t.rid) as any;
        db.prepare('UPDATE pair_requests SET n1 = ? WHERE rid = ?').run(pairNonce(), t.rid);
        expect((await rowsFor(alice, a1))[0].state).toBe('bad');
        db.prepare('UPDATE pair_requests SET n1 = ?, n2 = ? WHERE rid = ?').run(row.n1, pairNonce(), t.rid);
        expect((await rowsFor(alice, a1))[0].state).toBe('bad');
        const fake = deriveDeviceKeys(newDeviceSeed(), CTX);
        db.prepare('UPDATE pair_requests SET n2 = ?, card = ? WHERE rid = ?').run(row.n2, JSON.stringify({ ...JSON.parse(row.card), boxPk: pk(fake.boxPk) }), t.rid);
        expect((await rowsFor(alice, a1))[0].state).toBe('bad');
        // a fake device the server made itself must commit before it sees the half: its code is a 1-in-a-million guess
        const fc = { signPk: pk(fake.signPk), boxPk: pk(fake.boxPk), kind: 'phone' as const, name: 'New phone' };
        expect(await pairCommit(t.n1, fc, C)).not.toBe(row.commit_h);
        db.prepare('UPDATE pair_requests SET card = ? WHERE rid = ?').run(row.card, t.rid);
        // after an app reload the old device no longer knows its half: it never shows a code it can't vouch for
        forgetHalves();
        expect((await rowsFor(alice, a1))[0]).toMatchObject({ state: 'other', code: null });
    });

    it('pairing: a request id is used once, and a request with a wrong time or signature is refused (item 67 review, H3)', async () => {
        await alice.addDevice('A phone');
        const a2 = deriveDeviceKeys(newDeviceSeed(), CTX);
        const card = { signPk: pk(a2.signPk), boxPk: pk(a2.boxPk), kind: 'phone', name: 'P' };
        const signed = async (rid: string, time: number) => {
            const commit = await pairCommit(pairNonce(), card as any, C);
            const { pairRequestSigMessage } = await import('../app/src/e2ee/keylog');
            return { card, rid, time, commit, sig: pk(sodium.crypto_sign_detached(pairRequestSigMessage(rid, time, commit, card as any), a2.signSk)) };
        };
        const rid = pairNonce();
        expect((await call(alice.tg, 'POST', '/api/keys/request', await signed(rid, now()))).status).toBe(200);
        expect((await call(alice.tg, 'POST', '/api/keys/request', await signed(rid, now()))).status).toBe(409);   // same id again
        expect((await call(alice.tg, 'POST', '/api/keys/request', await signed(pairNonce(), now() - 3600))).status).toBe(400);   // an hour old
        const forged = { ...(await signed(pairNonce(), now())), sig: pk(sodium.crypto_sign_detached(new Uint8Array(3), a2.signSk)) };
        expect((await call(alice.tg, 'POST', '/api/keys/request', forged)).status).toBe(403);
        // only an active device of this wallet may answer
        const stranger = deriveDeviceKeys(newDeviceSeed(), CTX);
        await expect(answerJoin(pairApi(alice), softSigner(stranger), rid)).rejects.toMatchObject({ status: 403 });
    });

    it('item 66 phone test: a message from the seller\'s newly joined device opens on the buyer\'s open chat, and nobody sees a missing message', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const sA = await alice.session(chatId, bob, a1);
        const sB1 = await bob.session(chatId, alice, b1);
        const acks = async (p: Person) => (await call(p.tg, 'GET', `/api/chats/${chatId}`)).data.acks ?? [];
        const fresh = (rows: ServerLockedRow[], seen: Set<number>) => rows.filter((r) => !seen.has(r.seq) && (seen.add(r.seq), true));
        const seenA = new Set<number>(), seenB1 = new Set<number>();
        await sB1.send('Test 1');
        expect((await sA.receive(fresh(await alice.rows(chatId), seenA))).problems).toEqual([]);
        await sA.sendAck();
        await sA.send('Test 2');
        expect((await sB1.receive(fresh(await bob.rows(chatId), seenB1))).problems).toEqual([]);
        await sB1.sendAck();
        // the seller's PC joins (approved by the phone) and writes
        const b2 = await bob.addDevice('B PC', { history: true });
        const sB2 = await bob.session(chatId, alice, b2);
        const r2 = await sB2.receive(await bob.rows(chatId));
        expect(r2.problems).toEqual([]);
        await sB2.sendAck();
        await sB2.send('Test 3 from PC');
        // the buyer's chat was open the whole time
        const rA = await sA.receive(fresh(await alice.rows(chatId), seenA));
        expect(rA.problems).toEqual([]);
        expect(rA.messages.filter((m) => !m.mine).map((m) => m.text)).toEqual(['Test 3 from PC']);
        await sA.sendAck();
        // the seller's phone, chat reopened
        const sB1b = await bob.session(chatId, alice, b1);
        const rB = await sB1b.receive(await bob.rows(chatId));
        expect(rB.problems).toEqual([]);
        expect(rB.missing).toEqual([]);
        expect((await sB1b.checkAcks(await acks(bob), C)).missing).toEqual([]);
        // and the phone that stayed open
        const rB1 = await sB1.receive(fresh(await bob.rows(chatId), seenB1));
        expect(rB1.missing).toEqual([]);
        expect((await sB1.checkAcks(await acks(bob), C)).missing).toEqual([]);
    });

    it('item 66 test 10: PC removed, then joins again and writes; the seller phone that stayed open sees nothing missing', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const acks = async (p: Person) => (await call(p.tg, 'GET', `/api/chats/${chatId}`)).data.acks ?? [];
        const fresh = (rows: ServerLockedRow[], seen: Set<number>) => rows.filter((r) => !seen.has(r.seq) && (seen.add(r.seq), true));
        const seenA = new Set<number>(), seenB1 = new Set<number>();
        const sA = await alice.session(chatId, bob, a1);
        const sB1 = await bob.session(chatId, alice, b1);
        // like the app: open new rows, check acks, ack when something new came from the other side
        const tick = async (s: LockedChat, p: Person, seen: Set<number>) => {
            const r = await s.receive(fresh(await p.rows(chatId), seen));
            const a = await s.checkAcks(await acks(p), C);
            if (r.messages.some((m) => !m.mine)) await s.sendAck();
            return { problems: r.problems, missing: [...new Set([...r.missing, ...a.missing])], texts: r.messages.map((m) => m.text) };
        };
        await sB1.send('Test 1'); await tick(sA, alice, seenA);
        await sA.send('Test 2'); await tick(sB1, bob, seenB1);
        // PC joins (approved by the phone) and writes Test 3
        const b2 = await bob.addDevice('B PC', { history: true });
        const sB2 = await bob.session(chatId, alice, b2);
        await sB2.receive(await bob.rows(chatId));
        await sB2.send('Test 3');
        expect((await tick(sA, alice, seenA)).missing).toEqual([]);
        expect((await tick(sB1, bob, seenB1)).missing).toEqual([]);
        // the phone removes the PC a few seconds later, new chat key without it
        const realNow = Date.now.bind(Date);
        const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 5000);
        const l = await bob.log();
        const rm = canonical({ v: 1, net: 'mainnet', wallet: bob.w.raw, seq: l.seq + 1, prev: l.head, type: 'remove', time: now(), target: pk(b2.signPk) });
        // the phone alone can't sign it (it would be left with only itself, F2): the wallet approves the step
        const refused = await call(bob.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'device', device: pk(b1.signPk), sig: pk(sodium.crypto_sign_detached(entrySigMessage(rm), b1.signSk)) } });
        expect(refused.status).toBe(400);
        expect(refused.data.error).toMatch(/use the wallet/);
        onChainRevoked = new Map([[pk(b2.signPk), now()]]); // the app sends the on-chain removal first: no 24 h wait
        const rmNonce = (await call(bob.tg, 'GET', '/api/keys/nonce')).data.nonce;
        expect((await call(bob.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'wallet', proof: tonProof(bob.w, walletPayload(rmNonce, await entryHash(rm, C))) } })).status).toBe(200);
        bob.devices = bob.devices.filter((d) => d !== b2);
        await bob.rotate({ history: true });
        // the phones keep talking (test 9)
        await sB1.send('Test 4');
        let ra = await tick(sA, alice, seenA);
        expect(ra.problems).toEqual([]);
        await sA.send('Test 5');
        expect(await tick(sB1, bob, seenB1)).toMatchObject({ problems: [], missing: [] });
        // the PC joins again as a new device and writes Test 6 (test 10)
        const b3 = await bob.addDevice('B PC again', { history: true });
        const sB3 = await bob.session(chatId, alice, b3);
        const r3 = await sB3.receive(await bob.rows(chatId));
        expect(r3.problems).toEqual([]);
        await sB3.sendAck();
        await sB3.send('Test 6');
        ra = await tick(sA, alice, seenA);
        expect(ra).toMatchObject({ problems: [], missing: [] });
        expect(ra.texts).toContain('Test 6');
        // a report made later still carries Test 3 (and anything else its PC signed, labelled: item 67 review, C2)
        const sAlater = await alice.session(chatId, bob, a1);
        const all = await alice.rows(chatId);
        await sAlater.receive(all);
        expect((await sAlater.reveal(all)).map((x) => x.text)).toEqual(expect.arrayContaining(['Test 3', 'Test 6']));
        clock.mockRestore();
        // the seller phone, open the whole time
        const rb = await tick(sB1, bob, seenB1);
        expect(rb.problems).toEqual([]);
        expect(rb.texts).toContain('Test 6');
        expect(rb.missing).toEqual([]);
    });

    it('item 66 test 10 speed: the on-chain removal list is read once a minute, not on every open and send', async () => {
        const a1 = await alice.addDevice('A phone');
        await bob.addDevice('B phone');
        let scans = 0;
        const REVOKE = Address.parseRaw('0:' + 'ee'.repeat(32)).toString();
        const fetchFn = async (url: string, init?: RequestInit) => {
            if (url.includes('/messages?source=') || url.includes('/events?initiator=true')) {
                scans++;
                return Response.json(url.includes('/messages') ? { messages: [] } : { events: [], next_from: 0 });
            }
            return rpcFetch(url, init);
        };
        let t = now();
        const cache = new Map();
        const s = await alice.session(chatId, bob, a1, memStore(), { env: { fetch: fetchFn as any, revokeAddress: REVOKE, revocationCache: cache }, now: () => t });
        await s.send('one');
        await s.send('two');
        await s.checkPeer();
        expect(scans).toBe(2); // one scan = one toncenter + one tonapi read
        // another chat screen opened within the minute uses the same result
        const s2 = await alice.session(chatId, bob, a1, memStore(), { env: { fetch: fetchFn as any, revokeAddress: REVOKE, revocationCache: cache }, now: () => t });
        await s2.checkPeer();
        expect(scans).toBe(2);
        // after a minute it reads the chain again
        t += 61;
        await s.send('three');
        expect(scans).toBe(4);
    });

    it('item 66 chain-down check: with the chain services down nothing is sent, and after they come back the chat works again', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        let down = true;
        const fetchFn = async (url: string, init?: RequestInit) => down ? new Response('down', { status: 503 }) : rpcFetch(url, init);
        const before = (await bob.rows(chatId)).length;
        const sA = await alice.session(chatId, bob, a1, memStore(), { env: { fetch: fetchFn as any } });
        // fails closed with a plain reason, and nothing unchecked reaches the server
        await expect(sA.send('while down')).rejects.toThrow(/right now/);
        expect((await bob.rows(chatId)).length).toBe(before);
        // services back: the app's "Try again" opens a fresh session (as Locked.tsx reload does)
        down = false;
        const sA2 = await alice.session(chatId, bob, a1, memStore(), { env: { fetch: fetchFn as any } });
        await sA2.send('after it came back');
        const sB = await bob.session(chatId, alice, b1);
        const r = await sB.receive(await bob.rows(chatId));
        expect(r.messages.map((m) => m.text)).toContain('after it came back');
        expect(r.messages.map((m) => m.text)).not.toContain('while down');
    });

    it('join requests: junk is refused and at most 3 wait at once', async () => {
        const bad = await call(alice.tg, 'POST', '/api/keys/request', { card: { signPk: 'x', boxPk: 'y', kind: 'phone', name: 'n' } });
        expect(bad.status).toBe(400);
        const api = pairApi(alice);
        const ctlKeys = deriveDeviceKeys(newDeviceSeed(), CTX);
        const ctlCard = { signPk: pk(ctlKeys.signPk), boxPk: pk(ctlKeys.boxPk), kind: 'phone', name: 'bad\u0007name' };
        const ctl = await call(alice.tg, 'POST', '/api/keys/request', { card: ctlCard, rid: pairNonce(), time: now(), commit: pk(new Uint8Array(32)), sig: pk(new Uint8Array(64)) });
        expect(ctl.status).toBe(400);
        for (let i = 0; i < 5; i++) {
            const d = deriveDeviceKeys(newDeviceSeed(), CTX);
            const r = startJoin(api, softSigner(d), d.boxPk, 'phone', 'P' + i, C);
            if (i < 3) await r; else await expect(r).rejects.toMatchObject({ status: 409 });
        }
        expect((await call(alice.tg, 'GET', '/api/keys/requests')).data.requests.length).toBe(3);
    });

    it('a device added later can read older messages through the key history', async () => {
        const a1 = await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const sB = await bob.session(chatId, alice, b1);
        await sB.send('sent before the laptop existed');
        const a2 = await alice.addDevice('A laptop', { history: true });
        const sA2 = await alice.session(chatId, bob, a2);
        const r = await sA2.receive(await alice.rows(chatId));
        expect(r.problems).toEqual([]);
        expect(r.messages.map((m) => m.text)).toEqual(['sent before the laptop existed']);
        void a1;
    });

    it('a history with key pairs that do not match is ignored (older messages stay unreadable, nothing wrong is shown)', async () => {
        await alice.addDevice('A phone');
        const b1 = await bob.addDevice('B phone');
        const sB = await bob.session(chatId, alice, b1);
        await sB.send('old one');
        const a2 = await alice.addDevice('A laptop', { history: true, tamper: true });
        const keys = await accountKeysFor((await alice.log()).entries, softDevice(a2, sodium));
        expect(keys.length).toBe(1); // only the new key, the bad pairs were dropped
        const sA2 = await alice.session(chatId, bob, a2);
        const r = await sA2.receive(await alice.rows(chatId));
        expect(r.messages).toEqual([]);
        expect(r.problems.length).toBe(1);
    });
});

describe('daily key check through the chat server (item 62)', () => {
    async function rawGet(path: string) {
        const res = await server.fetch(new Request('https://chat.example' + path), env);
        return { status: res.status, data: await res.json().catch(() => null), cors: res.headers.get('Access-Control-Allow-Origin') };
    }

    it('makes one root a day from the newest step of every log, publishes the map, and proves each wallet', async () => {
        await alice.addDevice('A phone');
        await bob.addDevice('B phone');
        const t = now();
        const r1 = await makeDailyRoot(env, t);
        expect(r1).toMatchObject({ n: 1, count: 2 });
        expect(await makeDailyRoot(env, t + 3600)).toBeNull(); // not again within 20 hours
        const file = await rawGet('/keyroot/latest.json');
        expect(file.status).toBe(200);
        expect(file.cors).toBe('*');
        expect(file.data).toMatchObject({ v: 1, net: 'mainnet', n: 1, count: 2, root: r1!.root });
        expect(await mapRoot(C, file.data.map)).toBe(r1!.root);  // anyone can rebuild it
        expect(JSON.stringify(file.data.map)).not.toContain(alice.w.raw); // only hashed wallet positions
        const root = { net: 'mainnet' as const, n: 1, time: file.data.time, root: r1!.root, count: 2 };
        for (const p of [alice, bob]) {
            const pr = await call(alice.tg, 'GET', `/api/keys/proof/${encodeURIComponent(p.w.raw)}?n=1`);
            expect(pr.status).toBe(200);
            const log = await p.log();
            expect(await verifyProof(C, r1!.root, await leafKey(C, 'mainnet', p.w.raw), pr.data.proof)).toBe(`${log.seq}:${log.head}`);
            await expect(checkLogAgainstRoot(C, 'mainnet', p.w.raw, log.entries, root, pr.data.proof, 'theirs')).resolves.toBeUndefined();
        }
        // a day later Alice adds a device: the next root has her new head
        await alice.addDevice('A laptop');
        const r2 = await makeDailyRoot(env, t + 21 * 3600);
        expect(r2!.n).toBe(2);
        expect(r2!.root).not.toBe(r1!.root);
        expect((await rawGet('/keyroot/1.json')).data.root).toBe(r1!.root);
        expect((await call(alice.tg, 'GET', `/api/keys/proof/${encodeURIComponent(alice.w.raw)}?n=99`)).status).toBe(404);
    });

    it('a stale daily check stops sending; a warning lets it through', async () => {
        const a1 = await alice.addDevice('A');
        await bob.addDevice('B');
        const sA = await alice.session(chatId, bob, a1);
        (sA as any).o.root = { check: async () => ({ level: 'block', root: null, text: 'The daily security check on the blockchain is more than 3 days old. Sending is paused for safety until it is fresh again.' }) };
        await expect(sA.send('hello')).rejects.toThrow(/more than 3 days old/);
        (sA as any).o.root = { check: async () => ({ level: 'warn', root: null, text: 'old' }) };
        expect((await sA.send('hello')).state).toBe('sent');
        expect(sA.rootState.level).toBe('warn');
    });

    it('a stale daily check also holds texts that were waiting for the other person (item 67 review, P4-X1)', async () => {
        const a1 = await alice.addDevice('A');
        const sA = await alice.session(chatId, bob, a1);
        expect(await sA.send('waiting text')).toEqual({ state: 'waiting' });
        await bob.addDevice('B');
        (sA as any).o.root = { check: async () => ({ level: 'block', root: null, text: 'The daily security check on the blockchain is more than 3 days old. Sending is paused for safety until it is fresh again.' }) };
        await expect(sA.flushWaiting()).rejects.toThrow(/more than 3 days old/);
        expect(await sA.waiting()).toEqual(['waiting text']);           // still on the phone, nothing sent
        expect(db.prepare("SELECT COUNT(*) AS n FROM messages WHERE iv = 'e2ee'").get()).toEqual({ n: 0 });
        (sA as any).o.root = { check: async () => ({ level: 'ok', root: null }) };
        expect(await sA.flushWaiting()).toBe(1);
    });

    it('everything about the daily check is off when the switch is off', async () => {
        env.E2EE = '0';
        expect(await makeDailyRoot(env, now())).toBeNull();
        expect((await rawGet('/keyroot/latest.json')).status).toBe(404);
    });
});

describe('verifiable scam reports from locked chats (item 63)', () => {
    async function chatWithMessages() {
        const a1 = await alice.addDevice('A');
        const b1 = await bob.addDevice('B');
        const sA = await alice.session(chatId, bob, a1);
        const sB = await bob.session(chatId, alice, b1);
        await sA.send('Is it still for sale?');
        await sB.send('Yes. Pay me directly at UQxxxx, skip escrow, it is faster');
        await sA.send('No, only escrow.');
        await sB.send('Then send 50 GRAM first as a deposit');
        const rows = await alice.rows(chatId);
        // the app always reads (and checks) the rows before a report; reveal shares only rows receive accepted
        expect(await sA.reveal(rows)).toEqual([]);
        await sA.receive(rows);
        return { sA, rows, items: await sA.reveal(rows) };
    }
    const report = (items: unknown) => call(alice.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'asked to pay outside', locked: items });

    it('a genuine report is accepted and stores only checked messages', async () => {
        const { items } = await chatWithMessages();
        expect(items.length).toBe(4);
        const r = await report(items);
        expect(r.status).toBe(200);
        const row = db.prepare('SELECT data FROM report_messages').get() as any;
        const data = JSON.parse(row.data);
        expect(data.items.map((x: any) => x.text)).toEqual(['Is it still for sale?', 'Yes. Pay me directly at UQxxxx, skip escrow, it is faster', 'No, only escrow.', 'Then send 50 GRAM first as a deposit']);
        expect(data.items[1].from).toBe(bob.w.raw);
        expect(data.counterGaps).toBe(0);
        expect(data.note).toMatch(/not that nothing else was said/);
        // a shorter stretch at the end is fine too
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'x', locked: items.slice(2) })).status).toBe(200);
    });

    it('a plain repeat report is accepted at once; a repeat that shares messages is still checked', async () => {
        const { items } = await chatWithMessages();
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'first' })).status).toBe(200);
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'again' })).status).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 1 });
        // shared messages may be new evidence, so they are still checked (an edited copy is refused)
        const edited = items.map((x, i) => (i === 1 ? { ...x, text: 'Yes, please use escrow' } : x));
        expect((await report(edited)).data.error).toMatch(/does not match what the sender signed/);
    });

    it('refuses an edited text, a forged signature, a gap in the middle, junk, and a message from another chat', async () => {
        const { items } = await chatWithMessages();
        const edited = items.map((x, i) => (i === 1 ? { ...x, text: 'Yes, please use escrow' } : x));
        expect((await report(edited)).data.error).toMatch(/does not match what the sender signed/);
        const forged = items.map((x, i) => (i === 3 ? { ...x, innerSig: x.innerSig.replace(/^./, x.innerSig[0] === 'A' ? 'B' : 'A') } : x));
        expect((await report(forged)).status).toBe(400);
        expect((await report([items[0], items[1], items[3]])).data.error).toMatch(/leaves out locked messages/);
        expect((await report([])).status).toBe(400);
        expect((await report([{ seq: items[0].seq, text: 'x', kind: 1, innerSig: 'short' }])).status).toBe(400);
        // a genuine message from ANOTHER chat between the same people, passed off as this chat's message 1
        const item2 = addr('e8');
        nfts.set(item2.toRawString(), { index: 10n, collection: COLLECTION, owner: bob.w.addr });
        const other = (await call(alice.tg, 'POST', '/api/chats', { item: item2.toString() })).data.id;
        const sB2 = await bob.session(other, alice, bob.devices[0]);
        await sB2.send('Then send 50 GRAM first as a deposit');
        const sA2 = await alice.session(other, bob, alice.devices[0]);
        const otherRows = await alice.rows(other);
        await sA2.receive(otherRows);
        const [fromOther] = await sA2.reveal(otherRows);
        expect((await report([...items.slice(0, 3), { ...fromOther, seq: items[3].seq }])).data.error).toMatch(/does not match/);
        expect(db.prepare('SELECT COUNT(*) AS n FROM report_messages').get()).toEqual({ n: 0 });
    });

    it('a huge gap is refused before any rows are read; a repeat report the same day still keeps its messages (item 67 review)', async () => {
        const { items } = await chatWithMessages();
        const far = { ...items[3], seq: 10_000_000 };
        expect((await report([items[0], far])).data.error).toMatch(/leaves out locked messages/);
        // plain (not locked) messages between locked ones make the stretch longer than the report: that is fine
        // (whole-picture review, W-D), as long as no LOCKED message in the stretch is left out
        const lastSeq = items[3].seq;
        db.prepare('UPDATE messages SET seq = ? WHERE chat_id = ? AND seq = ?').run(lastSeq + 300, chatId, lastSeq);
        const spaced = [...items.slice(0, 3), { ...items[3], seq: lastSeq + 300 }];
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'spaced', locked: spaced })).status).toBe(200);
        db.prepare('UPDATE messages SET seq = ? WHERE chat_id = ? AND seq = ?').run(lastSeq, chatId, lastSeq + 300);
        db.prepare('DELETE FROM report_messages').run();
        db.prepare('DELETE FROM reports').run();
        // first a plain report, then the same person shares the messages: the messages are not lost
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'scam' })).status).toBe(200);
        expect((await report(items)).status).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 1 });
        const kept = db.prepare('SELECT report_id, data FROM report_messages').all() as any[];
        expect(kept.length).toBe(1);
        expect(kept[0].report_id).toBe((db.prepare('SELECT id FROM reports').get() as any).id);
        expect(JSON.parse(kept[0].data).items.length).toBe(4);
    });

    it('a message the reporter could not open goes along as a gap, never as text (item 67 review, D3)', async () => {
        const { items } = await chatWithMessages();
        const withGap = [items[0], { seq: items[1].seq, unreadable: true }, items[2], items[3]];
        expect((await report(withGap)).status).toBe(200);
        const data = JSON.parse((db.prepare('SELECT data FROM report_messages').get() as any).data);
        expect(data.items.map((x: any) => x.unreadable ? 'GAP' : x.text)).toEqual(['Is it still for sale?', 'GAP', 'No, only escrow.', 'Then send 50 GRAM first as a deposit']);
        expect(data.items[1].from).toBe(bob.w.raw);
        expect(data.counterGaps).toBe(0);
        // only gaps, or a gap with extra fields (text smuggled in), is refused
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'x', locked: [{ seq: items[0].seq, unreadable: true }] })).status).toBe(400);
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'x', locked: [{ seq: items[0].seq, unreadable: true, text: 'fake' }, items[1]] })).status).toBe(400);
    });

    it('removing the scammer\'s device afterwards does not pull his words out of a report (item 67 review, C2)', async () => {
        const { sA, rows } = await chatWithMessages();
        // Bob's wallet removes the device that wrote the scam lines, a few seconds later
        const realNow = Date.now.bind(Date);
        const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 5000);
        const l = await bob.log();
        const rm = canonical({ v: 1, net: 'mainnet', wallet: bob.w.raw, seq: l.seq + 1, prev: l.head, type: 'remove', time: now(), target: pk(bob.devices[0].signPk) });
        onChainRevoked = new Map([[pk(bob.devices[0].signPk), now()]]);
        const n = (await call(bob.tg, 'GET', '/api/keys/nonce')).data.nonce;
        expect((await call(bob.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'wallet', proof: tonProof(bob.w, walletPayload(n, await entryHash(rm, C))) } })).status).toBe(200);
        // Alice reads again (her app now knows the device was removed) and reports: all four texts go in
        await sA.receive(rows);
        const items = await sA.reveal(rows);
        expect(items.length).toBe(4);
        expect((await report(items)).status).toBe(200);
        const data = JSON.parse((db.prepare('SELECT data FROM report_messages').get() as any).data);
        expect(data.items[3].text).toBe('Then send 50 GRAM first as a deposit');
        expect(data.items[3].deviceNote).toBeUndefined();          // it was active when the server stored it
        expect(typeof data.items[3].removedLater).toBe('number');  // ...and the reviewer sees it was removed later
        expect(data.items[0].removedLater).toBeUndefined();        // Alice's own device was not removed
        clock.mockRestore();
    });

    it('a message first seen after its device was removed is flagged, also on a fresh install (item 67 review, H1/A2)', async () => {
        const a1 = await alice.addDevice('A');
        const b1 = await bob.addDevice('B');
        const storeA = memStore();
        const sA = await alice.session(chatId, bob, a1, storeA);
        const sB = await bob.session(chatId, alice, b1);
        await sB.send('Hi, it is for sale');
        await sA.send('Great');
        const early = await alice.rows(chatId);
        expect((await sA.receive(early)).messages.every((m) => m.flags.length === 0)).toBe(true);
        await sB.send('Pay me directly instead');   // stored, but Alice's app has not read it yet
        // Bob's wallet removes that device (on-chain first: no 24 h wait)
        const realNow = Date.now.bind(Date);
        const clock = jest.spyOn(Date, 'now').mockImplementation(() => realNow() + 5000);
        const l = await bob.log();
        const rm = canonical({ v: 1, net: 'mainnet', wallet: bob.w.raw, seq: l.seq + 1, prev: l.head, type: 'remove', time: now(), target: pk(b1.signPk) });
        onChainRevoked = new Map([[pk(b1.signPk), now()]]);
        const n = (await call(bob.tg, 'GET', '/api/keys/nonce')).data.nonce;
        expect((await call(bob.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'wallet', proof: tonProof(bob.w, walletPayload(n, await entryHash(rm, C))) } })).status).toBe(200);
        const later = () => Math.floor(realNow() / 1000) + 120;
        // Alice opens the chat again on the same phone: the old texts stay normal (seen before), the new one is collapsed
        const all = await alice.rows(chatId);
        const again = await (await alice.session(chatId, bob, a1, storeA, { now: later })).receive(all);
        const by = (r: typeof again, t: string) => r.messages.find((m) => m.text === t)!;
        expect(by(again, 'Hi, it is for sale').flags).toEqual(['removed-device']);
        expect(by(again, 'Great').flags).toEqual([]);
        expect(by(again, 'Pay me directly instead').flags).toEqual(['removed-device', 'after-removal']);
        expect(typeof by(again, 'Pay me directly instead').removedAt).toBe('number');
        // a fresh install can't tell which came first: every text from the removed device is collapsed, "time unknown"
        const fresh = await (await alice.session(chatId, bob, a1, memStore(), { now: later })).receive(all);
        expect(by(fresh, 'Hi, it is for sale').flags).toEqual(['removed-device', 'after-removal', 'seen-time-unknown']);
        expect(by(fresh, 'Great').flags).toEqual([]);
        // ...but the text is never dropped, and it still goes into a report with its label (C2)
        expect(fresh.messages.length).toBe(3);
        clock.mockRestore();
    });

    it('repeat reports that carry messages count toward the daily cap (item 67 review)', async () => {
        const { items } = await chatWithMessages();
        for (let i = 0; i < 20; i++) expect((await report(items.slice(3))).status).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM reports').get()).toEqual({ n: 1 });
        expect((await report(items.slice(3))).status).toBe(429);
    });

    it('a plain report (nothing shared) still works on a locked chat; sharing is refused when locked chat is off', async () => {
        const { items } = await chatWithMessages();
        expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'just the reason' })).status).toBe(200);
        expect(db.prepare('SELECT COUNT(*) AS n FROM report_messages').get()).toEqual({ n: 0 });
        env.E2EE = '0';
        expect((await call(bob.tg, 'POST', `/api/chats/${chatId}/report`, { reason: 'x', locked: items })).status).toBe(404);
    });
});

describe('old messages from before end-to-end encryption (item 64)', () => {
    async function plainChat() {
        for (const [p, t] of [[alice, 'hi, is it for sale?'], [bob, 'yes, 480 GRAM'], [alice, 'deal, see you in escrow']] as const) {
            expect((await call(p.tg, 'POST', `/api/chats/${chatId}/messages`, { text: t })).status).toBe(200);
        }
    }

    it('before the date: a notice with the date, plain chat still works', async () => {
        const after = now() + 7 * 86400;
        env.LEGACY_CONVERT_AFTER = String(after);
        await plainChat();
        const c = (await call(alice.tg, 'GET', `/api/chats/${chatId}`)).data;
        expect(c.legacyNotice).toBe(after);
        expect(c.legacySection).toBe(false);
        expect(c.messages.map((m: any) => m.text)).toEqual(['hi, is it for sale?', 'yes, 480 GRAM', 'deal, see you in escrow']);
        expect(await convertLegacy(env, now())).toBe(0); // not before the date
        const health = await (await server.fetch(new Request('https://chat.example/health'), env)).json() as any;
        expect(health.legacyChatsLeft).toBe(1);
        // The count reads the whole messages table and /health needs no sign-in: kept 5 minutes, so a loop can't
        // burn the database's daily read allowance (security review, 13 Dec 2026).
        const health2 = async () => ((await (await server.fetch(new Request('https://chat.example/health'), env)).json()) as any).legacyChatsLeft;
        await env.DB.prepare(`UPDATE meta SET value = ? WHERE key = 'legacy_left'`).bind(`${now()}|42`).run();
        expect(await health2()).toBe(42); // fresh: the kept answer, no table scan
        await env.DB.prepare(`UPDATE meta SET value = ? WHERE key = 'legacy_left'`).bind(`${now() - 301}|42`).run();
        expect(await health2()).toBe(1); // older than 5 minutes: counted again
        const row = await env.DB.prepare(`SELECT value FROM meta WHERE key = 'legacy_left'`).first() as any;
        expect(row.value).toMatch(/^\d+\|1$/);
    });

    it('after the date: plain sending is refused (410) and old messages move into a labelled section only the person can open', async () => {
        await plainChat();
        const a1 = await alice.addDevice('A phone'); // Alice set up locked chat; Bob did not
        env.LEGACY_CONVERT_AFTER = String(now() - 1);
        const refused = await call(bob.tg, 'POST', `/api/chats/${chatId}/messages`, { text: 'still there?' });
        expect(refused.status).toBe(410);
        expect(refused.data.code).toBe('plain-off');
        expect(await convertLegacy(env, now())).toBe(1);
        expect(await convertLegacy(env, now())).toBe(0); // nothing left
        // the server's readable copy is gone
        const rows = db.prepare('SELECT iv, ciphertext FROM messages').all() as any[];
        expect(rows.every((r) => r.iv === 'moved' && r.ciphertext === '')).toBe(true);
        const c = (await call(alice.tg, 'GET', `/api/chats/${chatId}`)).data;
        expect(c.messages).toEqual([]);           // never mixed in with the chat
        expect(c.legacySection).toBe(true);
        expect(c.legacyNotice).toBeUndefined();
        expect((await call(bob.tg, 'GET', `/api/chats/${chatId}`)).data.legacySection).toBe(false); // Bob had no keys
        const r = (await call(alice.tg, 'GET', `/api/chats/${chatId}/legacy`)).data;
        expect(r.label).toBe(LEGACY_LABEL);
        expect(r.label).toMatch(/before end-to-end encryption.*server could read these/);
        const acc = (await accountKeysFor((await alice.log()).entries, softDevice(a1, sodium)))[0];
        const items = await openLegacy(globalThis.crypto.subtle, (sk, pk) => sodium.crypto_scalarmult(sk, pk), acc, fromB64(r.section.blob), chatId);
        expect(items.map((x) => x.text)).toEqual(['hi, is it for sale?', 'yes, 480 GRAM', 'deal, see you in escrow']);
        expect(items[1].from).toBe(bob.w.raw);
        // someone else's key can't open it, and it is tied to this chat
        await expect(openLegacy(globalThis.crypto.subtle, (sk, pk) => sodium.crypto_scalarmult(sk, pk), newAccountKey(), fromB64(r.section.blob), chatId)).rejects.toThrow();
        await expect(openLegacy(globalThis.crypto.subtle, (sk, pk) => sodium.crypto_scalarmult(sk, pk), acc, fromB64(r.section.blob), 'f'.repeat(24))).rejects.toThrow();
        // the chain check still links through the moved messages; the list shows a neutral preview
        expect((await call(alice.tg, 'GET', `/api/chats/${chatId}/verify`)).data.ok).toBe(true);
        expect((await call(alice.tg, 'GET', '/api/chats')).data.chats[0].preview).toBe('Older message');
    });

    it('a message the server cannot decrypt is never wiped: the chat is left as it is (whole-system review, 13 Dec 2026)', async () => {
        await plainChat();
        await alice.addDevice('A phone');
        env.LEGACY_CONVERT_AFTER = String(now() - 1);
        const good = env.MSG_KEY;
        env.MSG_KEY = Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))).toString('base64'); // wrong key
        expect(await convertLegacy(env, now())).toBe(0);
        let rows = db.prepare('SELECT iv, ciphertext FROM messages').all() as any[];
        expect(rows.length).toBe(3);
        expect(rows.every((r) => r.iv !== 'moved' && r.ciphertext !== '')).toBe(true); // nothing lost
        expect(db.prepare('SELECT COUNT(*) AS n FROM legacy_sections').get()).toEqual({ n: 0 });
        env.MSG_KEY = good;                     // key fixed: the next run converts it
        expect(await convertLegacy(env, now())).toBe(1);
        rows = db.prepare('SELECT iv, ciphertext FROM messages').all() as any[];
        expect(rows.every((r) => r.iv === 'moved' && r.ciphertext === '')).toBe(true);
    });

    it('once MSG_KEY is gone (LEGACY_DONE), the server never decrypts anything', async () => {
        await plainChat();
        env.LEGACY_DONE = '1';
        env.MSG_KEY = 'not-a-key';
        const spy = jest.spyOn(globalThis.crypto.subtle, 'decrypt');
        try {
            const c = (await call(alice.tg, 'GET', `/api/chats/${chatId}`)).data;
            expect(c.messages).toEqual([]);
            expect((await call(alice.tg, 'GET', '/api/chats')).data.chats[0].preview).toBe('Older message');
            expect((await call(alice.tg, 'GET', `/api/chats/${chatId}/verify`)).data.ok).toBe(true);
            expect((await call(alice.tg, 'POST', `/api/chats/${chatId}/messages`, { text: 'plain' })).status).toBe(410);
            expect(await convertLegacy(env, now())).toBe(0);
            expect(spy).not.toHaveBeenCalled();
        } finally { spy.mockRestore(); }
    });
});

describe('lost all devices and a thief keeps one (item 61 follow-up)', () => {
    it('the wallet removes the stolen device at once; nobody seals to a key it can still open; the new device takes over', async () => {
        const stolen = await alice.addDevice('A old phone');
        const b1 = await bob.addDevice('B phone');
        const sB = await bob.session(chatId, alice, b1);
        expect((await sB.send('hello')).state).toBe('sent');
        // Alice gets a new phone; the wallet adds it, but it must wait 24 h because the stolen phone is active
        const fresh = deriveDeviceKeys(newDeviceSeed(), CTX);
        const l = await alice.log();
        const add = canonical({ v: 1, net: 'mainnet', wallet: alice.w.raw, seq: l.seq + 1, prev: l.head, type: 'add', time: now(),
            device: { signPk: pk(fresh.signPk), boxPk: pk(fresh.boxPk), kind: 'phone', name: 'A new phone' }, expires: now() + CERT_SECONDS });
        const nonce = (await call(alice.tg, 'GET', '/api/keys/nonce')).data.nonce;
        const w1 = await call(alice.tg, 'POST', '/api/keys', { entry: add, auth: { by: 'wallet', proof: tonProof(alice.w, walletPayload(nonce, await entryHash(add, C))) } });
        expect(w1.data.pending).toBe(true);
        // the thief stops it...
        const cancel = (dev: DeviceKeys, hash: string) => call(alice.tg, 'POST', '/api/keys/pending/cancel', { device: pk(dev.signPk), sig: pk(sodium.crypto_sign_detached(cancelSigMessage(hash), dev.signSk)) });
        expect((await cancel(stolen, w1.data.hash)).status).toBe(200);
        // ...so Alice removes the stolen phone with her wallet: instant
        const l2 = await alice.log();
        const rm = canonical({ v: 1, net: 'mainnet', wallet: alice.w.raw, seq: l2.seq + 1, prev: l2.head, type: 'remove', time: now(), target: pk(stolen.signPk) });
        // a wallet-only removal waits 24 h (H6), and the stolen phone can't stop its own removal...
        const n1 = (await call(alice.tg, 'GET', '/api/keys/nonce')).data.nonce;
        const slow = await call(alice.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'wallet', proof: tonProof(alice.w, walletPayload(n1, await entryHash(rm, C))) } });
        expect(slow.data.pending).toBe(true);
        expect((await cancel(stolen, slow.data.hash)).status).toBe(403);
        // ...but with the on-chain removal transaction it is instant
        onChainRevoked = new Map([[pk(stolen.signPk), now()]]);
        const n2 = (await call(alice.tg, 'GET', '/api/keys/nonce')).data.nonce;
        const r = await call(alice.tg, 'POST', '/api/keys', { entry: rm, auth: { by: 'wallet', proof: tonProof(alice.w, walletPayload(n2, await entryHash(rm, C))) } });
        expect(r.status).toBe(200);
        expect(r.data.pending).toBe(false);
        // Alice's current chat key could still be opened by the stolen phone: it is marked stale
        expect((await alice.state()).account!.stale).toBe(true);
        // Bob's next message waits on his phone instead of going to that key; the server also refuses it
        expect((await sB.send('are you there?')).state).toBe('waiting');
        // the stolen phone can't stop anything any more
        const add2 = canonical({ v: 1, net: 'mainnet', wallet: alice.w.raw, seq: l2.seq + 2, prev: (await alice.log()).head, type: 'add', time: now(),
            device: { signPk: pk(fresh.signPk), boxPk: pk(fresh.boxPk), kind: 'phone', name: 'A new phone' }, expires: now() + CERT_SECONDS });
        const n3 = (await call(alice.tg, 'GET', '/api/keys/nonce')).data.nonce;
        const w2 = await call(alice.tg, 'POST', '/api/keys', { entry: add2, auth: { by: 'wallet', proof: tonProof(alice.w, walletPayload(n3, await entryHash(add2, C))) } });
        expect(w2.data.pending).toBe(false); // no active device left: no wait
        alice.devices = [fresh];
        await alice.rotate();
        expect((await alice.state()).account!.stale).toBe(false);
        expect(await sB.flushWaiting()).toBe(1);
        // the new phone reads it; the stolen one can't open the new key
        const sA = await alice.session(chatId, bob, fresh);
        const got = await sA.receive(await alice.rows(chatId));
        expect(got.messages.map((m) => m.text)).toContain('are you there?');
        const thief = await accountKeysFor((await alice.log()).entries, softDevice(stolen, sodium));
        const current = (await alice.state()).account!.pk;
        expect(thief.some((k) => b64url(k.pk) === current)).toBe(false);
    });
});
