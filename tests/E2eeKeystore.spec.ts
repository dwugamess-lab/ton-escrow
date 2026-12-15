import { KeyContext, e2eeReady, newAccountKey, verifyLabelled, signWith } from '../app/src/e2ee/core';
import {
    KeyDb, KeystoreEnv, MarkerStore, TgLike, TgStorageLike, desktopSelfTest, loadDevice, restorePhoneKey,
    forgetThisDevice, startNewDevice, tgMarkerStore, unsupportedText,
} from '../app/src/e2ee/keystore';

// Item 57 (12 Dec 2026): device keys kept on the device. Telegram's SecureStorage / DeviceStorage and
// the browser's IndexedDB are mocked; WebCrypto is Node's real one.

const CTX: KeyContext = { network: 'mainnet', origin: 'https://twinseal.pages.dev' };
const subtle = globalThis.crypto.subtle;
let sodium: any;
beforeAll(async () => { sodium = await e2eeReady(); });

/** Mock of Telegram's callback-style storage. */
function mockTgStorage(opts: { fail?: boolean; restorable?: Map<string, string> } = {}) {
    const m = new Map<string, string>();
    const api: TgStorageLike & { m: Map<string, string> } = {
        m,
        setItem(k, v, cb) { setTimeout(() => (opts.fail ? cb?.('UNSUPPORTED') : (m.set(k, v), cb?.(null, true))), 0); },
        getItem(k, cb) {
            setTimeout(() => (opts.fail ? cb('UNSUPPORTED') : cb(null, m.get(k) ?? null, !m.has(k) && !!opts.restorable?.has(k))), 0);
        },
        removeItem(k, cb) { setTimeout(() => { m.delete(k); cb?.(null, true); }, 0); },
        restoreItem(k, cb) {
            setTimeout(() => {
                const v = opts.restorable?.get(k);
                if (v) { m.set(k, v); cb?.(null, v); } else cb?.('RESTORE_FAILED');
            }, 0);
        },
    };
    return api;
}

function mapDb(): KeyDb & { m: Map<string, unknown> } {
    const m = new Map<string, unknown>();
    return { m, get: async (k) => m.get(k), put: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } };
}

function phoneEnv(over: Partial<TgLike> = {}, sOpts = {}) {
    const ss = mockTgStorage(sOpts);
    const ds = mockTgStorage();
    const tg: TgLike = { platform: 'android', isVersionAtLeast: (v) => Number(v) <= 9.1, SecureStorage: ss, DeviceStorage: ds, ...over };
    const env: KeystoreEnv = { ctx: CTX, tg, subtle, db: mapDb(), marker: tgMarkerStore(ds), now: () => 1765500000000 };
    return { env, ss, ds };
}

function desktopEnv(db = mapDb()) {
    const ds = mockTgStorage();
    const tg: TgLike = { platform: 'tdesktop', isVersionAtLeast: () => true, DeviceStorage: ds };
    const env: KeystoreEnv = { ctx: CTX, tg, subtle, db, marker: tgMarkerStore(ds), now: () => 1765500000000 };
    return { env, ds, db };
}

async function checkWorks(env: KeystoreEnv, device: any) {
    // signs, and the signature checks with libsodium
    const msg = new Uint8Array([1, 2, 3]);
    const sig = await signWith(device.signer, 'test', msg);
    expect(verifyLabelled('test', msg, sig, device.signer.signPk)).toBe(true);
    // opens things sealed to its box key (how other devices hand it the account key)
    const acc = newAccountKey();
    const opened = await device.openSeal(sodium.crypto_box_seal(acc.sk, device.boxPk));
    expect(sodium.to_hex(opened)).toBe(sodium.to_hex(acc.sk));
    // vault round trip, and tampering is caught
    const boxed = await device.vault.seal(acc.sk);
    expect(sodium.to_hex(await device.vault.open(boxed))).toBe(sodium.to_hex(acc.sk));
    boxed[boxed.length - 1] ^= 1;
    await expect(device.vault.open(boxed)).rejects.toThrow('cannot open vault');
}

describe('E2EE device keys: phone (item 57)', () => {
    it('first open makes a key in SecureStorage, second open loads the same key', async () => {
        const { env, ss, ds } = phoneEnv();
        const a = await loadDevice(env, { create: true });
        expect(a.state).toBe('ready');
        if (a.state !== 'ready') return;
        expect(a.created).toBe(true);
        expect(a.device.kind).toBe('phone');
        expect([...ss.m.keys()]).toEqual(['e2ee_seed_v1_mainnet']);
        await checkWorks(env, a.device);
        const b = await loadDevice(env, { create: true });
        expect(b.state === 'ready' && !b.created && sodium.to_hex(b.device.signer.signPk)).toBe(sodium.to_hex(a.device.signer.signPk));
        // DeviceStorage holds only public keys
        const raw = [...ds.m.values()].join('');
        expect(raw).toContain('"signPk"');
        expect(raw).not.toContain(ss.m.get('e2ee_seed_v1_mainnet')!.slice(3));
    });

    it('does not make a key when not asked to', async () => {
        const { env, ss } = phoneEnv();
        const r = await loadDevice(env, { create: false });
        expect(r.state).toBe('none');
        expect(ss.m.size).toBe(0);
    });

    it('wiped SecureStorage is detected (device lost), not silently replaced', async () => {
        const { env, ss } = phoneEnv();
        const a = await loadDevice(env, { create: true });
        ss.m.clear();
        const r = await loadDevice(env, { create: true });
        expect(r).toEqual({ state: 'wiped', kind: 'phone' });
        // the person agrees to set this phone up again: new key, different from the old one
        const n = await startNewDevice(env);
        expect(n.state).toBe('ready');
        if (n.state === 'ready' && a.state === 'ready') {
            expect(sodium.to_hex(n.device.signer.signPk)).not.toBe(sodium.to_hex(a.device.signer.signPk));
        }
        expect((await loadDevice(env, { create: true })).state).toBe('ready');
    });

    it('a different key in SecureStorage than the marker says = wiped', async () => {
        const { env, ss } = phoneEnv();
        await loadDevice(env, { create: true });
        ss.m.set('e2ee_seed_v1_mainnet', 'v1:' + sodium.to_base64(sodium.randombytes_buf(32), sodium.base64_variants.URLSAFE_NO_PADDING));
        expect((await loadDevice(env, { create: true })).state).toBe('wiped');
        ss.m.set('e2ee_seed_v1_mainnet', 'garbage');
        expect((await loadDevice(env, { create: true })).state).toBe('wiped');
    });

    it('Telegram can restore a key: ask first, then the same key comes back', async () => {
        const first = phoneEnv();
        const a = await loadDevice(first.env, { create: true });
        const stored = new Map(first.ss.m);
        const { env } = phoneEnv({}, { restorable: stored });
        expect(await loadDevice(env, { create: true })).toEqual({ state: 'restorable' });
        const r = await restorePhoneKey(env);
        expect(r.state === 'ready' && a.state === 'ready' && sodium.to_hex(r.device.signer.signPk)).toBe(
            a.state === 'ready' && sodium.to_hex(a.device.signer.signPk));
        // declined / failed restore = treated as lost
        const none = phoneEnv({}, { restorable: new Map([['x', 'y']]) });
        expect((await restorePhoneKey(none.env)).state).toBe('wiped');
    });

    it('old Telegram (before Bot API 9.0) is refused with an update message', async () => {
        const { env } = phoneEnv({ isVersionAtLeast: () => false });
        const r = await loadDevice(env, { create: true });
        expect(r).toEqual({ state: 'unsupported', reason: 'old-telegram' });
        expect(unsupportedText('old-telegram')).toMatch(/Update Telegram/);
    });

    it('SecureStorage refusing falls back to the WebCrypto self-test', async () => {
        const { env } = phoneEnv({}, { fail: true });
        const r = await loadDevice(env, { create: true });
        expect(r.state === 'ready' && r.device.kind).toBe('desktop');
    });

    it('mainnet and testnet keys are kept apart', async () => {
        const { env } = phoneEnv();
        const a = await loadDevice(env, { create: true });
        const t = await loadDevice({ ...env, ctx: { ...CTX, network: 'testnet' } }, { create: true });
        expect(a.state === 'ready' && t.state === 'ready' && sodium.to_hex(a.device.signer.signPk) !== sodium.to_hex(t.device.signer.signPk)).toBe(true);
    });
});

describe('E2EE device keys: desktop (item 57)', () => {
    it('self-test passes on a browser with non-extractable Ed25519 + X25519', async () => {
        expect(await desktopSelfTest(subtle, mapDb())).toBe(true);
    });

    it('creates locked keys in IndexedDB that cannot be exported, and loads them again', async () => {
        const { env, db } = desktopEnv();
        const a = await loadDevice(env, { create: true });
        expect(a.state === 'ready' && a.device.kind).toBe('desktop');
        if (a.state !== 'ready') return;
        await checkWorks(env, a.device);
        const sign = db.m.get('e2ee-sign-v1_mainnet') as CryptoKeyPair;
        expect(sign.privateKey.extractable).toBe(false);
        await expect(subtle.exportKey('pkcs8', sign.privateKey)).rejects.toThrow();
        const b = await loadDevice(env, { create: true });
        expect(b.state === 'ready' && !b.created && sodium.to_hex(b.device.signer.signPk)).toBe(sodium.to_hex(a.device.signer.signPk));
    });

    it('self-test fails closed: no Ed25519, exportable keys, broken IndexedDB', async () => {
        const noEd: any = {
            generateKey: async (alg: any, ...rest: any[]) => {
                if (alg.name === 'Ed25519') throw new Error('NotSupportedError');
                return (subtle.generateKey as any)(alg, ...rest);
            },
        };
        expect(await desktopSelfTest(noEd, mapDb())).toBe(false);
        const leaky: any = new Proxy(subtle, {
            get(t, p) {
                if (p === 'generateKey') return (alg: any, _ex: boolean, use: any) => (t.generateKey as any)(alg, true, use);
                const v = (t as any)[p]; return typeof v === 'function' ? v.bind(t) : v;
            },
        });
        expect(await desktopSelfTest(leaky, mapDb())).toBe(false);
        const brokenDb: KeyDb = { get: async () => undefined, put: async () => { /* drops data */ }, del: async () => {} };
        expect(await desktopSelfTest(subtle, brokenDb)).toBe(false);
        const throwingDb: KeyDb = { get: async () => { throw new Error('x'); }, put: async () => { throw new Error('QuotaExceeded'); }, del: async () => {} };
        expect(await desktopSelfTest(subtle, throwingDb)).toBe(false);
    });

    it('when the self-test fails, chat says to use the phone', async () => {
        const { env } = desktopEnv({ m: new Map(), get: async () => undefined, put: async () => {}, del: async () => {} } as any);
        const r = await loadDevice(env, { create: true });
        expect(r).toEqual({ state: 'unsupported', reason: 'self-test-failed' });
        expect(unsupportedText('self-test-failed')).toBe('Use Twinseal on your phone for chat. This device could not keep chat keys safely.');
        const none = await loadDevice({ ...env, subtle: null }, { create: true });
        expect(none.state).toBe('unsupported');
    });

    it('cleared IndexedDB is detected as a lost device', async () => {
        const { env, db } = desktopEnv();
        await loadDevice(env, { create: true });
        db.m.clear();
        expect(await loadDevice(env, { create: true })).toEqual({ state: 'wiped', kind: 'desktop' });
        expect((await startNewDevice(env)).state).toBe('ready');
    });

    it('nothing secret goes to DeviceStorage or the marker store', async () => {
        const { env, ds } = desktopEnv();
        const r = await loadDevice(env, { create: true });
        const all = [...ds.m.values()].join('');
        const m = JSON.parse(all);
        expect(Object.keys(m).sort()).toEqual(['boxPk', 'createdAt', 'kind', 'network', 'signPk', 'v']);
        expect(r.state).toBe('ready');
    });

    it('works with a plain localStorage-like marker store too', async () => {
        const store = new Map<string, string>();
        const marker: MarkerStore = { get: async (k) => store.get(k) ?? null, set: async (k, v) => { store.set(k, v); }, del: async (k) => { store.delete(k); } };
        const env: KeystoreEnv = { ctx: CTX, tg: null, subtle, db: mapDb(), marker };
        expect((await loadDevice(env, { create: true })).state).toBe('ready');
    });
});

describe('E2EE device keys: a device that removed itself (whole-picture review, round 3)', () => {
    it('phone: keys and marker are gone, so the next start is a clean set-up (not "lost its key")', async () => {
        const { env, ss } = phoneEnv();
        const a = await loadDevice(env, { create: true });
        expect(a.state).toBe('ready');
        await forgetThisDevice(env);
        expect(ss.m.size).toBe(0);
        expect(await loadDevice(env, { create: false })).toEqual({ state: 'none' });
        const n = await loadDevice(env, { create: true });
        expect(n.state).toBe('ready');
        if (n.state === 'ready' && a.state === 'ready') expect(sodium.to_hex(n.device.signer.signPk)).not.toBe(sodium.to_hex(a.device.signer.signPk));
    });

    it('strict (round 4, ChatGPT): a key that can\'t be deleted throws and KEEPS the marker, never a fake clean set-up', async () => {
        const { env, ss, ds } = phoneEnv();
        expect((await loadDevice(env, { create: true })).state).toBe('ready');
        ss.removeItem = (_k: string, cb?: any) => { setTimeout(() => cb?.('UNKNOWN_ERROR'), 0); };
        const markers = ds.m.size;
        await expect(forgetThisDevice(env, true)).rejects.toThrow("couldn't be deleted");
        expect(ds.m.size).toBe(markers);
        expect((await loadDevice(env, { create: false })).state).toBe('ready'); // still the old (removed) device, not "none"
        // SecureStorage answering "false" (not removed) counts as a failure too
        ss.removeItem = (_k: string, cb?: any) => { setTimeout(() => cb?.(null, false), 0); };
        await expect(forgetThisDevice(env, true)).rejects.toThrow("couldn't be deleted");
        // desktop: a failed IndexedDB delete
        const { env: denv, db, ds: dds } = desktopEnv();
        expect((await loadDevice(denv, { create: true })).state).toBe('ready');
        db.del = async () => { throw new Error('blocked'); };
        await expect(forgetThisDevice(denv, true)).rejects.toThrow("couldn't be deleted");
        expect(dds.m.size).toBeGreaterThan(0);
        // not strict (before new keys are written over them): carries on as before
        await expect(forgetThisDevice(denv)).resolves.toBeUndefined();
    });

    it('desktop: stored keys are deleted too', async () => {
        const { env } = desktopEnv();
        const a = await loadDevice(env, { create: true });
        expect(a.state).toBe('ready');
        await forgetThisDevice(env);
        expect(await loadDevice(env, { create: false })).toEqual({ state: 'none' });
    });
});
