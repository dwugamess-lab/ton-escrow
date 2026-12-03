import { Address, toNano } from '@ton/core';
import '@ton/test-utils';
import { Sale } from '../build/Marketplace/Marketplace_Sale';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { Deal } from '../build/Marketplace/Marketplace_Deal';
import { setup, createSale, createOffer, createDeal, transferNft, deployNft, Env, COMMITMENT, TRADE_GAS } from './helpers';

// Fixes from the Claude + Gemini audit that PR #3 did not cover.
describe('Audit fixes (Claude + Gemini)', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    const lock = (locked: boolean) =>
        env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked });

    // ---- forged contracts: cfg is immutable, so the app can recompute the address ----

    it('Sale: cfg stays immutable after ChangePrice, so the address can be recomputed from (registry, id, cfg)', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await sale.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: toNano('7') });
        const st = await sale.getState();
        expect(st.price).toBe(toNano('7'));
        expect(st.cfg.price).toBe(toNano('10'));
        expect((await Sale.fromInit(st.registry, st.id, st.cfg)).address).toEqualAddress(sale.address);
        // the buyer pays the current price
        await transferNft(env.nft, env.seller, sale.address);
        const r = await sale.send(env.buyer.getSender(), { value: toNano('7') + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: toNano('7') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('Offer and Deal addresses can be recomputed from their state, and store the collection', async () => {
        const { offer } = await createOffer(env, toNano('5'));
        const os = await offer.getState();
        expect((await Offer.fromInit(os.registry, os.id, os.cfg)).address).toEqualAddress(offer.address);
        const { deal } = await createDeal(env, toNano('10'));
        const ds = await deal.getState();
        expect((await Deal.fromInit(ds.registry, ds.id, ds.cfg)).address).toEqualAddress(deal.address);
        expect(ds.cfg.collection).toEqualAddress(env.collection.address);
    });

    // ---- registry and entry checks ----

    it('registry rejects masterchain addresses', async () => {
        const mc = new Address(-1, Buffer.alloc(32, 7));
        let r = await env.market.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'CreateSale', queryId: 0n, nft: mc, collection: env.collection.address, price: toNano('1'),
        });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
        r = await env.market.send(env.seller.getSender(), { value: toNano('0.3') }, {
            $$type: 'CreateDeal', queryId: 0n, buyer: mc, nft: env.nft.address, collection: env.collection.address, price: toNano('10'), durationHours: 24n,
        });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
        r = await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFeeWallet', feeWallet: mc });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
    });

    it('DealClose needs at least 0.03 TON attached', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        const r = await deal.send(env.seller.getSender(), { value: toNano('0.02') }, { $$type: 'DealClose', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
        expect((await deal.getState()).closed).toBe(false);
    });

    // ---- bounced returns on cancel / expiry ----

    it('Deal: if returning the NFT on cancel bounces, RetryDelivery returns it to the seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await lock(true);
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await lock(false);
        await deal.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('Deal: same after the deadline, closed by a stranger', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await lock(true);
        env.chain.now = env.chain.now! + 24 * 3600;
        await deal.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await lock(false);
        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    // ---- deadline boundaries and worst-case gas ----

    it('deadline boundary: one second before works, at the deadline it does not', async () => {
        const price = toNano('10');
        const payTx = (d: any) => d.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        const { deal: early } = await createDeal(env, price);
        const { deal: late } = await createDeal(env, price);
        const expiry = Number((await early.getState()).cfg.expiry);
        expect(Number((await late.getState()).cfg.expiry)).toBe(expiry);
        env.chain.now = expiry - 1;
        let r = await payTx(early);
        expect(r.transactions).toHaveTransaction({ to: early.address, success: true });
        env.chain.now = expiry;
        r = await payTx(late);
        expect(r.transactions).toHaveTransaction({ to: late.address, success: false });

        const nftA = await deployNft(env.chain, env.seller);
        const nftB = await deployNft(env.chain, env.seller);
        env.nft = nftA;
        const { offer: oa } = await createOffer(env, toNano('5'), 1n);
        env.nft = nftB;
        const { offer: ob } = await createOffer(env, toNano('5'), 1n);
        env.chain.now = Number((await oa.getState()).cfg.expiry) - 1;
        await transferNft(nftA, env.seller, oa.address);
        expect(await nftA.getOwner()).toEqualAddress(env.buyer.address);
        env.chain.now = Number((await ob.getState()).cfg.expiry);
        await transferNft(nftB, env.seller, ob.address);
        expect(await nftB.getOwner()).toEqualAddress(env.seller.address);
    });

    it('worst-case gas: Offer accept at the minimum price with max fee + royalty after 30 days still settles', async () => {
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 300n, royaltyBps: 1000n, royaltyAddr: env.royaltyWallet.address,
        });
        const { offer } = await createOffer(env, toNano('0.1'), 720n);
        env.chain.now = env.chain.now! + 30 * 24 * 3600 - 60;
        const r = await transferNft(env.nft, env.seller, offer.address, toNano('0.01'));
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    // Gemini round 3 asked whether an Offer funded with the bare minimum can run
    // out of TON when accepted (exit code 37). It cannot: the registry requires
    // price + TRADE_GAS + CREATE_GAS, and this checks the tightest cases.
    it.each([toNano('0.1'), toNano('10'), toNano('500')])('minimum-funded Offer at %s nanoTON accepts after 30 days with max fee + royalty and a tiny forward', async (price) => {
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 300n, royaltyBps: 1000n, royaltyAddr: env.royaltyWallet.address,
        });
        const r0 = await env.market.send(env.buyer.getSender(), { value: price + TRADE_GAS + toNano('0.05') }, {
            $$type: 'CreateOffer', queryId: 9n, nft: env.nft.address, collection: env.collection.address, price, durationHours: 720n,
        });
        const child = r0.transactions.find((t: any) => t.inMessage?.info?.src?.equals?.(env.market.address))!;
        const offer = env.chain.openContract(Offer.fromAddress((child.inMessage!.info as any).dest));
        expect((await offer.getState()).deployed).toBe(true);
        env.chain.now = env.chain.now! + 30 * 24 * 3600 - 60;
        const r = await transferNft(env.nft, env.seller, offer.address, toNano('0.01'));
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect((await offer.getState()).closed).toBe(true);
    });

    it('minimum-funded Sale buy and Deal settle succeed at the smallest price', async () => {
        const price = toNano('0.1');
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 300n, royaltyBps: 1000n, royaltyAddr: env.royaltyWallet.address,
        });
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        let r = await sale.send(env.buyer.getSender(), { value: price + TRADE_GAS }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);

        const nft2 = await deployNft(env.chain, env.seller);
        env.nft = nft2;
        const dprice = toNano('2');   // smallest deal price that covers the 0.5 TON minimum fee + 10% royalty
        const { deal } = await createDeal(env, dprice);
        await transferNft(nft2, env.seller, deal.address, toNano('0.05'));
        r = await deal.send(env.buyer.getSender(), { value: dprice + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: dprice });
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: true });
        expect(await nft2.getOwner()).toEqualAddress(env.buyer.address);
    });
});
