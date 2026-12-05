import { createShardAccount } from '@ton/sandbox';
import { Address, Cell, beginCell, toNano } from '@ton/core';
import { readFileSync } from 'fs';
import '@ton/test-utils';
import { setup, childOf, Env } from './helpers';
import { Sale, storeCreateSale } from '../build/Marketplace/Marketplace_Sale';

// Smoke test, Dec 5 2026: Telegram username NFTs (Telemint) refuse a transfer that
// would leave the item holding less than 1 GRAM (error 206). @ajpmotos held 0.856,
// so the app's standard 0.15 deposit bounced. These tests run Telegram's real item
// code (copied from mainnet) against our Sale contract.
const CODE = Cell.fromBoc(readFileSync(__dirname + '/fixtures/telemint_item_code.boc'))[0];
const DATA = Cell.fromBoc(readFileSync(__dirname + '/fixtures/telemint_item_ajpmotos_data.boc'))[0];
const ITEM = Address.parse('0:F3C4E1B43F2A85847D510FF358BF5A085FB16A4A924D2528A0D4AD748AFD7AC8');
const MAINNET_OWNER = Address.parse('UQBvP_86oThCNIu6gXOyTryqi8mGSqNw813HCFfx4DRzGnva');

describe('Telemint (Telegram username) NFTs', () => {
    let env: Env;
    beforeEach(async () => { env = await setup(); });

    const fromOwner = (dest: Address, value: bigint, body: Cell) => env.chain.sendMessage({
        info: { type: 'internal', ihrDisabled: true, bounce: true, bounced: false, src: MAINNET_OWNER, dest,
            value: { coins: value }, ihrFee: 0n, forwardFee: 0n, createdLt: 0n, createdAt: 0 },
        body,
    } as any);
    const transfer = (to: Address, value: bigint) => fromOwner(ITEM, value, beginCell().storeUint(0x5fcc3d14, 32).storeUint(1, 64).storeAddress(to).storeAddress(MAINNET_OWNER)
            .storeBit(0).storeCoins(toNano('0.05')).storeBit(0).endCell());

    async function placeItem(balance: bigint) {
        await env.chain.setShardAccount(ITEM, createShardAccount({ address: ITEM, code: CODE, data: DATA, balance }));
    }

    it('the standard 0.15 deposit is refused when the item holds under 1 GRAM; with the top-up it goes live and sells', async () => {
        await placeItem(855546729n);
        // A sale contract for this item, owned by the mainnet owner.
        const rc = await fromOwner(env.market.address, toNano('0.1'), beginCell().store(storeCreateSale({
            $$type: 'CreateSale', queryId: 1n, nft: ITEM, collection: env.collection.address, price: toNano('0.2') })).endCell());
        const sale = env.chain.openContract(Sale.fromAddress(childOf(rc, env.market.address)));
        const r1 = await transfer(sale.address, toNano('0.15'));
        expect(r1.transactions).toHaveTransaction({ to: ITEM, success: false, exitCode: 206 });
        expect((await sale.getState()).active).toBe(false);

        const topUp = toNano('1') - 855546729n + toNano('0.02');   // what telemintTopUp() adds
        const r2 = await transfer(sale.address, toNano('0.15') + topUp);
        expect(r2.transactions).toHaveTransaction({ to: ITEM, success: true });
        expect((await sale.getState()).active).toBe(true);

        const r3 = await sale.send(env.buyer.getSender(), { value: toNano('0.35') }, { $$type: 'Buy', queryId: 1n, expectedPrice: toNano('0.2') });
        expect(r3.transactions).toHaveTransaction({ from: sale.address, to: ITEM, success: true });
        const d = await env.chain.runGetMethod(ITEM, 'get_nft_data');
        d.stackReader.skip(3);
        expect(d.stackReader.readAddress()).toEqualAddress(env.buyer.address);
    });
});
