import { Address, toNano } from '@ton/core';
import {
    TG_NUMBERS, TG_USERNAMES, giftImageFromUri, isUsernameOrNumberCollection, labelFromUri, telemintLabel, telemintTopUpFor,
} from '../app/src/telegramItems';

// Item 30 (11 Dec 2026): Telegram gifts answer the same get_telemint_token_name getter as
// usernames and numbers. Before this change the app treated every such item as a username:
// it added up to ~1 GRAM of the seller's money to every gift deposit (the top-up stays in
// the NFT and goes to the buyer) and labelled gifts "@plushpepe-1081".
// Real mainnet values, read 11 Dec 2026 on toncenter.
const PLUSH_PEPES = Address.parse('EQBG-g6ahkAUGWpefWbx-D_9sQ8oWbvy6puuq78U2c4NUDFS');
const SWISS_WATCHES = Address.parse('EQBI07PXew94YQz7GwN72nPNGF6htSTOJkuU4Kx_bjTZv32U');
const GIFT_ITEM_BALANCE = 29_450_137n;      // a Swiss Watch item; transfers with 0.0025 GRAM attached succeed
const USERNAME_ITEM_BALANCE = 855_546_729n; // @ajpmotos before its top-up (tests/Telemint.spec.ts)

describe('Telegram gifts vs usernames and numbers', () => {
    it('only the Usernames and Numbers collections count as Telegram name items, in any address format', () => {
        expect(isUsernameOrNumberCollection(Address.parse(TG_USERNAMES))).toBe(true);
        expect(isUsernameOrNumberCollection(Address.parse(TG_NUMBERS))).toBe(true);
        expect(isUsernameOrNumberCollection(Address.parse(Address.parse(TG_NUMBERS).toRawString()))).toBe(true);
        expect(isUsernameOrNumberCollection(PLUSH_PEPES)).toBe(false);
        expect(isUsernameOrNumberCollection(SWISS_WATCHES)).toBe(false);
        expect(isUsernameOrNumberCollection(null)).toBe(false);
        expect(isUsernameOrNumberCollection(undefined)).toBe(false);
    });

    it('a gift deposit gets no top-up, however little GRAM the gift holds', () => {
        expect(telemintTopUpFor(isUsernameOrNumberCollection(SWISS_WATCHES), GIFT_ITEM_BALANCE)).toBe(0n);
        expect(telemintTopUpFor(isUsernameOrNumberCollection(PLUSH_PEPES), 0n)).toBe(0n);
    });

    it('a username or number under 1 GRAM still gets its top-up, capped at 1 GRAM', () => {
        const u = isUsernameOrNumberCollection(Address.parse(TG_USERNAMES));
        expect(telemintTopUpFor(u, USERNAME_ITEM_BALANCE)).toBe(toNano('1') - USERNAME_ITEM_BALANCE + toNano('0.02'));
        expect(telemintTopUpFor(u, 0n)).toBe(toNano('1'));
        expect(telemintTopUpFor(u, toNano('1.01'))).toBe(0n);
        expect(telemintTopUpFor(u, toNano('5'))).toBe(0n);
    });

    it('labels: gifts never look like usernames', () => {
        expect(telemintLabel('plushpepe-1081')).toBe('Plushpepe #1081');
        expect(telemintLabel('swisswatch-25486')).toBe('Swisswatch #25486');
        expect(telemintLabel('durov')).toBe('@durov');
        expect(telemintLabel('insofli_yigit')).toBe('@insofli_yigit');
        expect(telemintLabel('88803651712')).toBe('+88803651712');
        expect(telemintLabel(' Durov ')).toBe('@durov');
        expect(telemintLabel('')).toBeNull();
        expect(telemintLabel('not a name!')).toBeNull();
    });

    it('labels from Fragment metadata links', () => {
        expect(labelFromUri('https://nft.fragment.com/username/insofli_yigit.json')).toBe('@insofli_yigit');
        expect(labelFromUri('https://nft.fragment.com/number/88803651712.json')).toBe('+88803651712');
        expect(labelFromUri('https://nft.fragment.com/gift/plushpepe-1081.json')).toBe('Plushpepe #1081');
        expect(labelFromUri('https://nft.fragment.com/gift/durovscap-915.json')).toBe('Durovscap #915');
        expect(labelFromUri('https://example.com/item/1.json')).toBeNull();
    });
});

describe('gift pictures', () => {
    it('builds the picture link only from Fragment gift metadata', () => {
        expect(giftImageFromUri('https://nft.fragment.com/gift/vicecream-330610.json')).toBe('https://nft.fragment.com/gift/vicecream-330610.webp');
        expect(giftImageFromUri('https://nft.fragment.com/gift/plushpepe-1081.json')).toBe('https://nft.fragment.com/gift/plushpepe-1081.webp');
    });
    it('refuses anything else', () => {
        for (const u of [
            'http://nft.fragment.com/gift/vicecream-330610.json',
            'https://nft.fragment.com.evil.io/gift/vicecream-330610.json',
            'https://evil.io/nft.fragment.com/gift/vicecream-330610.json',
            'https://nft.fragment.com/username/durov.json',
            'https://nft.fragment.com/gift/../x-1.json',
            'https://nft.fragment.com/gift/vicecream-330610.json?x=1',
            'https://nft.fragment.com/gift/Vice"Cream-1.json',
            '', null, undefined, 42,
        ]) expect(giftImageFromUri(u)).toBeNull();
    });
});
