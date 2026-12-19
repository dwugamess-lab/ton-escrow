// End-to-end encrypted deal chat: the key log (item 58, design part 3).
//
// Shared by the app and the chat server, so both apply exactly the same rules. It uses no crypto
// library: the caller passes SHA-256 and Ed25519 verify (WebCrypto on the server and in the app).
//
// Each wallet has one key log: a straight chain of entries. Every entry names its sequence number and
// the hash of the entry before it, so nothing can be inserted, removed or reordered unnoticed, and the
// server refuses two different entries with the same number (a fork).
//
// Entry types:
//   add      a device joins (its public keys). Signed by an active device of the same wallet, or by
//            the wallet itself (TON Connect ton_proof whose payload = one-time nonce + this entry's
//            hash). The very first entry must be a wallet-signed add.
//   renew    a device's certificate gets a new end time (at most 7 days ahead).
//   remove   a device is taken out (item 61 adds the on-chain removal on top).
//   account  a new account key generation: its public key + its secret key sealed to every active
//            device (so all of the person's devices can read their chats).
//
// Entries are canonical JSON (sorted keys, no spaces), so the same entry always hashes the same.

import { leafKey } from './keyroot';

export type Net = 'mainnet' | 'testnet';
export type DeviceKind = 'phone' | 'desktop';

export type DeviceCard = { signPk: string; boxPk: string; kind: DeviceKind; name: string };
/**
 * history (optional): the older account key generations (gen, pk, sk), sealed (crypto_box_seal) to THIS
 * generation's public key, so a device that joins later can still read older messages (item 61).
 */
export type AccountGen = { gen: number; pk: string; seals: { device: string; box: string }[]; history?: string };

export type KeyEntry = {
    v: 1;
    net: Net;
    wallet: string;     // raw address "0:<64 hex>"
    seq: number;        // 1, 2, 3, ...
    prev: string;       // hash of entry seq-1 (64 hex), or 64 zeros for seq 1
    type: 'add' | 'renew' | 'remove' | 'account';
    time: number;       // writer's clock, seconds (shown only; judging uses server / chain time)
    device?: DeviceCard; // add
    target?: string;    // renew, remove: the device's signPk
    expires?: number;   // add, renew: certificate end, seconds
    account?: AccountGen; // account
};

export type TonProofLike = {
    timestamp: number;
    domain: { lengthBytes: number; value: string };
    payload: string;
    signature: string;
};

export type KeyAuth =
    | { by: 'device'; device: string; sig: string }
    /** stateInit (base64 BOC) from TON Connect, when the wallet gave it: lets other apps find the wallet key offline. */
    | { by: 'wallet'; proof: TonProofLike; stateInit?: string };

export type CryptoFns = {
    sha256(b: Uint8Array): Promise<Uint8Array>;
    ed25519Verify(sig: Uint8Array, msg: Uint8Array, pk: Uint8Array): Promise<boolean>;
};

export const GENESIS = '0'.repeat(64);
export const CERT_DAYS = 7;
export const CERT_SECONDS = CERT_DAYS * 86400;
export const WALLET_ADD_WAIT = 24 * 3600;
export const MAX_DEVICES = 8;
export const MAX_ENTRIES = 1000;
export const MAX_ENTRY_CHARS = 9000;
export const MAX_HISTORY_CHARS = 5000; // about 50 older generations (one a week: about a year)
export const LABEL_ENTRY = 'twinseal-keylog/v1/entry';
export const LABEL_CANCEL = 'twinseal-keylog/v1/cancel';

export class KeyLogError extends Error {}
const bad = (m: string) => new KeyLogError(m);

// ---------- encoding ----------

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function b64url(b: Uint8Array): string {
    let out = '';
    let i = 0;
    for (; i + 2 < b.length; i += 3) {
        const n = (b[i] << 16) | (b[i + 1] << 8) | b[i + 2];
        out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + B64[(n >> 6) & 63] + B64[n & 63];
    }
    if (i < b.length) {
        const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8);
        out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
        if (i + 1 < b.length) out += B64[(n >> 6) & 63];
    }
    return out;
}

export function fromB64url(s: string): Uint8Array {
    if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw bad('bad base64');
    const out: number[] = [];
    let bits = 0;
    let val = 0;
    for (const ch of s) {
        val = (val << 6) | B64.indexOf(ch);
        bits += 6;
        if (bits >= 8) { bits -= 8; out.push((val >> bits) & 0xff); }
    }
    const r = new Uint8Array(out);
    if (b64url(r) !== s) throw bad('bad base64'); // only one spelling per value
    return r;
}

export function toHex(b: Uint8Array): string {
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const enc = new TextEncoder();

/** Canonical JSON: sorted keys, no spaces, only plain values. */
export function canonical(v: unknown): string {
    if (v === null || typeof v === 'boolean') return JSON.stringify(v);
    if (typeof v === 'number') {
        if (!Number.isSafeInteger(v)) throw bad('numbers must be whole');
        return String(v);
    }
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    if (typeof v === 'object') {
        const o = v as Record<string, unknown>;
        return '{' + Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + canonical(o[k])).join(',') + '}';
    }
    throw bad('bad value');
}

function labelled(label: string, msg: Uint8Array): Uint8Array {
    const l = enc.encode(label);
    const out = new Uint8Array(2 + l.length + msg.length);
    out[0] = (l.length >> 8) & 0xff;
    out[1] = l.length & 0xff;
    out.set(l, 2);
    out.set(msg, 2 + l.length);
    return out;
}

/** What a device signs to approve an entry (same labelled format as core.signLabelled). */
export function entrySigMessage(entryText: string): Uint8Array {
    return labelled(LABEL_ENTRY, enc.encode(entryText));
}

export function cancelSigMessage(pendingHash: string): Uint8Array {
    return labelled(LABEL_CANCEL, enc.encode(pendingHash));
}

export async function entryHash(entryText: string, c: CryptoFns): Promise<string> {
    return toHex(await c.sha256(enc.encode(entryText)));
}

/** TON Connect payload for a wallet-signed entry: 32-hex one-time nonce + 64-hex entry hash. */
export function walletPayload(nonce: string, hash: string): string {
    if (!/^[0-9a-f]{32}$/.test(nonce) || !/^[0-9a-f]{64}$/.test(hash)) throw bad('bad payload parts');
    return nonce + hash;
}

export function splitWalletPayload(payload: string): { nonce: string; hash: string } {
    if (typeof payload !== 'string' || !/^[0-9a-f]{96}$/.test(payload)) throw bad('bad wallet payload');
    return { nonce: payload.slice(0, 32), hash: payload.slice(32) };
}

// ---------- strict parsing ----------

/**
 * A 32-byte value in base64url, the ONE canonical spelling (item 67 review, M10): 43 characters and the last one
 * must leave its two unused bits at zero, so one key can't be written 4 ways and slip past text comparisons.
 */
export const KEY32_RE = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;
const KEY32 = (s: unknown) => typeof s === 'string' && KEY32_RE.test(s);
const RAW_ADDR = /^-?[0-9]+:[0-9a-f]{64}$/;

function onlyKeys(o: Record<string, unknown>, allowed: string[], what: string) {
    for (const k of Object.keys(o)) if (!allowed.includes(k)) throw bad(`unexpected field in ${what}`);
}

export function parseEntry(text: string): KeyEntry {
    if (typeof text !== 'string' || text.length === 0 || text.length > MAX_ENTRY_CHARS) throw bad('bad entry size');
    let o: any;
    try { o = JSON.parse(text); } catch { throw bad('entry is not JSON'); }
    if (!o || typeof o !== 'object' || Array.isArray(o)) throw bad('bad entry');
    if (canonical(o) !== text) throw bad('entry is not canonical');
    if (o.v !== 1) throw bad('unknown entry version');
    if (o.net !== 'mainnet' && o.net !== 'testnet') throw bad('bad network');
    if (typeof o.wallet !== 'string' || !RAW_ADDR.test(o.wallet)) throw bad('bad wallet');
    if (!Number.isSafeInteger(o.seq) || o.seq < 1 || o.seq > MAX_ENTRIES) throw bad('bad sequence');
    if (typeof o.prev !== 'string' || !/^[0-9a-f]{64}$/.test(o.prev)) throw bad('bad previous hash');
    if (!Number.isSafeInteger(o.time) || o.time < 1_600_000_000 || o.time > 4_000_000_000) throw bad('bad time');
    const base = ['v', 'net', 'wallet', 'seq', 'prev', 'type', 'time'];
    switch (o.type) {
        case 'add': {
            onlyKeys(o, [...base, 'device', 'expires'], 'add');
            const d = o.device;
            if (!d || typeof d !== 'object') throw bad('bad device');
            onlyKeys(d, ['signPk', 'boxPk', 'kind', 'name'], 'device');
            if (!KEY32(d.signPk) || !KEY32(d.boxPk)) throw bad('bad device keys');
            if (d.kind !== 'phone' && d.kind !== 'desktop') throw bad('bad device kind');
            // A plain name (at most 40 characters) or one sealed to the account key (item 67 review, M20).
            const sealedOk = typeof d.name === 'string' && /^s1:[A-Za-z0-9_-]{66,280}$/.test(d.name);
            if (!sealedOk && (typeof d.name !== 'string' || d.name.length < 1 || d.name.length > 40 || /[\u0000-\u001f\u007f]/.test(d.name))) throw bad('bad device name');
            if (!Number.isSafeInteger(o.expires)) throw bad('bad expiry');
            break;
        }
        case 'renew':
            onlyKeys(o, [...base, 'target', 'expires'], 'renew');
            if (!KEY32(o.target)) throw bad('bad target');
            if (!Number.isSafeInteger(o.expires)) throw bad('bad expiry');
            break;
        case 'remove':
            onlyKeys(o, [...base, 'target'], 'remove');
            if (!KEY32(o.target)) throw bad('bad target');
            break;
        case 'account': {
            onlyKeys(o, [...base, 'account'], 'account');
            const a = o.account;
            if (!a || typeof a !== 'object') throw bad('bad account key');
            onlyKeys(a, ['gen', 'pk', 'seals', 'history'], 'account');
            if (a.history !== undefined && (typeof a.history !== 'string' || a.history.length > MAX_HISTORY_CHARS || !/^[A-Za-z0-9_-]+$/.test(a.history))) throw bad('bad key history');
            if (!Number.isSafeInteger(a.gen) || a.gen < 1) throw bad('bad generation');
            if (!KEY32(a.pk)) throw bad('bad account key');
            if (!Array.isArray(a.seals) || a.seals.length < 1 || a.seals.length > MAX_DEVICES) throw bad('bad seals');
            for (const s of a.seals) {
                if (!s || typeof s !== 'object') throw bad('bad seal');
                onlyKeys(s, ['device', 'box'], 'seal');
                if (!KEY32(s.device) || typeof s.box !== 'string' || !/^[A-Za-z0-9_-]{107}$/.test(s.box)) throw bad('bad seal');
            }
            break;
        }
        default:
            throw bad('unknown entry type');
    }
    return o as KeyEntry;
}

export function parseAuth(a: unknown): KeyAuth {
    if (!a || typeof a !== 'object') throw bad('missing approval');
    const o = a as any;
    if (o.by === 'device') {
        onlyKeys(o, ['by', 'device', 'sig'], 'approval');
        if (!KEY32(o.device) || typeof o.sig !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(o.sig)) throw bad('bad device approval');
        return o;
    }
    if (o.by === 'wallet') {
        onlyKeys(o, ['by', 'proof', 'stateInit'], 'approval');
        if (o.stateInit !== undefined && (typeof o.stateInit !== 'string' || o.stateInit.length > 4000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(o.stateInit))) throw bad('bad wallet approval');
        const p = o.proof;
        if (!p || typeof p !== 'object' || typeof p.payload !== 'string' || typeof p.signature !== 'string'
            || !p.domain || typeof p.domain.value !== 'string' || !Number.isSafeInteger(p.timestamp)) throw bad('bad wallet approval');
        splitWalletPayload(p.payload);
        const proof = { timestamp: p.timestamp, domain: { lengthBytes: Number(p.domain.lengthBytes) || 0, value: p.domain.value }, payload: p.payload, signature: p.signature };
        return o.stateInit ? { by: 'wallet', proof, stateInit: o.stateInit } : { by: 'wallet', proof };
    }
    throw bad('bad approval');
}

// ---------- state ----------

export type DeviceState = { card: DeviceCard; addedSeq: number; addedAt: number; expires: number; removed: boolean; byWallet: boolean;
    /** When it was removed (log time, or the on-chain time if earlier). */ removedAt?: number;
    /** The device whose signature approved adding this one (from the checked log; unset = the wallet approved it). */
    approvedBy?: string };

/** One device-signed removal of ANOTHER device per wallet per day (item 67 review, F3). */
export const DEVICE_REMOVE_GAP_S = 24 * 3600;

export type LogState = {
    net: Net;
    wallet: string;
    seq: number;
    head: string;
    devices: Map<string, DeviceState>;
    /** sealedTo: devices that can open this account key. stale: one of them was removed since (item 61):
     *  nobody should seal new messages to it until a new account key is made. */
    account: { gen: number; pk: string; seq: number; sealedTo?: string[]; stale?: boolean } | null;
    /** Time of the newest step: a later step may never be dated earlier (item 67 review, H4). */
    lastAt?: number;
    /** Time of the last device-signed removal of another device (F3). */
    lastDeviceRemoveAt?: number;
};

export function emptyState(net: Net, wallet: string): LogState {
    return { net, wallet, seq: 0, head: GENESIS, devices: new Map(), account: null };
}

/**
 * Every device added through `root`, at any depth, following the "approved by" links of the checked log.
 * Removed devices count too, so removing a middle device can't cut its children loose (item 67 review, C1).
 * A wallet-approved device has no "approved by" link, so it is never anyone's descendant.
 * Pure function of the log: every device and peer gets the same answer.
 */
export function approvalTree(s: LogState, root: string): Set<string> {
    const out = new Set<string>();
    let grew = true;
    while (grew) {
        grew = false;
        for (const [k, d] of s.devices) {
            if (out.has(k) || !d.approvedBy) continue;
            if (d.approvedBy === root || out.has(d.approvedBy)) { out.add(k); grew = true; }
        }
    }
    return out;
}

/** Mark a device and its pair-code descendants removed at `at` (wallet, on-chain or another device's removal, C1(c)). */
function removeWithTree(s: LogState, target: string, at: number): void {
    for (const k of [target, ...approvalTree(s, target)]) {
        const d = s.devices.get(k);
        if (!d) continue;
        if (!d.removed) { d.removed = true; d.removedAt = at; }
        else d.removedAt = Math.min(d.removedAt ?? at, at);
        if (s.account?.sealedTo?.includes(k)) s.account.stale = true;
    }
}

/**
 * Why `signer` may NOT remove `target` with its own signature right now (null = it may). Removing itself is
 * always allowed. The app asks for the wallet instead when this says no (item 67 review, F1-F3).
 */
export function deviceRemoveBlock(s: LogState, signer: string, target: string, at: number): string | null {
    if (signer === target) return null;
    const tree = approvalTree(s, signer);
    if (!tree.has(target)) return 'only the wallet can remove a device that was not added through this one';
    const left = activeDevices(s, at).filter((d) => d.card.signPk !== target);
    if (left.every((d) => d.card.signPk === signer || tree.has(d.card.signPk))) {
        return 'this would leave only this device and the devices added through it: use the wallet';
    }
    if (s.lastDeviceRemoveAt !== undefined && at - s.lastDeviceRemoveAt < DEVICE_REMOVE_GAP_S) {
        return 'a device can remove another device only once a day: use the wallet';
    }
    return null;
}

export function activeDevices(s: LogState, at: number): DeviceState[] {
    return [...s.devices.values()].filter((d) => !d.removed && d.expires > at);
}

function cloneState(s: LogState): LogState {
    return { ...s, devices: new Map([...s.devices].map(([k, v]) => [k, { ...v, card: { ...v.card } }])), account: s.account ? { ...s.account, sealedTo: s.account.sealedTo ? [...s.account.sealedTo] : undefined } : null };
}

export type Approval =
    | { by: 'device'; device: string; sig: string }
    /** The wallet's ton_proof was checked by the caller (domain, time, nonce, chain key) and its payload hash equals this entry's hash. */
    | { by: 'wallet'; verified: true };

/**
 * Apply one entry to the state, checking everything except the wallet signature itself (the caller
 * checks that with the wallet's key from the blockchain and passes { by: 'wallet', verified: true }).
 * `at` = the time this entry is judged at (server receive time, or on-chain time for peers).
 * Returns the new state; never changes the old one.
 */
/**
 * revoked: device key → time (seconds) it was removed ON-CHAIN by a transaction from the wallet
 * (item 61). On-chain removal beats the log: the device can't approve anything after that time, and
 * nothing can renew or re-add it.
 */
export async function applyEntry(state: LogState, entryText: string, approval: Approval, at: number, c: CryptoFns,
    revoked?: Map<string, number>, opts: { legacy?: boolean } = {}): Promise<{ state: LogState; entry: KeyEntry; hash: string }> {
    const e = parseEntry(entryText);
    if (e.net !== state.net) throw bad('wrong network');
    if (e.wallet !== state.wallet) throw bad('wrong wallet');
    if (e.seq !== state.seq + 1) throw bad(e.seq <= state.seq ? 'this step was already taken (fork refused)' : 'a step is missing');
    if (e.prev !== state.head) throw bad('wrong previous hash');
    // Step times only move forward (H4): a server can't date a step back past a removal or an expiry.
    if (!Number.isSafeInteger(at) || at < (state.lastAt ?? 0)) throw bad('this step is dated before the step it follows');
    const hash = await entryHash(entryText, c);
    const s = cloneState(state);
    const active = activeDevices(state, at);

    if (e.seq === 1 && !(e.type === 'add' && approval.by === 'wallet')) throw bad('the first step must be a wallet-approved device');

    // Who approved it?
    let byDevice: string | null = null;
    if (approval.by === 'device') {
        const signer = state.devices.get(approval.device);
        if (!signer || signer.removed || signer.expires <= at) throw bad('approving device is not active');
        const rv = revoked?.get(approval.device);
        if (rv !== undefined && rv <= at) throw bad('approving device was removed on the blockchain');
        // ...or was added through a device that was removed on the blockchain (the cascade, C1(c)).
        for (let up = signer.approvedBy, n = 0; up && n <= state.devices.size; up = state.devices.get(up)?.approvedBy, n++) {
            const ru = revoked?.get(up);
            if (ru !== undefined && ru <= at) throw bad('approving device was removed on the blockchain');
        }
        let ok = false;
        try { ok = await c.ed25519Verify(fromB64url(approval.sig), entrySigMessage(entryText), fromB64url(approval.device)); } catch { ok = false; }
        if (!ok) throw bad('device signature is wrong');
        byDevice = approval.device;
    } else if (approval.by !== 'wallet' || approval.verified !== true) {
        throw bad('missing approval');
    }

    switch (e.type) {
        case 'add': {
            const d = e.device!;
            if (state.devices.has(d.signPk)) throw bad('this device key was used before');
            if (revoked?.has(d.signPk) && revoked.get(d.signPk)! <= at) throw bad('this device key was removed on the blockchain');
            if (active.length >= MAX_DEVICES) throw bad('too many devices');
            if (e.expires! <= at || e.expires! > at + CERT_SECONDS + 300) throw bad('bad certificate end');
            s.devices.set(d.signPk, { card: d, addedSeq: e.seq, addedAt: at, expires: e.expires!, removed: false, byWallet: approval.by === 'wallet',
                ...(byDevice ? { approvedBy: byDevice } : {}) });
            break;
        }
        case 'renew': {
            const t = s.devices.get(e.target!);
            if (!t || t.removed) throw bad('device is not in this log');
            if (t.expires <= at && approval.by !== 'wallet') throw bad('an expired device needs the wallet to come back');
            if (revoked?.has(e.target!) && revoked.get(e.target!)! <= at) throw bad('this device was removed on the blockchain');
            if (e.expires! <= t.expires || e.expires! > at + CERT_SECONDS + 300) throw bad('bad certificate end');
            t.expires = e.expires!;
            break;
        }
        case 'remove': {
            const t = s.devices.get(e.target!);
            if (!t || t.removed) throw bad('device is not in this log');
            if (byDevice && e.target !== byDevice) {
                // A device may remove only devices that were added through it (F1), never leave itself and its
                // own tree as the only devices left (F2), and do this once a day per wallet (F3). Anything
                // else needs the wallet: a stolen device can't strip the owner's devices (item 67 review).
                // Not for the test history of LEGACY_HISTORY: those steps were taken before these limits existed.
                const why = opts.legacy ? null : deviceRemoveBlock(state, byDevice, e.target!, at);
                if (why) throw bad(why);
                s.lastDeviceRemoveAt = at;
                // Devices added through the removed one go with it, as for a wallet removal (whole-picture review,
                // round 2, ChatGPT): they are all inside the signer's own tree anyway.
                removeWithTree(s, e.target!, at);
            } else if (byDevice) {
                // Removing itself: always allowed, doesn't use the daily slot.
                t.removed = true;
                t.removedAt = at;
                if (s.account?.sealedTo?.includes(e.target!)) s.account.stale = true;
            } else {
                // The wallet removes the named device (even a wallet-approved one) and every device added through it.
                removeWithTree(s, e.target!, at);
            }
            break;
        }
        case 'account': {
            if (!byDevice) throw bad('a new account key must come from one of your devices');
            const a = e.account!;
            if (a.gen !== (state.account?.gen ?? 0) + 1) throw bad('wrong account key generation');
            const want = new Set(activeDevices(s, at).filter((d) => !(revoked?.has(d.card.signPk) && revoked.get(d.card.signPk)! <= at)).map((d) => d.card.signPk));
            const got = new Set(a.seals.map((x) => x.device));
            if (got.size !== a.seals.length || want.size !== got.size || [...want].some((k) => !got.has(k))) {
                throw bad('the account key must be sealed to every active device, and only to them');
            }
            s.account = { gen: a.gen, pk: a.pk, seq: e.seq, sealedTo: a.seals.map((x) => x.device), stale: false };
            break;
        }
    }
    s.seq = e.seq;
    s.head = hash;
    s.lastAt = at;
    return { state: s, entry: e, hash };
}

export type StoredEntry = { entry: string; auth: KeyAuth; at: number; hash: string };

/**
 * Locked chat history from before the 8-AI review limits (14-16 Dec 2026) and the app move (17 Dec 2026). Only
 * the owner's 4 test wallets had locked chat then (server switch E2EE_TESTERS), and their logs were already posted
 * on the blockchain in the daily key check #1 (18 Dec 2026, 02:37 UTC) as { leaf key: "seq:head" } below. Steps
 * 1..seq of exactly these logs (the hash chain must end at that head) are replayed without the device-removal
 * limits that came later, and their wallet approvals may name the old app address (peer.ts). Any later step, and
 * every other wallet, gets today's rules in full. Anyone can compare this list with the posted check #1.
 */
export const LEGACY_HISTORY: Readonly<Record<string, string>> = {
    'b797cce9e07384e7bf0502f3b06c59e17b70548215855d6d92a78ea4be37e0b3': '2:6e71094bcf74e5a0e603045df9e91f33eaa0caa3914e9555f40253ff9421e853',
    '1676569f2ad80eb46fab83a5886dac15a9b76d92ead90919e7f4e275f17c9eed': '2:9bd553c8fcf9ad9716b37993995f7dc71cb75ccefcd3a760f3a70277121cd5b2',
    '61a1422763a68ad98e26f12ac4af753d9b812de3bb2a9a0336015f0ff3002cb5': '10:44d7e6179dc796f3117b7e4b5b56d189ca28042deb27e1981e3ac052874bc3f6',
    'd8608345c3b7dc389b4839e5bae8682527163d751ee5c03e59eb3e6e72fc8963': '2:343e95e0cedd1e8bb6c25d0ed15a02c7514b3f9532941431465b47851704500d',
};

/** How many first steps of this log are the posted test history (0 = none: today's rules for every step). */
export async function legacySteps(c: CryptoFns, net: Net, wallet: string, entries: StoredEntry[],
    history: Readonly<Record<string, string>> | null = net === 'mainnet' ? LEGACY_HISTORY : null): Promise<number> {
    if (!history) return 0;
    const v = history[await leafKey(c, net, wallet)];
    if (!v) return 0;
    const [n, head] = v.split(':');
    const seq = Number(n);
    if (!Number.isSafeInteger(seq) || seq < 1 || entries.length < seq || entries[seq - 1].hash !== head) return 0;
    return seq;
}

/**
 * Replay a whole log. `walletOk(entry, hash)` must say whether a wallet approval is valid (the server
 * trusts what it checked when the entry arrived; peers check the proofs themselves, item 59).
 */
export async function replayLog(net: Net, wallet: string, entries: StoredEntry[], c: CryptoFns,
    walletOk: (e: StoredEntry, legacy: boolean) => Promise<boolean>, revoked?: Map<string, number>,
    history?: Readonly<Record<string, string>> | null): Promise<LogState> {
    let s = emptyState(net, wallet);
    const legacyN = await legacySteps(c, net, wallet, entries, history);
    for (const [i, se] of entries.entries()) {
        const legacy = i < legacyN;
        let approval: Approval;
        if (se.auth.by === 'device') approval = se.auth;
        else {
            if (!(await walletOk(se, legacy))) throw bad(`wallet approval of step ${s.seq + 1} is not valid`);
            approval = { by: 'wallet', verified: true };
        }
        const r = await applyEntry(s, se.entry, approval, se.at, c, revoked, { legacy });
        if (r.hash !== se.hash) throw bad(`step ${r.entry.seq} hash does not match`);
        s = r.state;
    }
    // Removed on-chain = removed, whatever the log says.
    // An on-chain removal also removes the devices added through that device (C1(c)).
    if (revoked) for (const k of revoked.keys()) {
        if (s.devices.has(k)) removeWithTree(s, k, revoked.get(k)!);
        else if (s.account?.sealedTo?.includes(k)) s.account.stale = true;
    }
    return s;
}

/**
 * Pairing a new device (item 67 review, H3: commit, then reveal). The old code came from the new device's
 * public keys only, so a dishonest server could try millions of fake devices until one showed the same
 * 6 digits. Now:
 *   1. the new device sends its card plus a COMMITMENT to a secret random n1 (and signs both);
 *   2. one existing device answers with its own random n2 (and says which device it is);
 *   3. only then the new device reveals n1, and both screens show sha256(n1, n2, card, approver) as 6 digits.
 * The server has to pick its fake card (and n1) before it sees n2, so it gets one guess in a million.
 */
export const PAIR_REQUEST_SECONDS = 600;   // a request lasts 10 minutes
export type PairCard = { signPk: string; boxPk: string; kind: 'phone' | 'desktop'; name: string };
const cardText = (c: PairCard) => `${c.signPk}|${c.boxPk}|${c.kind}|${c.name}`;
export async function pairCommit(n1: string, card: PairCard, c: CryptoFns = webCryptoFns()): Promise<string> {
    return b64url(await c.sha256(new TextEncoder().encode(`twinseal-pair-commit/v2|${n1}|${cardText(card)}`)));
}
/** What the new device signs when it asks to join: a single-use request id, the time and the commitment. */
export function pairRequestSigMessage(rid: string, time: number, commit: string, card: PairCard): Uint8Array {
    return new TextEncoder().encode(`twinseal-pair-request/v2|${rid}|${time}|${commit}|${cardText(card)}`);
}
/** What the approving device signs when it answers a request with its half n2. */
export function pairAnswerSigMessage(rid: string, n2: string): Uint8Array {
    return new TextEncoder().encode(`twinseal-pair-answer/v2|${rid}|${n2}`);
}
/** The 6-digit code both screens show, once both random halves are known. */
export async function pairCode(p: { n1: string; n2: string; card: PairCard; approver: string }, c: CryptoFns = webCryptoFns()): Promise<string> {
    const h = await c.sha256(new TextEncoder().encode(`twinseal-pair/v2|${p.n1}|${p.n2}|${cardText(p.card)}|${p.approver}`));
    const n = ((h[0] << 24) >>> 0) + (h[1] << 16) + (h[2] << 8) + h[3];
    return String(n % 1_000_000).padStart(6, '0');
}
/** A pair nonce: 16 random bytes, base64url (22 characters). */
export const PAIR_NONCE_RE = /^[A-Za-z0-9_-]{22}$/;

/** WebCrypto versions of the two functions (browsers, Cloudflare Workers, Node 20+). */
export function webCryptoFns(subtle: SubtleCrypto = globalThis.crypto.subtle): CryptoFns {
    const ab = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
    return {
        sha256: async (b) => new Uint8Array(await subtle.digest('SHA-256', ab(b))),
        ed25519Verify: async (sig, msg, pk) => {
            if (sig.length !== 64 || pk.length !== 32) return false;
            try {
                const key = await subtle.importKey('raw', ab(pk), { name: 'Ed25519' }, false, ['verify']);
                return await subtle.verify({ name: 'Ed25519' }, key, ab(sig), ab(msg));
            } catch {
                return false;
            }
        },
    };
}
