// Invariant fuzzing: random sequences of honest, mistaken and hostile actions.
// After every sequence the core safety properties must hold.
import { Address, toNano } from '@ton/core';
import '@ton/test-utils';
import { setup, createDeal, createSale, createOffer, transferNft, deployNft, emptyFwd, Env, COMMITMENT, TRADE_GAS, MIN_RESERVE, fee } from './helpers';

const RUNS = Number(process.env.FUZZ_RUNS ?? 120);

function rng(seed: number) {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
}
const pick = <T>(r: () => number, xs: T[]) => xs[Math.floor(r() * xs.length)];

async function balances(env: Env, extra: Address[] = []) {
    const addrs = [env.seller, env.buyer, env.stranger, env.feeWallet, env.royaltyWallet].map((t) => t.address).concat(extra);
    const out: bigint[] = [];
    for (const a of addrs) out.push((await env.chain.getContract(a)).balance);
    return out;
}
const delta = (a: bigint[], b: bigint[]) => b.map((x, i) => x - a[i]);
// Wallet balances also move by the wallet's own tiny processing fees.
const near = (x: bigint, y: bigint) => (x > y ? x - y : y - x) < toNano('0.001');

describe('Invariant fuzzing', () => {
    it(`OTC deal: ${RUNS} random sequences keep assets safe`, async () => {
        for (let run = 0; run < RUNS; run++) {
            const r = rng(1000 + run);
            const env = await setup();
            const price = pick(r, [toNano('1'), toNano('7'), toNano('10'), toNano('123.456'), toNano('500')]);
            const hours = pick(r, [24n, 48n, 72n]);
            const { deal } = await createDeal(env, price, hours);
            const before = await balances(env);
            const steps = 1 + Math.floor(r() * 8);
            const log: string[] = [];
            for (let i = 0; i < steps; i++) {
                const a = pick(r, ['deposit', 'deposit', 'commit', 'pay', 'pay', 'payWrong', 'payLow', 'sellerCancel', 'buyerCancel', 'strangerClose', 'time', 'fakeNft', 'strangerPay', 'depositSilent', 'overpay', 'retry']);
                log.push(a);
                switch (a) {
                    case 'deposit': await transferNft(env.nft, (await env.nft.getOwner()).equals(env.seller.address) ? env.seller : env.seller, deal.address).catch(() => {}); break;
                    // NFT sent with no forward amount: the deal is never notified
                    case 'depositSilent': await transferNft(env.nft, env.seller, deal.address, 0n).catch(() => {}); break;
                    case 'overpay': await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT + toNano('3') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price }); break;
                    case 'retry': await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n }); break;
                    case 'commit': await deal.send(env.buyer.getSender(), { value: COMMITMENT + toNano('0.05') }, { $$type: 'DealCommit', queryId: 0n }); break;
                    case 'pay': await deal.send(env.buyer.getSender(), { value: price + TRADE_GAS + COMMITMENT }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price }); break;
                    case 'payWrong': await deal.send(env.buyer.getSender(), { value: price + toNano('1') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price + 1n }); break;
                    case 'payLow': await deal.send(env.buyer.getSender(), { value: price }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price }); break;
                    case 'strangerPay': await deal.send(env.stranger.getSender(), { value: price + toNano('1') }, { $$type: 'DealPay', queryId: 0n, expectedPrice: price }); break;
                    case 'sellerCancel': await deal.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n }); break;
                    case 'buyerCancel': await deal.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n }); break;
                    case 'strangerClose': await deal.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n }); break;
                    case 'time': env.chain.now = env.chain.now! + Math.floor(r() * 80) * 3600; break;
                    case 'fakeNft':
                        await deal.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'OwnershipAssigned', queryId: 0n, prevOwner: env.seller.address, forwardPayload: emptyFwd() });
                        break;
                }
            }
            // Finish: make sure the deal is closed.
            if (!(await deal.getState()).closed) {
                env.chain.now = env.chain.now! + 73 * 3600;
                await deal.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'DealClose', queryId: 0n });
            }
            // Recovery: if the NFT is still in the closed deal (sent without a
            // notification), the seller pulls it back with RetryDelivery.
            if ((await env.nft.getOwner()).equals(deal.address)) {
                await deal.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n });
            }
            const st = await deal.getState();
            const owner = await env.nft.getOwner();
            const d = delta(before, await balances(env));
            const [dSeller, dBuyer, , dFee] = d;
            const ctx = `run ${run} price ${price} steps ${log.join(',')}`;
            const G = toNano('0.1') * BigInt(steps) + toNano('0.3'); // generous gas bound

            expect(st.closed).toBe(true);
            // 1. NFT never stuck, and only seller or buyer can end up with it
            if (!(owner.equals(env.seller.address) || owner.equals(env.buyer.address))) throw new Error('NFT stuck: ' + ctx);
            // 2. Contract keeps nothing beyond the storage reserve
            expect((await env.chain.getContract(deal.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
            const otcFee = fee(price, 150n) > toNano('0.5') ? fee(price, 150n) : toNano('0.5');
            if (owner.equals(env.buyer.address)) {
                // 3a. Swap happened: fee charged once, seller got paid, buyer paid about the price
                if (!near(dFee, otcFee)) throw new Error(`fee ${dFee} != ${otcFee}: ${ctx}`);
                if (dSeller < price - otcFee - G) throw new Error('seller underpaid: ' + ctx);
                if (-dBuyer > price + G) throw new Error('buyer overpaid: ' + ctx);
            } else {
                // 3b. No swap: no platform fee; nobody loses more than a commitment plus gas
                if (!near(dFee, 0n)) throw new Error('fee charged on cancelled deal: ' + ctx);
                if (dBuyer < -(COMMITMENT + G)) throw new Error(`buyer lost ${dBuyer}: ` + ctx);
                if (dSeller < -(COMMITMENT + G)) throw new Error(`seller lost ${dSeller}: ` + ctx);
            }
        }
    });

    it(`Fixed-price sale: ${RUNS} random sequences keep assets safe`, async () => {
        for (let run = 0; run < RUNS; run++) {
            const r = rng(5000 + run);
            const env = await setup();
            let price = pick(r, [toNano('0.5'), toNano('10'), toNano('250')]);
            const { sale } = await createSale(env, price);
            const before = await balances(env);
            const steps = 1 + Math.floor(r() * 8);
            const log: string[] = [];
            for (let i = 0; i < steps; i++) {
                const a = pick(r, ['activate', 'activate', 'buy', 'buy', 'strangerBuy', 'buyStale', 'buyLow', 'cancel', 'strangerCancel', 'reprice', 'fakeNft', 'retry']);
                log.push(a);
                switch (a) {
                    case 'activate': if ((await env.nft.getOwner()).equals(env.seller.address)) await transferNft(env.nft, env.seller, sale.address); break;
                    case 'buy': await sale.send(env.buyer.getSender(), { value: price + TRADE_GAS }, { $$type: 'Buy', queryId: 0n, expectedPrice: price }); break;
                    case 'strangerBuy': await sale.send(env.stranger.getSender(), { value: price + toNano('0.5') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price }); break;
                    case 'buyStale': await sale.send(env.buyer.getSender(), { value: price + toNano('1') }, { $$type: 'Buy', queryId: 0n, expectedPrice: price - 1n }); break;
                    case 'buyLow': await sale.send(env.buyer.getSender(), { value: price }, { $$type: 'Buy', queryId: 0n, expectedPrice: price }); break;
                    case 'cancel': await sale.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n }); break;
                    case 'retry': await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n }); break;
                    case 'strangerCancel': await sale.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n }); break;
                    case 'reprice': {
                        const np = pick(r, [toNano('1'), toNano('20'), toNano('600')]);
                        const res = await sale.send(env.seller.getSender(), { value: toNano('0.05') }, { $$type: 'ChangePrice', queryId: 0n, newPrice: np });
                        if ((await sale.getState()).cfg.price === np) price = np;
                        void res;
                        break;
                    }
                    case 'fakeNft': {
                        const other = await deployNft(env.chain, env.stranger);
                        await transferNft(other, env.stranger, sale.address);
                        if (!(await other.getOwner()).equals(env.stranger.address)) throw new Error('foreign NFT kept');
                        break;
                    }
                }
            }
            if (!(await sale.getState()).closed) {
                await sale.send(env.seller.getSender(), { value: toNano('0.1') }, { $$type: 'CancelSale', queryId: 0n });
            }
            const owner = await env.nft.getOwner();
            const d = delta(before, await balances(env));
            const [dSeller, dBuyer, dStranger, dFee] = d;
            const ctx = `run ${run} steps ${log.join(',')}`;
            const G = toNano('0.1') * BigInt(steps) + toNano('0.3');
            const sb = (await env.chain.getContract(sale.address)).balance;
            if (sb > MIN_RESERVE) throw new Error(`sale kept ${sb}: ` + ctx);
            if (owner.equals(env.seller.address)) {
                if (!near(dFee, 0n)) throw new Error('fee without sale: ' + ctx);
                if (dBuyer < -G || dStranger < -G) throw new Error('someone lost money without buying: ' + ctx);
            } else if (owner.equals(env.buyer.address) || owner.equals(env.stranger.address)) {
                if (!near(dFee, fee(price, 150n))) throw new Error(`fee ${dFee}: ` + ctx);
                if (dSeller < price - fee(price, 150n) - G) throw new Error('seller underpaid: ' + ctx);
            } else {
                throw new Error('NFT stuck: ' + ctx);
            }
        }
    });

    it(`Offer: ${RUNS} random sequences keep assets safe`, async () => {
        for (let run = 0; run < RUNS; run++) {
            const r = rng(9000 + run);
            const env = await setup();
            const price = pick(r, [toNano('0.2'), toNano('3'), toNano('400')]);
            const { offer } = await createOffer(env, price, pick(r, [1n, 24n]));
            const before = await balances(env);
            const steps = 1 + Math.floor(r() * 6);
            const log: string[] = [];
            for (let i = 0; i < steps; i++) {
                const a = pick(r, ['accept', 'accept', 'buyerClose', 'strangerClose', 'time', 'fakeNft', 'acceptSilent', 'buyerRetry']);
                log.push(a);
                switch (a) {
                    case 'accept': if ((await env.nft.getOwner()).equals(env.seller.address)) await transferNft(env.nft, env.seller, offer.address); break;
                    // NFT sent with no forward amount (as many wallets do): the offer is never notified
                    case 'acceptSilent': if ((await env.nft.getOwner()).equals(env.seller.address)) await transferNft(env.nft, env.seller, offer.address, 0n); break;
                    case 'buyerRetry': await offer.send(env.buyer.getSender(), { value: toNano('0.1') }, { $$type: 'RetryDelivery', queryId: 0n }); break;
                    case 'buyerClose': await offer.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n }); break;
                    case 'strangerClose': await offer.send(env.stranger.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n }); break;
                    case 'time': env.chain.now = env.chain.now! + Math.floor(r() * 30) * 3600; break;
                    case 'fakeNft': await offer.send(env.stranger.getSender(), { value: toNano('0.1') }, { $$type: 'OwnershipAssigned', queryId: 0n, prevOwner: env.stranger.address, forwardPayload: emptyFwd() }); break;
                }
            }
            if (!(await offer.getState()).closed) {
                await offer.send(env.buyer.getSender(), { value: toNano('0.05') }, { $$type: 'CloseOffer', queryId: 0n });
            }
            // Recovery: a silently sent NFT stays in the refunded offer; the admin
            // returns it to its owner (established off-chain) through the registry.
            if ((await env.nft.getOwner()).equals(offer.address)) {
                await env.market.send(env.owner.getSender(), { value: toNano('0.1') }, { $$type: 'RescueStrayVia', target: offer.address, queryId: 0n, nft: env.nft.address, to: env.seller.address });
            }
            const owner = await env.nft.getOwner();
            const d = delta(before, await balances(env));
            const [dSeller, dBuyer, dStranger, dFee] = d;
            const ctx = `run ${run} steps ${log.join(',')}`;
            const G = toNano('0.1') * BigInt(steps) + toNano('0.3');
            expect((await env.chain.getContract(offer.address)).balance).toBeLessThanOrEqual(MIN_RESERVE);
            if (dStranger < -G || dStranger > 0n) throw new Error('stranger gained or lost: ' + ctx);
            if (owner.equals(env.buyer.address)) {
                if (!near(dFee, fee(price, 150n))) throw new Error('fee: ' + ctx);
                if (dSeller < price - fee(price, 150n) - G) throw new Error('seller underpaid: ' + ctx);
            } else if (owner.equals(env.seller.address)) {
                if (!near(dFee, 0n)) throw new Error('fee without trade: ' + ctx);
                if (dBuyer < -(price + TRADE_GAS + toNano('0.05')) || dBuyer < -G) throw new Error(`buyer not refunded ${dBuyer}: ` + ctx);
            } else throw new Error('NFT stuck: ' + ctx);
        }
    });
});
