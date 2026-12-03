// Deploys the registry on TESTNET from a CI job, paid by the keeper wallet.
// The owner and fee wallet come from config/registry.testnet.json, so the
// paying wallet gets no control over the marketplace. Safe to re-run: it does
// nothing if the registry is already deployed. Refuses to touch mainnet.
//
// Run:  KEEPER_MNEMONIC="..." npx ts-node scripts/deployTestnet.ts
import { Address, internal, toNano } from '@ton/core';
import { TonClient, WalletContractV4 } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';
import { readFileSync } from 'fs';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
    if (await client.isContractDeployed(market.address)) {
        console.log('Already deployed, nothing to do.');
    } else {
        const key = await mnemonicToPrivateKey(process.env.KEEPER_MNEMONIC!.trim().split(/\s+/));
        const wallet = client.open(WalletContractV4.create({ workchain: 0, publicKey: key.publicKey }));
        const balance = await wallet.getBalance();
        console.log(`Paying wallet ${wallet.address.toString({ testOnly: true })}, balance ${Number(balance) / 1e9} TON`);
        const value = toNano(process.env.DEPLOY_VALUE ?? '0.5');
        if (balance < value + toNano('0.1')) throw new Error('Paying wallet needs more test TON (top it up from @testgiver_ton_bot).');
        await sleep(1100);
        const seqno = await wallet.getSeqno();
        await wallet.sendTransfer({
            seqno, secretKey: key.secretKey,
            messages: [internal({ to: market.address, value, bounce: false, init: market.init!, body: undefined })],
        });
        console.log('Deploy sent, waiting for it to land...');
        let ok = false;
        for (let i = 0; i < 30 && !ok; i++) {
            await sleep(4000);
            ok = await client.isContractDeployed(market.address);
        }
        if (!ok) throw new Error('Deploy not visible after 2 minutes; check the address on testnet.tonviewer.com');
    }
    await sleep(1100);
    const c = await opened.getConfig();
    console.log(`Live. Fees: other NFTs ${Number(c.defaultFeeBps) / 100}%, OTC ${Number(c.otcFeeBps) / 100}% (min ${Number(c.otcMinFee) / 1e9} TON), cap ${Number(c.maxPrice) / 1e9} TON`);
    console.log(`View: https://testnet.tonviewer.com/${addr}`);
}
main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
