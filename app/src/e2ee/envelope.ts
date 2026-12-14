// End-to-end encrypted deal chat: the envelope v1 byte format (item 60 split it out of core.ts).
// No crypto library here, so the chat server can read envelopes (and check the outer signature with
// WebCrypto) without bundling libsodium. The sealing and opening is in core.ts.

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
export const NETWORK_BYTE: Record<Network, number> = { mainnet: 1, testnet: 2 };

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
// ignoreBOM: a leading byte-order mark stays part of the text, so what is shown is exactly what was signed (M1).
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

/** Strict UTF-8 decode; bad bytes give a normal "bad text" error. */
export function decodeUtf8(b: Uint8Array): string {
    try {
        return decoder.decode(b);
    } catch {
        throw new Error('bad text');
    }
}

export function utf8(s: string): Uint8Array { return enc.encode(s); }

export function u16(n: number): Uint8Array { return new Uint8Array([(n >>> 8) & 0xff, n & 0xff]); }
export function u32(n: number): Uint8Array {
    return new Uint8Array([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
}
export function u64(n: number): Uint8Array {
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('bad u64');
    const hi = Math.floor(n / 2 ** 32);
    return concatBytes(u32(hi), u32(n >>> 0));
}

export function str(s: string, what: string): Uint8Array {
    const b = utf8(s);
    if (b.length === 0 || b.length > MAX_ID_BYTES) throw new Error(`bad ${what}`);
    return concatBytes(u16(b.length), b);
}

export class Reader {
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


// ---------- padding ----------

/** The ONE padded size for a text of n bytes: the smallest bucket that fits it plus its 4-byte length (item 67 M1). */
export function padSize(n: number): number {
    const size = PAD_BUCKETS.find((x) => x >= n + 4);
    if (size === undefined) throw new Error('message too long');
    return size;
}

export function padText(text: string): Uint8Array {
    const b = utf8(text);
    if (b.length > MAX_TEXT_BYTES) throw new Error('message too long');
    const size = padSize(b.length);
    const out = new Uint8Array(size); // zero-filled
    out.set(u32(b.length), 0);
    out.set(b, 4);
    return out;
}

export function unpadText(p: Uint8Array): string {
    if (!(PAD_BUCKETS as readonly number[]).includes(p.length)) throw new Error('bad padding');
    const n = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
    if (n > p.length - 4) throw new Error('bad padding');
    // Only the smallest bucket that fits is valid (item 67 review, M1): a sender can't pick a bigger one, which
    // the report check (it pads again) would then refuse, making that message impossible to report.
    if (p.length !== padSize(n)) throw new Error('bad padding');
    // Padding must be all zero, so the same text has only one valid form.
    for (let i = 4 + n; i < p.length; i++) if (p[i] !== 0) throw new Error('bad padding');
    return decodeUtf8(p.subarray(4, 4 + n));
}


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


export function checkLen(b: Uint8Array, n: number, what: string) {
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

export function readHeader(r: Reader): EnvelopeHeader {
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

export const SEAL_BYTES = 32 + 80; // account public key + crypto_box_seal of a 32-byte key (32 + 48 overhead)
export const NONCE_BYTES = 24;
export const LABEL_INNER = 'twinseal-e2ee/v1/inner';
export const LABEL_OUTER = 'twinseal-e2ee/v1/outer';
export const LABEL_MSG = 'twinseal-e2ee/v1/message';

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
/** No real envelope comes near this (largest text bucket + signature + seals + header); refused before parsing (item 67 review, P1-C2). */
export const MAX_ENVELOPE_BYTES = 16_384;
/** The encrypted body is the padded text plus a small fixed overhead; anything bigger is refused. */
export const MAX_BODY_BYTES = PAD_BUCKETS[PAD_BUCKETS.length - 1] + 1024;

export function parseEnvelope(envelope: Uint8Array): ParsedEnvelope {
    if (envelope.length > MAX_ENVELOPE_BYTES) throw new Error('envelope too big');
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
    if (bodyLen > MAX_BODY_BYTES) throw new Error('body too big');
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

export const LABEL_ACK = 'twinseal-e2ee/v1/ack';

/** The exact bytes the outer signature covers (label + every envelope byte before the signature). */
export function outerSignedBytes(p: ParsedEnvelope): Uint8Array {
    return concatBytes(str(LABEL_OUTER, 'label'), p.unsigned);
}

/** The exact bytes a message's INNER signature covers: label + header + kind + padded text (item 63). */
export function innerSignedBytes(headerBytes: Uint8Array, kind: number, text: string): Uint8Array {
    return concatBytes(str(LABEL_INNER, 'label'), headerBytes, new Uint8Array([kind]), padText(text));
}

/** The exact bytes a read receipt (ack) signature covers. */
export function ackSignedBytes(ackText: string): Uint8Array {
    return concatBytes(str(LABEL_ACK, 'label'), utf8(ackText));
}
