// Deploys the registry on TESTNET from a CI job, paid by the keeper wallet.
// The owner and fee wallet come from config/registry.testnet.json, so the
// paying wallet gets no control over the marketplace. Safe to re-run: it does
// nothing if the registry is already deployed. Refuses to touch mainnet.
//
// Run:  KEEPER_MNEMONIC="..." npx ts-node scripts/deployTestnet.ts
import { Address, internal, toNano } from '@ton/core';
import { TonClient } from '@ton/ton';
import { openBotWallet } from './wallet';
import { ghText } from './keeperState';
import { readFileSync } from 'fs';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Public toncenter allows ~1 request/second without a key: pace and retry.
async function rpc<T>(fn: () => Promise<T>): Promise<T> {
    for (let i = 0; ; i++) {
        await sleep(1500);
        try { return await fn(); } catch (e) {
            if (i >= 6) throw e;
            console.log(`  retrying after: ${(e as Error).message}`);
            await sleep(3000 * (i + 1));
        }
    }
}
const note = (m: string) => console.log(process.env.GITHUB_ACTIONS ? `::notice::${ghText(m)}` : m);

async function main() {
    if ((process.env.NETWORK ?? 'testnet') !== 'testnet') throw new Error('This script only deploys on testnet.');
    const cfg = JSON.parse(readFileSync('config/registry.testnet.json', 'utf8'));
    const owner = Address.parse(cfg.owner);
    const feeWallet = Address.parse(cfg.feeWallet);
    const market = await Marketplace.fromInit(owner, feeWallet);
    const addr = market.address.toString({ testOnly: true });
    if (cfg.registry && !Address.parse(cfg.registry).equals(market.address)) {
        throw new Error(`config registry ${cfg.registry} does not match computed ${addr}`);
    }
    console.log(`Owner ${owner.toString({ testOnly: true })}, fee wallet ${feeWallet.toString({ testOnly: true })}`);
    console.log(`Registry address: ${addr}`);

    const client = new TonClient({ endpoint: 'https://testnet.toncenter.com/api/v2/jsonRPC', apiKey: process.env.TONCENTER_KEY });
    const opened = client.open(market);
    if (await rpc(() => client.isContractDeployed(market.address))) {
        console.log('Already deployed, nothing to do.');
    } else {
        const bot = await openBotWallet(client, process.env.KEEPER_MNEMONIC!, true, rpc);
        note(`Bot (paying) wallet ${bot.address} (${bot.version}) has ${Number(bot.balance) / 1e9} test TON`);
        const value = toNano(process.env.DEPLOY_VALUE ?? '0.3');
        if (bot.balance < value + toNano('0.1')) throw new Error(`Bot wallet needs more test TON: send ~2 test TON to ${bot.address} (check https://testnet.tonviewer.com/${bot.address}).`);
        const seqno = await rpc(() => bot.getSeqno());
        await rpc(() => bot.send(seqno, [internal({ to: market.address, value, bounce: false, init: market.init!, body: undefined })]));
        console.log('Deploy sent, waiting for it to land...');
        let ok = false;
        for (let i = 0; i < 30 && !ok; i++) {
            await sleep(4000);
            ok = await rpc(() => client.isContractDeployed(market.address));
        }
        if (!ok) throw new Error('Deploy not visible after 2 minutes; check the address on testnet.tonviewer.com');
    }
    const c = await rpc(() => opened.getConfig());
    note(`Marketplace is live at ${addr}`);
    console.log(`Live. Fees: other NFTs ${Number(c.defaultFeeBps) / 100}%, OTC ${Number(c.otcFeeBps) / 100}% (min ${Number(c.otcMinFee) / 1e9} TON), cap ${Number(c.maxPrice) / 1e9} TON`);
    console.log(`View: https://testnet.tonviewer.com/${addr}`);
}
main().catch((e) => {
    const m = (e as Error).message ?? String(e);
    console.log(process.env.GITHUB_ACTIONS ? `::error::${ghText(m)}` : m);
    process.exit(1);
});
