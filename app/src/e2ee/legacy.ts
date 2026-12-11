// End-to-end encrypted deal chat: OLD messages from before end-to-end encryption (item 64, design part 10).
//
// Before locked chat, the chat server could read messages (they were encrypted with the server's own key,
// MSG_KEY). When the owner sets a switch date, people get a notice and can copy their old messages. After
// that date the server, one last time, reads each chat's old messages, locks them to each person's own
// account key (so from then on only they can open them) and wipes its readable copy. The owner then
// destroys MSG_KEY. The app shows them in a separate section with a clear label, never mixed in with
// locked messages and never shown as verified.
//
// Locking uses WebCrypto only (the server has no libsodium): a one-time X25519 key, HKDF-SHA256, AES-GCM.
// The app opens it with libsodium's X25519 (same maths) and WebCrypto.

export const LEGACY_LABEL = "Older messages, from before end-to-end encryption. Twinseal's server could read these.";
const INFO = new TextEncoder().encode('twinseal-legacy/v1');

export type LegacyItem = { seq: number; from: string; text: string; at: number };
export type LegacyBundle = { v: 1; chat: string; items: LegacyItem[] };

const ab = (u: Uint8Array) => u.slice().buffer as ArrayBuffer;
function cat(...p: Uint8Array[]) { const o = new Uint8Array(p.reduce((a, x) => a + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; }

async function aesKey(subtle: SubtleCrypto, shared: Uint8Array, epk: Uint8Array, rpk: Uint8Array): Promise<CryptoKey> {
    const ikm = await subtle.importKey('raw', ab(shared), 'HKDF', false, ['deriveKey']);
    return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: ab(cat(epk, rpk)), info: ab(INFO) }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Server side: lock a bundle to one account public key (32-byte X25519). Returns epk | iv | ciphertext. */
export async function sealLegacy(subtle: SubtleCrypto, accountPk: Uint8Array, bundle: LegacyBundle): Promise<Uint8Array> {
    if (accountPk.length !== 32) throw new Error('bad account key');
    const eph = await subtle.generateKey({ name: 'X25519' } as any, true, ['deriveBits']) as CryptoKeyPair;
    const epk = new Uint8Array(await subtle.exportKey('raw', eph.publicKey));
    const rpk = await subtle.importKey('raw', ab(accountPk), { name: 'X25519' } as any, false, []);
    const shared = new Uint8Array(await subtle.deriveBits({ name: 'X25519', public: rpk } as any, eph.privateKey, 256));
    if (shared.every((b) => b === 0)) throw new Error('bad account key');
    const key = await aesKey(subtle, shared, epk, accountPk);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(INFO) }, key, ab(new TextEncoder().encode(JSON.stringify(bundle)))));
    return cat(epk, iv, ct);
}

/** App side: open with the account key. `scalarmult(sk, epk)` = X25519 (libsodium crypto_scalarmult). */
export async function openLegacy(subtle: SubtleCrypto, scalarmult: (sk: Uint8Array, pk: Uint8Array) => Uint8Array,
    account: { pk: Uint8Array; sk: Uint8Array }, sealed: Uint8Array, chatId: string): Promise<LegacyItem[]> {
    if (sealed.length < 32 + 12 + 16) throw new Error('damaged');
    const epk = sealed.subarray(0, 32), iv = sealed.subarray(32, 44), ct = sealed.subarray(44);
    const shared = scalarmult(account.sk, epk);
    const key = await aesKey(subtle, shared, epk, account.pk);
    const plain = await subtle.decrypt({ name: 'AES-GCM', iv: ab(iv), additionalData: ab(INFO) }, key, ab(ct));
    const b = JSON.parse(new TextDecoder().decode(plain)) as LegacyBundle;
    if (!b || b.v !== 1 || b.chat !== chatId || !Array.isArray(b.items)) throw new Error('damaged');
    return b.items.filter((x) => x && Number.isSafeInteger(x.seq) && typeof x.text === 'string' && typeof x.from === 'string' && Number.isSafeInteger(x.at));
}
