// End-to-end encrypted deal chat: crypto core (item 56, design docs/E2EE_CHAT_DESIGN.md, v5).
//
// Everything here is OFF for users until the owner's real-phone test passes (item 66): nothing in
// the app imports this file unless the build switch VITE_E2EE is "1".
//
// One audited-style library only: libsodium (libsodium-wrappers-sumo, exact version pinned).
// - Device keys: Ed25519 (signing) + X25519 (sealing), both derived from one 32-byte device seed
//   with keyed BLAKE2b and a full label "twinseal-e2ee|v1|<network>|keys-v2|<purpose>", so a key
//   made for one network or job can never be reused for another (the seed itself is kept per website).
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

import {
    EnvelopeHeader, KeyContext, KeyPurpose, Network, LABEL_INNER, LABEL_MSG, LABEL_OUTER, MAX_SEALS, NONCE_BYTES, KIND_TEXT, ENVELOPE_VERSION,
    NETWORK_BYTE, ParsedEnvelope, Reader, checkLen, concatBytes, encodeHeader, padText, parseEnvelope, readHeader, str, u32, unpadText, utf8,
} from './envelope';

export * from './envelope';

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

// ---------- hashing and key derivation ----------

/** Bump only with a migration plan: every device key changes with it. */
export const KEY_LABEL_VERSION = 'keys-v2';

/** The full label every derived key is bound to. */
export function keyLabel(ctx: KeyContext, purpose: KeyPurpose): string {
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?$/.test(ctx.origin) && !/^http:\/\/localhost(:\d+)?$/.test(ctx.origin)) {
        throw new Error('bad origin');
    }
    if (!(ctx.network in NETWORK_BYTE)) throw new Error('bad network');
    // A fixed, versioned label, not the page's web address: moving the app to another domain must not silently
    // change every device key (item 67 review, M9). The few tester devices set up again once.
    return `twinseal-e2ee|v${ENVELOPE_VERSION}|${ctx.network}|${KEY_LABEL_VERSION}|${purpose}`;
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

// ---------- envelope v1 ----------

export type SealedFor = { accountPk: Uint8Array };

export type SealInput = {
    header: Omit<EnvelopeHeader, 'msgId' | 'senderDevice'> & { msgId?: Uint8Array };
    text: string;
    signer: Signer;
    /** Account public keys to seal the content key to (sender's own + receiver's). */
    recipients: Uint8Array[];
};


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
