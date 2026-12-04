// Pause one or more RETIRED registries so they accept no new trades.
// Lesson from OpenSea 2022 and Magic Eden 2026: contracts from an old version of a
// marketplace stay live after a migration and get exploited later. A paused
// registry refuses new listings/offers/deals; trades already in it stay safe and
// can still be cancelled, bought, closed or refunded. Signed by the OWNER wallet.
// Run:  npx blueprint run pauseRegistry --testnet --tonconnect
import { toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const list = await ui.input('Retired registry addresses to pause (comma separated):');
    for (const a of list.split(',').map((s) => s.trim()).filter(Boolean)) {
        const market = provider.open(Marketplace.fromAddress((await import('@ton/core')).Address.parse(a)));
        await market.send(provider.sender(), { value: toNano('0.05') }, { $$type: 'SetPaused', paused: true });
        ui.write(`Pause sent to ${a}`);
    }
}
