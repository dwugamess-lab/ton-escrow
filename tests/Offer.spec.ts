import { toNano } from '@ton/core';
import '@ton/test-utils';
import { setup, createOffer, transferNft, paid, fee, deployNft, Env, MIN_RESERVE } from './helpers';

describe('Offer', () => {
    let env: Env;
    beforeEach(async () => {
        env = await setup();
    });

    it('owner accepts by sending the NFT: atomic swap with exact payouts', async () => {
        const price = toNano('20');
        const { offer } = await createOffer(env, price);
        expect((await offer.getState()).deployed).toBe(true);
        const r = await transferNft(env.nft, env.seller, offer.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.buyer.address);
        expect(paid(r, offer.address, env.feeWallet.address)).toBe(fee(price, 150n));
        // seller gets proceeds plus their forward amount back
        expect(paid(r, offer.address, env.seller.address)).toBe(price - fee(price, 150n) + toNano('0.05'));
        expect((await env.chain.getContract(offer.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
    });

    it('rejects underfunded offers at the registry', async () => {
        const r = await env.market.send(env.buyer.getSender(), { value: toNano('10') }, {
            $$type: 'CreateOffer', queryId: 0n, nft: env.nft.address, collection: env.collection.address, price: toNano('10'), durationHours: 24n,
        });
        expect(r.transactions).toHaveTransaction({ to: env.market.address, success: false });
    });

    it('returns a different NFT', async () => {
        const { offer } = await createOffer(env, toNano('5'));
        const other = await deployNft(env.chain, env.stranger);
        await transferNft(other, env.stranger, offer.address);
        expect(await other.getOwner()).toEqualAddress(env.stranger.address);
        expect((await offer.getState()).closed).toBe(false);
    });

    it('after expiry: acceptance is refused (NFT returned) and anyone can refund the buyer', async () => {
        const price = toNano('5');
        const { offer } = await createOffer(env, price, 1n);
        env.chain.now = env.chain.now! + 3601;
        await transferNft(env.nft, env.seller, offer.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        const r = await offer.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: true });
        expect(paid(r, offer.address, env.buyer.address)).toBeGreaterThan(price);
        // the stranger (e.g. the keeper) only gets back part of its own gas, never the buyer's money
        expect(paid(r, offer.address, env.stranger.address)).toBeLessThanOrEqual(toNano('0.05'));
    });

    it('only the buyer can withdraw before expiry; NFT sent after withdrawal is returned', async () => {
        const { offer } = await createOffer(env, toNano('5'));
        let r = await offer.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: false });
        r = await offer.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
        expect(r.transactions).toHaveTransaction({ to: offer.address, success: true });
        await transferNft(env.nft, env.seller, offer.address);
        expect(await env.nft.getOwner()).toEqualAddress(env.seller.address);
        expect(paid(r, offer.address, env.feeWallet.address)).toBe(0n);
    });
});
