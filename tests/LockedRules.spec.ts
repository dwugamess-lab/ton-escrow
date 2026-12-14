// Item 67 review, parts 10-11 (all 8 AIs agreed the fix list in rounds 1-3).
import { buildReport, ChatError } from '../app/src/chatCore';
import { clampReadyAt, hadLog, isTamperStop, keyTag, LOG_GONE_TEXT, MAX_PENDING_WAIT_S, pendingIsDevice, rememberLog, stopText, uniqueDevices, pinKey } from '../app/src/ui/lockedRules';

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
