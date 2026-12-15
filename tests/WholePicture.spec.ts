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
