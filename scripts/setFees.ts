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
    // Part 24 review: show what will be set, next to what is set now, and ask first.
    const cur = await market.getConfig();
    const pct = (b: bigint) => `${Number(b) / 100}%`;
    ui.write(`Now:  other NFTs ${pct(cur.defaultFeeBps)}, OTC ${pct(cur.otcFeeBps)} (min ${Number(cur.otcMinFee) / 1e9} GRAM)`);
    ui.write(`New:  other NFTs ${pct(def)}, OTC ${pct(otc)} (min ${Number(min) / 1e9} GRAM)`);
    if (def < 0n || otc < 0n || def > 300n || otc > 300n) { ui.write('Refused: the contract caps fees at 3% (300). Nothing was sent.'); return; }
    if (!(await ui.prompt('Send this change?'))) { ui.write('Nothing was sent.'); return; }
    await market.send(provider.sender(), { value: toNano('0.05') }, { $$type: 'SetFees', defaultFeeBps: def, otcFeeBps: otc, otcMinFee: min });
    ui.write('Sent. Note: per-collection fees (usernames, numbers, gifts) are changed with setCollections.');
}
