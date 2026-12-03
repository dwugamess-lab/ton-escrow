import { Blockchain, SandboxContract, TreasuryContract, SendMessageResult } from '@ton/sandbox';
import { Address, beginCell, toNano } from '@ton/core';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';
import { Sale } from '../build/Marketplace/Marketplace_Sale';
import { Offer } from '../build/Marketplace/Marketplace_Offer';
import { Deal } from '../build/Marketplace/Marketplace_Deal';
import { TestNft } from '../build/TestNft/TestNft_TestNft';

export const COMMITMENT = toNano('0.1');
export const TRADE_GAS = toNano('0.1');
export const MIN_RESERVE = toNano('0.01');

export const emptyFwd = () => beginCell().storeUint(0, 1).endCell().asSlice();

export interface Env {
    chain: Blockchain;
    owner: SandboxContract<TreasuryContract>;
    feeWallet: SandboxContract<TreasuryContract>;
    seller: SandboxContract<TreasuryContract>;
    buyer: SandboxContract<TreasuryContract>;
    stranger: SandboxContract<TreasuryContract>;
    royaltyWallet: SandboxContract<TreasuryContract>;
    collection: SandboxContract<TreasuryContract>;
    market: SandboxContract<Marketplace>;
    nft: SandboxContract<TestNft>;
}

let nftIndex = 0n;

export async function setup(): Promise<Env> {
    const chain = await Blockchain.create();
    chain.now = 1_800_000_000;
    const owner = await chain.treasury('owner');
    const feeWallet = await chain.treasury('feeWallet');
    const seller = await chain.treasury('seller');
    const buyer = await chain.treasury('buyer');
    const stranger = await chain.treasury('stranger');
    const royaltyWallet = await chain.treasury('royalty');
    const collection = await chain.treasury('collection');

    const market = chain.openContract(await Marketplace.fromInit(owner.address, feeWallet.address));
    const r = await market.send(owner.getSender(), { value: toNano('1') }, null);
    expect(r.transactions).toHaveTransaction({ to: market.address, deploy: true, success: true });

    const nft = await deployNft(chain, seller);
    return { chain, owner, feeWallet, seller, buyer, stranger, royaltyWallet, collection, market, nft };
}

export async function deployNft(chain: Blockchain, holder: SandboxContract<TreasuryContract>) {
    const nft = chain.openContract(await TestNft.fromInit(holder.address, nftIndex++));
    await nft.send(holder.getSender(), { value: toNano('0.05') }, null);
    return nft;
}

/** Address of the trade contract the registry deployed in this result. */
export function childOf(r: SendMessageResult, market: Address): Address {
    for (const t of r.transactions) {
        const info = t.inMessage?.info;
        if (info?.type === 'internal' && info.src.equals(market) && t.inMessage?.init) {
            return info.dest;
        }
    }
    throw new Error('no child deployed');
}

export async function transferNft(
    nft: SandboxContract<TestNft>,
    from: SandboxContract<TreasuryContract>,
    to: Address,
    forward: bigint = toNano('0.05'),
) {
    return nft.send(from.getSender(), { value: forward + toNano('0.1') }, {
        $$type: 'NftTransfer',
        queryId: 0n,
        newOwner: to,
        responseDestination: from.address,
        customPayload: null,
        forwardAmount: forward,
        forwardPayload: emptyFwd(),
    });
}

/** Sum of values sent from `from` to `to` in a result (exact amounts of payouts). */
export function paid(r: SendMessageResult, from: Address, to: Address): bigint {
    let sum = 0n;
    for (const t of r.transactions) {
        const info = t.inMessage?.info;
        if (info?.type === 'internal' && info.src.equals(from) && info.dest.equals(to)) {
            sum += info.value.coins;
        }
    }
    return sum;
}

export async function createSale(env: Env, price: bigint, collection?: Address) {
    const r = await env.market.send(env.seller.getSender(), { value: toNano('0.1') }, {
        $$type: 'CreateSale', queryId: 1n, nft: env.nft.address, collection: collection ?? env.collection.address, price,
    });
    const sale = env.chain.openContract(Sale.fromAddress(childOf(r, env.market.address)));
    return { r, sale };
}

export async function createOffer(env: Env, price: bigint, hours = 24n, collection?: Address) {
    const r = await env.market.send(env.buyer.getSender(), { value: price + toNano('0.2') }, {
        $$type: 'CreateOffer', queryId: 2n, nft: env.nft.address, collection: collection ?? env.collection.address, price, durationHours: hours,
    });
    const offer = env.chain.openContract(Offer.fromAddress(childOf(r, env.market.address)));
    return { r, offer };
}

export async function createDeal(env: Env, price: bigint, hours = 24n, collection?: Address) {
    const r = await env.market.send(env.seller.getSender(), { value: COMMITMENT + toNano('0.1') }, {
        $$type: 'CreateDeal', queryId: 3n, buyer: env.buyer.address, nft: env.nft.address,
        collection: collection ?? env.collection.address, price, durationHours: hours,
    });
    const deal = env.chain.openContract(Deal.fromAddress(childOf(r, env.market.address)));
    return { r, deal };
}

export const fee = (price: bigint, bps: bigint) => (price * bps) / 10000n;
