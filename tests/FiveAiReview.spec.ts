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

    it('after a SUCCESSFUL return nothing is recorded and nothing can be moved', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await giveToStranger();
        await transferNft(env.nft, env.stranger, deal.address, toNano('0.05'));
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);   // returned at once
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        // The record may now name the stranger (we cannot know the return succeeded);
        // a retry by anyone fails at the NFT (we are not its owner) and moves nothing.
        await deal.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
        // And the seller can still deposit-and-recover normally if they get the NFT back later.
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
        await sale.send(env.buyer.getSender(), { value: price + toNano('0.2') }, { $$type: 'Buy', queryId: (0x7265746en << 32n) | 1n, expectedPrice: price });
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

// ChatGPT round-7 race: the marked return is refused, and BEFORE its bounce is
// processed somebody cancels / closes / retries. The NFT must still end up with
// whoever sent it, never with the seller or another party.
import { internal, Blockchain } from '@ton/sandbox';
import { TestNft } from '../build/TestNft/TestNft_TestNft';
import { Sale } from '../build/Marketplace/Marketplace_Sale';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { Deal } from '../build/Marketplace/Marketplace_Deal';
import { storeNftTransfer } from '../build/TestNft/TestNft_TestNft';

describe('Round 7: pending-return race (cancel/close/retry before the bounce)', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    const toStranger = () => env.nft.send(env.seller.getSender(), { value: toNano('0.1') }, {
        $$type: 'NftTransfer', queryId: 0n, newOwner: env.stranger.address, responseDestination: env.stranger.address,
        customPayload: null, forwardAmount: 0n, forwardPayload: beginCell().storeUint(0, 1).asSlice(),
    });
    // Stranger sends the NFT to `target`; returns an iterator stopped right after the
    // NFT item refused our marked return (its bounce is queued, not yet delivered).
    // Stranger sends the NFT to `target`; the NFT item refuses our marked return.
    // We capture that bounce, freeze the chain state WITHOUT delivering it, and return
    // a function that delivers it later, so other messages can be processed first
    // (the real-network race; the sandbox would otherwise deliver it immediately).
    async function sendAndStopBeforeBounce(target: any) {
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
        const body = beginCell().store(storeNftTransfer({
            $$type: 'NftTransfer', queryId: 7n, newOwner: target, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: toNano('0.05'), forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        })).endCell();
        const it = await env.chain.sendMessageIter(internal({ from: env.stranger.address, to: env.nft.address, value: toNano('0.2'), body }));
        // 1) stranger -> NFT  2) NFT -> target (notification)  3) NFT -> stranger (excess)  4) target -> NFT (marked return, REFUSED)
        let refused: any = null;
        for (let i = 0; i < 4; i++) {
            const r = await it.next();
            if (r.done) throw new Error('queue ended early at step ' + i);
            refused = r.value;
        }
        expect(refused.description.computePhase.success).toBe(false);
        const bounce = refused.outMessages.get(0);
        expect(bounce.info.bounced).toBe(true);
        // A fresh chain loaded from this state has no message queue: the bounce is
        // only delivered when we say so.
        const frozen = env.chain.snapshot();
        const c2 = await Blockchain.create();
        await c2.loadFrom(frozen);
        c2.now = env.chain.now;
        env.chain = c2;
        for (const k of ['owner', 'feeWallet', 'seller', 'buyer', 'stranger'] as const) {
            (env as any)[k] = await c2.treasury(k);
        }
        env.nft = c2.openContract(TestNft.fromAddress(env.nft.address));
        expect(await env.nft.getOwner()).toEqualAddress(target);
        return async () => { await env.chain.sendMessage(bounce); };
    }
    async function drain(it: any) { for (;;) { const r = await it.next(); if (r.done) break; } }

    it('Sale: seller cancels before the bounce: NFT goes back to its sender, not the seller', async () => {
        const { sale } = await createSale(env, toNano('10'));
        await toStranger();
        const deliverBounce = await sendAndStopBeforeBounce(sale.address);
        const sale2 = env.chain.openContract(Sale.fromAddress(sale.address));
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        const cr = await sale2.send(env.seller.getSender(), { value: toNano('0.2') }, { $$type: 'CancelSale', queryId: 0n });
        expect(cr.transactions).toHaveTransaction({ to: sale.address, success: true });    // listing closes, seller refunded...
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);                      // ...but the NFT is not touched
        await deliverBounce();
        expect(await env.nft.getOwner()).not.toEqualAddress(env.seller.address);
        if (!(await env.nft.getOwner()).equals(env.stranger.address)) {
            await sale2.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        }
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('Deal: expired close + retry before the bounce: NFT goes back to its sender', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await toStranger();
        env.chain.now = env.chain.now! + 25 * 3600;
        const deliverBounce = await sendAndStopBeforeBounce(deal.address);
        const deal2 = env.chain.openContract(Deal.fromAddress(deal.address));
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await deal2.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        env.chain.now = env.chain.now! + 7 * 24 * 3600;   // no timeout: a week later the lock still holds
        const rr = await deal2.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(rr.transactions).toHaveTransaction({ to: deal.address, success: false });   // refused while the return may bounce
        await deliverBounce();
        expect(await env.nft.getOwner()).not.toEqualAddress(env.seller.address);
        if (!(await env.nft.getOwner()).equals(env.stranger.address)) {
            await deal2.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        }
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('Offer: buyer closes + retry before the bounce: NFT goes back to its sender', async () => {
        const { offer } = await createOffer(env, toNano('5'), 1n);
        env.chain.now = env.chain.now! + 2 * 3600;   // expired: the NFT is unexpected
        await toStranger();
        const deliverBounce = await sendAndStopBeforeBounce(offer.address);
        const offer2 = env.chain.openContract(Offer.fromAddress(offer.address));
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await offer2.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'CloseOffer', queryId: 0n });
        await offer2.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        await deliverBounce();
        expect(await env.nft.getOwner()).not.toEqualAddress(env.buyer.address);
        if (!(await env.nft.getOwner()).equals(env.stranger.address)) {
            await offer2.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        }
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });

    it('Offer: owner rescue of the NFT is refused while a return is unresolved (ChatGPT A-02)', async () => {
        const { offer } = await createOffer(env, toNano('5'), 1n);
        env.chain.now = env.chain.now! + 2 * 3600;
        await toStranger();
        const owner = env.owner;
        const deliverBounce = await sendAndStopBeforeBounce(offer.address);
        const offer2 = env.chain.openContract(Offer.fromAddress(offer.address));
        const market2 = env.chain.openContract(Marketplace.fromAddress(env.market.address));
        await offer2.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'CloseOffer', queryId: 0n });
        await market2.send(env.owner.getSender(), { value: toNano('0.1') }, { $$type: 'RescueStrayVia', target: offer.address, queryId: 0n, nft: env.nft.address, to: env.owner.address });
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);   // refused: not moved
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await deliverBounce();
        await offer2.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });
});

describe('Round 7: successful returns are confirmed by the NFT receipt (Excesses)', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    it('after a confirmed return, a later silent deposit by the seller is recoverable at once', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        await transferNft(env.nft, env.seller, deal.address, toNano('0.05'));     // late, returned and confirmed
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        await transferNft(env.nft, env.seller, deal.address, 0n);                 // sent again, silently
        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);   // no hour-long lock
    });
    it('an Excesses message from anyone but the NFT changes nothing', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        const r = await env.stranger.send({ to: deal.address, value: toNano('0.05'), body: beginCell().storeUint(0xd53276db, 32).storeUint((0x7265746en << 32n) | 1n, 64).endCell() });
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: true });
        expect((await deal.getState()).closed).toBe(false);
    });
});

describe('Round 7: a late receipt of an earlier return cannot clear the current one', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });
    it('return #1 confirmed late, return #2 refused: #2 is still recorded for its sender', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await env.nft.send(env.seller.getSender(), { value: toNano('0.1') }, {
            $$type: 'NftTransfer', queryId: 0n, newOwner: env.stranger.address, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: 0n, forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        });
        const body = beginCell().store(storeNftTransfer({
            $$type: 'NftTransfer', queryId: 9n, newOwner: deal.address, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: toNano('0.05'), forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        })).endCell();
        // Return #1 succeeds; capture its receipt (Excesses to the deal) instead of delivering it.
        const it = await env.chain.sendMessageIter(internal({ from: env.stranger.address, to: env.nft.address, value: toNano('0.2'), body }));
        let receipt: any = null;
        for (;;) {
            const r = await it.next(); if (r.done) break;
            const t: any = r.value;
            for (const m of t.outMessages.values()) {
                if (m.info.type === 'internal' && m.info.dest.equals(deal.address) && m.info.src.equals(env.nft.address)
                    && m.body.beginParse().loadUint(32) === 0xd53276db) receipt = m;
            }
            if (receipt) break;
        }
        expect(receipt).not.toBeNull();
        const frozen = env.chain.snapshot();
        const c2 = await Blockchain.create(); await c2.loadFrom(frozen); c2.now = env.chain.now;
        env.chain = c2; env.stranger = await c2.treasury('stranger'); env.seller = await c2.treasury('seller');
        env.nft = c2.openContract(TestNft.fromAddress(env.nft.address));
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
        // Return #2: the stranger sends it again and the NFT refuses our return; freeze
        // the chain with that bounce NOT delivered yet.
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
        const body2 = beginCell().store(storeNftTransfer({
            $$type: 'NftTransfer', queryId: 10n, newOwner: deal.address, responseDestination: env.stranger.address,
            customPayload: null, forwardAmount: toNano('0.05'), forwardPayload: beginCell().storeUint(0, 1).asSlice(),
        })).endCell();
        const it2 = await env.chain.sendMessageIter(internal({ from: env.stranger.address, to: env.nft.address, value: toNano('0.2'), body: body2 }));
        let bounce2: any = null;
        for (;;) {
            const r = await it2.next(); if (r.done) break;
            const t: any = r.value;
            if (t.inMessage?.info?.dest?.equals(env.nft.address) && t.inMessage.info.src.equals(deal.address) && !t.description.computePhase.success) {
                bounce2 = t.outMessages.get(0); break;
            }
        }
        expect(bounce2?.info?.bounced).toBe(true);
        const frozen2 = env.chain.snapshot();
        const c3 = await Blockchain.create(); await c3.loadFrom(frozen2); c3.now = env.chain.now;
        env.chain = c3; env.stranger = await c3.treasury('stranger');
        env.nft = c3.openContract(TestNft.fromAddress(env.nft.address));
        const deal3 = c3.openContract(Deal.fromAddress(deal.address));
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        // Worst ordering: the late receipt of return #1, THEN the bounce of return #2.
        await env.chain.sendMessage(receipt);
        await env.chain.sendMessage(bounce2);
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked: false });
        await deal3.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
        expect(await env.nft.getOwner()).toEqualAddress(env.stranger.address);
    });
});
