// Wallet keys from 12 or 24 recovery words (scripts/wallet.ts). Public test phrases only.
import { deriveEd25519Path, mnemonicNew, mnemonicToPrivateKey, pbkdf2_sha512 } from '@ton/crypto';
import { bip39Valid, walletKeyFromWords } from '../scripts/wallet';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'.split(' ');

describe('12-word (multichain) phrases', () => {
    it('BIP-39 seed matches the published test vector', async () => {
        const seed = await pbkdf2_sha512(ABANDON.join(' '), 'mnemonic', 2048, 64);
        expect(seed.toString('hex')).toBe('5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4');
    });
    it('SLIP-0010 Ed25519 matches the published test vector (seed 000102...0f, m/0\')', async () => {
        const key = await deriveEd25519Path(Buffer.from('000102030405060708090a0b0c0d0e0f', 'hex'), [0]);
        expect(key.toString('hex')).toBe('68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3');
    });
    it('checks the BIP-39 checksum', async () => {
        expect(await bip39Valid(ABANDON)).toBe(true);
        expect(await bip39Valid([...ABANDON.slice(0, 11), 'abandon'])).toBe(false);
        await expect(walletKeyFromWords([...ABANDON.slice(0, 11), 'abandon'])).rejects.toThrow(/not a valid recovery phrase/);
    });
    it('derives at m/44\'/607\'/0\' and is stable', async () => {
        const a = await walletKeyFromWords(ABANDON);
        const seed = await pbkdf2_sha512(ABANDON.join(' '), 'mnemonic', 2048, 64);
        const want = await deriveEd25519Path(seed, [44, 607, 0]);
        expect(a.secretKey.subarray(0, 32).toString('hex')).toBe(want.toString('hex'));
        expect((await walletKeyFromWords(ABANDON)).publicKey.equals(a.publicKey)).toBe(true);
    });
});

describe('24-word (classic TON) phrases', () => {
    it('are unchanged', async () => {
        const w = await mnemonicNew(24);
        expect((await walletKeyFromWords(w)).publicKey.equals((await mnemonicToPrivateKey(w)).publicKey)).toBe(true);
    });
    it('other lengths are refused', async () => {
        await expect(walletKeyFromWords([...ABANDON, ...ABANDON.slice(0, 6)])).rejects.toThrow(/12 or 24/);
    });
});
