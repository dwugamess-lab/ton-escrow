// End-to-end encrypted deal chat: the DAILY KEY CHECK on TON (item 62, design part 7).
//
// Once a day the chat server takes the newest step of every key log (wallet -> seq:head) and builds a
// sparse Merkle tree over them. A separate publisher wallet posts the tree's root on the blockchain as
// a text comment ("twinseal-keyroot v1 <net> <n> <time> <root> <count>"), after a GitHub job has
// rebuilt the root from the public map file itself. Every app:
//   - reads the newest root from the blockchain (two providers must agree), never from our server,
//   - keeps the highest root number it has seen (a lower one later = rollback, refused),
//   - checks its OWN log and the other person's log against the root with a short proof,
//   - warns when the newest root is older than 48 hours and stops sending after 72 hours.
// So the server can't quietly show different keys to different people for longer than a day: the
// root on the blockchain is the same for everyone, and each person checks their own entry.
//
// Shared by the app, the chat server, the GitHub publisher job and the public checker script. Pure:
// hashing comes in through CryptoFns (WebCrypto).

import type { CryptoFns, Net, StoredEntry } from './keylog';

export const ROOT_PREFIX = 'twinseal-keyroot v1 ';
export const ROOT_WARN_SECONDS = 48 * 3600;
export const ROOT_BLOCK_SECONDS = 72 * 3600;
/** How far back apps read the publisher wallet's transactions for the newest root. */
export const ROOT_SCAN_SECONDS = 5 * 86400;
/**
 * Roots are numbered 1, 2, 3... at most one per 20 hours, starting after 1 Dec 2025. So a root dated
 * `time` can't honestly have a number above maxRootN(time). Apps ignore a higher one: a hacked server
 * (or a mistake) can't post n = 9,999,999,999, have every app pin it and make every later honest root
 * look like a rollback (item 67 review, P7-X1).
 */
export const ROOT_EPOCH = 1764547200;          // 2025-12-01 00:00 UTC, before locked chat existed
export const ROOT_MIN_GAP = 20 * 3600;         // the chat server makes a root at most every 20 h (keys.ts ROOT_EVERY)
export const maxRootN = (time: number) => Math.max(0, Math.floor((time - ROOT_EPOCH) / ROOT_MIN_GAP)) + 1;

export class KeyRootError extends Error {
    constructor(message: string, public kind: 'rollback' | 'mismatch' | 'missing' | 'stale' | 'bad-proof' | 'unavailable' = 'bad-proof') { super(message); }
}

export type RootRecord = { net: Net; n: number; time: number; root: string; count: number };
/** Leaf value for one wallet: its newest key log step. */
export type Head = { seq: number; head: string };
export type Proof = { siblings: string[]; leaf: { key: string; value: string } | null };

const enc = new TextEncoder();
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string) => {
    if (!/^[0-9a-f]{64}$/.test(s)) throw new KeyRootError('bad hash');
    const out = new Uint8Array(32);
    for (let i = 0; i < 32; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
    return out;
};
export const EMPTY = '0'.repeat(64);

function cat(...parts: Uint8Array[]): Uint8Array {
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}
const bit = (keyHex: string, d: number) => (parseInt(keyHex[d >> 2], 16) >> (3 - (d & 3))) & 1;

/** The tree position of a wallet: sha256 of its raw address (the public map lists these, not addresses). */
export async function leafKey(c: CryptoFns, net: Net, wallet: string): Promise<string> {
    return hex(await c.sha256(enc.encode(`twinseal-keyroot/key/v1|${net}|${wallet}`)));
}
export const leafValue = (h: Head) => `${h.seq}:${h.head}`;
async function leafHash(c: CryptoFns, key: string, value: string): Promise<string> {
    return hex(await c.sha256(cat(Uint8Array.of(0), unhex(key), enc.encode(value))));
}
async function nodeHash(c: CryptoFns, l: string, r: string): Promise<string> {
    return hex(await c.sha256(cat(Uint8Array.of(1), unhex(l), unhex(r))));
}

type Leaf = { key: string; value: string };
async function build(c: CryptoFns, leaves: Leaf[], d: number): Promise<string> {
    if (!leaves.length) return EMPTY;
    if (leaves.length === 1) return leafHash(c, leaves[0].key, leaves[0].value);
    if (d >= 256) throw new KeyRootError('duplicate key');
    const l = leaves.filter((x) => bit(x.key, d) === 0);
    const r = leaves.filter((x) => bit(x.key, d) === 1);
    return nodeHash(c, await build(c, l, d + 1), await build(c, r, d + 1));
}

function checkMap(map: Record<string, string>): Leaf[] {
    const out: Leaf[] = [];
    for (const [key, value] of Object.entries(map)) {
        if (!/^[0-9a-f]{64}$/.test(key) || !/^[1-9]\d{0,8}:[0-9a-f]{64}$/.test(value)) throw new KeyRootError('bad map entry');
        out.push({ key, value });
    }
    return out;
}

/** Root of the map { leafKey: "seq:head" }. Empty map = EMPTY. */
export async function mapRoot(c: CryptoFns, map: Record<string, string>): Promise<string> {
    return build(c, checkMap(map), 0);
}

/** Proof for one key: siblings top-down, ending at the subtree that holds the key, another key, or nothing. */
export async function makeProof(c: CryptoFns, map: Record<string, string>, key: string): Promise<Proof> {
    let leaves = checkMap(map);
    const siblings: string[] = [];
    for (let d = 0; ; d++) {
        if (!leaves.length) return { siblings, leaf: null };
        if (leaves.length === 1) return { siblings, leaf: { ...leaves[0] } };
        const b = bit(key, d);
        const same = leaves.filter((x) => bit(x.key, d) === b);
        siblings.push(await build(c, leaves.filter((x) => bit(x.key, d) !== b), d + 1));
        leaves = same;
    }
}

/**
 * Check a proof against a root. Returns the wallet's value ("seq:head") when it is in the tree, or null
 * when the proof shows it is NOT in the tree. Throws when the proof doesn't match the root.
 */
export async function verifyProof(c: CryptoFns, root: string, key: string, p: Proof): Promise<string | null> {
    if (!p || !Array.isArray(p.siblings) || p.siblings.length > 256) throw new KeyRootError('bad proof');
    let h: string;
    let result: string | null;
    if (p.leaf) {
        if (typeof p.leaf.key !== 'string' || typeof p.leaf.value !== 'string') throw new KeyRootError('bad proof');
        checkMap({ [p.leaf.key]: p.leaf.value });
        // another key at the end of the path proves ours is absent, but only if it sits on our path
        for (let d = 0; d < p.siblings.length; d++) if (bit(p.leaf.key, d) !== bit(key, d)) throw new KeyRootError('bad proof');
        h = await leafHash(c, p.leaf.key, p.leaf.value);
        result = p.leaf.key === key ? p.leaf.value : null;
    } else {
        h = EMPTY;
        result = null;
    }
    for (let d = p.siblings.length - 1; d >= 0; d--) {
        const s = p.siblings[d];
        if (typeof s !== 'string' || !/^[0-9a-f]{64}$/.test(s)) throw new KeyRootError('bad proof');
        h = bit(key, d) ? await nodeHash(c, s, h) : await nodeHash(c, h, s);
    }
    if (h !== root) throw new KeyRootError("This security key check doesn't match the daily record on the blockchain.", 'mismatch');
    return result;
}

// ---------- the on-chain record ----------

export function rootComment(r: RootRecord): string {
    return `${ROOT_PREFIX}${r.net} ${r.n} ${r.time} ${r.root} ${r.count}`;
}
export function parseRootComment(text: string): RootRecord | null {
    const m = /^twinseal-keyroot v1 (mainnet|testnet) ([1-9]\d{0,9}) ([1-9]\d{8,10}) ([0-9a-f]{64}) (0|[1-9]\d{0,9})$/.exec(text.trim());
    if (!m) return null;
    return { net: m[1] as Net, n: Number(m[2]), time: Number(m[3]), root: m[4], count: Number(m[5]) };
}

/** The newest valid record among the publisher wallet's own outgoing comments (highest n wins). */
export function newestRoot(comments: { comment: string | null; ok: boolean; utime: number }[], net: Net): RootRecord | null {
    let best: RootRecord | null = null;
    for (const t of comments) {
        if (!t.ok || !t.comment) continue;
        const r = parseRootComment(t.comment);
        // the root can't claim to be from the future of the transaction that carries it
        if (!r || r.net !== net || r.time > t.utime + 300 || r.n > maxRootN(r.time)) continue;
        if (!best || r.n > best.n) best = r;
    }
    return best;
}

// ---------- the checks every app runs ----------

export type RootState = { level: 'ok' | 'warn' | 'block' | 'off'; root: RootRecord | null; text?: string };

/** Fresh enough? Also refuses a root number lower than one this device saw before. */
export function judgeRoot(root: RootRecord | null, pinnedN: number, now: number): RootState {
    if (!root) {
        if (pinnedN > 0) throw new KeyRootError("The daily security check on the blockchain can't be found. Chat stopped for safety.", 'rollback');
        return { level: 'warn', root: null, text: "The daily security check on the blockchain hasn't started yet." };
    }
    if (root.n < pinnedN) throw new KeyRootError('The daily security check went backwards. Chat stopped for safety.', 'rollback');
    const age = now - root.time;
    if (age > ROOT_BLOCK_SECONDS) return { level: 'block', root, text: 'The daily security check on the blockchain is more than 3 days old. Sending is paused for safety until it is fresh again.' };
    if (age > ROOT_WARN_SECONDS) return { level: 'warn', root, text: 'The daily security check on the blockchain is more than 2 days old.' };
    return { level: 'ok', root };
}

/**
 * Does a key log (as the server showed it to me) agree with the root? `proof` is the server's proof for
 * this wallet at root.n. Included: the log must contain exactly that step. Not included: the log must
 * not have existed yet when the root was made.
 */
export async function checkLogAgainstRoot(c: CryptoFns, net: Net, wallet: string, entries: StoredEntry[], root: RootRecord, proof: Proof,
    who: 'mine' | 'theirs'): Promise<void> {
    const key = await leafKey(c, net, wallet);
    const v = await verifyProof(c, root.root, key, proof);
    const whose = who === 'mine' ? 'Your' : "This person's";
    if (v === null) {
        // When did this log start? The server's receive time, or the time inside the first step, which
        // the wallet signed and the server can't change: whichever is earlier.
        let started = entries.length ? entries[0].at : Infinity;
        try { if (entries.length) started = Math.min(started, Number(JSON.parse(entries[0].entry).time)); } catch { /* keep server time */ }
        const existedBefore = started < root.time - 120;
        if (existedBefore) throw new KeyRootError(`${whose} security keys are missing from the daily check on the blockchain. Chat stopped for safety.`, 'missing');
        return;
    }
    const [seqStr, head] = v.split(':');
    const seq = Number(seqStr);
    const step = entries[seq - 1];
    if (!step || step.hash !== head) {
        throw new KeyRootError(`${whose} security keys on Twinseal's server don't match the daily check on the blockchain. Chat stopped for safety.`, 'mismatch');
    }
}

/**
 * Is `file` a sane NEXT root after the newest one on the blockchain? The publisher job refuses to post
 * otherwise (item 67 review, P7-X1 / F32): the number must grow by one per day at most, the time later and
 * recent, and no wallet's newest step may go backwards compared with the previous map. `posted` = the
 * newest root on the blockchain (null if none yet), `prevMap` = the map of root posted.n.
 */
export function checkNextRoot(file: { n: number; time: number; count: number; map: Record<string, string> }, posted: RootRecord | null,
    prevMap: Record<string, string> | null, now: number): string[] {
    const problems: string[] = [];
    if (!Number.isSafeInteger(file.n) || file.n < 1) problems.push(`bad root number ${file.n}`);
    if (file.n > maxRootN(file.time)) problems.push(`root number ${file.n} is too high for its date`);
    if (!Number.isSafeInteger(file.time) || file.time > now + 300 || file.time < now - 36 * 3600) problems.push(`root time ${file.time} is not recent`);
    if (posted === null) {
        if (file.n !== 1) problems.push(`nothing is on the blockchain yet, so the first root must be #1, not #${file.n}`);
    } else {
        // A missed day is fine (the server makes one root a day either way), but the number may grow by
        // at most one per 20 hours since the last posted root.
        const most = posted.n + Math.max(1, Math.floor((file.time - posted.time) / ROOT_MIN_GAP));
        if (file.n <= posted.n || file.n > most) problems.push(`the next root must be #${posted.n + 1} to #${most}, the server offers #${file.n}`);
        if (file.time <= posted.time) problems.push('the new root is not newer than the one on the blockchain');
        if (prevMap === null) problems.push(`the map of root #${posted.n} is not available to compare`);
        else {
            for (const [k, v] of Object.entries(prevMap)) {
                const now2 = file.map[k];
                const oldSeq = Number(v.split(':')[0]);
                if (now2 === undefined) { problems.push(`wallet ${k.slice(0, 12)}… disappeared from the map`); continue; }
                const newSeq = Number(now2.split(':')[0]);
                if (newSeq < oldSeq || (newSeq === oldSeq && now2 !== v)) problems.push(`wallet ${k.slice(0, 12)}… went back or changed history (${v} -> ${now2})`);
            }
        }
    }
    return problems;
}

/** The public checker: does this map file really give the root that was posted? Lists problems found. */
export async function checkPublishedMap(c: CryptoFns, file: { net: Net; n: number; time: number; root: string; count: number; map: Record<string, string> },
    onChain: RootRecord | null, knownHeads: { wallet: string; head: Head }[] = []): Promise<string[]> {
    const problems: string[] = [];
    let root = '';
    try { root = await mapRoot(c, file.map); } catch (e) { problems.push('map file is malformed: ' + (e as Error).message); }
    if (root && root !== file.root) problems.push(`map gives root ${root}, file says ${file.root}`);
    if (Object.keys(file.map).length !== file.count) problems.push(`map has ${Object.keys(file.map).length} wallets, file says ${file.count}`);
    if (onChain) {
        if (onChain.n !== file.n || onChain.root !== file.root || onChain.time !== file.time || onChain.count !== file.count || onChain.net !== file.net) {
            problems.push(`blockchain record #${onChain.n} (${onChain.root}) differs from the map file #${file.n} (${file.root})`);
        }
    }
    for (const k of knownHeads) {
        const got = file.map[await leafKey(c, file.net, k.wallet)];
        if (got !== leafValue(k.head)) problems.push(`wallet ${k.wallet}: map has ${got ?? 'nothing'}, its key log head is ${leafValue(k.head)}`);
    }
    return problems;
}
