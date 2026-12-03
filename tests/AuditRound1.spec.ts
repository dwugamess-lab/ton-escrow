import { Address, toNano } from '@ton/core';
import '@ton/test-utils';
import { Sale } from '../build/Marketplace/Marketplace_Sale';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { Deal } from '../build/Marketplace/Marketplace_Deal';
import { setup, createSale, createOffer, createDeal, transferNft, paid, deployNft, Env, COMMITMENT, TRADE_GAS } from './helpers';

// Regression tests for the fixes agreed in audit round 1 (Claude + Gemini).
describe('Audit round 1 fixes', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    const refuse = (v: bigint) =>
        env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetRefuseBelow', minValue: v });
    const rescue = (c: any, from = env.stranger, value = toNano('0.1')) =>
        c.send(from.getSender(), { value }, { $$type: 'RescueNft', queryId: 0n });

    // ---------------- F-03 / C3: NFT transfer out bounces ----------------

    it('Sale: if delivery to the buyer bounces, RescueNft later delivers it to the buyer', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await refuse(toNano('0.07'));  // the 0.05 TON delivery will bounce
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);   // stuck for now
        expect((await sale.getState()).nftOwedTo!).toEqualAddress(env.buyer.address);
        // too little gas: the rescue attempt bounces back to the caller, NFT stays
        let r = await rescue(sale, env.stranger, toNano('0.06'));
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        // anyone can retry with enough gas; it can only go to the buyer
        r = await rescue(sale, env.stranger, toNano('0.1'));
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('Offer: if delivery to the buyer bounces, RescueNft delivers it to the buyer', async () => {
        const price = toNano('5');
        const { offer } = await createOffer(env, price);
        await refuse(toNano('0.07'));
        // the seller's own transfer into the offer carries 0.15 TON, so it passes
        await transferNft(env.nft, env.seller, offer.address);
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        await rescue(offer);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('Deal: if delivery to the buyer bounces, RescueNft delivers it to the buyer', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await refuse(toNano('0.07'));
        await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await rescue(deal);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('RescueNft is refused while a trade is live (no race with the deposit notification)', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await transferNft(env.nft, env.seller, sale.address);
        let r = await rescue(sale);
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);

        const nft2 = await deployNft(env.chain, env.seller);
        env.nft = nft2;
        const { deal } = await createDeal(env, toNano('10'));
        r = await rescue(deal);
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
    });

    // ---------------- F-02 / F-08 / C5: NFT arrives without a usable notification ----------------

    it('Deal: NFT sent with no forward amount is recovered by cancelling, then rescuing', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, 0n);   // no ownership_assigned at all
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        expect((await deal.getState()).sellerDeposited).toBe(false);
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        await rescue(deal, env.seller);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('Deal: a stray NFT whose return failed goes back to its sender, never to the seller', async () => {
        // the stranger owns the NFT this deal names and sends it with a tiny forward amount
        const strayNft = await deployNft(env.chain, env.stranger);
        env.nft = strayNft;
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(strayNft, env.stranger, deal.address, toNano('0.006'));  // enough to run, too little to pay the return
        expect(await strayNft.getOwner()).toEqualAddress(deal.address);
        expect((await deal.getState()).strayReturnTo!).toEqualAddress(env.stranger.address);
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        await rescue(deal, env.seller);
        expect(await strayNft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('Deal: a stale stray record is cleared once the real deposit arrives (buyer gets the NFT on rescue)', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        // first attempt with too little forward is returned (and recorded as stray)
        await transferNft(env.nft, env.seller, deal.address, toNano('0.03'));
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect((await deal.getState()).strayReturnTo).not.toBeNull();
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        expect((await deal.getState()).strayReturnTo).toBeNull();
        await refuse(toNano('0.07'));
        await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        await rescue(deal);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('Sale: cancelling while a third party stray NFT is held returns it to that party', async () => {
        const strayNft = await deployNft(env.chain, env.stranger);
        env.nft = strayNft;
        const { sale } = await createSale(env, toNano('10'));
        await transferNft(strayNft, env.stranger, sale.address, toNano('0.006'));
        expect(await strayNft.getOwner()).toEqualAddress(sale.address);
        await sale.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n });
        expect(await strayNft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('Offer: a stray NFT whose return failed can be rescued to its sender after closing', async () => {
        const { offer } = await createOffer(env, toNano('5'), 1n);
        env.chain.now = env.chain.now! + 3601;           // expired: acceptance refused
        await transferNft(env.nft, env.seller, offer.address, toNano('0.006'));
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        await offer.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
        await rescue(offer);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    // ---------------- F-06 / C6: buyer overpayment ----------------

    it('Deal: excess sent with DealCommit and DealPay is refunded to the buyer at once', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        let r = await deal.send(env.buyer.getSender(), { value: COMMITMENT + toNano('1') }, { $$type: 'DealCommit', queryId: 0n });
        expect(paid(r, deal.address, env.buyer.address)).toBe(toNano('1') - toNano('0.02'));
        r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + toNano('2') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(paid(r, deal.address, env.buyer.address)).toBe(toNano('2'));
    });

    it('Deal: excess on the settling payment goes out with the buyer payout', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        const r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT + toNano('0.05') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMITMENT + toNano('0.08') + toNano('0.05'));
    });

    // ---------------- F-01: forged contracts / immutable cfg ----------------

    it('Sale: cfg stays immutable after ChangePrice, so the address can be recomputed from (registry, id, cfg)', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await sale.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: toNano('7') });
        const st = await sale.getState();
        expect(st.price).toBe(toNano('7'));
        expect(st.cfg.price).toBe(toNano('10'));
        const again = await Sale.fromInit(st.registry, st.id, st.cfg);
        expect(again.address).toEqualAddress(sale.address);
        // and the buyer must pay the current price
        await transferNft(env.nft, env.seller, sale.address);
        const r = await sale.send(env.buyer.getSender(), { value: toNano('7') + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: toNano('7') });
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: true });
    });

    it('Offer and Deal addresses can be recomputed from their state', async () => {
        const { offer } = await createOffer(env, toNano('5'));
        const os = await offer.getState();
        expect((await Offer.fromInit(os.registry, os.id, os.cfg)).address).toEqualAddress(offer.address);
        const { deal } = await createDeal(env, toNano('10'));
        const ds = await deal.getState();
        expect((await Deal.fromInit(ds.registry, ds.id, ds.cfg)).address).toEqualAddress(deal.address);
        expect(ds.cfg.collection).toEqualAddress(env.collection.address);
    });

    // ---------------- extra items from round 1 ----------------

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

    it('worst-case gas: Offer accept with fee + royalty after 30 days of storage still settles', async () => {
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection: env.collection.address, feeBps: 300n, royaltyBps: 1000n, royaltyAddr: env.royaltyWallet.address,
        });
        const price = toNano('0.1');  // smallest allowed price: least spare TON
        const { offer } = await createOffer(env, price, 720n);
        env.chain.now = env.chain.now! + 30 * 24 * 3600 - 60;
        const r = await transferNft(env.nft, env.seller, offer.address, toNano('0.01'));
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: true });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    // ---------------- round 2: tests requested by Gemini ----------------

    it('Deal: if returning the NFT to the seller on cancel bounces, RescueNft returns it to the seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await refuse(toNano('0.07'));
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        const st = await deal.getState();
        expect(st.closed).toBe(true);
        expect(st.nftOwedTo!).toEqualAddress(env.seller.address);
        expect(st.strayReturnTo).toBeNull();
        await rescue(deal, env.buyer);   // anyone may trigger it; it can only go to the seller
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('Deal: if returning the NFT after the deadline bounces, RescueNft returns it to the seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await refuse(toNano('0.07'));
        env.chain.now = env.chain.now! + 24 * 3600;
        await deal.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await rescue(deal, env.stranger);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('RescueNft gas floor: 0.07 TON works, just below is refused', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await refuse(toNano('0.07'));
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        await refuse(0n);
        let r = await rescue(sale, env.stranger, toNano('0.07') - 1n);
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
        r = await rescue(sale, env.stranger, toNano('0.07'));
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });

    it('expiry boundary: one second before the deadline works, at the deadline it does not', async () => {
        const price = toNano('10');
        const payTx = (d: any) => d.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        const { deal: early } = await createDeal(env, price);
        const { deal: late } = await createDeal(env, price);   // same block, same deadline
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
        const oexp = Number((await oa.getState()).cfg.expiry);
        env.chain.now = oexp - 1;
        await transferNft(nftA, env.seller, oa.address);
        expect(await nftA.getOwner()).toEqualAddress(env.buyer.address);    // accepted one second before
        env.chain.now = Number((await ob.getState()).cfg.expiry);
        await transferNft(nftB, env.seller, ob.address);
        expect(await nftB.getOwner()).toEqualAddress(env.seller.address);   // refused at the deadline
    });
});
