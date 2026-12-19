// End-to-end encrypted deal chat: the other person's app checks keys itself (item 59, design part 4).
//
// The chat server hands out key logs, but nobody has to trust it: this file re-checks every step.
//  - Wallet approvals (ton_proof) are verified here with the wallet's own public key, found
//    (a) from the wallet's stateInit when the approval carries it: address = hash(stateInit) and the
//        key sits in the data of a known wallet code (v3r2, v4r2, v5r1), no network needed; or
//    (b) by reading get_public_key straight from public TON RPC, from TWO providers (toncenter and
//        tonapi) that must agree. Never through Twinseal's server.
//  - The whole chain is replayed with the same rules the server uses (keylog.ts).
//  - The newest head and sequence seen per wallet are pinned on this device. A log that goes back
//    (rollback) or splits (fork) stops the chat with a visible warning. One exception, from the
//    design: if the new branch is approved by the WALLET where the pinned one was only approved by a
//    device, the wallet wins (a stolen device can't outvote the wallet), with a "key changed" notice.
//  - Changes in the other person's devices or account key produce "security key changed" notices,
//    and both people can compare an optional safety number.

import { publicDeviceName } from './devname';
import { Address, Cell, contractAddress, loadStateInit } from '@ton/core';
import { WalletContractV3R2, WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import {
    CryptoFns, KeyLogError, LogState, StoredEntry, TonProofLike, WALLET_ADD_WAIT, activeDevices, replayLog, splitWalletPayload,
} from './keylog';

export class PeerCheckError extends Error {
    constructor(message: string, public code: 'unavailable' | 'rollback' | 'fork' | 'invalid' | 'root-stale' | 'root-mismatch') { super(message); }
}

// ---------- wallet public keys ----------

const ZERO_KEY = Buffer.alloc(32);
const KNOWN_CODES = (() => {
    const v3 = WalletContractV3R2.create({ workchain: 0, publicKey: ZERO_KEY }).init.code.hash().toString('hex');
    const v4 = WalletContractV4.create({ workchain: 0, publicKey: ZERO_KEY }).init.code.hash().toString('hex');
    const v5 = WalletContractV5R1.create({ workchain: 0, publicKey: ZERO_KEY }).init.code.hash().toString('hex');
    return new Map<string, 'v3r2' | 'v4r2' | 'v5r1'>([[v3, 'v3r2'], [v4, 'v4r2'], [v5, 'v5r1']]);
})();

/** The wallet's public key from its stateInit, if the stateInit really makes this address and is a known wallet. */
export function keyFromStateInit(wallet: string, stateInitB64: string): string | null {
    let addr: Address;
    let init;
    try {
        addr = Address.parseRaw(wallet);
        init = loadStateInit(Cell.fromBase64(stateInitB64).beginParse());
    } catch {
        return null;
    }
    if (!init.code || !init.data) return null;
    if (!contractAddress(addr.workChain, init).equals(addr)) return null;
    const kind = KNOWN_CODES.get(init.code.hash().toString('hex'));
    if (!kind) return null;
    try {
        const s = init.data.beginParse();
        if (kind === 'v5r1') s.loadBit();
        s.loadUint(32); // seqno
        s.loadUint(32); // subwallet / wallet id
        return s.loadBuffer(32).toString('hex');
    } catch {
        return null;
    }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type Providers = { toncenter: string; tonapi: string };
export const MAINNET_PROVIDERS: Providers = { toncenter: 'https://toncenter.com/api/v2', tonapi: 'https://tonapi.io/v2' };
export const TESTNET_PROVIDERS: Providers = { toncenter: 'https://testnet.toncenter.com/api/v2', tonapi: 'https://testnet.tonapi.io/v2' };

function keyFromStackNum(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    let n: bigint;
    try { n = BigInt(v); } catch { return null; }
    if (n <= 0n || n >= 1n << 256n) return null;
    return n.toString(16).padStart(64, '0');
}

async function toncenterKey(fetchFn: FetchLike, base: string, wallet: string): Promise<string | null> {
    const res = await fetchFn(`${base}/runGetMethod`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address: wallet, method: 'get_public_key', stack: [] }),
    });
    if (!res.ok) throw new Error('toncenter ' + res.status);
    const j: any = await res.json();
    if (!j?.ok || j.result?.exit_code !== 0) return null;
    const first = j.result?.stack?.[0];
    return Array.isArray(first) && first[0] === 'num' ? keyFromStackNum(first[1]) : null;
}

async function tonapiKey(fetchFn: FetchLike, base: string, wallet: string): Promise<string | null> {
    const res = await fetchFn(`${base}/blockchain/accounts/${encodeURIComponent(wallet)}/methods/get_public_key`, { method: 'GET' });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error('tonapi ' + res.status);
    const j: any = await res.json();
    if (!j?.success || j.exit_code !== 0) return null;
    const first = j.stack?.[0];
    const fromStack = first?.type === 'num' ? keyFromStackNum(first.num) : null;
    const decoded = typeof j.decoded?.public_key === 'string' && /^[0-9a-f]{64}$/i.test(j.decoded.public_key) ? j.decoded.public_key.toLowerCase() : null;
    if (fromStack && decoded && fromStack !== decoded) return null;
    return fromStack ?? decoded;
}

/** get_public_key from two public providers; both must answer the same key, or this fails visibly. */
export async function chainKey(fetchFn: FetchLike, p: Providers, wallet: string): Promise<string> {
    let a: string | null;
    let b: string | null;
    try {
        [a, b] = await Promise.all([toncenterKey(fetchFn, p.toncenter, wallet), tonapiKey(fetchFn, p.tonapi, wallet)]);
    } catch {
        throw new PeerCheckError("Can't check this person's wallet key right now. Try again in a minute.", 'unavailable');
    }
    if (!a || !b) throw new PeerCheckError("Can't read this person's wallet key from the blockchain.", 'unavailable');
    if (a !== b) throw new PeerCheckError('Two blockchain sources disagree about this wallet. Chat stopped for safety.', 'unavailable');
    return a;
}

// ---------- ton_proof, checked here ----------

const enc = new TextEncoder();

/** The bytes a wallet signs for TON Connect ton_proof (same as the server's verifyTonProof). */
export async function tonProofDigest(c: CryptoFns, wallet: string, proof: TonProofLike): Promise<Uint8Array> {
    const addr = Address.parseRaw(wallet);
    const wc = new Uint8Array(4);
    new DataView(wc.buffer).setInt32(0, addr.workChain, false);
    const domain = enc.encode(proof.domain.value);
    const domainLen = new Uint8Array(4);
    new DataView(domainLen.buffer).setUint32(0, domain.length, true);
    const ts = new Uint8Array(8);
    new DataView(ts.buffer).setBigUint64(0, BigInt(proof.timestamp), true);
    const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };
    const msg = cat(enc.encode('ton-proof-item-v2/'), wc, new Uint8Array(addr.hash), domainLen, domain, ts, enc.encode(proof.payload));
    return c.sha256(cat(new Uint8Array([0xff, 0xff]), enc.encode('ton-connect'), await c.sha256(msg)));
}

function b64std(s: string): Uint8Array {
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw new Error('bad base64');
    const bin = atob(s);
    return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

export type PeerEnv = {
    crypto: CryptoFns;
    domain: string;               // the app's domain the proof must name, e.g. app.twinseal.app
    /** Twinseal's one older app address, accepted only for proofs signed before the app moved (see OLD_APP_DOMAIN). */
    oldDomain?: { domain: string; before: number };
    fetch: FetchLike;
    providers: Providers;
    keyCache?: Map<string, string>; // wallet → key, for this session
    /** Revocation address (item 61): when set, devices removed on-chain are read from the blockchain too. */
    revokeAddress?: string;
    /** Recent on-chain removal scans (wallet → result), so opening and sending don't re-read the chain each time. */
    revocationCache?: Map<string, { at: number; since: number; removed: Map<string, number> }>;
};

/** How long one on-chain removal scan is reused (ms). A removal takes about this long to settle on-chain anyway. */
export const REVOCATION_CACHE_MS = 60_000;

/** The server keeps a waiting wallet-only device this long after it became ready (chat-server cleanup). */
export const PENDING_KEPT = 7 * 24 * 3600;

/** Is a wallet proof's time right for when the server stored this entry? */
export function walletProofTimeOk(se: { entry: string; at: number }, timestamp: number): boolean {
    const age = se.at - timestamp;
    if (age < -3600) return false; // from the future
    // Every wallet-only step that can wait 24 h (a new device, bringing back an expired one, and a removal: item 67
    // review, H6) goes into the log only when someone taps Finish, so its proof can be older by that much.
    let waits = false;
    try { waits = ['add', 'renew', 'remove'].includes(JSON.parse(se.entry)?.type); } catch { return false; }
    return age <= (waits ? WALLET_ADD_WAIT + PENDING_KEPT + 3600 : 3600);
}

/**
 * The live app moved from twinseal.pages.dev to app.twinseal.app on 17 Dec 2026 (PR 114). Wallet approvals in the
 * owner's test history (keylog.ts LEGACY_HISTORY, posted on the blockchain) name the old address, and the chat
 * server accepted them then. Accept that one older address of ours only for those steps, and only for proofs whose
 * wallet-signed time is before the move (19 Dec 2026: the testers' chat stopped, "wallet approval of step 1 is not valid").
 */
export const OLD_APP_DOMAIN = { domain: 'twinseal.pages.dev', before: 1797487200 /* 2026-12-17 06:00 UTC */ } as const;

/** Does the proof name this app's address (or its older one, signed before the move)? */
export function proofDomainOk(env: Pick<PeerEnv, 'domain' | 'oldDomain'>, p: { domain?: { value?: string }; timestamp: number }, legacy: boolean): boolean {
    const d = p.domain?.value;
    if (d === env.domain) return true;
    // Only for a step of the posted test history (keylog.ts LEGACY_HISTORY), never for any other step or wallet.
    const old = env.oldDomain;
    return legacy && !!old && d === old.domain && Number.isSafeInteger(p.timestamp) && p.timestamp < old.before;
}

/** Checks one wallet approval of one entry. */
export async function checkWalletApproval(env: PeerEnv, wallet: string, se: StoredEntry, legacy = false): Promise<boolean> {
    if (se.auth.by !== 'wallet') return false;
    const p = se.auth.proof;
    const stateInit = se.auth.stateInit;
    if (!proofDomainOk(env, p, legacy)) return false;
    let parts;
    try { parts = splitWalletPayload(p.payload); } catch { return false; }
    if (parts.hash !== se.hash) return false;
    // The proof must be from around when the server got the entry (the server can't move a proof to a later step: its payload names the step).
    // A wallet-only new device goes into the log only after its 24 h wait, when the person taps Finish (the
    // server keeps the waiting row up to 7 more days), so its proof is older by that much (item 67 review, F3:
    // before, everyone refused that person's whole key log after the wait).
    if (!walletProofTimeOk(se, p.timestamp)) return false;
    let key = stateInit ? keyFromStateInit(wallet, stateInit) : null;
    if (!key) {
        key = env.keyCache?.get(wallet) ?? null;
        if (!key) {
            key = await chainKey(env.fetch, env.providers, wallet);
            env.keyCache?.set(wallet, key);
        }
    }
    try {
        const sig = b64std(p.signature);
        const pk = Uint8Array.from(key.match(/../g)!.map((h) => parseInt(h, 16)));
        return sig.length === 64 && (await env.crypto.ed25519Verify(sig, await tonProofDigest(env.crypto, wallet, p), pk));
    } catch {
        return false;
    }
}

// ---------- pinning ----------

/** What this device remembers about another wallet's log (kept encrypted by the caller). */
export type Pin = {
    v: 1;
    wallet: string;
    seq: number;
    head: string;
    /** hash and approver of every step seen, to tell a rollback from a fork and who approved what */
    steps: { hash: string; by: 'device' | 'wallet'; at?: number }[];
    devices: string[];       // active device keys last time
    accountGen: number;
    accountPk: string | null;
};

export type Notice =
    | { kind: 'device-added'; device: string; name: string; deviceKind: string }
    | { kind: 'device-removed'; device: string }
    | { kind: 'account-key-changed'; gen: number }
    | { kind: 'wallet-override'; seq: number };

export type CheckResult = { state: LogState; pin: Pin; notices: Notice[] };

function pinOf(state: LogState, entries: StoredEntry[], at: number): Pin {
    return {
        v: 1, wallet: state.wallet, seq: state.seq, head: state.head,
        steps: entries.map((e) => ({ hash: e.hash, by: e.auth.by, at: e.at })),
        devices: activeDevices(state, at).map((d) => d.card.signPk).sort(),
        accountGen: state.account?.gen ?? 0,
        accountPk: state.account?.pk ?? null,
    };
}

/**
 * Check another wallet's key log as the server gave it, against what this device saw before.
 * Throws PeerCheckError with a plain message on anything wrong.
 */
export async function checkPeerLog(
    env: PeerEnv, net: 'mainnet' | 'testnet', wallet: string, entries: StoredEntry[], pinned: Pin | null, at: number,
    revoked?: Map<string, number>,
): Promise<CheckResult> {
    if (pinned && pinned.wallet !== wallet) throw new PeerCheckError('Saved keys are for another wallet', 'invalid');
    // 1. Compare with the pin before any network read.
    let override: number | null = null;
    if (pinned) {
        const n = Math.min(entries.length, pinned.seq);
        for (let i = 0; i < n; i++) {
            if (entries[i].hash === pinned.steps[i]?.hash) continue;
            // A split. The wallet may overrule a step that only a device approved; nothing else may.
            const mine = pinned.steps[i]?.by;
            // The overruling step must be NEWER than the step it replaces (by the time inside the wallet-signed
            // entry), so a server can't bring back an old wallet step it kept, e.g. a cancelled wallet add
            // (item 67 review, M14). It builds on the same earlier head as the replaced step (the hash chain).
            if (entries[i].auth.by === 'wallet' && mine === 'device') {
                const was = pinned.steps[i]?.at;
                let t = NaN;
                try { t = Number(JSON.parse(entries[i].entry).time); } catch { /* checked below */ }
                if (was !== undefined && !(Number.isSafeInteger(t) && t > was)) {
                    throw new PeerCheckError("This person's security keys were changed with an old wallet approval. Chat stopped for safety.", 'fork');
                }
                override = i + 1; break;
            }
            throw new PeerCheckError("This person's security keys don't match what you saw before. Chat stopped for safety.", 'fork');
        }
        if (override === null && entries.length < pinned.seq) {
            throw new PeerCheckError("This person's security keys went back to an older state. Chat stopped for safety.", 'rollback');
        }
    }
    // 2. Replay everything, checking each wallet approval ourselves.
    let state: LogState;
    try {
        state = await replayLog(net, wallet, entries, env.crypto, (se, legacy) => checkWalletApproval(env, wallet, se, legacy), revoked);
    } catch (e) {
        if (e instanceof PeerCheckError) throw e;
        throw new PeerCheckError(`This person's security keys failed a check (${e instanceof KeyLogError ? e.message : 'bad data'}). Chat stopped for safety.`, 'invalid');
    }
    // 3. Notices: what changed since last time.
    const pin = pinOf(state, entries, at);
    const notices: Notice[] = [];
    if (override !== null) notices.push({ kind: 'wallet-override', seq: override });
    if (pinned) {
        const before = new Set(pinned.devices);
        const after = new Set(pin.devices);
        for (const d of pin.devices) if (!before.has(d)) {
            const card = state.devices.get(d)!.card;
            // Never the real device name (item 67 review, M20): "Phone" or "Computer".
            notices.push({ kind: 'device-added', device: d, name: publicDeviceName(card), deviceKind: card.kind });
        }
        for (const d of pinned.devices) if (!after.has(d) && state.devices.get(d)?.removed) notices.push({ kind: 'device-removed', device: d });
        if (pin.accountGen !== pinned.accountGen || pin.accountPk !== pinned.accountPk) notices.push({ kind: 'account-key-changed', gen: pin.accountGen });
    }
    return { state, pin, notices };
}

export function noticeText(n: Notice, who = 'This person'): string {
    switch (n.kind) {
        case 'device-added': return `${who} added a new ${n.deviceKind === 'desktop' ? 'computer' : 'phone'}. Their security key changed.`;
        case 'device-removed': return `${who} removed a device. Their security key changed.`;
        case 'account-key-changed': return `${who}'s chat key was renewed.`;
        case 'wallet-override': return `${who} reset their devices with their wallet. Their security key changed.`;
    }
}

// ---------- safety number ----------

/**
 * 60 digits both people can compare (in person or by a call): made from both wallets' active device
 * keys and account keys, the same on both sides whoever computes it.
 */
export async function safetyNumber(c: CryptoFns, a: Pin, b: Pin): Promise<string> {
    const side = (p: Pin) => [p.wallet, ...p.devices, p.accountPk ?? '-'].join(',');
    const [x, y] = [side(a), side(b)].sort();
    const h = await c.sha256(enc.encode('twinseal-safety/v1|' + x + '|' + y));
    const h2 = await c.sha256(h);
    const bytes = new Uint8Array([...h, ...h2]);
    const groups: string[] = [];
    for (let i = 0; i < 12; i++) {
        const v = ((bytes[i * 5] << 24) >>> 0) + (bytes[i * 5 + 1] << 16) + (bytes[i * 5 + 2] << 8) + bytes[i * 5 + 3];
        groups.push(String((v * 256 + bytes[i * 5 + 4]) % 100000).padStart(5, '0'));
    }
    return groups.join(' ');
}

