import { Address } from '@ton/core';
import { TG_NUMBERS, TG_USERNAMES } from '../app/src/telegramItems';
import {
    EXPOSURE_INTRO, EXPOSURE_TIP, EXPOSURE_TITLE, TON_DNS, exposureKey, exposureLines, giftOriginText, walletExposure,
} from '../app/src/privacy';

// Items 50 and 51 (11 Dec 2026): deal chat shows the other person only your wallet address,
// but a wallet is public. Telegram gifts can carry "original details" (who sent and received
// them, with Telegram user ids) in public metadata, and usernames, numbers and .ton names can
// be tied to a person. Shapes below are copied from toncenter v3 token_info, read 11 Dec 2026
// (Toy Bear gifts); names are replaced.
const TOY_BEARS = Address.parse('EQC1gud6QO8NdJjVrqr7qFBMO0oQsktkvzhmIRoMKo8vxiyL');
const WALLET = 'UQBvP_86fakefakefakefakefakefakefakefakefakeGnva';
const W = Address.parse('0:' + '11'.repeat(32)).toString();

const withBoth = {
    name: 'Toy Bear #11960',
    description: 'An exclusive Toy Bear with the appearance X on a Y background with Z icons. Gifted by Alice to Bob on 14 February 2025.',
    extra: { original_details: { date: '2025-02-14', recipient_name: 'Bob', recipient_telegram_id: 1001, sender_name: 'Alice', sender_telegram_id: 1002 } },
};
const recipientOnly = {
    description: 'An exclusive Toy Bear with the appearance X. Gifted to Carol on 14 February 2025.',
    extra: { original_details: { date: '2025-02-14', recipient_name: 'Carol', recipient_telegram_id: 1003 } },
};
const plain = {
    description: 'An exclusive Toy Bear with the appearance Nurse on a Chocolate background with Bishop icons.',
    extra: { attributes: [{ trait_type: 'Model', value: 'Nurse' }] },
};

describe('Gift "Gifted by" line (item 50)', () => {
    it('reads the public line from the description', () => {
        expect(giftOriginText(withBoth)).toBe('Gifted by Alice to Bob on 14 February 2025.');
        expect(giftOriginText(recipientOnly)).toBe('Gifted to Carol on 14 February 2025.');
    });

    it('falls back to original_details when the description has no line', () => {
        expect(giftOriginText({ ...withBoth, description: 'An exclusive Toy Bear.' })).toBe('Gifted by Alice to Bob.');
        expect(giftOriginText({ extra: { original_details: { recipient_telegram_id: 7 } } })).toBe('Gifted to a Telegram user.');
    });

    it('a gift without original details gives nothing', () => {
        expect(giftOriginText(plain)).toBeNull();
        expect(giftOriginText({})).toBeNull();
        expect(giftOriginText(null)).toBeNull();
        expect(giftOriginText('Gifted by Alice')).toBeNull();
        expect(giftOriginText({ extra: { original_details: {} } })).toBeNull();
    });

    it('removes control and text-direction characters, so a name cannot rearrange the sentence', () => {
        const tricky = { description: 'Gifted by Ev‮il​\u0007 to\nBob on 1 May 2025.' };
        expect(giftOriginText(tricky)).toBe('Gifted by Evil to Bob on 1 May 2025.');
        const od = { extra: { original_details: { sender_name: '⁦Mallory⁩', recipient_name: 'Bob‏', recipient_telegram_id: 1 } } };
        expect(giftOriginText(od)).toBe('Gifted by Mallory to Bob.');
    });

    it('cuts long names', () => {
        const long = giftOriginText({ description: 'Gifted by ' + 'A'.repeat(500) + ' to Bob.' })!;
        expect(long.length).toBeLessThanOrEqual(160);
        expect(long.endsWith('…')).toBe(true);
        const n = giftOriginText({ extra: { original_details: { sender_name: 'B'.repeat(200), recipient_name: 'C', recipient_telegram_id: 1 } } })!;
        expect(n).toBe(`Gifted by ${'B'.repeat(39)}… to C.`);
    });
});

describe('Wallet check (item 51)', () => {
    const username = { collection: Address.parse(TG_USERNAMES), name: '@alangesohne' };
    const number = { collection: Address.parse(TG_NUMBERS), name: '+88801234567' };
    const domain = { collection: Address.parse(TON_DNS), name: 'alexbecker.ton' };
    const gift = { collection: TOY_BEARS, name: 'Toy Bear #11960', giftOrigin: 'Gifted by Alice to Bob on 14 February 2025.' };
    const quietGift = { collection: TOY_BEARS, name: 'Toy Bear #25913', giftOrigin: null };
    const other = { collection: Address.parse(W), name: 'Some NFT' };

    it('finds each kind, in any address format', () => {
        expect(walletExposure([username])).toEqual({ usernames: ['@alangesohne'], numbers: [], domains: [], gifts: [] });
        expect(walletExposure([number])!.numbers).toEqual(['+88801234567']);
        expect(walletExposure([domain])!.domains).toEqual(['alexbecker.ton']);
        expect(walletExposure([gift])!.gifts).toEqual(['Toy Bear #11960']);
        const raw = { collection: Address.parse(Address.parse(TON_DNS).toRawString()), name: 'x.ton' };
        expect(walletExposure([raw])!.domains).toEqual(['x.ton']);
    });

    it('nothing that can point to the owner gives no note', () => {
        expect(walletExposure([])).toBeNull();
        expect(walletExposure([quietGift, other, { collection: null, name: 'No collection' }])).toBeNull();
    });

    it('the dismiss key changes when the findings change, and not otherwise', () => {
        const a = walletExposure([username, gift])!;
        const b = walletExposure([gift, username, other])!;
        const c = walletExposure([username, gift, domain])!;
        expect(exposureKey(W, a)).toBe(exposureKey(W, b));
        expect(exposureKey(W, a)).not.toBe(exposureKey(W, c));
        expect(exposureKey(W, a)).toBe(exposureKey(Address.parse(W).toRawString(), a));
        expect(exposureKey(WALLET, a)).toBe(exposureKey(WALLET, a)); // an unparsable wallet still gives a stable key
    });

    it('names at most three per kind', () => {
        const many = walletExposure(['@a', '@b', '@c', '@d', '@e'].map((name) => ({ collection: Address.parse(TG_USERNAMES), name })))!;
        expect(exposureLines(many)[0]).toBe('@a, @b, @c and 2 more: if this is the username on your Telegram account, t.me opens your profile.');
    });

    it('never promises privacy or calls a wallet clean', () => {
        const all = walletExposure([username, number, domain, gift, { ...gift, name: 'Toy Bear #2' }])!;
        const text = [EXPOSURE_TITLE, EXPOSURE_INTRO, EXPOSURE_TIP, ...exposureLines(all)].join(' ').toLowerCase();
        expect(exposureLines(all)).toHaveLength(4);
        for (const word of ['anonymous', 'private', 'secure', 'clean', 'safe', 'untraceable', 'hidden']) expect(text).not.toContain(word);
    });
});
