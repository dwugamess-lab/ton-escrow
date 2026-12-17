// Opens the bot wallet from its 24 (classic TON) or 12 (multichain, BIP-39) recovery words. Tonkeeper now makes W5 (v5r1)
// wallets by default while older apps make v4, and the same words give a
// different address for each, so use whichever version actually holds TON.
import { MessageRelaxed, SendMode } from '@ton/core';
import { TonClient, WalletContractV4, WalletContractV5R1 } from '@ton/ton';
import { KeyPair, deriveEd25519Path, keyPairFromSeed, mnemonicToPrivateKey, mnemonicWordList, pbkdf2_sha512, sha256 } from '@ton/crypto';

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

/** Which wallet version to use: WALLET_VERSION if set, else the one the key holder has really used.
 *  s5/s4 = the wallet's seqno, or -1 when it is not deployed. Anyone can deploy the OTHER version's wallet
 *  (a deploy needs no signature) and fund it, but only the key holder can raise its seqno above 0. So the
 *  higher seqno wins, and on a tie (both unused) W5. The balance never decides (part 24 review). */
export function pickVersion(env: string | undefined, s5: number, s4: number): boolean {
    if (env) {
        if (env !== 'v5' && env !== 'v4') throw new Error(`WALLET_VERSION must be v5 or v4, not "${env}"`);
        return env === 'v5';
    }
    // seqno 0 counts as unused: anyone can deploy a wallet, only the key holder can make it send.
    const u5 = Math.max(s5, 0), u4 = Math.max(s4, 0);
    if (u5 !== u4) return u5 > u4;
    // Neither wallet used yet: always W5 (Tonkeeper's default). Never the balance, which anyone can raise by
    // sending coins to the other address (part 24 debate, Perplexity). Set WALLET_VERSION=v4 for a v4 wallet.
    return true;
}

/** True when 12 words pass the BIP-39 checksum (132 bits = 128 bits of entropy + 4 checksum bits). */
export async function bip39Valid(words: string[]): Promise<boolean> {
    if (words.length !== 12) return false;
    let bits = '';
    for (const w of words) {
        const i = mnemonicWordList.indexOf(w);
        if (i < 0) return false;
        bits += i.toString(2).padStart(11, '0');
    }
    const entropy = Buffer.alloc(16);
    for (let i = 0; i < 16; i++) entropy[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
    const check = (await sha256(entropy))[0] >> 4;
    return parseInt(bits.slice(128), 2) === check;
}

/**
 * The wallet key from its recovery words (docs.ton.org, "TON wallet mnemonics"):
 * - 24 words: the classic TON mnemonic (as before);
 * - 12 words: the "multichain" phrase that Tonkeeper and My Wallet now create: a BIP-39 seed (PBKDF2-HMAC-SHA512,
 *   2048 rounds, salt "mnemonic"), then SLIP-0010 Ed25519 at path m/44'/607'/0'.
 * The jobs also compare the resulting address with the one the owner gave (the key-root job refuses on a mismatch),
 * so a wrong derivation can never post from an unexpected wallet.
 */
export async function walletKeyFromWords(words: string[]): Promise<KeyPair> {
    if (words.length === 24) return mnemonicToPrivateKey(words);
    if (words.length === 12) {
        const norm = words.map((w) => w.normalize('NFKD').toLowerCase());
        if (!(await bip39Valid(norm))) throw new Error("the wallet's 12 secret words are not a valid recovery phrase (check the spelling and order)");
        const seed = await pbkdf2_sha512(norm.join(' '), 'mnemonic', 2048, 64);
        return keyPairFromSeed(await deriveEd25519Path(seed, [44, 607, 0]));
    }
    throw new Error(`the wallet's secret words must be 12 or 24 words, not ${words.length}`);
}

export async function openBotWallet(client: TonClient, mnemonic: string | undefined, testnet: boolean, pace: <T>(f: () => Promise<T>) => Promise<T>) {
    // A clear message instead of a TypeError when the secret is missing (the words are never printed).
    const words = (mnemonic ?? '').trim().split(/\s+/).filter(Boolean);
    if (!words.length) throw new Error(`the bot wallet's secret words are missing`);
    const key = await walletKeyFromWords(words);
    const v5 = client.open(WalletContractV5R1.create({ workchain: 0, publicKey: key.publicKey, walletId: { networkGlobalId: testnet ? -3 : -239 } }));
    const v4 = client.open(WalletContractV4.create({ workchain: 0, publicKey: key.publicKey }));
    const b5 = await pace(() => v5.getBalance());
    const b4 = await pace(() => v4.getBalance());
    const fmt = (a: any) => a.address.toString({ testOnly: testnet, bounceable: false });
    console.log(`Bot wallet W5 ${fmt(v5)}: ${Number(b5) / 1e9} TON; v4 ${fmt(v4)}: ${Number(b4) / 1e9} TON`);
    // Part 24 review: never pick by balance alone. Anyone can send GRAM to the OTHER version's address (it is
    // computable from the public key), which would make the bot switch address (for the key-root publisher, the
    // apps would then see no new root). The wallet with the higher seqno is the one the key holder really used.
    const seq = async (c: { address: any; getSeqno: () => Promise<number> }) =>
        (await pace(() => client.getContractState(c.address))).state === 'active' ? await pace(() => c.getSeqno()) : -1;
    const s5 = await seq(v5), s4 = await seq(v4);
    const useV5 = pickVersion(process.env.WALLET_VERSION, s5, s4);
    if (s5 === s4 && !process.env.WALLET_VERSION && b4 > b5) console.log('Note: neither wallet has sent anything yet, so W5 is used. If you funded the v4 address on purpose, set WALLET_VERSION=v4.');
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
