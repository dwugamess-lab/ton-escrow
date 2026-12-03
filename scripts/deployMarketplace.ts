// Deploy the registry. Run:  npx blueprint run deployMarketplace --testnet --tonconnect
import { Address, toNano } from '@ton/core';
import { NetworkProvider } from '@ton/blueprint';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

export async function run(provider: NetworkProvider) {
    const ui = provider.ui();
    const owner: Address = await ui.inputAddress('Admin (owner) address — use your multisig wallet on mainnet:');
    const feeWallet: Address = await ui.inputAddress('Fee wallet address (receives platform fees):');
    const market = provider.open(await Marketplace.fromInit(owner, feeWallet));
    await market.send(provider.sender(), { value: toNano('1') }, null);
    await provider.waitForDeploy(market.address);
    const cfg = await market.getConfig();
    ui.write(`Registry deployed: ${market.address.toString()}`);
    ui.write(`Defaults: other NFTs ${Number(cfg.defaultFeeBps) / 100}%, OTC ${Number(cfg.otcFeeBps) / 100}% (min ${Number(cfg.otcMinFee) / 1e9} TON), cap ${Number(cfg.maxPrice) / 1e9} TON`);
    ui.write('Put this address in app/.env as VITE_REGISTRY and in the keeper config.');
}
