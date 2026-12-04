// Regression tests for the Dec 2026 review: failed NFT delivery (retry),
// NFTs sent without a notification (retry / admin rescue of strays), and
// OTC buyer overpayment (always returned to the buyer).
import { toNano } from '@ton/core';
import '@ton/test-utils';
import { setup, createSale, createOffer, createDeal, transferNft, deployNft, paid, fee, Env, COMMITMENT, TRADE_GAS, MIN_RESERVE } from './helpers';

const lock = (env: Env, locked: boolean) => env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'SetLocked', locked });
const retry = (c: any, who: any, value = toNano('0.1')) => c.send(who.getSender(), { value }, { $$type: 'RetryDelivery', queryId: 0n });
const rescue = (env: Env, who: any, target: any, nft: any, to: any) =>
    env.market.send(who.getSender(), { value: toNano('0.1') }, { $$type: 'RescueStrayVia', target, queryId: 0n, nft, to });

describe('Failed NFT delivery can be retried by anyone, only to the recorded recipient', () => {
    let env: Env;
    beforeEach(async () => { env = await setup(); });

    it('sale: delivery to the buyer fails, then a stranger retries and the buyer gets the NFT', async () => {
        const price = toNano('10');
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await lock(env, true);
        await sale.send(env.buyer.getSender(), { value: price + TRADE_GAS }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address); // delivery failed
        const st = await sale.getState();
        expect(st.closed).toBe(true);
        expect(st.nftTo!).toEqualAddress(env.buyer.address);
        await lock(env, false);
        // not enough gas is refused
        let r = await retry(sale, env.stranger, toNano('0.01'));
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        r = await retry(sale, env.stranger);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        // a second retry just bounces; nothing changes and the contract keeps only the reserve
        await retry(sale, env.stranger);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect((await env.chain.getContract(sale.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
    });

    it('retry is refused while a listing is still open', async () => {
        const { sale } = await createSale(env, toNano('5'));
        await transferNft(env.nft, env.seller, sale.address);
        const r = await retry(sale, env.stranger);
        expect(r.transactions).toHaveTransaction({ to: sale.address, success: false });
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
    });

    it('offer: delivery to the buyer fails, then the buyer retries', async () => {
        const price = toNano('3');
        const { offer } = await createOffer(env, price);
        // The seller's transfer in succeeds; the offer's transfer out is refused.
        await env.nft.send(env.stranger.getSender(), { value: toNano('0.02') }, { $$type: 'LockAfterNextTransfer' });
        await transferNft(env.nft, env.seller, offer.address);
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        const st = await offer.getState();
        expect(st.closed).toBe(true);
        expect(st.nftTo!).toEqualAddress(env.buyer.address);
        await lock(env, false);
        await retry(offer, env.buyer);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        // retrying again is a harmless bounce
        await retry(offer, env.buyer);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect((await env.chain.getContract(offer.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
    });

    it('deal: delivery to the buyer fails at settlement, then retry delivers', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        await lock(env, true);
        await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect((await deal.getState()).closed).toBe(true);
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        await lock(env, false);
        await retry(deal, env.buyer);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });
});

describe('NFT sent without a notification (zero forward amount)', () => {
    let env: Env;
    beforeEach(async () => { env = await setup(); });

    it('deal: after closing, the seller pulls the NFT back with RetryDelivery', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address, 0n);
        expect(await env.nft.getOwner()).toEqualAddress(deal.address);
        expect((await deal.getState()).sellerDeposited).toBe(false);
        await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        await retry(deal, env.seller);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('offer: after the refund, only the registry owner can rescue the NFT, and only to the address they name', async () => {
        const { offer } = await createOffer(env, toNano('3'));
        await transferNft(env.nft, env.seller, offer.address, 0n);
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        // still open: rescue refused even by the owner
        await rescue(env, env.owner, offer.address, env.nft.address, env.seller.address);
        expect(await env.nft.getOwner()).toEqualAddress(offer.address);
        await offer.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
        // no recipient recorded, so RetryDelivery cannot move it
        const r = await retry(offer, env.stranger);
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: false });
        // a stranger cannot use the registry's rescue
        const r2 = await rescue(env, env.stranger, offer.address, env.nft.address, env.stranger.address);
        expect(r2.transactions).toHaveTransaction({ to: env.market.address, success: false });
        // a stranger cannot call the trade contract directly either
        const r3 = await offer.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RescueStray', queryId: 0n, nft: env.nft.address, to: env.stranger.address });
        expect(r3.transactions).toHaveTransaction({ to: offer.address, success: false });
        await rescue(env, env.owner, offer.address, env.nft.address, env.seller.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
    });

    it('the admin can never redirect an NFT a trade owes to a buyer or seller', async () => {
        const price = toNano('10');
        // closed sale whose delivery to the buyer failed
        const { sale } = await createSale(env, price);
        await transferNft(env.nft, env.seller, sale.address);
        await lock(env, true);
        await sale.send(env.buyer.getSender(), { value: price + TRADE_GAS }, { $$type: 'Buy', queryId: 0n, expectedPrice: price });
        await lock(env, false);
        await rescue(env, env.owner, sale.address, env.nft.address, env.owner.address);
        expect(await env.nft.getOwner()).toEqualAddress(sale.address);
        // but a foreign NFT stuck in the same closed sale can be rescued
        const other = await deployNft(env.chain, env.stranger);
        await transferNft(other, env.stranger, sale.address, 0n);
        await rescue(env, env.owner, sale.address, other.address, env.stranger.address);
        expect(await other.getOwner()).toEqualAddress(env.stranger.address);
        // and the buyer still gets theirs
        await retry(sale, env.buyer);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });
});

describe('OTC buyer overpayment always goes back to the buyer', () => {
    let env: Env;
    beforeEach(async () => { env = await setup(); });

    it('on settlement', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address, toNano('0.1'));
        const r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT + toNano('5') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMITMENT + toNano('0.08') + toNano('5'));
        const otcFee = toNano('0.5');
        expect(paid(r, deal.address, env.seller.address)).toBeLessThan(price - otcFee + COMMITMENT + toNano('0.2'));
        void fee;
    });

    it('on cancel, including extra sent with the commitment', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        // a sizeable overpayment comes straight back (round 5)...
        let r = await deal.send(env.buyer.getSender(), { value: COMMITMENT + toNano('0.02') + toNano('1') }, { $$type: 'DealCommit', queryId: 0n });
        expect(paid(r, deal.address, env.buyer.address)).toBe(toNano('1'));
        r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + toNano('2') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(paid(r, deal.address, env.buyer.address)).toBe(toNano('2'));
        // ...and small ones come back with the final payout
        r = await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
        // price + gas refund + both commitments (seller backed out)
        expect(paid(r, deal.address, env.buyer.address)).toBe(price + toNano('0.08') + 2n * COMMITMENT);
    });
});
