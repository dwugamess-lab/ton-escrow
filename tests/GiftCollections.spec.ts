import { Address } from '@ton/core';
import { readFileSync } from 'fs';
import { GIFT_COLLECTIONS_MAINNET, GIFT_DEPLOYER, GIFT_ITEM_CODE_HASHES } from '../app/src/giftCollections';
import { TG_NUMBERS, TG_USERNAMES } from '../app/src/telegramItems';
import { TON_DNS } from '../app/src/tonDomains';

// Item 31: the vetted gift list must be the same in the app, the chat server and the
// evidence file, and must never contain anything but plain mainnet collection addresses.
const root = __dirname + '/..';
const wrangler = readFileSync(root + '/chat-server/wrangler.toml', 'utf8');
const doc = readFileSync(root + '/docs/GIFT_COLLECTIONS.md', 'utf8');
const chatCollections = (wrangler.match(/^COLLECTIONS = "([^"]*)"/m)?.[1] ?? '').split(',').map((s) => s.trim()).filter(Boolean);

describe('Telegram gift collections (vetted list)', () => {
    it('every entry is a valid, unique, bounceable mainnet basechain address with a name', () => {
        expect(GIFT_COLLECTIONS_MAINNET.length).toBeGreaterThanOrEqual(20);
        const raw = new Set<string>();
        for (const g of GIFT_COLLECTIONS_MAINNET) {
            const parsed = Address.parseFriendly(g.address);
            expect(parsed.isTestOnly).toBe(false);
            expect(parsed.isBounceable).toBe(true);
            expect(parsed.address.workChain).toBe(0);
            expect(g.name.trim().length).toBeGreaterThan(2);
            raw.add(parsed.address.toRawString());
        }
        expect(raw.size).toBe(GIFT_COLLECTIONS_MAINNET.length);
    });

    it('no gift entry is the Usernames or Numbers collection (those keep their own fee and top-up rules)', () => {
        for (const g of GIFT_COLLECTIONS_MAINNET) {
            const a = Address.parse(g.address);
            expect(a.equals(Address.parse(TG_USERNAMES))).toBe(false);
            expect(a.equals(Address.parse(TG_NUMBERS))).toBe(false);
        }
    });

    it('the chat server allows exactly usernames, numbers, .ton domains and the same gift collections', () => {
        const want = [TG_USERNAMES, TG_NUMBERS, TON_DNS, ...GIFT_COLLECTIONS_MAINNET.map((g) => g.address)].map((a) => Address.parse(a).toRawString()).sort();
        const got = chatCollections.map((a) => Address.parse(a).toRawString()).sort();
        expect(got).toEqual(want);
    });

    it('every gift collection has its on-chain check written down in docs/GIFT_COLLECTIONS.md', () => {
        for (const g of GIFT_COLLECTIONS_MAINNET) expect(doc).toContain('`' + g.address + '`');
        expect(doc).toContain(GIFT_DEPLOYER);
        for (const h of GIFT_ITEM_CODE_HASHES) expect(doc).toContain(h);
    });
});
