import { toNano } from '@ton/core';
import '@ton/test-utils';
import { Sale } from '../build/Marketplace/Marketplace_Sale';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';
import { setup, createSale, transferNft, paid, fee, deployNft, Env, MIN_RESERVE } from './helpers';

describe('Fixed-price sale', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    async function liveSale(price = toNano('10')) {
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        const st = await sale.getState();
        expect(st.deployed).toBe(true);
        expect(st.active).toBe(true);
        return sale;
    }

    it('lists, sells and pays everyone exactly (default 1.5% fee)', async () => {
        const price = toNano('10');
        const sale = await liveSale(price);
        const r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ from: env.buyer.address, to: sale.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(fee(price, 150n));
        expect(paid(r, sale.address, env.seller.address)).toBe(price - fee(price, 150n));
        const st = await sale.getState();
        expect(st.closed).toBe(true);
        expect((await env.chain.getContract(sale.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
    });

    it('applies the per-collection fee and royalty', async () => {
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 50n, royaltyBps: 500n, royaltyAddr: env.royaltyWallet.address,
        });
        const price = toNano('100');
        const sale = await liveSale(price);
        const r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(toNano('0.5'));
        expect(paid(r, sale.address, env.royaltyWallet.address)).toBe(toNano('5'));
        expect(paid(r, sale.address, env.seller.address)).toBe(toNano('94.5'));
    });

    it('rejects a buy with a stale price, underpayment, or before the NFT arrives', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        // before NFT arrives
        let r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(r.transactions).toHaveTransaction({ from: sale.address, to: env.buyer.address, inMessageBounced: true });
        await transferNft(env.nft, env.seller, sale.address);
        // stale price
        r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price - 1n });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        // underpay (price + less than trade gas)
        r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.05') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
    });

    it('cannot be bought twice', async () => {
        const price = toNano('10');
        const sale = await liveSale(price);
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        const r = await sale.send(env.stranger.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(r.transactions).toHaveTransaction({ from: sale.address, to: env.stranger.address, inMessageBounced: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('only the seller can cancel; cancel returns the NFT and blocks buys', async () => {
        const price = toNano('10');
        const sale = await liveSale(price);
        let r = await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        r = await sale.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(0n);
        r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
    });

    it('returns a different NFT and ignores spoofed ownership messages', async () => {
        const { sale } = await createSale(env, toNano('10'));
        // attacker's own NFT
        const other = await deployNft(env.chain, env.stranger);
        await transferNft(other, env.stranger, sale.address);
        expect(await other.getOwner()).toEqualAddress(env.stranger.address);
        // spoofed OwnershipAssigned straight from a wallet, claiming to be the seller
        await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, {
            $$type: 'OwnershipAssigned', queryId: 0n, prevOwner: env.seller.address, forwardPayload: (await import('./helpers')).emptyFwd(),
        });
        expect((await sale.getState()).active).toBe(false);
    });

    it('returns the NFT if someone sends it after the listing was cancelled', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await sale.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n });
        await transferNft(env.nft, env.seller, sale.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('price changes: seller only, within the cap, and buyers holding the old price are refunded', async () => {
        const sale = await liveSale(toNano('10'));
        let r = await sale.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: toNano('1') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        r = await sale.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: toNano('501') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        r = await sale.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: toNano('20') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: true });
        r = await sale.send(env.buyer.getSender(), { value: toNano('10.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: toNano('10') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
    });

    it('a sale contract not deployed by the registry never becomes usable', async () => {
        // Attacker deploys a Sale claiming our registry, with a 0% fee.
        const cfg = {
            $$type: 'SaleConfig' as const, seller: env.stranger.address, nft: env.nft.address, collection: env.collection.address, price: toNano('1'),
            feeBps: 0n, royaltyBps: 0n, royaltyAddr: env.stranger.address, feeWallet: env.stranger.address, maxPrice: 0n,
        };
        const fake = env.chain.openContract(await Sale.fromInit(env.market.address, 999n, cfg));
        const r = await fake.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'DeployChild', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: fake.address, success: false });
    });

    it('fees are snapshotted: changing fees does not affect a live listing', async () => {
        const price = toNano('10');
        const sale = await liveSale(price);
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: 300n, otcFeeBps: 300n, otcMinFee: 0n });
        const r = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(paid(r, sale.address, env.feeWallet.address)).toBe(fee(price, 150n));
    });
});

describe('Registry admin and limits', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    const failsFor = async (r: any, addr: any) => expect(r.transactions).toHaveTransaction({ to: addr, success: false });

    it('only the owner can change settings, and hard caps hold', async () => {
        const m = env.market;
        await failsFor(await m.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: 0n, otcFeeBps: 0n, otcMinFee: 0n }), m.address);
        await failsFor(await m.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'SetFeeWallet', feeWallet: env.stranger.address }), m.address);
        await failsFor(await m.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'SetPaused', paused: true }), m.address);
        await failsFor(await m.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: 301n, otcFeeBps: 100n, otcMinFee: 0n }), m.address);
        await failsFor(await m.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: 100n, otcFeeBps: 100n, otcMinFee: toNano('1.01') }), m.address);
        await failsFor(await m.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 301n, royaltyBps: 0n, royaltyAddr: env.owner.address,
        }), m.address);
        await failsFor(await m.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 100n, royaltyBps: 1001n, royaltyAddr: env.owner.address,
        }), m.address);
    });

    it('rejects prices below the minimum or above the cap', async () => {
        const r1 = await env.market.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'CreateSale', queryId: 0n, nft: env.nft.address, collection: env.collection.address, price: toNano('500.000000001'),
        });
        await failsFor(r1, env.market.address);
        const r2 = await env.market.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'CreateSale', queryId: 0n, nft: env.nft.address, collection: env.collection.address, price: toNano('0.05'),
        });
        await failsFor(r2, env.market.address);
    });

    it('pause blocks new listings but existing listings still trade', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetPaused', paused: true });
        const r = await env.market.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'CreateSale', queryId: 0n, nft: env.nft.address, collection: env.collection.address, price,
        });
        await failsFor(r, env.market.address);
        const b = await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(b.transactions).toHaveTransaction({ to: sale.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('ownership transfer is two-step', async () => {
        const m = env.market;
        await m.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'ProposeOwner', newOwner: env.stranger.address });
        await failsFor(await m.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'AcceptOwner' }), m.address);
        expect((await m.getConfig()).owner).toEqualAddress(env.owner.address);
        await m.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'AcceptOwner' });
        expect((await m.getConfig()).owner).toEqualAddress(env.stranger.address);
    });

    it('registry does not keep user funds after creating trades', async () => {
        const before = (await env.chain.getContract(env.market.address)).balance;
        for (let i = 0; i < 5; i++) await createSale(env, toNano('10'));
        const after = (await env.chain.getContract(env.market.address)).balance;
        expect(after).toBeLessThanOrEqual(before);
        expect(before - after).toBeLessThan(toNano('0.01'));
    });
});
