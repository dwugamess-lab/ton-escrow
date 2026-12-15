// End-to-end encrypted deal chat: the OPTIONAL backup code (item 65, design part 10). Off by default.
//
// If someone turns it on, the app shows a code ONCE, like TS-7K2M-9QXD-4HPA-ZR3N-W8C6 (20 characters
// from a 32-letter alphabet = 100 bits, made by the phone's secure random generator). The account keys
// this device holds are locked with a key made from that code by Argon2id (slow on purpose) and kept
// in Telegram CloudStorage (max 4,096 characters per value). Twinseal's server never sees the code or
// the keys. Restoring needs a new device + the wallet + the code; only then can it read older messages.
//
// This is NOT a wallet recovery phrase and can never move GRAM or items.

import { e2eeReady, fromB64, toB64 } from './core';
import { b64url } from './keylog';

export const BACKUP_VERSION = 1;
export const BACKUP_MAX_CHARS = 4096;          // Telegram CloudStorage value limit
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O, U
export const CODE_CHARS = 20;
/** Argon2id cost: 3 passes over 64 MB. The code itself has 100 random bits, so this is extra margin. */
export const PW_OPS = 3;
export const PW_MEM = 64 * 1024 * 1024;

export class BackupError extends Error {}

export type BackupKey = { gen: number; pk: string; sk: string };
/** g: the backup generation (item 67 review, E3). It is also inside the locked part, where only the code can read
 *  it; the outer copy only lets a device see, without the code, that another device made a newer backup. */
type Blob = { v: 1; salt: string; ops: number; mem: number; nonce: string; ct: string; g?: number };

/** A fresh code: "TS-" + five groups of four. */
export async function makeCode(): Promise<string> {
    const s = await e2eeReady();
    const out: string[] = [];
    while (out.length < CODE_CHARS) {
        const b = s.randombytes_buf(1)[0];
        if (b < 256 - (256 % 32)) out.push(CODE_ALPHABET[b % 32]); // no bias
    }
    return 'TS-' + [0, 4, 8, 12, 16].map((i) => out.slice(i, i + 4).join('')).join('-');
}

/** Typed code → the 20 characters, forgiving case, spaces, dashes and look-alike letters. Null if not a code. */
export function normalizeCode(input: string): string | null {
    let t = input.toUpperCase().replace(/[\s\-–—_]/g, '');
    if (t.startsWith('TS')) t = t.slice(2);
    t = t.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
    if (t.length !== CODE_CHARS || [...t].some((ch) => !CODE_ALPHABET.includes(ch))) return null;
    return t;
}

/** The lock key made from the code (Argon2id). */
export async function deriveBackupKey(code: string, salt: Uint8Array, ops = PW_OPS, mem = PW_MEM): Promise<Uint8Array> {
    const s = await e2eeReady();
    const norm = normalizeCode(code);
    if (!norm) throw new BackupError("That isn't a Twinseal backup code.");
    if (salt.length !== s.crypto_pwhash_SALTBYTES) throw new BackupError('bad salt');
    return s.crypto_pwhash(32, 'twinseal-backup/v1|' + norm, salt, ops, mem, s.crypto_pwhash_ALG_ARGON2ID13);
}

export async function newSalt(): Promise<Uint8Array> {
    const s = await e2eeReady();
    return s.randombytes_buf(s.crypto_pwhash_SALTBYTES);
}

/**
 * Lock the account keys (newest first) with a key from deriveBackupKey. Drops the oldest keys until
 * the result fits Telegram's 4,096-character limit (about 30 weekly keys).
 */
export async function sealBackup(lockKey: Uint8Array, salt: Uint8Array, keys: BackupKey[], ops = PW_OPS, mem = PW_MEM, gen?: number): Promise<{ blob: string; kept: number }> {
    const s = await e2eeReady();
    let list = [...keys].sort((a, b) => b.gen - a.gen);
    while (list.length) {
        const nonce = s.randombytes_buf(s.crypto_secretbox_NONCEBYTES);
        const inner = gen === undefined ? list : { g: gen, keys: list };
        const ct = s.crypto_secretbox_easy(new TextEncoder().encode(JSON.stringify(inner)), nonce, lockKey);
        const blob: Blob = { v: BACKUP_VERSION, salt: toB64(salt), ops, mem, nonce: toB64(nonce), ct: toB64(ct), ...(gen === undefined ? {} : { g: gen }) };
        const text = JSON.stringify(blob);
        if (text.length <= BACKUP_MAX_CHARS) return { blob: text, kept: list.length };
        list = list.slice(0, -1);
    }
    throw new BackupError('nothing to back up');
}

/** Read the salt and cost out of a stored backup (to derive the key for it). */
export function backupParams(blobText: string): { salt: Uint8Array; ops: number; mem: number } {
    let b: Blob;
    try { b = JSON.parse(blobText); } catch { throw new BackupError('The backup is damaged.'); }
    if (!b || b.v !== BACKUP_VERSION || typeof b.salt !== 'string' || typeof b.nonce !== 'string' || typeof b.ct !== 'string'
        || !Number.isInteger(b.ops) || !Number.isInteger(b.mem) || b.ops < 1 || b.ops > 10 || b.mem < 8 * 1024 * 1024 || b.mem > 256 * 1024 * 1024) {
        throw new BackupError('The backup is damaged.');
    }
    return { salt: fromB64(b.salt), ops: b.ops, mem: b.mem };
}

/** Open a backup with its code. Wrong code → BackupError. Every key pair is checked before use. */
export async function openBackup(code: string, blobText: string): Promise<BackupKey[]> {
    const s = await e2eeReady();
    const p = backupParams(blobText);
    const key = await deriveBackupKey(code, p.salt, p.ops, p.mem);
    try { return await openBackupWithKey(key, blobText); } finally { s.memzero(key); }
}

export async function openBackupWithKey(lockKey: Uint8Array, blobText: string): Promise<BackupKey[]> {
    return (await openBackupFull(lockKey, blobText)).keys;
}

/** The outer generation number of a stored backup (0 for a backup made before generations). Not authenticated. */
export function backupGenOf(blobText: string | null): number {
    if (!blobText) return 0;
    try { const g = JSON.parse(blobText)?.g; return Number.isSafeInteger(g) && g > 0 ? g : 0; } catch { return 0; }
}

/** Open a backup and also return its generation from the LOCKED part (0 for an older backup). */
export async function openBackupFull(lockKey: Uint8Array, blobText: string): Promise<{ gen: number; keys: BackupKey[] }> {
    const s = await e2eeReady();
    backupParams(blobText);
    const b: Blob = JSON.parse(blobText);
    let plain: Uint8Array;
    try { plain = s.crypto_secretbox_open_easy(fromB64(b.ct), fromB64(b.nonce), lockKey); } catch { throw new BackupError("That code doesn't open this backup. Check it and try again."); }
    let parsed: any;
    try { parsed = JSON.parse(new TextDecoder().decode(plain)); } catch { throw new BackupError('The backup is damaged.'); }
    const gen = Array.isArray(parsed) ? 0 : parsed?.g;
    const list: BackupKey[] = Array.isArray(parsed) ? parsed : parsed?.keys;
    if (!Array.isArray(list) || !Number.isSafeInteger(gen) || gen < 0) throw new BackupError('The backup is damaged.');
    if (b.g !== undefined && b.g !== gen) throw new BackupError('The backup is damaged.');
    return { gen, keys: list.filter((k) => k && Number.isInteger(k.gen) && typeof k.pk === 'string' && typeof k.sk === 'string'
        && (() => { try { return b64url(s.crypto_scalarmult_base(fromB64(k.sk))) === k.pk; } catch { return false; } })()) };
}

/** Which two groups (1-5) of the code the person must type back before the backup is saved (C3). */
export function confirmGroups(rand: Uint8Array): [number, number] {
    const a = rand[0] % 5;
    const b = (a + 1 + (rand[1] % 4)) % 5;
    return a < b ? [a + 1, b + 1] : [b + 1, a + 1];
}

/** Did the person type groups `groups` of `code` correctly (forgiving case and look-alike letters)? */
export function groupsMatch(code: string, groups: [number, number], typed: [string, string]): boolean {
    const norm = normalizeCode(code);
    if (!norm) return false;
    return groups.every((g, i) => {
        const t = typed[i].toUpperCase().replace(/[\s\-–—_]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
        return t === norm.slice((g - 1) * 4, g * 4);
    });
}

export { BACKUP_WARNING } from './texts';
