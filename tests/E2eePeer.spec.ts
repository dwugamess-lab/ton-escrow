// Item 59 (12 Dec 2026): the other person's app checks keys itself, never trusting the chat server.
// Wallet proofs are made here with the real v3r2 / v4r2 / v5r1 wallet contracts from @ton/ton and
// signed exactly as TON Connect wallets sign ton_proof. (Proofs captured from real wallet apps are
// part of the owner's phone test, item 66.)
import { createHash } from 'node:crypto';
import { Address, beginCell, storeStateInit } from '@ton/core';
import { keyPairFromSeed, sign, KeyPair } from '@ton/crypto';
import { WalletContractV3R2, WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import { e2eeReady, deriveDeviceKeys, newAccountKey, newDeviceSeed, DeviceKeys } from '../app/src/e2ee/core';
import { isSealedName, logDeviceName, ownDeviceName } from '../app/src/e2ee/devname';
import { leafKey } from '../app/src/e2ee/keyroot';
import { OLD_APP_DOMAIN, PENDING_KEPT, proofDomainOk, walletProofTimeOk } from '../app/src/e2ee/peer';
import { WALLET_ADD_WAIT } from '../app/src/e2ee/keylog';
import {
    CERT_SECONDS, DEVICE_REMOVE_GAP_S, GENESIS, LEGACY_HISTORY, StoredEntry, legacySteps, approvalTree, b64url, deviceRemoveBlock, canonical, entryHash, entrySigMessage, pairCode, replayLog, walletPayload, webCryptoFns,
} from '../app/src/e2ee/keylog';
import {
    MAINNET_PROVIDERS, PeerCheckError, PeerEnv, Pin, chainKey, checkPeerLog, checkWalletApproval, keyFromStateInit, noticeText, safetyNumber,
} from '../app/src/e2ee/peer';

const C = webCryptoFns();
const DOMAIN = 'twinseal.pages.dev';
const CTX = { network: 'mainnet' as const, origin: 'https://' + DOMAIN };
let sodium: any;
beforeAll(async () => { sodium = await e2eeReady(); });

type Wal = { kp: KeyPair; raw: string; stateInit: string; kind: string };
function makeWallet(kind: 'v3r2' | 'v4r2' | 'v5r1', seed: string): Wal {
    const kp = keyPairFromSeed(createHash('sha256').update(seed).digest());
    const w = kind === 'v3r2' ? WalletContractV3R2.create({ workchain: 0, publicKey: kp.publicKey })
        : kind === 'v4r2' ? WalletContractV4.create({ workchain: 0, publicKey: kp.publicKey })
            : WalletContractV5R1.create({ workchain: 0, publicKey: kp.publicKey });
    const si = beginCell().store(storeStateInit(w.init)).endCell().toBoc().toString('base64');
    return { kp, raw: w.address.toRawString(), stateInit: si, kind };
}

function tonProof(w: Wal, payload: string, ts: number, opts: { signer?: KeyPair; domain?: string } = {}) {
    const domain = opts.domain ?? DOMAIN;
    const addr = Address.parseRaw(w.raw);
    const wc = Buffer.alloc(4); wc.writeInt32BE(addr.workChain);
    const dl = Buffer.alloc(4); dl.writeUInt32LE(Buffer.byteLength(domain));
    const tsb = Buffer.alloc(8); tsb.writeBigUInt64LE(BigInt(ts));
    const msg = Buffer.concat([Buffer.from('ton-proof-item-v2/'), wc, addr.hash, dl, Buffer.from(domain), tsb, Buffer.from(payload)]);
    const full = Buffer.concat([Buffer.from([0xff, 0xff]), Buffer.from('ton-connect'), createHash('sha256').update(msg).digest()]);
    const sig = sign(createHash('sha256').update(full).digest(), (opts.signer ?? w.kp).secretKey);
    return { timestamp: ts, domain: { lengthBytes: Buffer.byteLength(domain), value: domain }, payload, signature: sig.toString('base64') };
}

const T0 = 1765500000;
const pk = (k: Uint8Array) => b64url(k);
function dev(): DeviceKeys { return deriveDeviceKeys(newDeviceSeed(), CTX); }

/** Builds a key log the way the app + server would, returning StoredEntry rows. */
class LogBuilder {
    entries: StoredEntry[] = [];
    constructor(public w: Wal) {}
    get head() { return this.entries.length ? this.entries[this.entries.length - 1].hash : GENESIS; }
    async add(d: DeviceKeys, by: DeviceKeys | 'wallet', at: number, opts: { stateInit?: boolean; name?: string; signer?: KeyPair; domain?: string } = {}) {
        const text = canonical({ v: 1, net: 'mainnet', wallet: this.w.raw, seq: this.entries.length + 1, prev: this.head, type: 'add', time: at,
            device: { signPk: pk(d.signPk), boxPk: pk(d.boxPk), kind: 'phone', name: opts.name ?? 'Phone' }, expires: at + CERT_SECONDS });
        return this.push(text, by, at, opts);
    }
    async remove(target: DeviceKeys, by: DeviceKeys | 'wallet', at: number) {
        const text = canonical({ v: 1, net: 'mainnet', wallet: this.w.raw, seq: this.entries.length + 1, prev: this.head, type: 'remove', time: at, target: pk(target.signPk) });
        return this.push(text, by, at);
    }
    async push(text: string, by: DeviceKeys | 'wallet', at: number, opts: { stateInit?: boolean; signer?: KeyPair; domain?: string } = {}) {
        const hash = await entryHash(text, C);
        let auth: any;
        if (by === 'wallet') {
            auth = { by: 'wallet', proof: tonProof(this.w, walletPayload('ab'.repeat(16), hash), at, opts) };
            if (opts.stateInit) auth.stateInit = this.w.stateInit;
        } else {
            auth = { by: 'device', device: pk(by.signPk), sig: pk(sodium.crypto_sign_detached(entrySigMessage(text), by.signSk)) };
        }
        this.entries.push({ entry: text, auth, at, hash });
        return this;
    }
}

/** Fake public RPC: toncenter and tonapi answers for get_public_key. */
function rpc(keys: Record<string, string>, opts: { tonapiKeys?: Record<string, string>; down?: 'toncenter' | 'tonapi' } = {}) {
    const calls: string[] = [];
    const f = async (url: string, init?: RequestInit) => {
        calls.push(url);
        if (url.startsWith(MAINNET_PROVIDERS.toncenter)) {
            if (opts.down === 'toncenter') return new Response('busy', { status: 503 });
            const addr = JSON.parse(String(init!.body)).address;
            const k = keys[addr];
            return Response.json(k ? { ok: true, result: { exit_code: 0, stack: [['num', '0x' + k.replace(/^0+/, '')]] } } : { ok: true, result: { exit_code: -13, stack: [] } });
        }
        if (url.startsWith(MAINNET_PROVIDERS.tonapi)) {
            if (opts.down === 'tonapi') return new Response('busy', { status: 503 });
            const addr = decodeURIComponent(url.split('/accounts/')[1].split('/')[0]);
            const k = (opts.tonapiKeys ?? keys)[addr];
            return k ? Response.json({ success: true, exit_code: 0, stack: [{ type: 'num', num: '0x' + k }], decoded: { public_key: k } }) : new Response('{}', { status: 404 });
        }
        throw new Error('unexpected host ' + url);
    };
    return { f, calls };
}

function env(fetchFn: any): PeerEnv {
    return { crypto: C, domain: DOMAIN, fetch: fetchFn, providers: MAINNET_PROVIDERS, keyCache: new Map() };
}

describe('wallet keys from stateInit (item 59)', () => {
    for (const kind of ['v3r2', 'v4r2', 'v5r1'] as const) {
        it(`${kind}: address = hash(stateInit), key read from its data`, () => {
            const w = makeWallet(kind, 'k' + kind);
            expect(keyFromStateInit(w.raw, w.stateInit)).toBe(w.kp.publicKey.toString('hex'));
        });
    }

    it('refuses a stateInit that makes another address, or an unknown wallet code', () => {
        const a = makeWallet('v4r2', 'a');
        const b = makeWallet('v4r2', 'b');
        expect(keyFromStateInit(a.raw, b.stateInit)).toBeNull();
        const odd = beginCell().store(storeStateInit({ code: beginCell().storeUint(1, 8).endCell(), data: beginCell().storeBuffer(Buffer.alloc(40)).endCell() })).endCell();
        const { contractAddress, loadStateInit } = require('@ton/core');
        const oddAddr = contractAddress(0, loadStateInit(odd.beginParse())).toRawString();
        expect(keyFromStateInit(oddAddr, odd.toBoc().toString('base64'))).toBeNull();
        expect(keyFromStateInit(a.raw, 'not base64!')).toBeNull();
    });
});

describe('wallet keys from public RPC (item 59)', () => {
    it('both providers must agree', async () => {
        const w = makeWallet('v4r2', 'r');
        const key = w.kp.publicKey.toString('hex');
        expect(await chainKey(rpc({ [w.raw]: key }).f, MAINNET_PROVIDERS, w.raw)).toBe(key);
        await expect(chainKey(rpc({ [w.raw]: key }, { tonapiKeys: { [w.raw]: 'ee'.repeat(32) } }).f, MAINNET_PROVIDERS, w.raw)).rejects.toThrow(/disagree/);
        await expect(chainKey(rpc({ [w.raw]: key }, { down: 'tonapi' }).f, MAINNET_PROVIDERS, w.raw)).rejects.toThrow(/right now/);
        await expect(chainKey(rpc({}).f, MAINNET_PROVIDERS, w.raw)).rejects.toThrow(/Can't read/);
    });

    it('never asks Twinseal servers', async () => {
        const w = makeWallet('v5r1', 'n');
        const r = rpc({ [w.raw]: w.kp.publicKey.toString('hex') });
        const log = await new LogBuilder(w).add(dev(), 'wallet', T0);
        await checkPeerLog(env(r.f), 'mainnet', w.raw, log.entries, null, T0);
        expect(r.calls.length).toBe(2);
        expect(r.calls.every((u) => /^https:\/\/(toncenter\.com|tonapi\.io)\//.test(u))).toBe(true);
    });
});

describe('wallet approvals checked by the peer (item 59)', () => {
    for (const kind of ['v3r2', 'v4r2', 'v5r1'] as const) {
        it(`${kind}: genuine proof accepted offline with stateInit; forged ones refused`, async () => {
            const w = makeWallet(kind, 'p' + kind);
            const noNet = env(async () => { throw new Error('no network expected'); });
            const ok = await new LogBuilder(w).add(dev(), 'wallet', T0, { stateInit: true });
            expect(await checkWalletApproval(noNet, w.raw, ok.entries[0])).toBe(true);
            const forged = await new LogBuilder(w).add(dev(), 'wallet', T0, { stateInit: true, signer: makeWallet(kind, 'x').kp });
            expect(await checkWalletApproval(noNet, w.raw, forged.entries[0])).toBe(false);
            const otherSite = await new LogBuilder(w).add(dev(), 'wallet', T0, { stateInit: true, domain: 'evil.example' });
            expect(await checkWalletApproval(noNet, w.raw, otherSite.entries[0])).toBe(false);
        });
    }

    it('19 Dec 2026: after the move to app.twinseal.app, only twinseal.pages.dev proofs signed before the move still count', async () => {
        expect(OLD_APP_DOMAIN).toEqual({ domain: 'twinseal.pages.dev', before: Date.parse('2026-12-17T06:00:00Z') / 1000 });
        const w = makeWallet('v4r2', 'moved');
        const live = { ...env(async () => { throw new Error('no network'); }), domain: 'app.twinseal.app', oldDomain: OLD_APP_DOMAIN };
        const before = OLD_APP_DOMAIN.before - 5 * 86400; // a tester's step 1 on 12 Dec
        const old = await new LogBuilder(w).add(dev(), 'wallet', before, { stateInit: true, domain: 'twinseal.pages.dev' });
        expect(await checkWalletApproval(live, w.raw, old.entries[0], true)).toBe(true);
        // ...but only for a step of the posted test history: the same proof in any other log is refused
        expect(await checkWalletApproval(live, w.raw, old.entries[0])).toBe(false);
        // the same old address with a proof signed after the move: refused (the server could only have taken it earlier)
        const after = await new LogBuilder(w).add(dev(), 'wallet', OLD_APP_DOMAIN.before + 60, { stateInit: true, domain: 'twinseal.pages.dev' });
        expect(await checkWalletApproval(live, w.raw, after.entries[0], true)).toBe(false);
        // no other older address: the test copy's own address and look-alikes are refused, even before the move
        for (const d of ['claude-project-thread-ezhh6a.twinseal.pages.dev', 'twinseal.pages.dev.evil.example', 'evil.example', 'twinseal.app']) {
            const other = await new LogBuilder(w).add(dev(), 'wallet', before, { stateInit: true, domain: d });
            expect(await checkWalletApproval(live, w.raw, other.entries[0], true)).toBe(false);
        }
        // the new address works as before
        const now = await new LogBuilder(w).add(dev(), 'wallet', OLD_APP_DOMAIN.before + 3600, { stateInit: true, domain: 'app.twinseal.app' });
        expect(await checkWalletApproval(live, w.raw, now.entries[0])).toBe(true);
        // without oldDomain (testnet, any other build), the old address is refused
        expect(await checkWalletApproval({ ...live, oldDomain: undefined }, w.raw, old.entries[0], true)).toBe(false);
        expect(proofDomainOk({ domain: 'app.twinseal.app', oldDomain: OLD_APP_DOMAIN }, { domain: { value: 'twinseal.pages.dev' }, timestamp: 1.5 }, true)).toBe(false);
        expect(proofDomainOk({ domain: 'app.twinseal.app', oldDomain: OLD_APP_DOMAIN }, { domain: { value: 'twinseal.pages.dev' }, timestamp: OLD_APP_DOMAIN.before - 1 }, true)).toBe(true);
        expect(proofDomainOk({ domain: 'app.twinseal.app', oldDomain: OLD_APP_DOMAIN }, { domain: { value: 'twinseal.pages.dev' }, timestamp: OLD_APP_DOMAIN.before }, true)).toBe(false);
    });

    it('a proof for another step, or far from when it arrived, is refused', async () => {
        const w = makeWallet('v4r2', 'q');
        const noNet = env(async () => { throw new Error('no network'); });
        const log = await new LogBuilder(w).add(dev(), 'wallet', T0, { stateInit: true });
        const moved = { ...log.entries[0], hash: 'cd'.repeat(32) };
        expect(await checkWalletApproval(noNet, w.raw, moved)).toBe(false);
        // a wallet-only new device is stored when the person taps Finish after the 24 h wait (F3): accepted
        const afterWait = { ...log.entries[0], at: T0 + 25 * 3600 };
        expect(await checkWalletApproval(noNet, w.raw, afterWait)).toBe(true);
        const tooLate = { ...log.entries[0], at: T0 + WALLET_ADD_WAIT + PENDING_KEPT + 2 * 3600 };
        expect(await checkWalletApproval(noNet, w.raw, tooLate)).toBe(false);
        const fromFuture = { ...log.entries[0], at: T0 - 7200 };
        expect(await checkWalletApproval(noNet, w.raw, fromFuture)).toBe(false);
        // a wallet-only removal can wait 24 h too (item 67 review, H6); any other wallet step must be within an hour
        expect(walletProofTimeOk({ entry: JSON.stringify({ type: 'remove' }), at: T0 + 25 * 3600 }, T0)).toBe(true);
        expect(walletProofTimeOk({ entry: JSON.stringify({ type: 'account' }), at: T0 + 7200 }, T0)).toBe(false);
        expect(walletProofTimeOk({ entry: JSON.stringify({ type: 'remove' }), at: T0 + 600 }, T0)).toBe(true);
        expect(walletProofTimeOk({ entry: 'junk', at: T0 }, T0)).toBe(false);
    });

    it('a server that invents a device for someone is caught', async () => {
        const w = makeWallet('v4r2', 'victim');
        const r = rpc({ [w.raw]: w.kp.publicKey.toString('hex') });
        // the "server" signs with its own key but claims it is the victim's wallet
        const fake = await new LogBuilder(w).add(dev(), 'wallet', T0, { signer: makeWallet('v4r2', 'server').kp });
        await expect(checkPeerLog(env(r.f), 'mainnet', w.raw, fake.entries, null, T0)).rejects.toThrow(/failed a check/);
    });
});

describe('pinning: rollback and fork (item 59)', () => {
    async function setup() {
        const w = makeWallet('v4r2', 'pin');
        const e = env(rpc({ [w.raw]: w.kp.publicKey.toString('hex') }).f);
        const d1 = dev();
        const b = await new LogBuilder(w).add(d1, 'wallet', T0, { stateInit: true });
        const first = await checkPeerLog(e, 'mainnet', w.raw, b.entries, null, T0);
        return { w, e, d1, b, first };
    }

    it('device names are sealed to the owner: their own devices read "Kave\'s iPhone", the other person sees "Phone" (item 67 review, M20)', async () => {
        const { w, e, d1, b, first } = await setup();
        const s = await e2eeReady();
        const old = newAccountKey(), cur = newAccountKey();
        const name = await logDeviceName("Kave's iPhone 📱", 'phone', pk(old.pk));
        expect(isSealedName(name)).toBe(true);
        expect(name).not.toContain('Kave');
        await b.add(dev(), d1, T0 + 60, { name });
        const st = await checkPeerLog(e, 'mainnet', w.raw, b.entries, first.pin, T0 + 60);   // the log accepts it
        expect(st.notices[0]).toMatchObject({ kind: 'device-added', name: 'Phone' });
        expect(noticeText(st.notices[0])).not.toContain('Kave');
        // own devices open it with any account key generation they hold (older ones come from the key history)
        expect(await ownDeviceName({ name, kind: 'phone' }, [cur, old])).toBe("Kave's iPhone 📱");
        expect(await ownDeviceName({ name, kind: 'phone' }, [cur])).toBe('Phone');            // can't open: the kind word
        expect(await ownDeviceName({ name: 's1:junk', kind: 'desktop' }, [cur])).toBe('Computer');
        expect(await ownDeviceName({ name: 'Old plain name', kind: 'phone' }, [])).toBe('Old plain name');
        // a first device (no account key yet) is written as the plain kind word
        expect(await logDeviceName('My PC', 'desktop', null)).toBe('Computer');
        // a long name in another script still fits the log's limit
        expect(isSealedName(await logDeviceName('電話'.repeat(30), 'phone', pk(cur.pk)))).toBe(true);
        const long = await logDeviceName('電話'.repeat(30), 'phone', pk(cur.pk));
        await b.add(dev(), d1, T0 + 120, { name: long });
        await expect(checkPeerLog(e, 'mainnet', w.raw, b.entries, null, T0 + 120)).resolves.toBeTruthy();
        void s;
    });

    it('pins the newest head; a log that goes back is refused', async () => {
        const { w, e, d1, b, first } = await setup();
        const d2 = dev();
        await b.add(d2, d1, T0 + 60, { name: 'Laptop' });
        const second = await checkPeerLog(e, 'mainnet', w.raw, b.entries, first.pin, T0 + 60);
        expect(second.pin.seq).toBe(2);
        expect(second.notices).toEqual([{ kind: 'device-added', device: pk(d2.signPk), name: 'Phone', deviceKind: 'phone' }]);
        expect(noticeText(second.notices[0])).toBe('This person added a new phone. Their security key changed.');
        const err = await checkPeerLog(e, 'mainnet', w.raw, b.entries.slice(0, 1), second.pin, T0 + 120).catch((x) => x);
        expect(err).toBeInstanceOf(PeerCheckError);
        expect(err.code).toBe('rollback');
    });

    it('item 66 test 9: removing a device shows "removed a device" once to the other person', async () => {
        const { w, e, d1, b, first } = await setup();
        const d2 = dev();
        await b.add(d2, d1, T0 + 60, { name: 'Telegram Web' });
        const seen = await checkPeerLog(e, 'mainnet', w.raw, b.entries, first.pin, T0 + 60);
        // a device can't sign away the last device besides itself and its own tree (F2): the wallet removes it
        await b.remove(d2, 'wallet', T0 + 120);
        const after = await checkPeerLog(e, 'mainnet', w.raw, b.entries, seen.pin, T0 + 120);
        expect(after.notices.map((n) => n.kind)).toContain('device-removed');
        expect(after.notices.map((n) => noticeText(n))).toContain('This person removed a device. Their security key changed.');
        // the next open shows nothing new
        expect((await checkPeerLog(e, 'mainnet', w.raw, b.entries, after.pin, T0 + 180)).notices).toEqual([]);
    });

    it('a different device-approved step at a seen number is a fork: chat stops', async () => {
        const { w, e, d1, b, first } = await setup();
        const branchA = new LogBuilder(w); branchA.entries = [...b.entries];
        await branchA.add(dev(), d1, T0 + 60, { name: 'A' });
        const pinA = (await checkPeerLog(e, 'mainnet', w.raw, branchA.entries, first.pin, T0 + 60)).pin;
        const branchB = new LogBuilder(w); branchB.entries = [...b.entries];
        await branchB.add(dev(), d1, T0 + 61, { name: 'B' });
        const err = await checkPeerLog(e, 'mainnet', w.raw, branchB.entries, pinA, T0 + 61).catch((x) => x);
        expect(err.code).toBe('fork');
    });

    it('the wallet wins a fork against a step only a device approved', async () => {
        const { w, e, d1, b, first } = await setup();
        // a stolen device d1 adds the thief's device
        const thief = new LogBuilder(w); thief.entries = [...b.entries];
        await thief.add(dev(), d1, T0 + 60, { name: 'Thief' });
        const pinThief = (await checkPeerLog(e, 'mainnet', w.raw, thief.entries, first.pin, T0 + 60)).pin;
        // the owner, with the wallet, takes a different step 2 (removes d1)
        const owner = new LogBuilder(w); owner.entries = [...b.entries];
        await owner.remove(d1, 'wallet', T0 + 70);
        const r = await checkPeerLog(e, 'mainnet', w.raw, owner.entries, pinThief, T0 + 70);
        expect(r.notices[0]).toEqual({ kind: 'wallet-override', seq: 2 });
        // but a device can never overrule a wallet-approved step
        const back = new LogBuilder(w); back.entries = [...b.entries];
        await back.add(dev(), d1, T0 + 80, { name: 'Again' });
        expect((await checkPeerLog(e, 'mainnet', w.raw, back.entries, r.pin, T0 + 80).catch((x) => x)).code).toBe('fork');
    });

    it('item 67 review M14: an OLD wallet step kept by the server can\'t overrule a newer device step', async () => {
        const { w, e, d1, b, first } = await setup();
        // the server kept a wallet-signed step 2 from earlier (e.g. a wallet add that was cancelled)...
        const old = new LogBuilder(w); old.entries = [...b.entries];
        await old.add(dev(), 'wallet', T0 + 30, { name: 'Old wallet add' });
        // ...then the person's device took step 2 for real
        const real = new LogBuilder(w); real.entries = [...b.entries];
        await real.add(dev(), d1, T0 + 60, { name: 'Laptop' });
        const pin = (await checkPeerLog(e, 'mainnet', w.raw, real.entries, first.pin, T0 + 60)).pin;
        // later the server shows the old wallet step instead: refused, it is older than the step it replaces
        const err = await checkPeerLog(e, 'mainnet', w.raw, old.entries, pin, T0 + 600).catch((x) => x);
        expect(err.code).toBe('fork');
        expect(err.message).toMatch(/old wallet approval/);
    });

    it('saved keys for another wallet are refused', async () => {
        const { e, first } = await setup();
        const other = makeWallet('v4r2', 'other');
        const log = await new LogBuilder(other).add(dev(), 'wallet', T0, { stateInit: true });
        await expect(checkPeerLog(e, 'mainnet', other.raw, log.entries, first.pin, T0)).rejects.toThrow(/another wallet/);
    });
});

describe('safety number (item 59)', () => {
    it('is the same for both people, 12 groups of 5 digits, and changes with any key', async () => {
        const a: Pin = { v: 1, wallet: '0:' + 'a'.repeat(64), seq: 1, head: '', steps: [], devices: ['A1', 'A2'], accountGen: 1, accountPk: 'AK' };
        const b: Pin = { v: 1, wallet: '0:' + 'b'.repeat(64), seq: 1, head: '', steps: [], devices: ['B1'], accountGen: 1, accountPk: 'BK' };
        const n1 = await safetyNumber(C, a, b);
        expect(n1).toMatch(/^(\d{5} ){11}\d{5}$/);
        expect(await safetyNumber(C, b, a)).toBe(n1);
        expect(await safetyNumber(C, { ...a, devices: ['A1'] }, b)).not.toBe(n1);
    });
});

describe('devices: certificates, renewals and on-chain removal (item 61)', () => {
    const w = () => makeWallet('v4r2', 'devices-61');
    const replay = (b: LogBuilder, revoked?: Map<string, number>) => replayLog('mainnet', b.w.raw, b.entries, C, async () => true, revoked);
    const renew = (b: LogBuilder, target: DeviceKeys, by: DeviceKeys | 'wallet', at: number, seqPrev?: { seq: number; prev: string }) =>
        b.push(canonical({ v: 1, net: 'mainnet', wallet: b.w.raw, seq: seqPrev?.seq ?? b.entries.length + 1, prev: seqPrev?.prev ?? b.head, type: 'renew', time: at,
            target: pk(target.signPk), expires: at + CERT_SECONDS }), by, at);

    it('a device whose 7-day certificate ran out cannot approve anything, nor renew itself', async () => {
        const d1 = dev(), d2 = dev();
        const b = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await b.add(d2, d1, T0 + CERT_SECONDS + 10);
        await expect(replay(b)).rejects.toThrow(/approving device is not active/);
        const b2 = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await renew(b2, d1, d1, T0 + CERT_SECONDS + 10);
        await expect(replay(b2)).rejects.toThrow(/not active/);
        // the wallet can bring it back
        const b3 = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await renew(b3, d1, 'wallet', T0 + CERT_SECONDS + 10);
        expect((await replay(b3)).devices.get(pk(d1.signPk))!.expires).toBe(T0 + 2 * CERT_SECONDS + 10);
    });

    it('item 67 review F1-F3: a device removes only devices added through it, never ends alone with its tree, once a day', async () => {
        const owner = dev(), laptop = dev(), thief = dev(), t1 = dev(), t2 = dev();
        // owner phone (wallet) adds a laptop; a stolen device (also wallet-added) pairs two helpers
        const b = await new LogBuilder(w()).add(owner, 'wallet', T0);
        await b.add(laptop, owner, T0 + 60);
        await b.add(thief, 'wallet', T0 + 120);
        await b.add(t1, thief, T0 + 180);
        await b.add(t2, t1, T0 + 240);
        const s = await replay(b);
        expect([...approvalTree(s, pk(thief.signPk))].sort()).toEqual([pk(t1.signPk), pk(t2.signPk)].sort());
        // F1: the stolen device can't remove the owner's phone or laptop
        expect(deviceRemoveBlock(s, pk(thief.signPk), pk(owner.signPk), T0 + 300)).toMatch(/only the wallet/);
        expect(deviceRemoveBlock(s, pk(t2.signPk), pk(laptop.signPk), T0 + 300)).toMatch(/only the wallet/);
        const tryRemove = async (target: DeviceKeys, by: DeviceKeys, at: number) => {
            await b.remove(target, by, at);
            const r = await replay(b).then(() => null, (x) => x);
            if (r) b.entries.pop();
            return r;
        };
        expect(String(await tryRemove(owner, thief, T0 + 300))).toMatch(/only the wallet/);
        // the owner's phone may remove its own laptop (others are left: the thief's tree isn't its own)
        expect(await tryRemove(laptop, owner, T0 + 300)).toBeNull();
        // F3: a second device-signed removal of another device the same day is refused...
        expect(String(await tryRemove(t2, thief, T0 + 400))).toMatch(/once a day/);
        // ...but removing itself is always fine and doesn't use the daily slot
        expect(await tryRemove(t2, t2, T0 + 400)).toBeNull();
        // F2: a day later, the thief may not remove its helper if only itself + its tree would be left... (owner still there: allowed)
        expect(await tryRemove(t1, thief, T0 + 300 + DEVICE_REMOVE_GAP_S)).toBeNull();
    });

    it('item 67 review F2: a device can\'t prune everything else down to itself and its tree', async () => {
        const a = dev(), b1 = dev();
        const b = await new LogBuilder(w()).add(a, 'wallet', T0);
        await b.add(b1, a, T0 + 60);
        const s = await replay(b);
        expect(deviceRemoveBlock(s, pk(a.signPk), pk(b1.signPk), T0 + 120)).toMatch(/use the wallet/);
        expect(deviceRemoveBlock(s, pk(b1.signPk), pk(b1.signPk), T0 + 120)).toBeNull();
    });

    it('19 Dec 2026: only the posted test history (exact wallet + head) is replayed without the later removal limits', async () => {
        const a = dev(), b1 = dev(), b2 = dev();
        const b = await new LogBuilder(w()).add(a, 'wallet', T0);
        await b.add(b1, a, T0 + 60);
        await b.remove(b1, a, T0 + 120);          // F2 refuses this today (13 Dec test: the phone removed the PC)
        await expect(replay(b)).rejects.toThrow(/use the wallet/);
        const key = await leafKey(C, 'mainnet', b.w.raw);
        const pinned = { [key]: `3:${b.entries[2].hash}` };
        const ok = (h: Record<string, string> | null) => replayLog('mainnet', b.w.raw, b.entries, C, async () => true, undefined, h);
        expect((await ok(pinned)).seq).toBe(3);
        expect(await legacySteps(C, 'mainnet', b.w.raw, b.entries, pinned)).toBe(3);
        // another head, another wallet, a log shorter than the pin, or testnet: no exception
        await expect(ok({ [key]: `3:${'ab'.repeat(32)}` })).rejects.toThrow(/use the wallet/);
        await expect(ok({ [await leafKey(C, 'mainnet', makeWallet('v4r2', 'other').raw)]: `3:${b.entries[2].hash}` })).rejects.toThrow(/use the wallet/);
        expect(await legacySteps(C, 'mainnet', b.w.raw, b.entries.slice(0, 2), pinned)).toBe(0);
        expect(await legacySteps(C, 'testnet', b.w.raw, b.entries)).toBe(0);
        // a step AFTER the pinned history gets today's rules in full
        const later = await new LogBuilder(w()).add(a, 'wallet', T0);
        await later.add(b1, a, T0 + 60);
        await later.add(b2, a, T0 + 90);
        await later.remove(b2, a, T0 + 120);
        await later.remove(b1, a, T0 + 120 + DEVICE_REMOVE_GAP_S);
        const lk = await leafKey(C, 'mainnet', later.w.raw);
        await expect(replayLog('mainnet', later.w.raw, later.entries, C, async () => true, undefined, { [lk]: `3:${later.entries[2].hash}` })).rejects.toThrow(/use the wallet/);
        // malformed pins never turn the exception on
        for (const bad of ['', '3', '0:' + b.entries[2].hash, '-1:' + b.entries[2].hash, '3.5:' + b.entries[2].hash, 'x:' + b.entries[2].hash, '4:' + b.entries[2].hash]) {
            expect(await legacySteps(C, 'mainnet', b.w.raw, b.entries, { [key]: bad })).toBe(0);
        }
        // a step after the pinned prefix is never "legacy", so an old-address wallet proof there is refused (round 2, Mistral)
        const two = await new LogBuilder(w()).add(a, 'wallet', T0);
        await two.add(b2, 'wallet', T0 + 60);
        const seen: boolean[] = [];
        await replayLog('mainnet', two.w.raw, two.entries, C, async (_se, legacy) => { seen.push(legacy); return true; }, undefined,
            { [await leafKey(C, 'mainnet', two.w.raw)]: `1:${two.entries[0].hash}` });
        expect(seen).toEqual([true, false]);
        // the built-in list is exactly the 4 wallets of the posted check #1, each with a sane "seq:head"
        expect(Object.keys(LEGACY_HISTORY)).toHaveLength(4);
        for (const [k, v] of Object.entries(LEGACY_HISTORY)) { expect(k).toMatch(/^[0-9a-f]{64}$/); expect(v).toMatch(/^[1-9]\d*:[0-9a-f]{64}$/); }
    });

    it('item 67 review C1(c): the wallet or the chain removes the named device and everything added through it', async () => {
        const owner = dev(), thief = dev(), t1 = dev(), t2 = dev(), laptop = dev();
        const b = await new LogBuilder(w()).add(owner, 'wallet', T0);
        await b.add(thief, owner, T0 + 60);   // e.g. a pair code the owner approved by mistake
        await b.add(t1, thief, T0 + 120);
        await b.add(t2, t1, T0 + 180);
        await b.add(laptop, 'wallet', T0 + 240);
        // wallet removal of the thief takes its helpers with it; the wallet-approved laptop stays
        await b.remove(thief, 'wallet', T0 + 300);
        const s = await replay(b);
        for (const k of [thief, t1, t2]) expect(s.devices.get(pk(k.signPk))!.removed).toBe(true);
        expect(s.devices.get(pk(owner.signPk))!.removed).toBe(false);
        expect(s.devices.get(pk(laptop.signPk))!.removed).toBe(false);
        // same through the chain: an on-chain removal naming only the thief
        const c = await new LogBuilder(w()).add(owner, 'wallet', T0);
        await c.add(thief, owner, T0 + 60);
        await c.add(t1, thief, T0 + 120);
        const sc = await replay(c, new Map([[pk(thief.signPk), T0 + 150]]));
        expect(sc.devices.get(pk(t1.signPk))!.removed).toBe(true);
        expect(sc.devices.get(pk(t1.signPk))!.removedAt).toBe(T0 + 150);
        // and a helper of an on-chain-removed device can't approve anything after that time
        await c.add(t2, t1, T0 + 200);
        await expect(replay(c, new Map([[pk(thief.signPk), T0 + 150]]))).rejects.toThrow(/removed on the blockchain/);
    });

    it('whole-picture review round 2: a device removing a device it added removes that device\'s helpers too; removing itself does not', async () => {
        const owner = dev(), phone = dev(), x = dev(), x1 = dev(), x2 = dev(), other = dev();
        const b = await new LogBuilder(w()).add(owner, 'wallet', T0);
        await b.add(other, 'wallet', T0 + 30);
        await b.add(x, owner, T0 + 60);   // a device the owner's phone paired, later stolen
        await b.add(x1, x, T0 + 120);     // helpers the thief paired through it
        await b.add(x2, x1, T0 + 180);
        await b.add(phone, owner, T0 + 200);
        await b.remove(x, owner, T0 + 300);
        const s = await replay(b);
        for (const k of [x, x1, x2]) { expect(s.devices.get(pk(k.signPk))!.removed).toBe(true); expect(s.devices.get(pk(k.signPk))!.removedAt).toBe(T0 + 300); }
        for (const k of [owner, phone, other]) expect(s.devices.get(pk(k.signPk))!.removed).toBe(false);
        // the old phone removing ITSELF keeps the phone it paired (swapping phones)
        await b.remove(owner, owner, T0 + 400);
        const s2 = await replay(b);
        expect(s2.devices.get(pk(owner.signPk))!.removed).toBe(true);
        expect(s2.devices.get(pk(phone.signPk))!.removed).toBe(false);
    });

    it('a renewal can only extend, and never skip over a removal', async () => {
        const d1 = dev(), d2 = dev();
        const b = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await b.add(d2, d1, T0 + 60);
        const before = { seq: b.entries.length + 1, prev: b.head };
        await b.remove(d2, 'wallet', T0 + 120);
        // d2 tries to renew itself on the head from before its removal: refused as a fork
        await renew(b, d2, d2, T0 + 180, before);
        await expect(replay(b)).rejects.toThrow(/already taken|fork/);
        b.entries.pop();
        // on the right head it is simply not in the log any more
        await renew(b, d2, d1, T0 + 180);
        await expect(replay(b)).rejects.toThrow(/not in this log/);
    });

    it('an on-chain removal beats later renewals, approvals and re-adds', async () => {
        const d1 = dev(), d2 = dev(), d3 = dev();
        const base = async () => { const b = await new LogBuilder(w()).add(d1, 'wallet', T0); await b.add(d2, d1, T0 + 60); return b; };
        // removed on-chain at T0+1000; a renewal signed later is refused
        let b = await base();
        await renew(b, d2, d2, T0 + 2000);
        await expect(replay(b, new Map([[pk(d2.signPk), T0 + 1000]]))).rejects.toThrow(/removed on the blockchain/);
        // ...even by the wallet
        b = await base();
        await renew(b, d2, 'wallet', T0 + 2000);
        await expect(replay(b, new Map([[pk(d2.signPk), T0 + 1000]]))).rejects.toThrow(/removed on the blockchain/);
        // the removed device can't add a new one after that time
        b = await base();
        await b.add(d3, d2, T0 + 2000);
        await expect(replay(b, new Map([[pk(d2.signPk), T0 + 1000]]))).rejects.toThrow(/removed on the blockchain/);
        // steps it signed BEFORE the removal stay valid, and the device ends up removed
        b = await base();
        await renew(b, d2, d2, T0 + 500);
        const s = await replay(b, new Map([[pk(d2.signPk), T0 + 1000]]));
        expect(s.devices.get(pk(d2.signPk))!.removed).toBe(true);
        // a removed key can never be added again
        const b4 = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await b4.add(d2, d1, T0 + 2000);
        await expect(replay(b4, new Map([[pk(d2.signPk), T0 + 1000]]))).rejects.toThrow(/removed on the blockchain/);
    });

    it('a chat key that a removed device could still open is marked stale until a new one is made', async () => {
        const d1 = dev(), d2 = dev();
        const b = await new LogBuilder(w()).add(d1, 'wallet', T0);
        await b.add(d2, d1, T0 + 60);
        const acct = (at: number, devs: DeviceKeys[], gen: number) => b.push(canonical({ v: 1, net: 'mainnet', wallet: b.w.raw, seq: b.entries.length + 1, prev: b.head, type: 'account', time: at,
            account: { gen, pk: pk(dev().boxPk), seals: devs.map((d) => ({ device: pk(d.signPk), box: pk(dev().boxPk).padEnd(107, 'A') })) } }), d1, at);
        await acct(T0 + 120, [d1, d2], 1);
        expect((await replay(b)).account!.stale).toBe(false);
        // removed on-chain later: stale
        expect((await replay(b, new Map([[pk(d2.signPk), T0 + 500]]))).account!.stale).toBe(true);
        // removed in the log (by the wallet): stale, until the next account key
        await b.remove(d2, 'wallet', T0 + 600);
        expect((await replay(b)).account!.stale).toBe(true);
        await acct(T0 + 700, [d1], 2);
        expect((await replay(b)).account!.stale).toBe(false);
    });

    it('the join code is 6 digits, the same on both screens, and changes with either random half, the card or the approver (item 67 review, H3)', async () => {
        const d = dev();
        const card = { signPk: pk(d.signPk), boxPk: pk(d.boxPk), kind: 'phone' as const, name: 'P' };
        const p = { n1: 'a'.repeat(22), n2: 'b'.repeat(22), card, approver: pk(dev().signPk) };
        const c1 = await pairCode(p, C);
        expect(c1).toMatch(/^\d{6}$/);
        expect(await pairCode({ ...p, card: { ...card } }, C)).toBe(c1);
        expect(await pairCode({ ...p, n1: 'c'.repeat(22) }, C)).not.toBe(c1);
        expect(await pairCode({ ...p, n2: 'c'.repeat(22) }, C)).not.toBe(c1);
        expect(await pairCode({ ...p, card: { ...card, boxPk: pk(dev().boxPk) } }, C)).not.toBe(c1);
        expect(await pairCode({ ...p, approver: pk(dev().signPk) }, C)).not.toBe(c1);
    });
});
