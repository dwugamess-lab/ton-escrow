// End-to-end encrypted deal chat: device keys kept on the device (item 57, design part 2).
//
// Phones (Telegram iOS / Android, Bot API 9.0+): one 32-byte device seed in Telegram SecureStorage
// (iOS Keychain / Android Keystore). All device keys are derived from it (core.deriveDeviceKeys).
//
// Telegram Desktop / Web: no SecureStorage there, so the app runs a self-test of the browser's
// WebCrypto: it makes NON-EXTRACTABLE Ed25519 + X25519 keys and an AES-GCM "vault" key, keeps them
// in IndexedDB (the browser stores the key objects; page code can use them but can never read the
// key bytes out), and checks they work with libsodium. If any step fails, chat stays "Use Twinseal
// on your phone for chat" (fail closed). Desktop default = owner decision 2 in docs/E2EE_CHAT_DESIGN.md.
//
// Nothing secret is ever written to DeviceStorage or localStorage. They only hold a public marker
// (the device's public keys), which is how a wiped SecureStorage / IndexedDB is noticed: marker
// present but secret gone = this device's keys are lost, the person must add it again as a new
// device (and their other devices / the other side are told the key changed).

import {
    DeviceKeys, KeyContext, Signer, concatBytes, deriveDeviceKeys, deriveKey, e2eeReady, fromB64, newDeviceSeed,
    sealOpenWithShared, softSigner, toB64, utf8, wipe,
} from './core';

// ---------- what the Telegram and browser APIs look like (injected, so tests can mock them) ----------

type Cb<T> = (err: unknown, value?: T, extra?: boolean) => void;
export type TgStorageLike = {
    setItem(key: string, value: string, cb?: Cb<boolean>): unknown;
    getItem(key: string, cb: Cb<string | null>): unknown;
    removeItem(key: string, cb?: Cb<boolean>): unknown;
    restoreItem?(key: string, cb?: Cb<string>): unknown;
};
export type TgLike = {
    platform?: string;
    isVersionAtLeast?(v: string): boolean;
    SecureStorage?: TgStorageLike;
    DeviceStorage?: TgStorageLike;
};
/** A tiny key-value store for CryptoKey objects (IndexedDB in the app, a Map in tests). */
export type KeyDb = {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
    del(key: string): Promise<void>;
};
/** Plain text store for the public marker (DeviceStorage in Telegram, else localStorage). */
export type MarkerStore = {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
    del(key: string): Promise<void>;
};

export type KeystoreEnv = {
    ctx: KeyContext;
    tg?: TgLike | null;
    subtle?: SubtleCrypto | null;
    db?: KeyDb | null;
    marker: MarkerStore;
    now?: () => number;
};

export type DeviceKind = 'phone' | 'desktop';

export type Vault = {
    seal(plain: Uint8Array): Promise<Uint8Array>;
    open(boxed: Uint8Array): Promise<Uint8Array>;
};

export type DeviceHandle = {
    kind: DeviceKind;
    signer: Signer;
    boxPk: Uint8Array;
    /** Open something sealed (crypto_box_seal) to this device, e.g. an account key from another device. */
    openSeal(sealed: Uint8Array): Promise<Uint8Array>;
    /** Encrypt data at rest (account keys, pinned heads) with a key only this device holds. */
    vault: Vault;
    createdAt: number;
};

export type LoadResult =
    | { state: 'ready'; device: DeviceHandle; created: boolean }
    /** Telegram says this phone had a key that it can bring back after asking the person. */
    | { state: 'restorable' }
    /** No key on this device yet (only with create = false). */
    | { state: 'none' }
    /** A key was made on this device before, but its secret is gone (storage wiped): device lost. */
    | { state: 'wiped'; kind: DeviceKind }
    | { state: 'unsupported'; reason: 'old-telegram' | 'self-test-failed' | 'no-storage' };

export const SEED_KEY = 'e2ee_seed_v1';
export const MARKER_KEY = 'e2ee_device_v1';
const DB_SIGN = 'e2ee-sign-v1';
const DB_BOX = 'e2ee-box-v1';
const DB_VAULT = 'e2ee-vault-v1';

export const PHONE_PLATFORMS = new Set(['ios', 'android', 'android_x']);

export type Marker = { v: 1; kind: DeviceKind; signPk: string; boxPk: string; createdAt: number; network: string };

// ---------- promise helpers for Telegram callback APIs ----------

function call<T>(fn: (cb: Cb<T>) => unknown): Promise<{ value: T | undefined; extra?: boolean }> {
    return new Promise((resolve, reject) => {
        let done = false;
        const t = setTimeout(() => { if (!done) { done = true; reject(new Error('storage timeout')); } }, 10_000);
        try {
            fn((err, value, extra) => {
                if (done) return;
                done = true;
                clearTimeout(t);
                if (err) reject(err instanceof Error ? err : new Error(String(err)));
                else resolve({ value, extra });
            });
        } catch (e) {
            done = true;
            clearTimeout(t);
            reject(e);
        }
    });
}

/** Telegram DeviceStorage as a marker store (public data only). */
export function tgMarkerStore(ds: TgStorageLike): MarkerStore {
    return {
        get: async (k) => (await call<string | null>((cb) => ds.getItem(k, cb))).value ?? null,
        set: async (k, v) => { await call<boolean>((cb) => ds.setItem(k, v, cb)); },
        del: async (k) => { await call<boolean>((cb) => ds.removeItem(k, cb)); },
    };
}

export function localMarkerStore(ls: Storage): MarkerStore {
    return {
        get: async (k) => ls.getItem(k),
        set: async (k, v) => ls.setItem(k, v),
        del: async (k) => ls.removeItem(k),
    };
}

/** IndexedDB store for CryptoKey objects. */
export function idbKeyDb(name = 'twinseal-e2ee'): KeyDb {
    const open = () => new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open(name, 1);
        r.onupgradeneeded = () => r.result.createObjectStore('keys');
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error ?? new Error('IndexedDB failed'));
    });
    const run = async <T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
        const db = await open();
        try {
            return await new Promise<T>((resolve, reject) => {
                const tx = db.transaction('keys', mode);
                const req = f(tx.objectStore('keys'));
                tx.oncomplete = () => resolve(req.result as T);
                tx.onerror = () => reject(tx.error ?? new Error('IndexedDB failed'));
                tx.onabort = () => reject(tx.error ?? new Error('IndexedDB aborted'));
            });
        } finally {
            db.close();
        }
    };
    return {
        get: (k) => run('readonly', (s) => s.get(k)),
        put: async (k, v) => { await run('readwrite', (s) => s.put(v, k)); },
        del: async (k) => { await run('readwrite', (s) => s.delete(k)); },
    };
}

// ---------- markers ----------

function makeMarker(kind: DeviceKind, signPk: Uint8Array, boxPk: Uint8Array, createdAt: number, network: string): Marker {
    return { v: 1, kind, signPk: toB64(signPk), boxPk: toB64(boxPk), createdAt, network };
}

function markerKey(env: KeystoreEnv) { return `${MARKER_KEY}_${env.ctx.network}`; }

async function readMarker(env: KeystoreEnv): Promise<Marker | null> {
    try {
        const raw = await env.marker.get(markerKey(env));
        if (!raw) return null;
        const m = JSON.parse(raw);
        if (m && m.v === 1 && (m.kind === 'phone' || m.kind === 'desktop') && typeof m.signPk === 'string') return m as Marker;
        return null;
    } catch {
        return null;
    }
}

// ---------- phone path ----------

function isPhone(tg: TgLike | null | undefined): boolean {
    return !!tg && PHONE_PLATFORMS.has(String(tg.platform ?? ''));
}

function hasSecureStorage(tg: TgLike | null | undefined): tg is TgLike & { SecureStorage: TgStorageLike } {
    return !!tg?.SecureStorage && (!tg.isVersionAtLeast || tg.isVersionAtLeast('9.0'));
}

function seedKeyName(env: KeystoreEnv) { return `${SEED_KEY}_${env.ctx.network}`; }

function encodeSeed(seed: Uint8Array) { return 'v1:' + toB64(seed); }
function decodeSeed(v: string): Uint8Array {
    if (!v.startsWith('v1:')) throw new Error('bad stored key');
    const b = fromB64(v.slice(3));
    if (b.length !== 32) throw new Error('bad stored key');
    return b;
}

async function phoneHandle(seed: Uint8Array, env: KeystoreEnv, createdAt: number): Promise<DeviceHandle> {
    const s = await e2eeReady();
    const keys: DeviceKeys = deriveDeviceKeys(seed, env.ctx);
    const vaultKey = deriveKey(seed, env.ctx, 'vault');
    wipe(seed);
    return {
        kind: 'phone',
        signer: softSigner(keys),
        boxPk: keys.boxPk,
        openSeal: async (sealed) => {
            try { return s.crypto_box_seal_open(sealed, keys.boxPk, keys.boxSk); } catch { throw new Error('cannot open seal'); }
        },
        vault: {
            seal: async (plain) => {
                const n = s.randombytes_buf(24);
                return concatBytes(n, s.crypto_secretbox_easy(plain, n, vaultKey));
            },
            open: async (boxed) => {
                if (boxed.length < 24 + 16) throw new Error('cannot open vault');
                try { return s.crypto_secretbox_open_easy(boxed.subarray(24), boxed.subarray(0, 24), vaultKey); } catch { throw new Error('cannot open vault'); }
            },
        },
        createdAt,
    };
}

async function loadPhone(env: KeystoreEnv, create: boolean, marker: Marker | null): Promise<LoadResult | null> {
    const tg = env.tg!;
    if (!hasSecureStorage(tg)) return null;
    const ss = tg.SecureStorage;
    let got: { value: string | null | undefined; extra?: boolean };
    try {
        got = await call<string | null>((cb) => ss.getItem(seedKeyName(env), cb));
    } catch {
        return null; // SecureStorage refused (e.g. unsupported on this build): try the desktop path
    }
    if (got.value) {
        let seed: Uint8Array;
        try { seed = decodeSeed(got.value); } catch { return { state: 'wiped', kind: 'phone' }; }
        const h = await phoneHandle(seed, env, marker?.createdAt ?? 0);
        if (marker && marker.kind === 'phone' && marker.signPk !== toB64(h.signer.signPk)) return { state: 'wiped', kind: 'phone' };
        if (!marker) await env.marker.set(markerKey(env), JSON.stringify(makeMarker('phone', h.signer.signPk, h.boxPk, h.createdAt, env.ctx.network)));
        return { state: 'ready', device: h, created: false };
    }
    if (got.extra === true) return { state: 'restorable' };
    if (marker && marker.kind === 'phone') return { state: 'wiped', kind: 'phone' };
    if (!create) return null;
    return createPhone(env);
}

async function createPhone(env: KeystoreEnv): Promise<LoadResult> {
    await e2eeReady();
    const ss = env.tg!.SecureStorage!;
    const seed = newDeviceSeed();
    const now = (env.now ?? Date.now)();
    try {
        const r = await call<boolean>((cb) => ss.setItem(seedKeyName(env), encodeSeed(seed), cb));
        if (r.value === false) throw new Error('not stored');
        // Read it back: only a key that really is in the Keychain/Keystore counts.
        const back = await call<string | null>((cb) => ss.getItem(seedKeyName(env), cb));
        if (!back.value || back.value !== encodeSeed(seed)) throw new Error('read back failed');
    } catch {
        wipe(seed);
        return { state: 'unsupported', reason: 'no-storage' };
    }
    const h = await phoneHandle(seed, env, now);
    await env.marker.set(markerKey(env), JSON.stringify(makeMarker('phone', h.signer.signPk, h.boxPk, now, env.ctx.network)));
    return { state: 'ready', device: h, created: true };
}

/** Ask Telegram to bring back this phone's key (Telegram shows the person a prompt). */
export async function restorePhoneKey(env: KeystoreEnv): Promise<LoadResult> {
    const ss = env.tg?.SecureStorage;
    if (!ss?.restoreItem) return { state: 'unsupported', reason: 'old-telegram' };
    try {
        const r = await call<string>((cb) => ss.restoreItem!(seedKeyName(env), cb));
        if (!r.value) return { state: 'wiped', kind: 'phone' };
        const seed = decodeSeed(r.value);
        const marker = await readMarker(env);
        const h = await phoneHandle(seed, env, marker?.createdAt ?? 0);
        return { state: 'ready', device: h, created: false };
    } catch {
        return { state: 'wiped', kind: 'phone' };
    }
}

// ---------- desktop path: non-extractable WebCrypto keys ----------

type DesktopKeys = { sign: CryptoKeyPair; box: CryptoKeyPair; vault: CryptoKey; createdAt: number };

/** A fresh ArrayBuffer copy (WebCrypto's types want a plain ArrayBuffer). */
function ab(u: Uint8Array): ArrayBuffer {
    return u.slice().buffer as ArrayBuffer;
}

async function rawPublic(subtle: SubtleCrypto, k: CryptoKey): Promise<Uint8Array> {
    return new Uint8Array(await subtle.exportKey('raw', k));
}

async function desktopHandle(subtle: SubtleCrypto, k: DesktopKeys): Promise<DeviceHandle> {
    await e2eeReady();
    const signPk = await rawPublic(subtle, k.sign.publicKey);
    const boxPk = await rawPublic(subtle, k.box.publicKey);
    const x25519 = async (peerPk: Uint8Array) => {
        const peer = await subtle.importKey('raw', ab(peerPk), { name: 'X25519' }, true, []);
        return new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: peer } as any, k.box.privateKey, 256));
    };
    return {
        kind: 'desktop',
        signer: {
            signPk,
            signRaw: async (msg) => new Uint8Array(await subtle.sign({ name: 'Ed25519' }, k.sign.privateKey, ab(msg))),
        },
        boxPk,
        openSeal: (sealed) => sealOpenWithShared(sealed, boxPk, x25519),
        vault: {
            seal: async (plain) => {
                const iv = crypto.getRandomValues(new Uint8Array(12));
                return concatBytes(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, k.vault, ab(plain))));
            },
            open: async (boxed) => {
                if (boxed.length < 12 + 16) throw new Error('cannot open vault');
                try {
                    return new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: ab(boxed.subarray(0, 12)) }, k.vault, ab(boxed.subarray(12))));
                } catch {
                    throw new Error('cannot open vault');
                }
            },
        },
        createdAt: k.createdAt,
    };
}

function isPrivateLocked(k: CryptoKey | undefined): boolean {
    return !!k && k.extractable === false;
}

/**
 * The desktop self-test. Passes only if this browser can make non-extractable Ed25519, X25519 and
 * AES-GCM keys, refuses to export them, keeps them across an IndexedDB round trip, and their
 * results match libsodium exactly. Any error = fail (closed).
 */
export async function desktopSelfTest(subtle: SubtleCrypto, db: KeyDb): Promise<boolean> {
    try {
        const s = await e2eeReady();
        const sign = await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']) as CryptoKeyPair;
        const box = await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']) as CryptoKeyPair;
        const vault = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey;
        if (!isPrivateLocked(sign.privateKey) || !isPrivateLocked(box.privateKey) || !isPrivateLocked(vault)) return false;
        for (const [k, fmt] of [[sign.privateKey, 'pkcs8'], [box.privateKey, 'pkcs8'], [vault, 'raw']] as const) {
            let leaked = true;
            try { await subtle.exportKey(fmt, k); } catch { leaked = false; }
            if (leaked) return false;
        }
        // IndexedDB round trip
        const probe = 'e2ee-selftest';
        await db.put(probe, { sign, box, vault, createdAt: 0 });
        const back = await db.get(probe) as DesktopKeys | undefined;
        await db.del(probe);
        if (!back?.sign?.privateKey || !back.box?.privateKey || !back.vault) return false;
        const h = await desktopHandle(subtle, back);
        // Ed25519 must match libsodium
        const msg = utf8('twinseal self-test');
        const sig = await h.signer.signRaw(msg);
        if (!s.crypto_sign_verify_detached(sig, msg, h.signer.signPk)) return false;
        // X25519 + seal open must match libsodium
        const secret = s.randombytes_buf(32);
        const opened = await h.openSeal(s.crypto_box_seal(secret, h.boxPk));
        if (!s.memcmp(opened, secret)) return false;
        // vault round trip
        const v = await h.vault.open(await h.vault.seal(secret));
        if (!s.memcmp(v, secret)) return false;
        return true;
    } catch {
        return false;
    }
}

async function loadDesktop(env: KeystoreEnv, create: boolean, marker: Marker | null): Promise<LoadResult | null> {
    const { subtle, db } = env;
    if (!subtle || !db) return { state: 'unsupported', reason: 'self-test-failed' };
    let stored: DesktopKeys | undefined;
    try {
        const sign = await db.get(`${DB_SIGN}_${env.ctx.network}`) as CryptoKeyPair | undefined;
        const box = await db.get(`${DB_BOX}_${env.ctx.network}`) as CryptoKeyPair | undefined;
        const vault = await db.get(`${DB_VAULT}_${env.ctx.network}`) as { key: CryptoKey; createdAt: number } | undefined;
        if (sign && box && vault) stored = { sign, box, vault: vault.key, createdAt: vault.createdAt };
    } catch {
        stored = undefined;
    }
    if (stored) {
        if (!isPrivateLocked(stored.sign.privateKey) || !isPrivateLocked(stored.box.privateKey) || !isPrivateLocked(stored.vault)) {
            return { state: 'unsupported', reason: 'self-test-failed' };
        }
        const h = await desktopHandle(subtle, stored);
        if (marker && marker.kind === 'desktop' && marker.signPk !== toB64(h.signer.signPk)) return { state: 'wiped', kind: 'desktop' };
        if (!marker) await env.marker.set(markerKey(env), JSON.stringify(makeMarker('desktop', h.signer.signPk, h.boxPk, h.createdAt, env.ctx.network)));
        return { state: 'ready', device: h, created: false };
    }
    if (marker && marker.kind === 'desktop') return { state: 'wiped', kind: 'desktop' };
    if (!create) return null;
    return createDesktop(env);
}

async function createDesktop(env: KeystoreEnv): Promise<LoadResult> {
    const { subtle, db } = env;
    if (!subtle || !db || !(await desktopSelfTest(subtle, db))) return { state: 'unsupported', reason: 'self-test-failed' };
    const now = (env.now ?? Date.now)();
    try {
        const sign = await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']) as CryptoKeyPair;
        const box = await subtle.generateKey({ name: 'X25519' }, false, ['deriveBits']) as CryptoKeyPair;
        const vault = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) as CryptoKey;
        await db.put(`${DB_SIGN}_${env.ctx.network}`, sign);
        await db.put(`${DB_BOX}_${env.ctx.network}`, box);
        await db.put(`${DB_VAULT}_${env.ctx.network}`, { key: vault, createdAt: now });
        const h = await desktopHandle(subtle, { sign, box, vault, createdAt: now });
        await env.marker.set(markerKey(env), JSON.stringify(makeMarker('desktop', h.signer.signPk, h.boxPk, now, env.ctx.network)));
        return { state: 'ready', device: h, created: true };
    } catch {
        return { state: 'unsupported', reason: 'self-test-failed' };
    }
}

// ---------- public entry points ----------

/**
 * Load this device's keys. With create = true, make them if this device never had any.
 * Never silently replaces lost keys: a wiped store comes back as { state: 'wiped' }, and only
 * startNewDevice() (after the person agrees) makes new ones.
 */
export async function loadDevice(env: KeystoreEnv, opts: { create: boolean }): Promise<LoadResult> {
    await e2eeReady();
    const marker = await readMarker(env);
    if (isPhone(env.tg)) {
        if (env.tg?.isVersionAtLeast && !env.tg.isVersionAtLeast('9.0')) return { state: 'unsupported', reason: 'old-telegram' };
        const r = await loadPhone(env, opts.create, marker);
        if (r) return r;
        // SecureStorage missing or refused on this phone: same WebCrypto self-test as desktop.
    }
    const d = await loadDesktop(env, opts.create, marker);
    if (d) return d;
    return opts.create ? { state: 'unsupported', reason: 'no-storage' } : { state: 'none' };
}

/**
 * Forget this device's keys and marker (after it removed itself, or before new keys are made).
 * strict (a device that removed itself): if any secret can't be deleted, throw and KEEP the marker, so the app
 * never reports a clean set-up while old keys are still here (round 4, ChatGPT). Not strict (before new keys):
 * new keys are written over the same places anyway.
 */
export async function forgetThisDevice(env: KeystoreEnv, strict = false): Promise<void> {
    // Secrets first, marker last (item 67 review, Meta part 5): if the app stops half way, the marker still
    // says keys existed, so the next start reports a wipe instead of quietly bringing back old keys.
    let failed = false;
    if (isPhone(env.tg) && hasSecureStorage(env.tg)) {
        try { if ((await call<boolean>((cb) => env.tg!.SecureStorage!.removeItem(seedKeyName(env), cb))).value === false) failed = true; } catch { failed = true; }
    }
    if (env.db) {
        for (const k of [DB_SIGN, DB_BOX, DB_VAULT]) { try { await env.db.del(`${k}_${env.ctx.network}`); } catch { failed = true; } }
    }
    if (failed && strict) throw new Error("This device's chat keys couldn't be deleted.");
    await env.marker.del(markerKey(env));
}

/** After a wipe (or to replace this device): forget the old marker and secrets, make new keys. */
export async function startNewDevice(env: KeystoreEnv): Promise<LoadResult> {
    await e2eeReady();
    const phone = isPhone(env.tg) && hasSecureStorage(env.tg);
    await forgetThisDevice(env);
    if (phone) {
        const r = await createPhone(env);
        if (r.state === 'ready') return r;
    }
    return createDesktop(env);
}

/** The words shown when chat can't run on this device. */
export function unsupportedText(reason: 'old-telegram' | 'self-test-failed' | 'no-storage'): string {
    if (reason === 'old-telegram') return 'Update Telegram to use locked chat on this phone.';
    return 'Use Twinseal on your phone for chat. This device could not keep chat keys safely.';
}
