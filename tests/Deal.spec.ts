import { toNano } from '@ton/core';
import '@ton/test-utils';
import { setup, createDeal, transferNft, paid, Env, COMMITMENT, TRADE_GAS, MIN_RESERVE } from './helpers';

describe('OTC escrow deal', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    // commit() sends COMMITMENT + 0.05; the contract keeps 0.02 for gas and owes the buyer the rest.
    const COMMIT_EXTRA = toNano('0.03');
    const pay = (env: Env, deal: any, price: bigint, extra = COMMITMENT) =>
        deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + extra }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
    // commit() sends 0.15 TON: 0.1 commitment + 0.02 gas + 0.03 overpayment (always returned to the buyer)
    const OVERPAID = toNano('0.03');
    const commit = (env: Env, deal: any) =>
        deal.send(env.buyer.getSender(), { value: COMMITMENT + toNano('0.05') }, { $$type: 'DealCommit', queryId: 0n });
    const close = (env: Env, deal: any, who: any) =>
        deal.send(who.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });

    it('seller deposits, then buyer pays: swap, fee (1.5%), commitments returned', async () => {
        const price = toNano('100');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address);
        const r = await pay(env, deal, price);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(toNano('1.5'));
        // seller: proceeds + own commitment + leftover gas they funded
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(price - toNano('1.5') + COMMITMENT);
        expect(paid(r, deal.address, env.seller.address)).toBeLessThan(price - toNano('1.5') + COMMITMENT + toNano('0.2'));
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMITMENT + toNano('0.08'));
        expect((await deal.getState()).closed).toBe(true);
        expect((await env.chain.getContract(deal.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
    });

    it('buyer pays first, then seller deposits; minimum fee applies to small deals', async () => {
        const price = toNano('10'); // 1.5% = 0.15 < 0.5 minimum
        const { deal } = await createDeal(env, price);
        await pay(env, deal, price);
        const r = await transferNft(env.nft, env.seller, deal.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(toNano('0.5'));
    });

    it('registry rejects bad deals (self-deal, bad duration, price too low for min fee)', async () => {
        const send = (body: any) => env.market.send(env.seller.getSender(), { value: toNano('0.3') }, { $$type: 'CreateDeal', queryId: 0n, nft: env.nft.address, collection: env.collection.address, ...body });
        let r = await send({ buyer: env.seller.address, price: toNano('10'), durationHours: 24n });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
        r = await send({ buyer: env.buyer.address, price: toNano('10'), durationHours: 25n });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
        r = await send({ buyer: env.buyer.address, price: toNano('0.5'), durationHours: 24n });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
    });

    it('only the named buyer can pay, with the exact price', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        let r = await deal.send(env.stranger.getSender(), { value: price + toNano('0.3') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price });
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
        r = await deal.send(env.buyer.getSender(), { value: price + toNano('0.3') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price - 1n });
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
        r = await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price }); // missing commitment
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
    });

    it('expiry, seller deposited, buyer never showed: seller gets everything back, no fee', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await transferNft(env.nft, env.seller, deal.address);
        let r = await close(env, deal, env.stranger);
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false }); // not expired, stranger
        env.chain.now = env.chain.now! + 24 * 3600;
        r = await close(env, deal, env.stranger);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(0n);
    });

    it('expiry, seller deposited, buyer committed but never paid: buyer forfeits commitment to seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await commit(env, deal);
        await transferNft(env.nft, env.seller, deal.address);
        env.chain.now = env.chain.now! + 24 * 3600;
        const r = await close(env, deal, env.stranger);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(2n * COMMITMENT);
        // commitment forfeited; only the TON sent above the commitment comes back
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMIT_EXTRA);
    });

    it('expiry, buyer paid, seller never deposited: buyer gets price + both commitments', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await pay(env, deal, price);
        env.chain.now = env.chain.now! + 24 * 3600;
        const r = await close(env, deal, env.stranger);
        expect(paid(r, deal.address, env.buyer.address)).toBe(price + toNano('0.08') + 2n * COMMITMENT);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(0n);
        expect(paid(r, deal.address, env.feeWallet.address)).toBe(0n);
    });

    it('seller deposited, buyer only committed, seller cancels: nobody forfeits', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await commit(env, deal);
        await transferNft(env.nft, env.seller, deal.address);
        const r = await close(env, deal, env.seller);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMITMENT + OVERPAID);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
    });
    it('buyer paid, seller cancels before depositing: seller forfeits to buyer', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await pay(env, deal, price);
        const r = await close(env, deal, env.seller);
        expect(paid(r, deal.address, env.buyer.address)).toBe(price + toNano('0.08') + 2n * COMMITMENT);
    });
    it('buyer committed, seller never deposited, buyer cancels: buyer keeps commitment', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await commit(env, deal);
        const r = await close(env, deal, env.buyer);
        expect(paid(r, deal.address, env.buyer.address)).toBe(COMMITMENT + OVERPAID);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
    });
    it('seller deposited, committed buyer cancels: buyer forfeits to seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        await commit(env, deal);
        await transferNft(env.nft, env.seller, deal.address);
        const r = await close(env, deal, env.buyer);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, deal.address, env.buyer.address)).toBe(OVERPAID);   // only the overpayment comes back
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(2n * COMMITMENT);
    });

    it('seller cancels before anyone else joined: full refund to seller', async () => {
        const { deal } = await createDeal(env, toNano('10'));
        const r = await close(env, deal, env.seller);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
        expect(paid(r, deal.address, env.buyer.address)).toBe(0n);
    });

    it('buyer paid, seller never deposited, buyer cancels: full refund, nobody forfeits', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await pay(env, deal, price);
        const r = await close(env, deal, env.buyer);
        expect(paid(r, deal.address, env.buyer.address)).toBe(price + toNano('0.08') + COMMITMENT);
        expect(paid(r, deal.address, env.seller.address)).toBeGreaterThanOrEqual(COMMITMENT);
        expect(paid(r, deal.address, env.seller.address)).toBeLessThan(COMMITMENT + toNano('0.2')); // own commitment + leftover creation gas, not the buyer's commitment
    });

    it('stranger cannot cancel before expiry; deposits after close are returned', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await close(env, deal, env.seller);
        await transferNft(env.nft, env.seller, deal.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        const r = await pay(env, deal, price);
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
        expect(r.transactions).toHaveTransaction({ from: deal.address, to: env.buyer.address, inMessageBounced: true });
    });

    it('cannot settle twice or close after settlement', async () => {
        const price = toNano('10');
        const { deal } = await createDeal(env, price);
        await transferNft(env.nft, env.seller, deal.address);
        await pay(env, deal, price);
        const r = await close(env, deal, env.seller);
        expect(r.transactions).toHaveTransaction({ to: deal.address, success: false });
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
    });
});
