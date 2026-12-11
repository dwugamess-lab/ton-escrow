// End-to-end encrypted deal chat: crypto core (item 56, design docs/E2EE_CHAT_DESIGN.md, v5).
//
// Everything here is OFF for users until the owner's real-phone test passes (item 66): nothing in
// the app imports this file unless the build switch VITE_E2EE is "1".
//
// One audited-style library only: libsodium (libsodium-wrappers-sumo, exact version pinned).
// - Device keys: Ed25519 (signing) + X25519 (sealing), both derived from one 32-byte device seed
//   with keyed BLAKE2b and a full label "twinseal-e2ee|v1|<network>|<origin>|<purpose>", so a key
//   made for one network, website or job can never be reused for another.
// - Account key: a random X25519 key pair per wallet (rotated by later items).
// - Envelope v1 (binary, versioned so a future MLS version can sit beside it):
//     header  = magic "TSE1", network, chat id, message id, from wallet, to wallet,
//               sender device signing key, per-sender counter, client time, seen message
//               hashes (up to 8), sender and receiver key-log heads
//     seals   = the 32-byte content key sealed (crypto_box_seal) to each account key
//               (the sender's own account key, so their other devices can read it, and the
//               receiver's account key)
//     nonce   = 24 random bytes
//     body    = XChaCha20-Poly1305( inner ), additional data = header + seals + nonce
//     inner   = kind (1 byte) + inner signature (64) + padded text
//               inner signature = Ed25519 over ("inner" label + header + kind + padded text):
//               sign-then-encrypt, so a reporter can later prove who wrote a message
//     outer   = Ed25519 signature by the same device over every byte before it (the chat server
//               checks this one, so it can refuse junk without reading anything)
// - Padding: the inner text is padded to 256, 1024, 4096 or 8192 bytes, so length leaks little.
//   (Design says 256/1024/4096; 8192 is added because a 2,000-character message can be up to
//   8,000 bytes in UTF-8.)
//
// What this file does NOT do (later items): decide whether a device key really belongs to a
// wallet (key log, item 58/59), keep counters (item 60), store keys (item 57).

import type * as SodiumType from 'libsodium-wrappers-sumo';

export type Sodium = typeof SodiumType;

let S: Sodium | null = null;

/** Load libsodium once. Call and await before any other function in this file. */
export async function e2eeReady(): Promise<Sodium> {
    if (S) return S;
    const mod: any = await import('libsodium-wrappers-sumo');
    const s: Sodium = mod.default && mod.default.ready ? mod.default : mod;
    await s.ready;
    S = s;
    return s;
}

function so(): Sodium {
    if (!S) throw new Error('E2EE not ready: await e2eeReady() first');
    return S;
}

// ---------- constants ----------

export const ENVELOPE_VERSION = 1;
export const MAGIC = new Uint8Array([0x54, 0x53, 0x45, 0x31]); // "TSE1"
export const PAD_BUCKETS = [256, 1024, 4096, 8192] as const;
export const MAX_TEXT_BYTES = PAD_BUCKETS[PAD_BUCKETS.length - 1] - 4;
export const MAX_SEEN = 8;
export const MAX_SEALS = 4;
export const MAX_ID_BYTES = 128;
export const KIND_TEXT = 1;

export type Network = 'mainnet' | 'testnet';
const NETWORK_BYTE: Record<Network, number> = { mainnet: 1, testnet: 2 };

export type KeyPurpose = 'device-sign' | 'device-box' | 'vault' | 'backup' | 'test';

export type KeyContext = {
    network: Network;
    /** The app's web origin, e.g. https://twinseal.pages.dev. */
    origin: string;
};

// ---------- small byte helpers ----------

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
}

const enc = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

/** Strict UTF-8 decode; bad bytes give a normal "bad text" error. */
function decodeUtf8(b: Uint8Array): string {
    try {
        return decoder.decode(b);
    } catch {
        throw new Error('bad text');
    }
}

export function utf8(s: string): Uint8Array { return enc.encode(s); }

function u16(n: number): Uint8Array { return new Uint8Array([(n >>> 8) & 0xff, n & 0xff]); }
function u32(n: number): Uint8Array {
    return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}
function u64(n: number): Uint8Array {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('bad u64');
    const hi = Math.floor(n / 2 ** 32);
    return concatBytes(u32(hi), u32(n >>> 0));
}

function str(s: string, what: string): Uint8Array {
    const b = utf8(s);
    if (b.length === 0 || b.length > MAX_ID_BYTES) throw new Error(`bad ${what}`);
    return concatBytes(u16(b.length), b);
}

class Reader {
    private o = 0;
    constructor(private readonly b: Uint8Array) {}
    get offset() { return this.o; }
    get left() { return this.b.length - this.o; }
    take(n: number): Uint8Array {
        if (n < 0 || this.o + n > this.b.length) throw new Error('envelope too short');
        const out = this.b.subarray(this.o, this.o + n);
        this.o += n;
        return out;
    }
    u8(): number { return this.take(1)[0]; }
    u16(): number { const t = this.take(2); return (t[0] << 8) | t[1]; }
    u32(): number { const t = this.take(4); return ((t[0] << 24) >>> 0) + (t[1] << 16) + (t[2] << 8) + t[3]; }
    u64(): number {
        const hi = this.u32();
        const lo = this.u32();
        const n = hi * 2 ** 32 + lo;
        if (!Number.isSafeInteger(n)) throw new Error('bad time');
        return n;
    }
    str(what: string): string {
        const n = this.u16();
        if (n === 0 || n > MAX_ID_BYTES) throw new Error(`bad ${what}`);
        return decodeUtf8(this.take(n));
    }
}

// ---------- hashing and key derivation ----------

/** The full label every derived key is bound to. */
export function keyLabel(ctx: KeyContext, purpose: KeyPurpose): string {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(ctx.origin) && !/^http:\/\/localhost(:\d+)?$/.test(ctx.origin)) {
        throw new Error('bad origin');
    }
    if (!(ctx.network in NETWORK_BYTE)) throw new Error('bad network');
    return `twinseal-e2ee|v${ENVELOPE_VERSION}|${ctx.network}|${ctx.origin}|${purpose}`;
}

/** 32 bytes for one purpose, from a 32-byte secret, with keyed BLAKE2b. */
export function deriveKey(secret: Uint8Array, ctx: KeyContext, purpose: KeyPurpose): Uint8Array {
    if (secret.length !== 32) throw new Error('secret must be 32 bytes');
    return so().crypto_generichash(32, utf8(keyLabel(ctx, purpose)), secret);
}

/** BLAKE2b-256 with a domain label, used for message hashes, card hashes and key-log entries. */
export function hash(label: string, ...parts: Uint8Array[]): Uint8Array {
    return so().crypto_generichash(32, concatBytes(str(label, 'label'), ...parts), null);
}

export type DeviceKeys = {
    signPk: Uint8Array; // Ed25519, 32
    signSk: Uint8Array; // Ed25519, 64
    boxPk: Uint8Array;  // X25519, 32
    boxSk: Uint8Array;  // X25519, 32
};

export function newDeviceSeed(): Uint8Array {
    return so().randombytes_buf(32);
}

export function deriveDeviceKeys(seed: Uint8Array, ctx: KeyContext): DeviceKeys {
    const s = so();
    const signSeed = deriveKey(seed, ctx, 'device-sign');
    const boxSeed = deriveKey(seed, ctx, 'device-box');
    const sign = s.crypto_sign_seed_keypair(signSeed);
    const box = s.crypto_box_seed_keypair(boxSeed);
    s.memzero(signSeed);
    s.memzero(boxSeed);
    return { signPk: sign.publicKey, signSk: sign.privateKey, boxPk: box.publicKey, boxSk: box.privateKey };
}

/**
 * Something that signs with a device's Ed25519 key. On phones it holds the key bytes (from the seed
 * in Telegram SecureStorage); on desktop it is a non-extractable WebCrypto key (item 57), so the
 * signature step is async.
 */
export type Signer = {
    signPk: Uint8Array;
    signRaw(msg: Uint8Array): Promise<Uint8Array>;
};

/** A Signer backed by key bytes in memory (phones, tests). */
export function softSigner(device: Pick<DeviceKeys, 'signPk' | 'signSk'>): Signer {
    return {
        signPk: device.signPk,
        signRaw: async (msg) => so().crypto_sign_detached(msg, device.signSk),
    };
}

export async function signWith(signer: Signer, label: string, msg: Uint8Array): Promise<Uint8Array> {
    const sig = await signer.signRaw(concatBytes(str(label, 'label'), msg));
    if (!verifyLabelled(label, msg, sig, signer.signPk)) throw new Error('device signature check failed');
    return sig;
}

/**
 * Open a crypto_box_seal box when the X25519 secret key is not available as bytes (desktop,
 * non-extractable WebCrypto key): the caller gives the raw X25519 shared secret with the box's
 * one-time public key. Same result as crypto_box_seal_open.
 */
export async function sealOpenWithShared(
    sealed: Uint8Array, recipientPk: Uint8Array, x25519: (peerPk: Uint8Array) => Promise<Uint8Array>,
): Promise<Uint8Array> {
    const s = so();
    if (sealed.length < 48 || recipientPk.length !== 32) throw new Error('cannot open seal');
    const epk = sealed.subarray(0, 32);
    const shared = await x25519(epk.slice());
    if (shared.length !== 32 || s.is_zero(shared)) throw new Error('cannot open seal');
    const k = s.crypto_core_hsalsa20(new Uint8Array(16), shared, null);
    s.memzero(shared);
    const nonce = s.crypto_generichash(24, concatBytes(epk, recipientPk), null);
    try {
        return s.crypto_box_open_easy_afternm(sealed.subarray(32), nonce, k);
    } catch {
        throw new Error('cannot open seal');
    } finally {
        s.memzero(k);
    }
}

export function sealTo(msg: Uint8Array, pk: Uint8Array): Uint8Array {
    checkLen(pk, 32, 'public key');
    return so().crypto_box_seal(msg, pk);
}

export type AccountKey = { pk: Uint8Array; sk: Uint8Array };

/** A fresh random account key (X25519). Shared to a wallet's own devices by later items. */
export function newAccountKey(): AccountKey {
    const kp = so().crypto_box_keypair();
    return { pk: kp.publicKey, sk: kp.privateKey };
}

export function wipe(...bufs: (Uint8Array | undefined | null)[]): void {
    for (const b of bufs) if (b) so().memzero(b);
}

// ---------- signatures with labels ----------

export function signLabelled(label: string, msg: Uint8Array, signSk: Uint8Array): Uint8Array {
    return so().crypto_sign_detached(concatBytes(str(label, 'label'), msg), signSk);
}

export function verifyLabelled(label: string, msg: Uint8Array, sig: Uint8Array, signPk: Uint8Array): boolean {
    if (sig.length !== 64 || signPk.length !== 32) return false;
    try {
        return so().crypto_sign_verify_detached(sig, concatBytes(str(label, 'label'), msg), signPk);
    } catch {
        return false;
    }
}

// ---------- padding ----------

export function padText(text: string): Uint8Array {
    const b = utf8(text);
    if (b.length > MAX_TEXT_BYTES) throw new Error('message too long');
    const need = b.length + 4;
    const size = PAD_BUCKETS.find((n) => n >= need)!;
    const out = new Uint8Array(size); // zero-filled
    out.set(u32(b.length), 0);
    out.set(b, 4);
    return out;
}

export function unpadText(p: Uint8Array): string {
    if (!(PAD_BUCKETS as readonly number[]).includes(p.length)) throw new Error('bad padding');
    const n = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
    if (n > p.length - 4) throw new Error('bad padding');
    // Padding must be all zero, so the same text has only one valid form.
    for (let i = 4 + n; i < p.length; i++) if (p[i] !== 0) throw new Error('bad padding');
    return decodeUtf8(p.subarray(4, 4 + n));
}

// ---------- envelope v1 ----------

export type EnvelopeHeader = {
    network: Network;
    chatId: string;
    msgId: Uint8Array;      // 16 bytes
    from: string;           // sender wallet (as the chat server shows it)
    to: string;             // receiver wallet
    senderDevice: Uint8Array; // sender device Ed25519 public key, 32
    counter: number;        // per-sender-device counter, 1..2^32-1
    time: number;           // sender's clock, ms since 1970 (not trusted; for display only)
    seen: Uint8Array[];     // hashes (32) of the newest messages the sender had seen
    fromHead: Uint8Array;   // sender's key-log head hash, 32
    toHead: Uint8Array;     // receiver's key-log head hash as the sender saw it, 32
};

export type SealedFor = { accountPk: Uint8Array };

export type SealInput = {
    header: Omit<EnvelopeHeader, 'msgId' | 'senderDevice'> & { msgId?: Uint8Array };
    text: string;
    signer: Signer;
    /** Account public keys to seal the content key to (sender's own + receiver's). */
    recipients: Uint8Array[];
};

function checkLen(b: Uint8Array, n: number, what: string) {
    if (!(b instanceof Uint8Array) || b.length !== n) throw new Error(`bad ${what}`);
}

export function encodeHeader(h: EnvelopeHeader): Uint8Array {
    checkLen(h.msgId, 16, 'message id');
    checkLen(h.senderDevice, 32, 'device key');
    checkLen(h.fromHead, 32, 'sender key-log head');
    checkLen(h.toHead, 32, 'receiver key-log head');
    if (!Number.isInteger(h.counter) || h.counter < 1 || h.counter > 0xffffffff) throw new Error('bad counter');
    if (h.seen.length > MAX_SEEN) throw new Error('too many seen hashes');
    for (const x of h.seen) checkLen(x, 32, 'seen hash');
    if (!(h.network in NETWORK_BYTE)) throw new Error('bad network');
    return concatBytes(
        MAGIC,
        new Uint8Array([NETWORK_BYTE[h.network]]),
        str(h.chatId, 'chat id'),
        h.msgId,
        str(h.from, 'from'),
        str(h.to, 'to'),
        h.senderDevice,
        u32(h.counter),
        u64(h.time),
        new Uint8Array([h.seen.length]),
        ...h.seen,
        h.fromHead,
        h.toHead,
    );
}

function readHeader(r: Reader): EnvelopeHeader {
    const magic = r.take(4);
    for (let i = 0; i < 4; i++) if (magic[i] !== MAGIC[i]) throw new Error('not an E2EE v1 envelope');
    const nb = r.u8();
    const network = (Object.keys(NETWORK_BYTE) as Network[]).find((k) => NETWORK_BYTE[k] === nb);
    if (!network) throw new Error('bad network');
    const chatId = r.str('chat id');
    const msgId = r.take(16).slice();
    const from = r.str('from');
    const to = r.str('to');
    const senderDevice = r.take(32).slice();
    const counter = r.u32();
    if (counter < 1) throw new Error('bad counter');
    const time = r.u64();
    const ns = r.u8();
    if (ns > MAX_SEEN) throw new Error('too many seen hashes');
    const seen: Uint8Array[] = [];
    for (let i = 0; i < ns; i++) seen.push(r.take(32).slice());
    const fromHead = r.take(32).slice();
    const toHead = r.take(32).slice();
    return { network, chatId, msgId, from, to, senderDevice, counter, time, seen, fromHead, toHead };
}

const SEAL_BYTES = 32 + 80; // account public key + crypto_box_seal of a 32-byte key (32 + 48 overhead)
const NONCE_BYTES = 24;
const LABEL_INNER = 'twinseal-e2ee/v1/inner';
const LABEL_OUTER = 'twinseal-e2ee/v1/outer';
const LABEL_MSG = 'twinseal-e2ee/v1/message';

/** Build a locked message. Returns the envelope bytes and its message hash. */
export async function sealMessage(input: SealInput): Promise<{ envelope: Uint8Array; hash: Uint8Array; msgId: Uint8Array }> {
    const s = so();
    const { signer, recipients, text } = input;
    if (recipients.length < 1 || recipients.length > MAX_SEALS) throw new Error('bad recipients');
    const seenPks = new Set<string>();
    for (const pk of recipients) {
        checkLen(pk, 32, 'account key');
        const k = s.to_hex(pk);
        if (seenPks.has(k)) throw new Error('duplicate recipient');
        seenPks.add(k);
    }
    const msgId = input.header.msgId ?? s.randombytes_buf(16);
    const header: EnvelopeHeader = { ...input.header, msgId, senderDevice: signer.signPk };
    const headerBytes = encodeHeader(header);

    const padded = padText(text);
    const kind = new Uint8Array([KIND_TEXT]);
    const innerSig = await signWith(signer, LABEL_INNER, concatBytes(headerBytes, kind, padded));
    const inner = concatBytes(kind, innerSig, padded);

    const contentKey = s.crypto_aead_xchacha20poly1305_ietf_keygen();
    const seals = recipients.map((pk) => concatBytes(pk, s.crypto_box_seal(contentKey, pk)));
    const sealsBytes = concatBytes(new Uint8Array([seals.length]), ...seals);
    const nonce = s.randombytes_buf(NONCE_BYTES);
    const aad = concatBytes(headerBytes, sealsBytes, nonce);
    const body = s.crypto_aead_xchacha20poly1305_ietf_encrypt(inner, aad, null, nonce, contentKey);
    s.memzero(contentKey);
    s.memzero(inner);

    const unsigned = concatBytes(aad, u32(body.length), body);
    const outerSig = await signWith(signer, LABEL_OUTER, unsigned);
    const envelope = concatBytes(unsigned, outerSig);
    return { envelope, hash: messageHash(envelope), msgId };
}

/** The message's hash, used in "seen" lists, acks and reports. */
export function messageHash(envelope: Uint8Array): Uint8Array {
    return hash(LABEL_MSG, envelope);
}

export type ParsedEnvelope = {
    header: EnvelopeHeader;
    headerBytes: Uint8Array;
    seals: { accountPk: Uint8Array; sealed: Uint8Array }[];
    nonce: Uint8Array;
    aad: Uint8Array;
    body: Uint8Array;
    outerSig: Uint8Array;
    unsigned: Uint8Array;
};

/** Read an envelope's public parts without any keys. Throws on any malformed byte. */
export function parseEnvelope(envelope: Uint8Array): ParsedEnvelope {
    const r = new Reader(envelope);
    const header = readHeader(r);
    const headerBytes = envelope.subarray(0, r.offset);
    const ns = r.u8();
    if (ns < 1 || ns > MAX_SEALS) throw new Error('bad recipients');
    const seals: ParsedEnvelope['seals'] = [];
    for (let i = 0; i < ns; i++) {
        const b = r.take(SEAL_BYTES);
        seals.push({ accountPk: b.slice(0, 32), sealed: b.slice(32) });
    }
    const nonce = r.take(NONCE_BYTES).slice();
    const aadEnd = r.offset;
    const bodyLen = r.u32();
    const body = r.take(bodyLen).slice();
    const unsignedEnd = r.offset;
    const outerSig = r.take(64).slice();
    if (r.left !== 0) throw new Error('extra bytes after envelope');
    return {
        header, headerBytes: headerBytes.slice(), seals, nonce,
        aad: envelope.slice(0, aadEnd), body, outerSig, unsigned: envelope.slice(0, unsignedEnd),
    };
}

/** What the chat server can check: shape + outer signature by the device named in the header. */
export function checkOuter(envelope: Uint8Array): ParsedEnvelope {
    const p = parseEnvelope(envelope);
    if (!verifyLabelled(LABEL_OUTER, p.unsigned, p.outerSig, p.header.senderDevice)) {
        throw new Error('outer signature is wrong');
    }
    return p;
}

export type OpenExpect = {
    network: Network;
    chatId: string;
    /** The two wallets of this chat; the envelope must be from one to the other. */
    wallets: [string, string];
};

export type OpenedMessage = {
    header: EnvelopeHeader;
    text: string;
    hash: Uint8Array;
    /** Inner signature + what it covers: enough for a verifiable report later (item 63). */
    innerSig: Uint8Array;
    kind: number;
};

/**
 * Open a locked message with one of our account keys. Checks, in order: shape, outer signature,
 * that it belongs to this chat and network and goes between this chat's two wallets, that one seal
 * is for us, decryption (which also proves header and seals were not changed), and the inner
 * signature. Whether the sender's device key really belongs to the sender's wallet is checked
 * separately against the key log (items 58-59).
 */
export function openMessage(envelope: Uint8Array, account: AccountKey, expect: OpenExpect): OpenedMessage {
    const s = so();
    const p = checkOuter(envelope);
    const h = p.header;
    if (h.network !== expect.network) throw new Error('wrong network');
    if (h.chatId !== expect.chatId) throw new Error('wrong chat');
    const [a, b] = expect.wallets;
    if (!((h.from === a && h.to === b) || (h.from === b && h.to === a))) throw new Error('wrong wallets');
    if (h.from === h.to) throw new Error('wrong wallets');

    const mine = p.seals.find((x) => s.memcmp(x.accountPk, account.pk));
    if (!mine) throw new Error('not sealed to this account');
    let contentKey: Uint8Array;
    try {
        contentKey = s.crypto_box_seal_open(mine.sealed, account.pk, account.sk);
    } catch {
        throw new Error('cannot open seal');
    }
    let inner: Uint8Array;
    try {
        inner = s.crypto_aead_xchacha20poly1305_ietf_decrypt(null, p.body, p.aad, p.nonce, contentKey);
    } catch {
        throw new Error('cannot decrypt');
    } finally {
        s.memzero(contentKey);
    }
    if (inner.length < 1 + 64) throw new Error('bad inner');
    const kind = inner[0];
    if (kind !== KIND_TEXT) throw new Error('unknown message kind');
    const innerSig = inner.slice(1, 65);
    const padded = inner.subarray(65);
    if (!verifyLabelled(LABEL_INNER, concatBytes(p.headerBytes, inner.subarray(0, 1), padded), innerSig, h.senderDevice)) {
        throw new Error('inner signature is wrong');
    }
    const text = unpadText(padded);
    return { header: h, text, hash: messageHash(envelope), innerSig, kind };
}

/**
 * Check a message's inner signature from its revealed parts (what a reporter shares). Lets anyone
 * confirm that the sender's device wrote exactly this text in exactly this chat, without any key.
 */
export function verifyRevealed(headerBytes: Uint8Array, kind: number, text: string, innerSig: Uint8Array): EnvelopeHeader {
    const r = new Reader(headerBytes);
    const header = readHeader(r);
    if (r.left !== 0) throw new Error('extra bytes after header');
    const padded = padText(text);
    if (!verifyLabelled(LABEL_INNER, concatBytes(headerBytes, new Uint8Array([kind]), padded), innerSig, header.senderDevice)) {
        throw new Error('inner signature is wrong');
    }
    return header;
}

// ---------- base64 for transport ----------

export function toB64(b: Uint8Array): string {
    const s = so();
    return s.to_base64(b, s.base64_variants.URLSAFE_NO_PADDING);
}

export function fromB64(t: string): Uint8Array {
    const s = so();
    if (!/^[A-Za-z0-9_-]*$/.test(t)) throw new Error('bad base64');
    return s.from_base64(t, s.base64_variants.URLSAFE_NO_PADDING);
}
