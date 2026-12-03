// Change default/OTC fees, e.g. 0 for the launch promo. Hard caps are enforced on-chain.
// Run:  npx blueprint run setFees --testnet --tonconnect
import { toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const market = provider.open(Marketplace.fromAddress(await ui.inputAddress('Registry address:')));
    const def = BigInt(await ui.input('Default fee for other NFTs, in basis points (150 = 1.5%):'));
    const otc = BigInt(await ui.input('OTC fee in basis points (150 = 1.5%):'));
    const min = toNano(await ui.input('OTC minimum fee in TON (e.g. 0.5, or 0 for promo):'));
    await market.send(provider.sender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: def, otcFeeBps: otc, otcMinFee: min });
    ui.write('Sent. Note: per-collection fees (usernames, numbers, gifts) are changed with setCollections.');
}
