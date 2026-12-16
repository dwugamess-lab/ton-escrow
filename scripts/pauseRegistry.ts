// Pause one or more RETIRED registries so they accept no new trades.
// Lesson from OpenSea 2022 and Magic Eden 2026: contracts from an old version of a
// marketplace stay live after a migration and get exploited later. A paused
// registry refuses new listings/offers/deals; trades already in it stay safe and
// can still be cancelled, bought, closed or refunded. Signed by the OWNER wallet.
// Run:  npx blueprint run pauseRegistry --testnet --tonconnect
import { Address, toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { existsSync, readFileSync } from 'fs';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const list = await ui.input('Retired registry addresses to pause (comma separated):');
    // Part 24 review: check every address BEFORE sending anything (a typo used to stop the run halfway),
    // refuse the live registry, show the list and ask, and wait between sends.
    const addrs = list.split(',').map((s) => s.trim()).filter(Boolean).map((a) => Address.parse(a));
    if (!addrs.length) { ui.write('No address given. Nothing was sent.'); return; }
    const liveFile = `config/registry.${provider.network() === 'mainnet' ? 'mainnet' : 'testnet'}.json`;
    const live = existsSync(liveFile) ? (JSON.parse(readFileSync(liveFile, 'utf8')).registry as string | undefined) : undefined;
    if (live && addrs.some((a) => a.equals(Address.parse(live)))) {
        ui.write(`Refused: ${live} is the LIVE registry (${liveFile}). Pausing it would stop all new trades. Nothing was sent.`);
        return;
    }
    ui.write(`Network: ${provider.network()}. These registries will be paused:`);
    for (const a of addrs) ui.write(`  ${a.toString()}`);
    if (!(await ui.prompt('Pause all of them?'))) { ui.write('Nothing was sent.'); return; }
    for (const a of addrs) {
        const market = provider.open(Marketplace.fromAddress(a));
        await market.send(provider.sender(), { value: toNano('0.05') }, { $$type: 'SetPaused', paused: true });
        // With a multisig owner this is a proposal, not the pause itself: it counts once enough owners sign.
        ui.write(`Pause request sent for ${a.toString()} (check it on tonviewer; a multisig must still approve it)`);
        await new Promise((r) => setTimeout(r, 15000));
    }
}
