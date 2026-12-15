// Set per-collection fees from config/collections.<network>.json, reading each
// collection's on-chain royalty (TEP-66) so royalties match exactly.
// Run:  npx blueprint run setCollections --testnet --tonconnect   (sender must be the owner)
import { Address, toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { readFileSync } from 'fs';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

interface Entry { name: string; address: string; feeBps: number; }

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const registry = await ui.inputAddress('Registry address:');
    const net = provider.network() === 'mainnet' ? 'mainnet' : 'testnet';
    const entries: Entry[] = JSON.parse(readFileSync(`config/collections.${net}.json`, 'utf8'));
    // Part 24 review: check the whole file before sending anything, show it, and ask.
    for (const e of entries) {
        Address.parse(e.address);
        if (!Number.isInteger(e.feeBps) || e.feeBps < 0 || e.feeBps > 300) throw new Error(`${e.name}: feeBps must be a whole number from 0 to 300 (3%), not ${e.feeBps}`);
    }
    if (new Set(entries.map((e) => Address.parse(e.address).toRawString())).size !== entries.length) throw new Error('config lists a collection twice');
    ui.write(`Network: ${net}. Registry: ${registry.toString()}`);
    for (const e of entries) ui.write(`  ${e.name}: fee ${e.feeBps / 100}%  ${e.address}`);
    if (!(await ui.prompt(`Send these ${entries.length} collection settings? (royalties are read from each collection next)`))) { ui.write('Nothing was sent.'); return; }
    const market = provider.open(Marketplace.fromAddress(registry));
    for (const e of entries) {
        const collection = Address.parse(e.address);
        let royaltyBps = 0n;
        let royaltyAddr = (await market.getConfig()).feeWallet;
        try {
            const r = await provider.provider(collection).get('royalty_params', []);
            const num = r.stack.readBigNumber();
            const den = r.stack.readBigNumber();
            const dest = r.stack.readAddress();
            if (den > 0n && num > 0n) {
                royaltyBps = (num * 10000n) / den;
                royaltyAddr = dest;
            }
        } catch (err) {
            // A failed read is NOT the same as "no royalty": a network error would silently set 0%
            // and cut the creator's royalty. Ask the owner instead of guessing (part 24 review).
            ui.write(`  ${e.name}: could not read royalty_params (${(err as Error)?.message ?? err}).`);
            const ok = await ui.prompt(`  Set ${e.name} with 0% royalty anyway? (only if this collection really has no royalty)`);
            if (!ok) { ui.write(`  ${e.name}: skipped`); continue; }
        }
        if (royaltyBps > 1000n) {
            ui.write(`  ${e.name}: on-chain royalty ${royaltyBps} bps is above our 10% cap; skipped`);
            continue;
        }
        ui.write(`${e.name}: fee ${e.feeBps / 100}%, royalty ${Number(royaltyBps) / 100}% -> ${royaltyAddr.toString()}`);
        await market.send(provider.sender(), { value: toNano('0.05') }, {
            $$type: 'SetCollection', collection, feeBps: BigInt(e.feeBps), royaltyBps, royaltyAddr,
        });
        await new Promise((r) => setTimeout(r, 15000));
    }
    ui.write('Done. Check with the collectionTerms getter on tonviewer.');
}
