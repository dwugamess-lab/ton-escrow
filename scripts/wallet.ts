// Opens the bot wallet from its 24 words. Tonkeeper now makes W5 (v5r1)
// wallets by default while older apps make v4, and the same words give a
// different address for each, so use whichever version actually holds TON.
import { MessageRelaxed, SendMode } from '@ton/core';
import { TonClient, WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import { mnemonicToPrivateKey } from '@ton/crypto';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Public toncenter allows ~1 request/second without an API key: pace every
// call and retry with backoff when it answers 429 or has a hiccup.
export async function rpc<T>(fn: () => Promise<T>, tries = 7): Promise<T> {
    for (let i = 0; ; i++) {
        await sleep(1500);
        try { return await fn(); } catch (e) {
            if (i >= tries - 1) throw e;
            console.log(`  retrying after: ${(e as Error).message}`);
            await sleep(3000 * (i + 1));
        }
    }
}

export async function openBotWallet(client: TonClient, mnemonic: string, testnet: boolean, pace: <T>(f: () => Promise<T>) => Promise<T>) {
    const key = await mnemonicToPrivateKey(mnemonic.trim().split(/\s+/));
    const v5 = client.open(WalletContractV5R1.create({ workchain: 0, publicKey: key.publicKey, walletId: { networkGlobalId: testnet ? -3 : -239 } }));
    const v4 = client.open(WalletContractV4.create({ workchain: 0, publicKey: key.publicKey }));
    const b5 = await pace(() => v5.getBalance());
    const b4 = await pace(() => v4.getBalance());
    const fmt = (a: any) => a.address.toString({ testOnly: testnet, bounceable: false });
    console.log(`Bot wallet W5 ${fmt(v5)}: ${Number(b5) / 1e9} TON; v4 ${fmt(v4)}: ${Number(b4) / 1e9} TON`);
    const useV5 = process.env.WALLET_VERSION ? process.env.WALLET_VERSION === 'v5' : b5 >= b4;
    const sendMode = SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS;
    const send = (seqno: number, messages: MessageRelaxed[]) => useV5
        ? v5.sendTransfer({ seqno, secretKey: key.secretKey, messages, sendMode })
        : v4.sendTransfer({ seqno, secretKey: key.secretKey, messages, sendMode });
    return {
        getSeqno: () => (useV5 ? v5.getSeqno() : v4.getSeqno()),
        send,
        balance: useV5 ? b5 : b4,
        address: fmt(useV5 ? v5 : v4),
        version: useV5 ? 'W5' : 'v4',
    };
}
