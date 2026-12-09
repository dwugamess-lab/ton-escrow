import { Address, toNano } from '@ton/core';
import '@ton/test-utils';
import { readFileSync } from 'fs';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';
import { setup, createSale, createDeal, transferNft, paid, Env, COMMITMENT, TRADE_GAS } from './helpers';

// Mainnet launch settings: 0% trial fees through the multisig, then back to standard.
describe('Mainnet launch', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    const setFees = (d: bigint, o: bigint, m: bigint) =>
        env.market.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: d, otcFeeBps: o, otcMinFee: m });

    it('0% fees: a sale pays the seller the full price and sends nothing to the fee wallet', async () => {
        await setFees(0n, 0n, 0n);
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        const r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(0n);
        expect(paid(r, sale.address, env.seller.address)).toBe(price);
    });

    it('0% fees: a small private deal completes with no fee and no minimum fee', async () => {
        await setFees(0n, 0n, 0n);
        const price = toNano('1');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address);
        const r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(0n);
        expect((await deal.getState()).closed).toBe(true);
    });

    it('standard fees can be restored after the trial and apply to new trades', async () => {
        await setFees(0n, 0n, 0n);
        await setFees(150n, 150n, toNano('0.5'));
        const c = await env.market.getConfig();
        expect(c.defaultFeeBps).toBe(150n);
        expect(c.otcFeeBps).toBe(150n);
        expect(c.otcMinFee).toBe(toNano('0.5'));
    });

    it('post-beta fees (owner decision 9 Dec 2026): 0.5% on vetted names, 1.5% with a 0.5 GRAM minimum on deals', async () => {
        // Beta state: everything at 0%.
        const setName = (bps: bigint) => env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: bps, royaltyBps: 0n, royaltyAddr: env.feeWallet.address,
        });
        await setFees(0n, 0n, 0n);
        await setName(0n);
        // The three orders the owner page prepares (app/src/chain.ts POST_BETA_FEES).
        await setName(50n);
        await setFees(150n, 150n, toNano('0.5'));
        const t = await env.market.getCollectionTerms(env.collection.address);
        expect(t.feeBps).toBe(50n);
        expect(t.royaltyBps).toBe(0n);

        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        const r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(toNano('0.05'));
        expect(paid(r, sale.address, env.seller.address)).toBe(price - toNano('0.05'));
    });

    it('post-beta fees: a 10 GRAM private deal pays the 0.5 GRAM minimum, not 1.5%', async () => {
        await setFees(150n, 150n, toNano('0.5'));
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address);
        const r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(toNano('0.5'));
    });

    it('config/registry.mainnet.json: the registry address is derived from the multisig owner and fee wallet', async () => {
        const cfg = JSON.parse(readFileSync('config/registry.mainnet.json', 'utf8'));
        const m = await Marketplace.fromInit(Address.parse(cfg.owner), Address.parse(cfg.feeWallet));
        expect(m.address.equals(Address.parse(cfg.registry))).toBe(true);
        expect(Address.parse(cfg.owner).equals(Address.parse('EQBDG1V9-vl19kRoapjwidMqgxMt7Bqm18tEMpjDVzjdfqhr'))).toBe(true);
    });
});
