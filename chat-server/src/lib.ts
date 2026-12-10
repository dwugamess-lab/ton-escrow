// Pure helpers for the deal chat server: Telegram login check, TON Connect wallet proof,
// message encryption at rest and the hash chain. Web Crypto only, so it runs in
// Cloudflare Workers and in Node (tests).
import { Address } from '@ton/core';

const enc = new TextEncoder();
/** Bytes backed by a plain ArrayBuffer (what Web Crypto accepts). */
type Bytes = Uint8Array<ArrayBuffer>;

export function hex(bytes: ArrayBuffer | Uint8Array): string {
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function fromHex(h: string): Bytes {
    if (!/^([0-9a-f]{2})*$/i.test(h)) throw new Error('bad hex');
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(i * 2, 2), 16);
    return out;
}

export function concat(...parts: Uint8Array[]): Bytes {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}

export async function sha256(data: string | Bytes): Promise<Bytes> {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

export async function sha256hex(data: string | Bytes): Promise<string> {
    return hex(await sha256(data));
}

async function hmac(key: Bytes, data: string): Promise<Bytes> {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

/** Constant-time compare of two hex strings. */
function sameHex(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let d = 0;
    for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
}

export function b64encode(bytes: Uint8Array): string {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s);
}

export function b64decode(s: string): Bytes {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Any TON address form → raw "0:abcd...". Throws on anything else. */
export function rawAddress(input: unknown): string {
    const s = String(input ?? '').trim();
    if (!Address.isFriendly(s) && !Address.isRaw(s)) throw new Error('Not a valid wallet address');
    return Address.parse(s).toRawString();
}

/** Non-bounceable form (UQ.. / 0Q..), the usual way to show a wallet. */
export function friendly(raw: string, testnet: boolean): string {
    return Address.parseRaw(raw).toString({ bounceable: false, testOnly: testnet });
}

export interface TgUser { id: number; first_name?: string; username?: string }

/**
 * Checks Telegram Mini App initData (signed by Telegram with the bot token).
 * Returns the Telegram user, or throws.
 */
export async function validateInitData(initData: string | null, botToken: string, maxAgeSeconds = 86400): Promise<TgUser> {
    if (!initData) throw new Error('Open Twinseal from Telegram to use chat');
    if (!botToken) throw new Error('Server is not set up');
    const params = new URLSearchParams(initData);
    const hash = params.get('hash') || '';
    params.delete('hash');
    const check = [...params.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => `${k}=${v}`)
        .join('\n');
    const secret = await hmac(enc.encode('WebAppData'), botToken);
    if (!sameHex(hex(await hmac(secret, check)), hash.toLowerCase())) throw new Error('Telegram login check failed, reopen the app');
    const authDate = parseInt(params.get('auth_date') || '0', 10);
    const age = Date.now() / 1000 - authDate;
    if (!authDate || age > maxAgeSeconds || age < -300) throw new Error('Telegram session expired, reopen the app');
    let user: TgUser | null = null;
    try { user = JSON.parse(params.get('user') || 'null'); } catch { /* falls through */ }
    if (!user || typeof user.id !== 'number') throw new Error('No Telegram user');
    return user;
}

export interface TonProof {
    timestamp: number;
    domain: { lengthBytes: number; value: string };
    payload: string;
    signature: string; // base64
}

/**
 * Verifies a TON Connect ton_proof: the wallet's key signed (this domain, this time,
 * our one-time payload). publicKeyHex must come from the blockchain, never from the user.
 */
export async function verifyTonProof(a: { address: string; proof: TonProof; publicKeyHex: string; expectedDomain: string; maxAgeSeconds?: number }): Promise<void> {
    const { proof } = a;
    if (!proof || !proof.domain || typeof proof.payload !== 'string' || typeof proof.signature !== 'string') throw new Error('Missing wallet proof');
    if (proof.domain.value !== a.expectedDomain) throw new Error('Wallet proof is for another website');
    const ts = Number(proof.timestamp);
    if (!Number.isSafeInteger(ts) || Math.abs(Date.now() / 1000 - ts) > (a.maxAgeSeconds ?? 900)) throw new Error('Wallet proof expired, try again');
    const addr = Address.parseRaw(a.address);

    const wc = new Uint8Array(4);
    new DataView(wc.buffer).setInt32(0, addr.workChain, false);
    const domain = enc.encode(proof.domain.value);
    const domainLen = new Uint8Array(4);
    new DataView(domainLen.buffer).setUint32(0, domain.length, true);
    const tsBytes = new Uint8Array(8);
    new DataView(tsBytes.buffer).setBigUint64(0, BigInt(ts), true);
    const msg = concat(enc.encode('ton-proof-item-v2/'), wc, new Uint8Array(addr.hash), domainLen, domain, tsBytes, enc.encode(proof.payload));
    const digest = await sha256(concat(new Uint8Array([0xff, 0xff]), enc.encode('ton-connect'), await sha256(msg)));

    let ok = false;
    try {
        const sig = b64decode(proof.signature);
        const key = await crypto.subtle.importKey('raw', fromHex(a.publicKeyHex), { name: 'Ed25519' }, false, ['verify']);
        ok = sig.length === 64 && (await crypto.subtle.verify('Ed25519', key, sig, digest));
    } catch { ok = false; }
    if (!ok) throw new Error('Wallet signature is not valid');
}

/** One link of a chat's hash chain. */
export function chainHash(m: { prevHash: string; id: string; chatId: string; seq: number; from: string; createdAt: number; bodyHash: string }): Promise<string> {
    return sha256hex([m.prevHash, m.id, m.chatId, m.seq, m.from, m.createdAt, m.bodyHash].join('|'));
}

export const GENESIS = '0'.repeat(64);

// AES-GCM encryption at rest with a server key (32 bytes, base64). NOT end-to-end:
// whoever runs the server can technically read messages, and the app says so.
async function aesKey(b64: string): Promise<CryptoKey> {
    const raw = b64decode(b64 || '');
    if (raw.length !== 32) throw new Error('MSG_KEY must be 32 random bytes in base64');
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encryptText(text: string, keyB64: string): Promise<{ ciphertext: string; iv: string }> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(keyB64), enc.encode(text)));
    return { ciphertext: b64encode(ct), iv: hex(iv) };
}

export async function decryptText(ciphertext: string, ivHex: string, keyB64: string): Promise<string> {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromHex(ivHex) }, await aesKey(keyB64), b64decode(ciphertext));
    return new TextDecoder().decode(pt);
}

/** Messages with links get a warning in the app (most chat scams start with a link). */
export const LINK_RE = /(https?:\/\/|www\.|t\.me\/|\b[a-z0-9-]+\.(com|net|org|io|app|xyz|me|ton|link|ly|ru|cc|top|site|online|pages\.dev)\b)/i;
