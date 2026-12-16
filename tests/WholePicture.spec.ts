// Whole-picture (integration) review, 16 Dec 2026: checks between components.
import { readFileSync } from 'fs';
import { Address } from '@ton/core';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { Deal } from '../build/Marketplace/Marketplace_Deal';
import { DEAL_CODE_HASH } from '../chat-server/src/chain';

const Z = new Address(0, Buffer.alloc(32));
const keeper = readFileSync(__dirname + '/../scripts/keeper.ts', 'utf8');
const pin = (k: string) => (keeper.match(new RegExp(`${k}: '([0-9a-f]{64})'`)) || [])[1];

describe('whole picture: keeper, chat server and build agree on the contract code', () => {
    it('the keeper pins the Offer and Deal code it is built with, and the Deal pin is the chat server\'s', async () => {
        const offer = await Offer.fromInit(Z, 0n, { $$type: 'OfferConfig', buyer: Z, nft: Z, collection: Z, price: 0n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
        const deal = await Deal.fromInit(Z, 0n, { $$type: 'DealConfig', seller: Z, buyer: Z, nft: Z, collection: Z, price: 0n, fee: 0n, royaltyBps: 0n, royaltyAddr: Z, feeWallet: Z, expiry: 0n });
        expect(pin('offer')).toBe(offer.init!.code.hash().toString('hex'));
        expect(pin('deal')).toBe(deal.init!.code.hash().toString('hex'));
        expect(pin('deal')).toBe(DEAL_CODE_HASH);
    });
    it('the keeper stops red when the built code is not the pinned code', () => {
        expect(keeper).toMatch(/hashes\.offer !== PINNED_CODE_HASHES\.offer \|\| hashes\.deal !== PINNED_CODE_HASHES\.deal\)[\s\S]{0,300}process\.exit\(1\)/);
    });
});

describe('whole picture: delivery check never matches "any message"', () => {
    it('an unreadable body gives "not seen yet", never a match on another message', () => {
        const c = readFileSync(__dirname + '/../app/src/chain.ts', 'utf8');
        expect(c).toMatch(/\.hash\(\); \} catch \{ return null; \}/);
        expect(c).toContain('if (!want || !im.body.hash().equals(want)) continue;');
    });
});

describe('whole picture: accepting an offer', () => {
    const m = readFileSync(__dirname + '/../app/src/ui/MyTrades.tsx', 'utf8');
    it('re-reads the offer right before signing and stops if it was withdrawn or ran out', () => {
        const acc = m.slice(m.indexOf("rows.push({ key: k, seg: 'offers', item: i, title: `Offer for your"), m.indexOf('>Accept {ton(s.cfg.price)} GRAM<'));
        expect(acc.indexOf("readState({ kind: 'offer', address: i.c.address })")).toBeGreaterThan(-1);
        expect(acc.indexOf('fresh.s.closed')).toBeLessThan(acc.indexOf('txNftToChecked'));
        expect(acc).toContain('Nothing was sent.');
    });
    it('does not say "Sold" before the offer contract has paid', () => {
        expect(m).not.toContain('done: `Sold. ');
        expect(m).toContain('If the offer was still open when it arrived');
    });
});

describe('whole picture: app gas amounts meet the contract minimums', () => {
    it('Create deal attaches at least the commitment + create gas the registry requires', () => {
        const cfg = readFileSync(__dirname + '/../app/src/config.ts', 'utf8');
        const tact = readFileSync(__dirname + '/../contracts/common.tact', 'utf8');
        const ton = (re: RegExp, s: string) => Math.round(Number((s.match(re) || [])[1]) * 1e9);
        const sent = ton(/createDeal: '([0-9.]+)'/, cfg);
        const need = ton(/const COMMITMENT: Int = ton\("([0-9.]+)"\)/, tact) + ton(/const DEAL_CREATE_GAS: Int = ton\("([0-9.]+)"\)/, tact);
        expect(need).toBeGreaterThan(0);
        expect(sent).toBeGreaterThanOrEqual(need);
    });
});

describe('whole picture W-6 + key-root publisher (item M)', () => {
    const { decide, networkOf, samePublisher } = require('../scripts/publishKeyRoot');
    const r = (n: number, root = 'a'.repeat(64), time = 1000 + n, count = 3) => ({ n, root, time, count });
    it('posts only the next root; a server behind the blockchain or a different root at the same number stops red', () => {
        expect(decide(r(1), null)).toBe('post');
        expect(decide(r(5), r(4))).toBe('post');
        expect(decide(r(5), r(5))).toBe('nothing');
        expect(() => decide(r(5), r(5, 'b'.repeat(64)))).toThrow(/differs/);
        expect(() => decide(r(5), r(6))).toThrow(/lost data or was rolled back/);
    });
    it('NETWORK must be exactly mainnet or testnet', () => {
        expect(networkOf('mainnet')).toBe('mainnet');
        expect(networkOf('testnet')).toBe('testnet');
        for (const v of [undefined, '', 'Mainnet', 'main']) expect(() => networkOf(v)).toThrow(/exactly/);
    });
    it('posts only from the publisher wallet the app checks', () => {
        const a = '0:' + 'ab'.repeat(32), b = '0:' + 'cd'.repeat(32);
        expect(() => samePublisher(a, undefined)).toThrow(/EXPECTED_PUBLISHER is not set/);
        expect(() => samePublisher(a, b)).toThrow(/not the publisher/);
        expect(() => samePublisher(a, a)).not.toThrow();
        const wf = readFileSync(__dirname + '/../.github/workflows/keyroot.yml', 'utf8');
        expect(wf).toContain('EXPECTED_PUBLISHER: ${{ vars.E2EE_ROOT }}');
    });
    it('refuses with too little GRAM and confirms the post landed', () => {
        const s = readFileSync(__dirname + '/../scripts/publishKeyRoot.ts', 'utf8');
        expect(s).toMatch(/if \(w\.balance < MIN_BALANCE\) throw/);
        expect(s).toContain('Posted and confirmed');
        expect(s.indexOf('samePublisher(w.address')).toBeLessThan(s.indexOf('w.send('));
    });
    it('the live app never runs locked chat with a safety address missing', () => {
        const c = readFileSync(__dirname + '/../app/src/config.ts', 'utf8');
        expect(c).toContain('export const E2EE_SETUP_MISSING = !TEST_COPY && (!E2EE_REVOKE || !E2EE_ROOT);');
        expect(c).toMatch(/export const E2EE_ON = [^\n]*=== '1' && !E2EE_SETUP_MISSING;/);
        const b = readFileSync(__dirname + '/../app/scripts/build-mainnet.mjs', 'utf8');
        expect(b).toMatch(/if \(!env\.VITE_E2EE_REVOKE \|\| !env\.VITE_E2EE_ROOT\) throw/);
    });
});

describe('whole-picture round 2: key-root reads count only the publisher\'s posts to itself', () => {
    it('toSelf keeps only sends to the publisher', () => {
        const { toSelf } = require('../app/src/e2ee/rootcheck');
        const { Address } = require('@ton/core');
        const pub = Address.parseRaw('0:' + 'ab'.repeat(32));
        const other = Address.parseRaw('0:' + 'cd'.repeat(32)).toRawString();
        const txs = [{ to: pub.toRawString(), n: 1 }, { to: other, n: 2 }, { to: null, n: 3 }];
        expect(toSelf(txs, pub.toString()).map((t: any) => t.n)).toEqual([1]);
    });
});
