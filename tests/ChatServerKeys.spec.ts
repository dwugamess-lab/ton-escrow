// Locked chat key log on the chat server (item 58, 12 Dec 2026). Fake keys and tokens only.
// Real SQLite in memory, a fake blockchain for wallet keys, real Ed25519 / SHA-256.
import { readFileSync } from 'node:fs';
import { createHmac, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Address } from '@ton/core';
import { keyPairFromSeed, sign, KeyPair } from '@ton/crypto';
import { createServer, Env, D1, D1Stmt, e2eeFor } from '../chat-server/src/server';
import { ChainReads } from '../chat-server/src/chain';
import { e2eeReady, deriveDeviceKeys, newDeviceSeed, newAccountKey, DeviceKeys } from '../app/src/e2ee/core';
import {
    CERT_SECONDS, GENESIS, KeyEntry, b64url, canonical, cancelSigMessage, entryHash, entrySigMessage, walletPayload, webCryptoFns,
    applyEntry, emptyState, parseEntry, replayLog, fromB64url,
} from '../app/src/e2ee/keylog';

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
const DOMAIN = 'twinseal.pages.dev';
const ORIGIN = 'https://twinseal.pages.dev';
const CTX = { network: 'mainnet' as const, origin: ORIGIN };
const addr = (b: string) => Address.parseRaw('0:' + b.repeat(32));
const C = webCryptoFns();

function initData(userId: number): string {
    const fields: Record<string, string> = { auth_date: String(Math.floor(Date.now() / 1000)), query_id: 'q' + userId, user: JSON.stringify({ id: userId, first_name: 'U' + userId }) };
    const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
    const secret = createHmac('sha256', 'WebAppData').update(BOT).digest();
    return new URLSearchParams({ ...fields, hash: createHmac('sha256', secret).update(check).digest('hex') }).toString();
}

interface W { addr: Address; raw: string; kp: KeyPair }
function wallet(b: string): W {
    const kp = keyPairFromSeed(createHash('sha256').update('seed' + b).digest());
    const a = addr(b);
    return { addr: a, raw: a.toRawString(), kp };
}
function tonProof(w: W, payload: string, opts: { signer?: KeyPair } = {}) {
    const ts = Math.floor(Date.now() / 1000);
    const wc = Buffer.alloc(4); wc.writeInt32BE(w.addr.workChain);
    const dl = Buffer.alloc(4); dl.writeUInt32LE(Buffer.byteLength(DOMAIN));
    const tsb = Buffer.alloc(8); tsb.writeBigUInt64LE(BigInt(ts));
    const msg = Buffer.concat([Buffer.from('ton-proof-item-v2/'), wc, w.addr.hash, dl, Buffer.from(DOMAIN), tsb, Buffer.from(payload)]);
    const full = Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), createHash('sha256').update(msg).digest()]);
    const sig = sign(createHash('sha256').update(full).digest(), (opts.signer ?? w.kp).secretKey);
    return { timestamp: ts, domain: { lengthBytes: Buffer.byteLength(DOMAIN), value: DOMAIN }, payload, signature: sig.toString('base64') };
}

const pubkeys = new Map<string, string>();
const chainReads: string[] = [];
const fakeReads = {
    publicKey: async (a: Address) => { chainReads.push('key'); return pubkeys.get(a.toRawString()) ?? null; },
    revocations: async () => { chainReads.push('revocations'); return revokedOnChain; },
} as unknown as ChainReads;
let revokedOnChain = new Map<string, number>();
const sent: any[] = [];
const server = createServer(() => fakeReads, { fetch: async (_u, init) => { sent.push(JSON.parse(String(init.body))); return new Response('{"ok":true}'); } });

let db: DatabaseSync;
let env: Env;
async function call(user: number, method: string, path: string, body?: unknown) {
    const h: Record<string, string> = { 'Content-Type': 'application/json', Origin: ORIGIN, 'X-Init-Data': initData(user) };
    const res = await server.fetch(new Request('https://chat.example' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
    return { status: res.status, data: (await res.json().catch(() => null)) as any };
}
async function link(user: number, w: W) {
    const { data } = await call(user, 'GET', '/api/proof/payload');
    return call(user, 'POST', '/api/wallet/link', { address: w.addr.toString(), proof: tonProof(w, data.payload), network: '-239' });
}

let sodium: any;
const ALICE = 2001, EVE = 2002;
let alice: W, eve: W;
const now = () => Math.floor(Date.now() / 1000);

beforeAll(async () => {
    sodium = await e2eeReady();
    alice = wallet('a1');
    eve = wallet('e1');
    for (const w of [alice, eve]) pubkeys.set(w.raw, w.kp.publicKey.toString('hex'));
});

beforeEach(async () => {
    jest.restoreAllMocks();
    db = new DatabaseSync(':memory:');
    db.exec(readFileSync(__dirname + '/../chat-server/schema.sql', 'utf8'));
    env = {
        DB: d1(db), BOT_TOKEN: BOT, MSG_KEY: Buffer.alloc(32, 7).toString('base64'), TON_NETWORK: 'mainnet',
        FRONTEND_DOMAIN: DOMAIN, FRONTEND_ORIGINS: ORIGIN, REGISTRY: addr('11').toString(), COLLECTIONS: addr('22').toString(),
        E2EE: '1', BOT_USERNAME: 'TwinsealBot',
    };
    sent.length = 0;
    expect((await link(ALICE, alice)).status).toBe(200);
});

// ---------- building entries like the app will ----------
const pk = (k: Uint8Array) => b64url(k);
function dev(): DeviceKeys { return deriveDeviceKeys(newDeviceSeed(), CTX); }
function entry(e: Partial<KeyEntry> & { seq: number; prev: string; type: KeyEntry['type'] }, w = alice): string {
    return canonical({ v: 1, net: 'mainnet', wallet: w.raw, time: now(), ...e });
}
function addEntry(seq: number, prev: string, d: DeviceKeys, name = 'Phone'): string {
    return entry({ seq, prev, type: 'add', device: { signPk: pk(d.signPk), boxPk: pk(d.boxPk), kind: 'phone', name }, expires: now() + CERT_SECONDS });
}
function devAuth(text: string, by: DeviceKeys) {
    return { by: 'device', device: pk(by.signPk), sig: pk(sodium.crypto_sign_detached(entrySigMessage(text), by.signSk)) };
}
async function walletAuth(text: string, w = alice, user = ALICE, signer?: KeyPair) {
    const { data } = await call(user, 'GET', '/api/keys/nonce');
    return { by: 'wallet', proof: tonProof(w, walletPayload(data.nonce, await entryHash(text, C)), { signer }) };
}
async function post(text: string, auth: unknown, user = ALICE) {
    return call(user, 'POST', '/api/keys', { entry: text, auth });
}
async function firstDevice() {
    const d = dev();
    const text = addEntry(1, GENESIS, d);
    const r = await post(text, await walletAuth(text));
    expect(r.status).toBe(200);
    expect(r.data.pending).toBe(false);
    return { d, head: r.data.hash as string };
}

describe('key log: switch', () => {
    it('is off (404) unless E2EE is "1", and /health says which', async () => {
        env.E2EE = undefined;
        expect((await call(ALICE, 'GET', '/api/keys/nonce')).status).toBe(404);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).status).toBe(404);
        const h = await server.fetch(new Request('https://chat.example/health'), env);
        expect((await h.json() as any).e2ee).toBe(false);
        env.E2EE = '1';
        expect((await call(ALICE, 'GET', '/api/keys/nonce')).status).toBe(200);
    });
});

describe('key log: valid chain (item 58)', () => {
    it('first device by wallet, second by device, renew, account key, remove: all accepted and readable', async () => {
        const { d, head } = await firstDevice();
        const d2 = dev();
        const t2 = addEntry(2, head, d2, 'Laptop');
        const r2 = await post(t2, devAuth(t2, d));
        expect(r2.status).toBe(200);
        const realNow = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(realNow + 3600 * 1000); // an hour later: renewing moves the end later
        const t3 = entry({ seq: 3, prev: r2.data.hash, type: 'renew', target: pk(d2.signPk), expires: now() + CERT_SECONDS });
        const r3 = await post(t3, devAuth(t3, d2));
        expect(r3.status).toBe(200);
        const acc = newAccountKey();
        const seals = [d, d2].map((x) => ({ device: pk(x.signPk), box: pk(sodium.crypto_box_seal(acc.sk, x.boxPk)) }));
        const t4 = entry({ seq: 4, prev: r3.data.hash, type: 'account', account: { gen: 1, pk: pk(acc.pk), seals } });
        const r4 = await post(t4, devAuth(t4, d));
        expect(r4.status).toBe(200);
        const t5 = entry({ seq: 5, prev: r4.data.hash, type: 'remove', target: pk(d2.signPk) });
        expect((await post(t5, devAuth(t5, d2))).status).toBe(200);

        const log = await call(EVE, 'GET', '/api/keys/' + alice.raw);
        expect(log.status).toBe(403); // must have a confirmed wallet to read
        expect((await link(EVE, eve)).status).toBe(200);
        const r = await call(EVE, 'GET', '/api/keys/' + encodeURIComponent(alice.addr.toString()));
        expect(r.status).toBe(200);
        expect(r.data.seq).toBe(5);
        // Anyone can replay it with the same rules (peers also check wallet proofs themselves, item 59).
        const st = await replayLog('mainnet', alice.raw, r.data.entries, C, async () => true);
        expect(st.head).toBe(r.data.head);
        expect(st.devices.get(pk(d2.signPk))!.removed).toBe(true);
        expect(st.account!.gen).toBe(1);
        // A device can open the account key sealed to it.
        const mySeal = parseEntry(r.data.entries[3].entry).account!.seals.find((s) => s.device === pk(d.signPk))!;
        expect(sodium.to_hex(sodium.crypto_box_seal_open(fromB64url(mySeal.box), d.boxPk, d.boxSk))).toBe(sodium.to_hex(acc.sk));
    });
});

describe('key log: refused steps (item 58)', () => {
    it('whole-picture review round 3: a device removes ITSELF with no wallet and no transaction; the phone it paired stays', async () => {
        env.E2EE_REVOKE = addr('33').toString(); // removal switched on: still no on-chain step for leaving by yourself
        const { d: oldPhone, head } = await firstDevice();
        const newPhone = dev();
        const t2 = addEntry(2, head, newPhone, 'New phone');
        const r2 = await post(t2, devAuth(t2, oldPhone));
        expect(r2.status).toBe(200);
        const t3 = entry({ seq: 3, prev: r2.data.hash, type: 'remove', target: pk(oldPhone.signPk) });
        const r3 = await post(t3, devAuth(t3, oldPhone));
        expect(r3.status).toBe(200);
        expect(r3.data.pending).toBeFalsy();
        // the new phone is still active and alone: a chat key sealed only to it is accepted
        const acc = newAccountKey();
        const t4 = entry({ seq: 4, prev: r3.data.hash, type: 'account', account: { gen: 1, pk: pk(acc.pk), seals: [{ device: pk(newPhone.signPk), box: pk(sodium.crypto_box_seal(acc.sk, newPhone.boxPk)) }] } });
        expect((await post(t4, devAuth(t4, newPhone))).status).toBe(200);
        // the old phone signs nothing any more
        const t5 = entry({ seq: 5, prev: head, type: 'renew', target: pk(oldPhone.signPk), expires: now() + CERT_SECONDS });
        expect((await post(t5, devAuth(t5, oldPhone))).status).not.toBe(200);
    });

    it('bad device signature, removed or unknown device, wrong previous hash, same number twice (fork)', async () => {
        const { d, head } = await firstDevice();
        const d2 = dev();
        const t2 = addEntry(2, head, d2);
        const forged = devAuth(t2, d);
        forged.sig = pk(sodium.crypto_sign_detached(entrySigMessage(t2 + ' '), d.signSk));
        expect((await post(t2, forged)).data.error).toMatch(/signature is wrong/);
        expect((await post(t2, devAuth(t2, dev()))).data.error).toMatch(/not active/);
        const wrongPrev = addEntry(2, 'ab'.repeat(32), d2);
        expect((await post(wrongPrev, devAuth(wrongPrev, d))).status).toBe(409);
        const ok = await post(t2, devAuth(t2, d));
        expect(ok.status).toBe(200);
        // fork: another entry number 2
        const d3 = dev();
        const fork = addEntry(2, head, d3);
        const f = await post(fork, devAuth(fork, d));
        expect(f.status).toBe(409);
        expect(f.data.error).toMatch(/already taken/);
        // skipping a number
        const skip = addEntry(4, ok.data.hash, d3);
        expect((await post(skip, devAuth(skip, d))).data.error).toMatch(/missing/);
    });

    it('the first entry must be a wallet-approved device', async () => {
        const d = dev();
        const t = addEntry(1, GENESIS, d);
        const r = await post(t, devAuth(t, d));
        expect(r.status).toBe(400);
        expect(r.data.error).toMatch(/first step/);
    });

    it('only your own confirmed wallet, canonical JSON, no extra fields, sane expiry', async () => {
        const d = dev();
        const other = addEntry(1, GENESIS, d).replace(alice.raw, eve.raw);
        expect((await post(other, await walletAuth(other))).status).toBe(403);
        const spaced = addEntry(1, GENESIS, d).replace('{"', '{ "');
        expect((await post(spaced, await walletAuth(addEntry(1, GENESIS, d)))).data.error).toMatch(/canonical|JSON/);
        const extra = canonical({ ...JSON.parse(addEntry(1, GENESIS, d)), evil: 1 });
        expect((await post(extra, await walletAuth(extra))).data.error).toMatch(/unexpected field/);
        const long = entry({ seq: 1, prev: GENESIS, type: 'add', device: { signPk: pk(d.signPk), boxPk: pk(d.boxPk), kind: 'phone', name: 'P' }, expires: now() + 30 * 86400 });
        expect((await post(long, await walletAuth(long))).data.error).toMatch(/certificate end/);
    });

    it('account key must be sealed to exactly the active devices and come from a device', async () => {
        const { d, head } = await firstDevice();
        const acc = newAccountKey();
        const missing = entry({ seq: 2, prev: head, type: 'account', account: { gen: 1, pk: pk(acc.pk), seals: [{ device: pk(dev().signPk), box: pk(sodium.crypto_box_seal(acc.sk, d.boxPk)) }] } });
        expect((await post(missing, devAuth(missing, d))).data.error).toMatch(/every active device/);
        const good = entry({ seq: 2, prev: head, type: 'account', account: { gen: 1, pk: pk(acc.pk), seals: [{ device: pk(d.signPk), box: pk(sodium.crypto_box_seal(acc.sk, d.boxPk)) }] } });
        expect((await post(good, await walletAuth(good))).data.error).toMatch(/must come from one of your devices/);
        const wrongGen = good.replace('"gen":1', '"gen":2');
        expect((await post(wrongGen, devAuth(wrongGen, d))).data.error).toMatch(/generation/);
        expect((await post(good, devAuth(good, d))).status).toBe(200);
    });
});

describe('key log: wallet approvals (item 58)', () => {
    it('nonce is single-use, tied to this Telegram account, and the proof must name this entry', async () => {
        const d = dev();
        const t = addEntry(1, GENESIS, d);
        const auth = await walletAuth(t);
        // a different entry with the same proof: refused before the nonce is used
        const t2 = addEntry(1, GENESIS, dev());
        expect((await post(t2, auth)).data.error).toMatch(/different step/);
        expect((await post(t, auth)).status).toBe(200);
        // replaying the same nonce for a fresh log fails (nonce gone)
        db.exec('DELETE FROM key_log');
        const again = await post(t, auth);
        expect(again.status).toBe(400);
        expect(again.data.error).toMatch(/expired/);
    });

    it('a nonce made by another Telegram account does not work, and a forged wallet signature is refused', async () => {
        expect((await link(EVE, eve)).status).toBe(200);
        const t = addEntry(1, GENESIS, dev());
        const fromEve = await walletAuth(t, alice, EVE);
        expect((await post(t, fromEve)).data.error).toMatch(/expired/);
        const forged = await walletAuth(t, alice, ALICE, eve.kp);
        expect((await post(t, forged)).data.error).toMatch(/signature/);
    });

    it('a wallet-only new device waits 24 h when other devices exist; bot warns; then it can be finished', async () => {
        const { head } = await firstDevice();
        const d2 = dev();
        const t2 = addEntry(2, head, d2, 'New laptop');
        const r = await post(t2, await walletAuth(t2));
        expect(r.status).toBe(200);
        expect(r.data.pending).toBe(true);
        expect(sent.some((m) => m.chat_id === ALICE && /new device \("Computer"\)|new device \("Phone"\)/.test(m.text))).toBe(true);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending.seq).toBe(2);
        const early = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(early.status).toBe(409);
        expect(early.data.error).toMatch(/Still waiting/);
        const later = Date.now() + 24 * 3600 * 1000 + 1000;
        jest.spyOn(Date, 'now').mockReturnValue(later);
        // started from another Telegram account: refused (L18)
        const realTg = (db.prepare('SELECT tg_id FROM key_pending').get() as any).tg_id;
        db.prepare('UPDATE key_pending SET tg_id = ?').run(realTg + 1);
        const other = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(other.status).toBe(403);
        expect(other.data.error).toMatch(/another Telegram account/);
        db.prepare('UPDATE key_pending SET tg_id = ?').run(realTg);
        const fin = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(fin.status).toBe(200);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.seq).toBe(2);
    });

    it('item 67 review N7: a waiting device whose key the wallet removed ON-CHAIN can\'t be finished', async () => {
        const { head } = await firstDevice();
        const thief = dev();
        const t2 = addEntry(2, head, thief, 'Thief laptop');
        expect((await post(t2, await walletAuth(t2))).data.pending).toBe(true);
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 3600 * 1000 + 1000);
        env.E2EE_REVOKE = Address.parseRaw('0:' + 'ee'.repeat(32)).toString();
        revokedOnChain = new Map([[pk(thief.signPk), now()]]);
        const fin = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(fin.status).toBe(409);
        expect(fin.data.error).toMatch(/removed on the blockchain/);
        expect(db.prepare('SELECT COUNT(*) AS n FROM key_pending').get()).toEqual({ n: 0 });
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.seq).toBe(1);
        revokedOnChain = new Map();
        env.E2EE_REVOKE = undefined;
    });

    it('item 67 review H6: a wallet-only removal waits 24 h, unless the on-chain removal has landed', async () => {
        const { d, head } = await firstDevice();
        const d2 = dev();
        const t2 = addEntry(2, head, d2, 'Laptop');
        const r2 = await post(t2, devAuth(t2, d));
        expect(r2.status).toBe(200);
        const rm = entry({ seq: 3, prev: r2.data.hash, type: 'remove', target: pk(d2.signPk) });
        env.E2EE_REVOKE = Address.parseRaw('0:' + 'ee'.repeat(32)).toString();
        const w = await post(rm, await walletAuth(rm));
        expect(w.status).toBe(200);
        expect(w.data.pending).toBe(true);
        expect(sent.some((m) => m.chat_id === ALICE && /asked to remove the device "(Phone|Computer)"/.test(m.text))).toBe(true);
        // the device being removed can't stop its own removal
        const self = { device: pk(d2.signPk), sig: pk(sodium.crypto_sign_detached(cancelSigMessage(w.data.hash), d2.signSk)) };
        expect((await call(ALICE, 'POST', '/api/keys/pending/cancel', self)).status).toBe(403);
        // the transaction isn't on the chain yet: still waiting
        expect((await call(ALICE, 'POST', '/api/keys/pending/onchain', {})).data).toEqual({ done: false, waiting: true });
        // now it is: the removal goes in at once
        revokedOnChain = new Map([[pk(d2.signPk), now()]]);
        expect((await call(ALICE, 'POST', '/api/keys/pending/onchain', {})).data).toEqual({ done: true, waiting: false });
        const log = await call(ALICE, 'GET', '/api/keys/' + alice.raw);
        expect(log.data.seq).toBe(3);
        expect(log.data.pending).toBeFalsy();
        revokedOnChain = new Map();
        env.E2EE_REVOKE = undefined;
    });

    it('whole-picture review W-A/W-B: the device being removed signs nothing while its removal waits; one waiting step per wallet; sealed names stay out of bot notices', async () => {
        const { d, head } = await firstDevice();
        const d2 = dev();
        const t2 = addEntry(2, head, d2, 's1:' + 'A'.repeat(70)); // a sealed name (M20)
        const r2 = await post(t2, devAuth(t2, d));
        expect(r2.status).toBe(200);
        const rm = entry({ seq: 3, prev: r2.data.hash, type: 'remove', target: pk(d2.signPk) });
        const w = await post(rm, await walletAuth(rm));
        expect(w.data.pending).toBe(true);
        // the bot notice names the kind, never the sealed blob
        const notice = sent.find((m) => m.chat_id === ALICE && /asked to remove the device/.test(m.text));
        expect(notice.text).toContain('the device "Phone"');
        expect(notice.text).not.toContain('s1:');
        // the device being removed can't push the waiting removal out of date with a step of its own
        const sneak = addEntry(3, r2.data.hash, dev(), 'Helper');
        const blocked = await post(sneak, devAuth(sneak, d2));
        expect(blocked.status).toBe(403);
        expect(blocked.data.code).toBe('key-being-removed');
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending.hash).toBe(w.data.hash);
        // a second wallet-only step never silently replaces the waiting removal
        const t3 = addEntry(3, r2.data.hash, dev(), 'Other');
        const second = await post(t3, await walletAuth(t3));
        expect(second.status).toBe(409);
        expect(second.data.code).toBe('key-waiting-other');
        expect(second.data.error).toMatch(/A device removal approved with your wallet is already waiting/);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending.hash).toBe(w.data.hash);
        // the same removal again is fine (a retry)
        expect((await post(rm, await walletAuth(rm))).status).toBe(200);
        // a retry built later (new time, so a new hash) is the same removal: the waiting one, with its clock kept
        // (whole-picture review, round 2)
        const rmLater = entry({ seq: 3, prev: r2.data.hash, type: 'remove', target: pk(d2.signPk), time: now() + 600 });
        const again = await post(rmLater, await walletAuth(rmLater));
        expect(again.status).toBe(200);
        expect(again.data.hash).toBe(w.data.hash);
        expect(again.data.readyAt).toBe(w.data.readyAt);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending.hash).toBe(w.data.hash);
        // after its 24 h it can be put in from ANOTHER Telegram account holding the same wallet (a removal only takes
        // a device out; round 2, Mistral)
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 24 * 3600 * 1000 + 1000);
        db.prepare('UPDATE key_pending SET tg_id = ?').run(EVE);
        const fin = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(fin.status).toBe(200);
        const log = await call(ALICE, 'GET', '/api/keys/' + alice.raw);
        expect(log.data.seq).toBe(3);
        expect(JSON.parse(log.data.entries[2].entry).type).toBe('remove');
    });

    it('whole-picture review W-B: a waiting step left more than a day past its time no longer blocks a new one', async () => {
        const { head } = await firstDevice();
        const t2 = addEntry(2, head, dev(), 'Forgotten');
        expect((await post(t2, await walletAuth(t2))).data.pending).toBe(true);
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 49 * 3600 * 1000);
        const t3 = addEntry(2, head, dev(), 'New one');
        const r = await post(t3, await walletAuth(t3));
        expect(r.status).toBe(200);
        expect(r.data.pending).toBe(true);
    });

    it('an existing device can stop a waiting wallet-only device; any device step also stops it', async () => {
        const { d, head } = await firstDevice();
        const t2 = addEntry(2, head, dev(), 'Thief');
        const r = await post(t2, await walletAuth(t2));
        expect(r.data.pending).toBe(true);
        const badSig = { device: pk(d.signPk), sig: pk(sodium.crypto_sign_detached(cancelSigMessage('00'.repeat(32)), d.signSk)) };
        expect((await call(ALICE, 'POST', '/api/keys/pending/cancel', badSig)).status).toBe(403);
        const stop = { device: pk(d.signPk), sig: pk(sodium.crypto_sign_detached(cancelSigMessage(r.data.hash), d.signSk)) };
        expect((await call(ALICE, 'POST', '/api/keys/pending/cancel', stop)).status).toBe(200);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending).toBeNull();

        // Again, but this time the real owner's device just takes the next step: the waiting one can't go in later.
        const t3 = addEntry(2, head, dev(), 'Thief 2');
        expect((await post(t3, await walletAuth(t3))).data.pending).toBe(true);
        const t0 = Date.now();
        jest.spyOn(Date, 'now').mockReturnValue(t0 + 3600 * 1000);
        const renew = entry({ seq: 2, prev: head, type: 'renew', target: pk(d.signPk), expires: now() + CERT_SECONDS });
        expect((await post(renew, devAuth(renew, d))).status).toBe(200);
        jest.spyOn(Date, 'now').mockReturnValue(t0 + 25 * 3600 * 1000);
        // a device step clears the waiting one at once
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.pending).toBeNull();
        expect((await call(ALICE, 'POST', '/api/keys/pending/finish', {})).status).toBe(404);
    });

    it('a "Stop it" that lands while the waiting device is being finished wins (item 67 review, P8-X1)', async () => {
        const { head } = await firstDevice();
        const t2 = addEntry(2, head, dev(), 'Thief');
        const r = await post(t2, await walletAuth(t2));
        expect(r.data.pending).toBe(true);
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 3600 * 1000);
        // finish() reads the waiting row, then replays the log: the owner's other device stops it right then.
        const real = env.DB.prepare;
        let raced = false;
        env.DB = { ...env.DB, prepare: (sql: string) => {
            if (!raced && /SELECT \* FROM key_log WHERE wallet/.test(sql)) { raced = true; db.prepare('DELETE FROM key_pending WHERE wallet = ?').run(alice.raw); }
            return real(sql);
        } };
        const fin = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(raced).toBe(true);
        expect(fin.status).toBe(409);
        expect(fin.data.error).toMatch(/stopped/);
        expect((await call(ALICE, 'GET', '/api/keys/' + alice.raw)).data.seq).toBe(1); // the stopped device never joined
    });

    it('a waiting device that no longer fits the log is dropped when finished', async () => {
        const { head } = await firstDevice();
        const t2 = addEntry(2, head, dev(), 'Late');
        expect((await post(t2, await walletAuth(t2))).data.pending).toBe(true);
        // the log moved on without clearing the waiting row (e.g. written by an older server version)
        db.prepare('INSERT INTO key_log (wallet, seq, hash, entry, auth, at) VALUES (?, 2, ?, ?, ?, ?)').run(alice.raw, 'cd'.repeat(32), '{}', '{}', now());
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 3600 * 1000);
        const fin = await call(ALICE, 'POST', '/api/keys/pending/finish', {});
        expect(fin.status).toBeGreaterThanOrEqual(400);
    });

    it('when every device has expired, the wallet brings one back (wallet-signed state wins over stale devices)', async () => {
        const { d, head } = await firstDevice();
        jest.spyOn(Date, 'now').mockReturnValue(Date.now() + (CERT_SECONDS + 3600) * 1000);
        // the old device can no longer sign anything
        const t = entry({ seq: 2, prev: head, type: 'renew', target: pk(d.signPk), expires: now() + CERT_SECONDS });
        expect((await post(t, devAuth(t, d))).data.error).toMatch(/not active/);
        // a new device approved by the wallet goes in at once (no active device to warn)
        const t2 = addEntry(2, head, dev());
        const r = await post(t2, await walletAuth(t2));
        expect(r.status).toBe(200);
        expect(r.data.pending).toBe(false);
    });
});

describe('backup number claims (item 67 review, E3)', () => {
    it('only the next number is accepted, so two devices can\'t both replace the backup', async () => {
        expect((await call(ALICE, 'GET', '/api/keys/backup-gen')).data.gen).toBe(0);
        expect((await call(ALICE, 'POST', '/api/keys/backup-gen', { gen: 3 })).status).toBe(200);   // first claim: any number (older backups had none)
        expect((await call(ALICE, 'GET', '/api/keys/backup-gen')).data.gen).toBe(3);
        expect((await call(ALICE, 'POST', '/api/keys/backup-gen', { gen: 4 })).status).toBe(200);
        // a second device that also read 3 and wants 4: refused, told a newer code is current
        const late = await call(ALICE, 'POST', '/api/keys/backup-gen', { gen: 4 });
        expect(late.status).toBe(409);
        expect(late.data.code).toBe('backup-newer');
        expect((await call(ALICE, 'POST', '/api/keys/backup-gen', { gen: 9 })).status).toBe(409);
        expect((await call(ALICE, 'POST', '/api/keys/backup-gen', { gen: 'x' })).status).toBe(400);
        // per Telegram account
        expect((await call(EVE, 'GET', '/api/keys/backup-gen')).data.gen).toBe(0);
    });
});

describe('key log rules without the server (item 58)', () => {
    it('applyEntry never changes the old state', async () => {
        const d = dev();
        const s0 = emptyState('mainnet', alice.raw);
        const t = addEntry(1, GENESIS, d);
        const r = await applyEntry(s0, t, { by: 'wallet', verified: true }, now(), C);
        expect(s0.seq).toBe(0);
        expect(s0.devices.size).toBe(0);
        expect(r.state.seq).toBe(1);
        await expect(applyEntry(r.state, t, { by: 'wallet', verified: true }, now(), C)).rejects.toThrow(/already taken/);
        await expect(applyEntry({ ...s0, net: 'testnet' }, t, { by: 'wallet', verified: true }, now(), C)).rejects.toThrow(/network/);
    });

    it('replay notices a stored hash that does not match', async () => {
        const d = dev();
        const t = addEntry(1, GENESIS, d);
        await expect(replayLog('mainnet', alice.raw, [{ entry: t, auth: { by: 'wallet', proof: {} as any }, at: now(), hash: 'ff'.repeat(32) }], C, async () => true)).rejects.toThrow(/does not match/);
        await expect(replayLog('mainnet', alice.raw, [{ entry: t, auth: { by: 'wallet', proof: {} as any }, at: now(), hash: await entryHash(t, C) }], C, async () => false)).rejects.toThrow(/not valid/);
    });

    it('base64url has exactly one spelling per value', () => {
        for (let n = 0; n < 70; n++) {
            const b = sodium.randombytes_buf(n);
            expect(sodium.to_hex(fromB64url(b64url(b)))).toBe(sodium.to_hex(b));
            expect(b64url(b)).toBe(sodium.to_base64(b, sodium.base64_variants.URLSAFE_NO_PADDING));
        }
        expect(() => fromB64url('AB=')).toThrow();
        expect(() => fromB64url('AF')).toThrow(); // non-zero spare bits
    });
});

describe('E2EE_TESTERS: locked chat on for the owner test accounts only (item 66)', () => {
    const base = { BOT_TOKEN: BOT, E2EE: '0', E2EE_TESTERS: '111, 222' } as unknown as Env;
    const req = (data?: string) => new Request('https://x/api/keys/log/abc', { headers: data ? { Authorization: 'tma ' + data } : {} });
    it('switches on only for a listed account with a genuine Telegram sign-in', async () => {
        expect((await e2eeFor(req(initData(111)), base)).E2EE).toBe('1');
        expect((await e2eeFor(req(initData(222)), base)).E2EE).toBe('1');
        expect((await e2eeFor(req(initData(333)), base)).E2EE).toBe('0');
        expect((await e2eeFor(req(), base)).E2EE).toBe('0');
        // A made-up sign-in naming a listed id, with a wrong signature, changes nothing.
        const forged = initData(111).replace(/hash=[0-9a-f]+/, 'hash=' + '0'.repeat(64));
        expect((await e2eeFor(req(forged), base)).E2EE).toBe('0');
    });
    it('changes nothing when the list is empty or the switch is already on', async () => {
        const none = { ...base, E2EE_TESTERS: '' } as Env;
        expect(await e2eeFor(req(initData(111)), none)).toBe(none);
        const on = { ...base, E2EE: '1' } as Env;
        expect(await e2eeFor(req(initData(333)), on)).toBe(on);
    });
    it('the server answers locked-chat calls for a listed account and 404 for anyone else', async () => {
        env = { ...env, E2EE: '0', E2EE_TESTERS: String(ALICE) } as Env;
        expect((await call(ALICE, 'GET', '/api/keys/nonce')).status).toBe(200);
        expect((await call(EVE, 'GET', '/api/keys/nonce')).status).toBe(404);
        env = { ...env, E2EE_TESTERS: '' } as Env;
        expect((await call(ALICE, 'GET', '/api/keys/nonce')).status).toBe(404);
    });
});
