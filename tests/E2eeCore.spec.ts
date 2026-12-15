import {
    EnvelopeHeader, KeyContext, MAX_TEXT_BYTES, PAD_BUCKETS, checkOuter, concatBytes, deriveDeviceKeys, deriveKey,
    e2eeReady, encodeHeader, fromB64, keyLabel, messageHash, newAccountKey, newDeviceSeed, openMessage, padText,
    parseEnvelope, sealMessage, sealOpenWithShared, sealTo, softSigner, toB64, unpadText, verifyRevealed,
} from '../app/src/e2ee/core';

// Item 56 (12 Dec 2026): crypto core for end-to-end encrypted deal chat (design v5).
// Switched OFF for users (VITE_E2EE) until the owner's phone test, item 66.

const CTX: KeyContext = { network: 'mainnet', origin: 'https://twinseal.pages.dev' };
const ALICE = 'UQAlice000000000000000000000000000000000000000000';
const BOB = 'UQBob00000000000000000000000000000000000000000000';
const CHAT = 'chat-123';
const H32 = (b: number) => new Uint8Array(32).fill(b);

let sodium: any;
beforeAll(async () => { sodium = await e2eeReady(); });

function setup() {
    const aliceDev = deriveDeviceKeys(newDeviceSeed(), CTX);
    const bobDev = deriveDeviceKeys(newDeviceSeed(), CTX);
    const aliceAcc = newAccountKey();
    const bobAcc = newAccountKey();
    return { aliceDev, bobDev, aliceAcc, bobAcc };
}

function header(over: Partial<EnvelopeHeader> = {}) {
    return {
        network: 'mainnet' as const, chatId: CHAT, from: ALICE, to: BOB, counter: 1, time: 1765500000000,
        seen: [H32(7)], fromHead: H32(1), toHead: H32(2), ...over,
    };
}

async function send(k: ReturnType<typeof setup>, text = 'Hi, is 480 GRAM ok?', over: Partial<EnvelopeHeader> = {}) {
    return sealMessage({ header: header(over), text, signer: softSigner(k.aliceDev), recipients: [k.aliceAcc.pk, k.bobAcc.pk] });
}

const expect1 = { network: 'mainnet' as const, chatId: CHAT, wallets: [ALICE, BOB] as [string, string] };

describe('E2EE key derivation (item 56)', () => {
    it('same seed + same label gives the same keys; any label part changes them', async () => {
        const seed = newDeviceSeed();
        const a = deriveDeviceKeys(seed, CTX);
        const b = deriveDeviceKeys(seed, CTX);
        expect(sodium.to_hex(a.signPk)).toBe(sodium.to_hex(b.signPk));
        expect(sodium.to_hex(a.boxPk)).toBe(sodium.to_hex(b.boxPk));
        const testnet = deriveDeviceKeys(seed, { ...CTX, network: 'testnet' });
        // the web address is NOT part of the label any more (item 67 review, M9): a domain move keeps the keys
        const otherSite = deriveDeviceKeys(seed, { ...CTX, origin: 'https://twinseal.example' });
        expect(sodium.to_hex(otherSite.signPk)).toBe(sodium.to_hex(a.signPk));
        for (const x of [testnet]) {
            expect(sodium.to_hex(x.signPk)).not.toBe(sodium.to_hex(a.signPk));
            expect(sodium.to_hex(x.boxPk)).not.toBe(sodium.to_hex(a.boxPk));
        }
        // purposes are separated
        expect(sodium.to_hex(deriveKey(seed, CTX, 'device-sign'))).not.toBe(sodium.to_hex(deriveKey(seed, CTX, 'device-box')));
    });

    it('label holds version, network, a fixed key-label version and purpose; rejects odd origins and seeds', async () => {
        expect(keyLabel(CTX, 'device-sign')).toBe('twinseal-e2ee|v1|mainnet|keys-v2|device-sign');
        expect(() => keyLabel({ ...CTX, origin: 'https://a.b/path' }, 'test')).toThrow();
        expect(() => keyLabel({ ...CTX, origin: 'http://twinseal.pages.dev' }, 'test')).toThrow();
        expect(() => keyLabel({ ...CTX, origin: 'https://a|b' }, 'test')).toThrow();
        expect(keyLabel({ ...CTX, origin: 'http://localhost:5173' }, 'test')).toBe('twinseal-e2ee|v1|mainnet|keys-v2|test');
        expect(() => deriveKey(new Uint8Array(31), CTX, 'test')).toThrow();
    });

    it('matches a fixed known answer (keeps keys stable across versions)', async () => {
        const seed = new Uint8Array(32).map((_, i) => i);
        const k = deriveDeviceKeys(seed, CTX);
        const again = deriveDeviceKeys(new Uint8Array(32).map((_, i) => i), CTX);
        expect(sodium.to_hex(k.signPk)).toBe(sodium.to_hex(again.signPk));
        // derivation = BLAKE2b-256(key = seed, message = label)
        const manual = sodium.crypto_generichash(32, sodium.from_string(keyLabel(CTX, 'device-sign')), seed);
        expect(sodium.to_hex(sodium.crypto_sign_seed_keypair(manual).publicKey)).toBe(sodium.to_hex(k.signPk));
    });
});

describe('E2EE padding (item 56)', () => {
    it('pads to fixed sizes and round-trips', async () => {
        expect(padText('').length).toBe(256);
        expect(padText('a'.repeat(252)).length).toBe(256);
        expect(padText('a'.repeat(253)).length).toBe(1024);
        expect(padText('a'.repeat(4092)).length).toBe(4096);
        expect(padText('😀'.repeat(2000)).length).toBe(8192); // 2,000 emoji = 8,000 bytes
        for (const t of ['', 'hello', 'Proposal: 12.5 GRAM, valid 24h', '日本語 ✓ 😀']) expect(unpadText(padText(t))).toBe(t);
        expect(() => padText('a'.repeat(MAX_TEXT_BYTES + 1))).toThrow('message too long');
    });

    it('rejects non-zero padding, wrong sizes and lengths past the end', async () => {
        const p = padText('hi');
        const bad = p.slice(); bad[200] = 1;
        expect(() => unpadText(bad)).toThrow('bad padding');
        expect(() => unpadText(p.slice(0, 255))).toThrow('bad padding');
        const long = p.slice(); long[0] = 0xff;
        expect(() => unpadText(long)).toThrow('bad padding');
        expect(PAD_BUCKETS).toEqual([256, 1024, 4096, 8192]);
    });
});

describe('E2EE envelope v1 (item 56)', () => {
    it('round trip: receiver and sender (other device of same wallet) both read it', async () => {
        const k = setup();
        const { envelope, hash } = await send(k);
        const b = openMessage(envelope, k.bobAcc, expect1);
        expect(b.text).toBe('Hi, is 480 GRAM ok?');
        expect(b.header.from).toBe(ALICE);
        expect(b.header.counter).toBe(1);
        expect(sodium.to_hex(b.header.senderDevice)).toBe(sodium.to_hex(k.aliceDev.signPk));
        expect(sodium.to_hex(b.hash)).toBe(sodium.to_hex(hash));
        const a = openMessage(envelope, k.aliceAcc, expect1);
        expect(a.text).toBe(b.text);
    });

    it('a stranger account cannot open it', async () => {
        const k = setup();
        const { envelope } = await send(k);
        expect(() => openMessage(envelope, newAccountKey(), expect1)).toThrow('not sealed to this account');
    });

    it('a stranger who swaps in their own public key cannot open the seal', async () => {
        const k = setup();
        const { envelope } = await send(k);
        const eve = newAccountKey();
        expect(() => openMessage(envelope, { pk: k.bobAcc.pk, sk: eve.sk }, expect1)).toThrow('cannot open seal');
    });

    it('changing ANY single byte is caught', async () => {
        const k = setup();
        const { envelope } = await send(k, 'short');
        let caught = 0;
        for (let i = 0; i < envelope.length; i++) {
            const t = envelope.slice();
            t[i] ^= 0x01;
            try { openMessage(t, k.bobAcc, expect1); } catch { caught++; }
        }
        expect(caught).toBe(envelope.length);
    });

    it('cut or extended envelopes are refused', async () => {
        const k = setup();
        const { envelope } = await send(k);
        expect(() => parseEnvelope(envelope.slice(0, envelope.length - 1))).toThrow();
        expect(() => parseEnvelope(concatBytes(envelope, new Uint8Array([0])))).toThrow('extra bytes');
        expect(() => parseEnvelope(new Uint8Array(0))).toThrow();
    });

    it('replay into another chat, another network or another pair of wallets is refused', async () => {
        const k = setup();
        const { envelope } = await send(k);
        expect(() => openMessage(envelope, k.bobAcc, { ...expect1, chatId: 'chat-999' })).toThrow('wrong chat');
        expect(() => openMessage(envelope, k.bobAcc, { ...expect1, network: 'testnet' })).toThrow('wrong network');
        expect(() => openMessage(envelope, k.bobAcc, { ...expect1, wallets: [ALICE, 'UQCarol'] })).toThrow('wrong wallets');
        // direction may be either way
        expect(openMessage(envelope, k.bobAcc, { ...expect1, wallets: [BOB, ALICE] }).text).toBeTruthy();
    });

    it('a server (or anyone) re-signing the outer layer with another key still fails the inner check', async () => {
        const k = setup();
        const { envelope } = await send(k);
        const p = parseEnvelope(envelope);
        // Swap the device key in the header to Mallory and re-sign outer: AAD changes -> decrypt fails.
        const mallory = deriveDeviceKeys(newDeviceSeed(), CTX);
        const h2 = encodeHeader({ ...p.header, senderDevice: mallory.signPk });
        const rest = envelope.slice(p.headerBytes.length, p.unsigned.length);
        const unsigned = concatBytes(h2, rest);
        const outer = sodium.crypto_sign_detached(concatBytes(new Uint8Array([0, 22]), sodium.from_string('twinseal-e2ee/v1/outer'), unsigned), mallory.signSk);
        const forged = concatBytes(unsigned, outer);
        expect(() => checkOuter(forged)).not.toThrow();
        expect(() => openMessage(forged, k.bobAcc, expect1)).toThrow('cannot decrypt');
    });

    it('the chat server can check the outer signature without any keys', async () => {
        const k = setup();
        const { envelope } = await send(k);
        const p = checkOuter(envelope);
        expect(p.header.chatId).toBe(CHAT);
        expect(p.seals.length).toBe(2);
        const t = envelope.slice(); t[t.length - 1] ^= 1;
        expect(() => checkOuter(t)).toThrow('outer signature is wrong');
    });

    it('header limits: counter, seen list, ids, recipients', async () => {
        const k = setup();
        await expect(send(k, 'x', { counter: 0 })).rejects.toThrow('bad counter');
        await expect(send(k, 'x', { seen: Array.from({ length: 9 }, () => H32(3)) })).rejects.toThrow('too many seen');
        await expect(send(k, 'x', { seen: [new Uint8Array(31)] })).rejects.toThrow('bad seen hash');
        await expect(send(k, 'x', { chatId: '' })).rejects.toThrow('bad chat id');
        await expect(send(k, 'x', { chatId: 'c'.repeat(129) })).rejects.toThrow('bad chat id');
        const signer = softSigner(k.aliceDev);
        await expect(sealMessage({ header: header(), text: 'x', signer, recipients: [] })).rejects.toThrow('bad recipients');
        await expect(sealMessage({ header: header(), text: 'x', signer, recipients: [k.bobAcc.pk, k.bobAcc.pk] })).rejects.toThrow('duplicate recipient');
        // a signer whose signatures don't match its public key is caught before anything is sent
        const liar = { signPk: k.bobDev.signPk, signRaw: signer.signRaw };
        await expect(sealMessage({ header: header(), text: 'x', signer: liar, recipients: [k.bobAcc.pk] })).rejects.toThrow('device signature check failed');
    });

    it('same text gives different envelopes and ids (random key, nonce, id)', async () => {
        const k = setup();
        const a = await send(k, 'same');
        const b = await send(k, 'same');
        expect(sodium.to_hex(a.envelope)).not.toBe(sodium.to_hex(b.envelope));
        expect(sodium.to_hex(a.msgId)).not.toBe(sodium.to_hex(b.msgId));
        expect(a.envelope.length).toBe(b.envelope.length);
    });

    it('envelope length only shows the padding bucket, not the exact text length', async () => {
        const k = setup();
        expect((await send(k, 'a')).envelope.length).toBe((await send(k, 'a'.repeat(200))).envelope.length);
        expect((await send(k, 'a'.repeat(300))).envelope.length).toBeGreaterThan((await send(k, 'a')).envelope.length);
    });

    it('a reporter can reveal one message and anyone can check who wrote it', async () => {
        const k = setup();
        const { envelope } = await send(k, 'Send me the GRAM outside escrow');
        const opened = openMessage(envelope, k.bobAcc, expect1);
        const hb = parseEnvelope(envelope).headerBytes;
        const h = verifyRevealed(hb, opened.kind, opened.text, opened.innerSig);
        expect(h.from).toBe(ALICE);
        expect(() => verifyRevealed(hb, opened.kind, 'Send me the GRAM inside escrow', opened.innerSig)).toThrow('inner signature');
        const hb2 = hb.slice(); hb2[hb2.length - 1] ^= 1;
        expect(() => verifyRevealed(hb2, opened.kind, opened.text, opened.innerSig)).toThrow();
    });

    it('message hash is stable and depends on every byte', async () => {
        const k = setup();
        const { envelope, hash } = await send(k);
        expect(sodium.to_hex(messageHash(envelope))).toBe(sodium.to_hex(hash));
        const t = envelope.slice(); t[10] ^= 1;
        expect(sodium.to_hex(messageHash(t))).not.toBe(sodium.to_hex(hash));
    });

    it('base64 transport round-trips and rejects other alphabets', async () => {
        const k = setup();
        const { envelope } = await send(k);
        expect(sodium.to_hex(fromB64(toB64(envelope)))).toBe(sodium.to_hex(envelope));
        expect(() => fromB64('ab+/')).toThrow('bad base64');
    });

    it('fuzz: random bytes never crash with anything but a normal error', async () => {
        const acc = newAccountKey();
        for (let i = 0; i < 3000; i++) {
            const n = Math.floor(Math.random() * 600);
            const junk = sodium.randombytes_buf(n);
            if (i % 2 === 0 && n > 4) junk.set([0x54, 0x53, 0x45, 0x31, 1], 0);
            expect(() => openMessage(junk, acc, expect1)).toThrow(Error);
        }
    });

    it('opening a seal with only an X25519 shared secret (desktop path) equals the normal way', async () => {
        const acc = newAccountKey();
        const secret = sodium.randombytes_buf(32);
        const sealed = sealTo(secret, acc.pk);
        const viaShared = await sealOpenWithShared(sealed, acc.pk, async (epk) => sodium.crypto_scalarmult(acc.sk, epk));
        expect(sodium.to_hex(viaShared)).toBe(sodium.to_hex(secret));
        const other = newAccountKey();
        await expect(sealOpenWithShared(sealed, acc.pk, async (epk) => sodium.crypto_scalarmult(other.sk, epk))).rejects.toThrow('cannot open seal');
        await expect(sealOpenWithShared(sealed, acc.pk, async () => new Uint8Array(32))).rejects.toThrow('cannot open seal');
    });
});
