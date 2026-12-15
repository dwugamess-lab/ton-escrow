// AI security review, part 20 (app/src/chatCore.ts, app/src/ui/Chat.tsx 1-190): fixes pinned by tests and source checks.
import path from 'path';
import { readFileSync } from 'fs';
import { parseProposal, latestProposal, tradeFromChain, signInErrorText } from '../app/src/chatCore';

const chat = readFileSync(path.join(__dirname, '..', 'app/src/ui/Chat.tsx'), 'utf8');

describe('part 20: proposals of 0 GRAM are not prices', () => {
    it('parseProposal refuses 0 and keeps real prices', () => {
        expect(parseProposal('Proposal: 0 GRAM, valid 6h')).toBeNull();
        expect(parseProposal('Proposal: 000000000 GRAM, valid 1h')).toBeNull();
        expect(parseProposal('Proposal: 0.000000000 GRAM, valid 24h')).toBeNull();
        expect(parseProposal('Proposal: 12.5 GRAM, valid 6h')).toEqual({ gram: '12.5', hours: 6 });
    });
    it('a 0 GRAM line never becomes the Start escrow price', () => {
        const now = 1_000_000;
        const m = (seq: number, text: string) => ({ id: String(seq), seq, mine: false, text, at: now - 10, hasLink: false });
        expect(latestProposal([m(1, 'Proposal: 0 GRAM, valid 6h')], now)).toBeNull();
    });
});

describe('part 20: expired trades still holding funds say so', () => {
    const a = (s: string) => ({ toRawString: () => s });
    it('an expired, unclosed deal says deposits are not yet returned', () => {
        const t = tradeFromChain({ c: { address: a('0:d') }, st: { kind: 'deal', s: { cfg: { seller: a('0:s'), buyer: a('0:b'), nft: a('0:n'), price: 1n, expiry: 10n }, sellerDeposited: true, buyerPaid: false, closed: false, nftTo: null } } }, 100);
        expect(t.stage).toBe('Expired, deposits not yet returned');
    });
});

describe('part 20: chat sign-in is safe on bad data and cleans up', () => {
    it('a malformed wallet address cannot crash the screen', () => {
        // sameAddr parses both inside try/catch (item 67 review D16, merged with part 20).
        expect(chat).toMatch(/const sameAddr = \(a: string, b: string\) => \{ try \{ return Address\.parse\(a\)\.equals\(Address\.parse\(b\)\); \} catch \{ return false; \} \};/);
        expect(chat).toMatch(/const sameWallet = !!me && !!auth\.wallet && sameAddr\(me, auth\.wallet\);/);
    });
    it('the wallet-list listener is removed on every outcome', () => {
        expect((chat.match(/if \(stopModal\) \(stopModal as \(\) => void\)\(\);/g) || []).length).toBe(2);
        expect(chat).not.toMatch(/const stop = tc\.onModalStateChange/);
    });
    it('a cancelled sign-in says the trading wallet was disconnected', () => {
        expect(chat).toMatch(/if \(tc\.connected\) \{ wasConnected = true; await tc\.disconnect\(\); \}/);
        expect(chat).toMatch(/Your wallet was disconnected for this: connect it again to trade\./);
    });
});

describe('part 20 debate: chat sign-in keeps only the wallet that signed', () => {
    const src = chat;
    it('compares the server wallet with the signing wallet before signing in', () => {
        const i = src.indexOf('chatApi().link(wallet.account.address');
        const j = src.indexOf("setAuth({ state: 'in', wallet: r.wallet", i);
        const between = src.slice(i, j);
        expect(between).toMatch(/Address\.parse\(r\.wallet\)\.equals\(Address\.parse\(wallet\.account\.address\)\)/);
        expect(between).toContain("throw new Error('wallet-mismatch')");
    });
    it('explains a mismatch in plain words', () => {
        expect(signInErrorText(new Error('wallet-mismatch'))).toMatch(/different wallet/);
    });
});
