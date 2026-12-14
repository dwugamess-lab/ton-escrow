// Item 67 review, parts 10-11 (all 8 AIs agreed the fix list in rounds 1-3).
import { buildReport, ChatError } from '../app/src/chatCore';
import { clampReadyAt, hadLog, isTamperStop, keyTag, LOG_GONE_TEXT, MAX_PENDING_WAIT_S, pendingIsDevice, rememberLog, stopText, uniqueDevices, pinKey, isLoginPayload, afterRemovalLabel, isAfterRemoval, usableForDeals, waitingKind, waitingText } from '../app/src/ui/lockedRules';

describe('report stretch with gaps (D3)', () => {
    const rows = [1, 2, 3, 4, 5].map((seq) => ({ seq }));
    const open = (seq: number, text = 'm' + seq) => ({ seq, text, kind: 1, innerSig: 'x' });
    it('a message this device cannot open becomes a gap instead of ending the stretch', () => {
        const r = buildReport(rows, [open(1), open(2), open(4), open(5)]);
        expect(r.items.map((x) => ('unreadable' in x ? 'GAP' : x.text))).toEqual(['m1', 'm2', 'GAP', 'm4', 'm5']);
        expect(r.gaps).toBe(1);
    });
    it('gaps at the old end are dropped; nothing readable means no report items', () => {
        expect(buildReport(rows, [open(3), open(5)]).items.map((x) => x.seq)).toEqual([3, 4, 5]);
        expect(buildReport(rows, [])).toEqual({ items: [], gaps: 0 });
    });
    it('stops at the text limit, newest first', () => {
        const r = buildReport(rows, rows.map((x) => open(x.seq, 'x'.repeat(10))), 25);
        expect(r.items.map((x) => x.seq)).toEqual([4, 5]);
    });
});

describe('locked chat rules', () => {
    it('a server "ready at" is kept within the real 24-hour wait (D11)', () => {
        expect(clampReadyAt(1_000 + 3600, 1_000)).toBe(1_000 + 3600);
        expect(clampReadyAt(9e15, 1_000)).toBe(1_000 + MAX_PENDING_WAIT_S);
        expect(clampReadyAt(NaN, 1_000)).toBe(0);
    });
    it('the waiting entry must add exactly this device key, parsed, not found by text search (D5)', () => {
        const pk = 'A'.repeat(43);
        expect(pendingIsDevice(JSON.stringify({ type: 'add', device: { signPk: pk, name: 'x' } }), pk)).toBe(true);
        expect(pendingIsDevice(JSON.stringify({ type: 'add', device: { signPk: 'B'.repeat(43), name: `"${pk}"` } }), pk)).toBe(false);
        expect(pendingIsDevice(JSON.stringify({ type: 'remove', target: pk }), pk)).toBe(false);
        expect(pendingIsDevice('not json', pk)).toBe(false);
        expect(pendingIsDevice(42, pk)).toBe(false);
    });
    it('remembers wallets whose key history it saw (D12)', () => {
        const store = new Map<string, string>();
        (global as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) };
        expect(hadLog('0:aa')).toBe(false);
        rememberLog('0:aa'); rememberLog('0:aa');
        expect(hadLog('0:aa')).toBe(true);
        expect(JSON.parse(store.get('twinseal_e2ee_logs_v1')!)).toEqual(['0:aa']);
        delete (global as any).localStorage;
    });
    it('a stop from a failed safety check never clears by itself; a busy network does (R6)', () => {
        const err = (code: string, m = 'x') => Object.assign(new Error(m), { code });
        expect(isTamperStop(err('fork'))).toBe(true);
        expect(isTamperStop(err('rollback'))).toBe(true);
        expect(isTamperStop(err('root-mismatch'))).toBe(true);
        expect(isTamperStop(err('log-gone', LOG_GONE_TEXT))).toBe(true);
        expect(isTamperStop(err('invalid', "keys failed a check (bad). Chat stopped"))).toBe(true);
        expect(isTamperStop(err('unavailable'))).toBe(false);
        expect(isTamperStop(err('root-stale'))).toBe(false);
        expect(isTamperStop(new ChatError(409, 'fork', 'fork'))).toBe(false);
    });
    it('the stop card never shows a chat server message word for word (D14)', () => {
        expect(stopText(new ChatError(400, 'Send 10 GRAM to UQxx to unlock', 'x'))).not.toMatch(/UQxx/);
        expect(stopText(new ChatError(400, 'Send 10 GRAM to UQxx to unlock', 'x'))).toMatch(/error 400/);
        expect(stopText(Object.assign(new Error('Two blockchain sources disagree'), { code: 'unavailable' }))).toBe('Two blockchain sources disagree');
    });
    it('device rows: one per key, with a short key tag (R9, D14)', () => {
        const r = uniqueDevices([{ signPk: 'ab-cd_ef12', n: 1 }, { signPk: 'ab-cd_ef12', n: 2 }, { signPk: 'zz', n: 3 }]);
        expect(r.rows.map((x) => x.n)).toEqual([1, 3]);
        expect(r.repeated).toBe(1);
        expect(keyTag('ab-cd_ef12')).toBe('ABCDEF');
    });
});

import { parseEnvelope, MAX_ENVELOPE_BYTES } from '../app/src/e2ee/envelope';
describe('envelope size cap (item 67 review, P1-C2)', () => {
    it('a huge envelope is refused before parsing', () => {
        expect(() => parseEnvelope(new Uint8Array(MAX_ENVELOPE_BYTES + 1))).toThrow(/too big/);
    });
});

describe('chat pins per wallet (item 67 N8)', () => {
    it('keys a pin by the wallet (any spelling) and the chat', () => {
        const { Address } = require('@ton/core');
        const a = new Address(0, Buffer.alloc(32, 1));
        const b = new Address(0, Buffer.alloc(32, 2));
        expect(pinKey(a.toString(), 'c1')).toBe(pinKey(a.toRawString(), 'c1'));
        expect(pinKey(a.toString({ bounceable: false }), 'c1')).toBe(pinKey(a.toRawString(), 'c1'));
        expect(pinKey(a.toString(), 'c1')).not.toBe(pinKey(b.toString(), 'c1'));
        expect(pinKey(a.toString(), 'c1')).not.toBe(pinKey(a.toString(), 'c2'));
        expect(pinKey('', 'c1')).toBe('?|c1');
        expect(pinKey('junk', 'c1')).toBe('?|c1');
    });
});

describe('one spelling per key (item 67 M10)', () => {
    it('accepts only the canonical base64url of 32 bytes', () => {
        const { KEY32_RE, b64url } = require('../app/src/e2ee/keylog');
        for (let i = 0; i < 64; i++) {
            const k = b64url(new Uint8Array(32).fill(i * 4 + 1));
            expect(KEY32_RE.test(k)).toBe(true);
            // the same 32 bytes with the unused low bits of the last character set: refused
            const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
            const last = alphabet.indexOf(k[42]);
            for (let extra = 1; extra < 4; extra++) expect(KEY32_RE.test(k.slice(0, 42) + alphabet[last + extra])).toBe(false);
        }
        expect(KEY32_RE.test('A'.repeat(43))).toBe(true);
        expect(KEY32_RE.test('A'.repeat(44))).toBe(false);
    });
});

describe('scam-link check sees through invisible characters (item 67 M8)', () => {
    it('finds links hidden with bidi controls, tags, other format characters and ideographic dots', () => {
        const { messageFlags } = require('../app/src/e2ee/flags');
        for (const t of ['t‮.me/scam', 'scam⁦.com', 'pay at scam‎.xyz', 'evil\u{E0041}.com', 'www。scam。com', 'go to scam­.io', 'x⁩y.ru']) {
            expect([t, messageFlags(t).hasLink]).toEqual([t, true]);
        }
        expect(messageFlags('see you at 5. ok').hasLink).toBe(false);
        expect(messageFlags('Hello, is it still for sale?')).toEqual({ hasLink: false, hasAddress: false });
    });
});

describe('sign-in code vs device approval (item 67 H5)', () => {
    it('accepts only the 48-hex sign-in code, never a 96-hex device approval', () => {
        const { walletPayload } = require('../app/src/e2ee/keylog');
        expect(isLoginPayload('ab'.repeat(24))).toBe(true);
        expect(isLoginPayload(walletPayload('a'.repeat(32), 'b'.repeat(64)))).toBe(false);
        expect(isLoginPayload('AB'.repeat(24))).toBe(false);
        expect(isLoginPayload(undefined)).toBe(false);
    });
});

describe('one padded form per text (item 67 M1)', () => {
    it('refuses a bigger bucket than needed and keeps a leading byte-order mark', () => {
        const { padText, unpadText, padSize } = require('../app/src/e2ee/envelope');
        expect(padSize(0)).toBe(256);
        expect(padSize(252)).toBe(256);
        expect(padSize(253)).toBe(1024);
        const small = padText('hi');
        expect(unpadText(small)).toBe('hi');
        const big = new Uint8Array(1024);
        big.set(small.subarray(0, 6), 0);
        expect(() => unpadText(big)).toThrow(/bad padding/);
        const bom = '﻿pay me here';
        expect(unpadText(padText(bom))).toBe(bom);
    });
});

describe('messages first seen after their device was removed (item 67 review, H1/A2)', () => {
    it('are collapsed with a dated label, and never used for Start escrow', () => {
        const t = Date.UTC(2026, 11, 14) / 1000;
        expect(isAfterRemoval(['removed-device', 'after-removal'])).toBe(true);
        expect(isAfterRemoval(['removed-device'])).toBe(false);
        expect(afterRemovalLabel(t, ['after-removal'])).toBe("From a device removed on 14 Dec 2026. Not verified, don't act on it.");
        expect(afterRemovalLabel(t, ['after-removal', 'seen-time-unknown'])).toMatch(/14 Dec 2026\. This device can't tell if it was sent before the removal/);
        expect(afterRemovalLabel(undefined, ['after-removal'])).toMatch(/removal time unknown/);
        expect(usableForDeals({ lockedFlags: ['after-removal'] })).toBe(false);
        expect(usableForDeals({ lockedFlags: ['removed-device'] })).toBe(false);
        expect(usableForDeals({ lockedFlags: ['out-of-order'] })).toBe(false);
        expect(usableForDeals({ problem: 'x' })).toBe(false);
        expect(usableForDeals({ lockedFlags: [] })).toBe(true);
    });
});

describe('waiting wallet-only steps (whole-picture review, round 1)', () => {
    it('a wallet-only renew of this device counts as this device waiting (W-F)', () => {
        expect(pendingIsDevice(JSON.stringify({ type: 'renew', target: 'AAA' }), 'AAA')).toBe(true);
        expect(pendingIsDevice(JSON.stringify({ type: 'renew', target: 'BBB' }), 'AAA')).toBe(false);
        expect(pendingIsDevice(JSON.stringify({ type: 'remove', target: 'AAA' }), 'AAA')).toBe(false);
    });
    it('a waiting removal is called a removal, never "waiting to join"', () => {
        expect(waitingKind(JSON.stringify({ type: 'remove', target: 'x' }))).toBe('remove');
        expect(waitingKind(JSON.stringify({ type: 'renew', target: 'x' }))).toBe('renew');
        expect(waitingKind('{bad')).toBe('join');
        const t = waitingText('remove', 'Office PC', 1000 + 5 * 3600, false, 1000);
        expect(t.title).toBe('Your wallet asked to remove Office PC from locked chat.');
        expect(t.body).toContain('about 5 hours');
        expect(waitingText('remove', 'x', 0, true, 1000).title).toContain('THIS device');
        expect(waitingText('join', 'A new phone', 0, false, 1000).body).toContain('can join now');
    });
});
