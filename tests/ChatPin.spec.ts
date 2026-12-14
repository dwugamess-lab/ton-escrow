// Item 67 review, parts 10-11 debate (all 8 AIs): D2 + R4 locked-chat pin, D1/A1 row key.
import { applyPin, pinCheck, pinFrom, rowKey, ChatDetail } from '../app/src/chatCore';


const base = (o: Partial<ChatDetail> = {}): ChatDetail => ({
    id: 'c1', item: 'EQitem', collection: 'col', listing: null, role: 'buyer', other: 'UQother', createdAt: 1, lastAt: 1,
    messages: [], theyReadUpTo: 0, blockedByMe: false, paused: false, ...o,
});

describe('locked chat pin (D2 + R4)', () => {
    it('a chat seen locked stays locked when the server leaves lockedChat out', () => {
        const first = base({ lockedChat: true, me: '0:aa', otherRaw: '0:bb' });
        const pin = pinFrom(first);
        expect(pin.locked).toBe(true);
        const later = base({ me: undefined, otherRaw: undefined }); // server dropped the fields
        expect(pinCheck(pin, later)).toBeNull();
        const shown = applyPin(later, pinFrom(later, pin));
        expect(shown.lockedChat).toBe(true);
        expect(shown.me).toBe('0:aa');
        expect(shown.otherRaw).toBe('0:bb');
    });
    it('lockedChat false after locked is ignored (stays locked)', () => {
        const pin = pinFrom(base({ lockedChat: true }));
        expect(applyPin(base({ lockedChat: false }), pin).lockedChat).toBe(true);
    });
    it('a locked row alone pins the chat as locked', () => {
        const pin = pinFrom(base({ messages: [{ id: '1', seq: 1, mine: false, text: '', at: 1, hasLink: false, locked: true, envelope: 'x' }] }));
        expect(pin.locked).toBe(true);
    });
    it('a plain chat is not changed', () => {
        const d = base({ lockedChat: false });
        const pin = pinFrom(d);
        expect(pin.locked).toBe(false);
        expect(applyPin(d, pin)).toBe(d);
    });
    it('stops when the server swaps the other wallet, my wallet, the role or the item', () => {
        const pin = pinFrom(base({ lockedChat: true, me: '0:aa', otherRaw: '0:bb' }));
        expect(pinCheck(pin, base({ otherRaw: '0:cc' }))).toMatch(/stopped/);
        expect(pinCheck(pin, base({ me: '0:dd' }))).toMatch(/stopped/);
        expect(pinCheck(pin, base({ role: 'seller' }))).toMatch(/stopped/);
        expect(pinCheck(pin, base({ item: 'EQother' }))).toMatch(/stopped/);
        expect(pinCheck(pin, base({ me: '0:aa', otherRaw: '0:bb' }))).toBeNull();
    });
    it('stops when the server leaves out a pinned item or role (whole-picture review, Meta W3)', () => {
        const pin = pinFrom(base({ lockedChat: true, me: '0:aa', otherRaw: '0:bb' }));
        expect(pinCheck(pin, base({ item: '' }))).toMatch(/stopped/);
        expect(pinCheck(pin, base({ role: undefined as any }))).toMatch(/stopped/);
    });
    it('no pin yet: nothing to compare', () => {
        expect(pinCheck(undefined, base({ otherRaw: '0:cc' }))).toBeNull();
    });
});

describe('locked row key (D1/A1)', () => {
    it('the same seq with a different envelope is a different row', () => {
        expect(rowKey({ seq: 5, envelope: 'AAA' })).not.toBe(rowKey({ seq: 5, envelope: 'BBB' }));
        expect(rowKey({ seq: 5, envelope: 'AAA' })).toBe(rowKey({ seq: 5, envelope: 'AAA' }));
    });
});
