import { beginCell, toNano } from '@ton/core';
import '@ton/test-utils';
import { setup, createDeal, createSale, createOffer, transferNft, paid, Env, COMMITMENT, TRADE_GAS } from './helpers';
const PAY_GAS_REFUND = toNano('0.08');

// Claims from the round-7 review (ChatGPT, Grok, DeepSeek) replayed as tests.
describe('Round 7: claims from the three-AI review', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    // DeepSeek "Critical": buyer pays, cancels before the seller deposits, then the
    // seller sends the NFT to the closed deal. Claim: seller loses its commitment and
    // the NFT is stranded. Expected: buyer gets the price back, seller gets its
    // commitment back, and the late NFT goes back to the seller.
    it('buyer pays, cancels, seller deposits late: nobody loses anything', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        const c = await deal.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect(paid(c, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
        expect(paid(c, deal.address, env.buyer.address)).toBeGreaterThanOrEqual(price + PAY_GAS_REFUND);
        expect((await deal.getState()).closed).toBe(true);
        // Late deposit with a normal forward amount: returned at once.
        await transferNft(env.nft, env.seller, deal.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('late deposit with a tiny forward amount is kept for the seller and recoverable', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        await deal.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        await transferNft(env.nft, env.seller, deal.address, toNano('0.001'));
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        expect((await deal.getState()).nftTo).toEqualAddress(env.seller.address);
        // Anyone (even a stranger) can push it back; it can only go to the seller.
        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    // DeepSeek "Medium": a CreateDeal refused for "Price too low for fees" burns the
    // seller's 0.2. Expected: the failed message bounces back minus gas.
    it('a refused CreateDeal bounces the seller its TON back (minus gas)', async () => {
        await env.market.send(env.owner.getSender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: 150n, otcFeeBps: 150n, otcMinFee: toNano('1') });
        const r = await env.market.send(env.seller.getSender(), { value: COMMITMENT + toNano('0.1') }, {
            $$type: 'CreateDeal', queryId: 0n, buyer: env.buyer.address, nft: env.nft.address, collection: env.collection.address, price: toNano('0.5'), durationHours: 24n,
        });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
        expect(paid(r, env.market.address, env.seller.address)).toBeGreaterThan(toNano('0.15'));
    });
});

// ChatGPT H-01: an unexpected NFT (value >= RETURN_MIN) whose return transfer FAILS
// stays in the contract with no record, so neither RetryDelivery nor RescueStray can
// move it.
describe('Round 7: ChatGPT H-01 (failed return of an unexpected NFT)', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    const lockAfterNext = () => env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
    const unlock = () => env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });

    it('deal: NFT from a non-seller whose return fails is recoverable', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        // The seller gives the NFT to someone else, who sends it to the deal by mistake.
        await env.nft.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'NftTransfer', queryId: 0n, newOwner: env.stranger.address, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: 0n, forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        });
        await lockAfterNext(); // the NFT will refuse the deal's return transfer
        await transferNft(env.nft, env.stranger, deal.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await unlock();
        // Recovery: retry must send it back to the stranger who sent it.
        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });
});

describe('Round 7: H-01 fix also covers Sale and Offer, and normal returns are unchanged', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    const giveToStranger = () => env.nft.send(env.seller.getSender(), { value: toNano('0.1') }, {
        $$type: 'NftTransfer', queryId: 0n, newOwner: env.stranger.address, responseDestination: env.stranger.address,
        customPayload: null, forwardAmount: 0n, forwardPayload: beginCell().storeUint(0, 1).asSlice(),
    });
    const lockAfterNext = () => env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
    const unlock = () => env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });

    it('sale: a non-seller NFT whose return fails goes back to its sender on cancel/retry', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await giveToStranger();
        await lockAfterNext();
        await transferNft(env.nft, env.stranger, sale.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
        await unlock();
        // The seller cancels the (never active) listing: the NFT goes to whoever sent it.
        await sale.send(env.seller.getSender(), { value: toNano('0.2') }, { $$type: 'CancelSale', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('offer: an NFT arriving after expiry whose return fails goes back to its sender', async () => {
        const { offer } = await createOffer(env, toNano('5'), 1n);
        env.chain.now = env.chain.now! + 2 * 3600;
        await giveToStranger();
        await lockAfterNext();
        await transferNft(env.nft, env.stranger, offer.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        await unlock();
        await offer.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'CloseOffer', queryId: 0n });
        await offer.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('a successful return records nothing (no stale record)', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await giveToStranger();
        await transferNft(env.nft, env.stranger, deal.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
        // Closing now must not point the NFT record at the stranger.
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        expect((await deal.getState()).nftTo).toEqualAddress(env.seller.address);
    });
});

describe('Round 7: the return marker cannot be forged by a user queryId', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    it('a buyer choosing the marker as queryId cannot redirect a bounced delivery', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: true });
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0x7265746en, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);   // delivery bounced
        expect((await sale.getState()).nftTo).toEqualAddress(env.buyer.address);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });
});

describe('Round 7: H-01 on a closed (finished) trade', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    it('sale sold: the buyer later sends the NFT back by mistake, return bounces, it goes back to the buyer', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
        await transferNft(env.nft, env.buyer, sale.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });
});

describe('Round 7: DeepSeek B1 (low-value bounce still recorded)', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    it('an unexpected NFT sent with exactly RETURN_MIN whose return bounces is still recorded', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await env.nft.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'NftTransfer', queryId: 0n, newOwner: env.stranger.address, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: 0n, forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        });
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
        await transferNft(env.nft, env.stranger, deal.address, toNano('0.03'));
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });
});
