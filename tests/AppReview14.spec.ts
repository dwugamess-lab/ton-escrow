// Eight-AI review, part 14 (Mini App core): .ton date check, saved market copy, hidden characters, owner page.
import path from 'path';
import { readFileSync } from 'fs';
const core: typeof import('@ton/core') = require(require.resolve('@ton/core', { paths: [path.join(__dirname, '../app/src')] }));
const { Address, contractAddress, toNano } = core;
import { Sale, SaleState } from '../app/src/contracts/Marketplace_Sale';
import { decodeSnapshot, encodeSnapshot, readGaps, CachedItem } from '../app/src/marketCache';
import { domainTradeCheck, DNS_ONE_YEAR } from '../app/src/tonDomains';
import { plainLabel, stripHidden, cutChars } from '../app/src/labelText';
import { giftOriginText, walletExposure } from '../app/src/privacy';

const REG = Address.parse('EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3');
const a = (n: number) => new Address(0, Buffer.alloc(32, n));
const src = (p: string) => readFileSync(path.join(__dirname, '..', p), 'utf8');
async function sale(id: bigint): Promise<CachedItem> {
    const cfg = { $$type: 'SaleConfig' as const, seller: a(1), nft: a(2 + Number(id)), collection: a(3), price: toNano('2'), feeBps: 0n, royaltyBps: 0n, royaltyAddr: a(4), feeWallet: a(5), maxPrice: toNano('500') };
    const s: SaleState = { $$type: 'SaleState', registry: REG, id, cfg, deployed: true, active: true, closed: false, nftTo: null, price: toNano('2') };
    return { c: { kind: 'sale', address: contractAddress(0, await Sale.init(REG, id, cfg)), createdAt: 1 }, st: { kind: 'sale', s } };
}

describe('part 14: .ton date check fails closed on odd times', () => {
    const now = 1_800_000_000;
    const fresh = { lastFillUp: now - 10 * 86_400, inAuction: false };
    it('a fresh domain still passes', () => { expect(domainTradeCheck(fresh, now).ok).toBe(true); });
    it('NaN or Infinity in now or the deadline never passes', () => {
        expect(domainTradeCheck(fresh, NaN).ok).toBe(false);
        expect(domainTradeCheck(fresh, now, NaN).ok).toBe(false);
        expect(domainTradeCheck(fresh, now, Infinity).ok).toBe(false);
    });
    it('a renewal date in the future is treated as unreadable', () => {
        const r = domainTradeCheck({ lastFillUp: now + 30 * 86_400, inAuction: false }, now);
        expect(r.ok).toBe(false);
        expect(r.ok ? null : r.expiresAt).toBeNull();
    });
    it('a deadline past the renewal still fails', () => {
        expect(domainTradeCheck(fresh, now, now + DNS_ONE_YEAR).ok).toBe(false);
    });
});

describe('part 14: the saved market copy never loses trades', () => {
    const snap = (items: CachedItem[]) => ({ items, names: new Map<string, string>(), images: new Map<string, string>(), savedAt: 5, newestLt: '61000000000001', gaps: [] });
    it('keeps the scan point when every trade comes back', async () => {
        const back = await decodeSnapshot(encodeSnapshot(snap([await sale(1n), await sale(2n)]), 'mainnet', REG), 'mainnet', REG);
        expect(back!.newestLt).toBe('61000000000001');
    });
    it('a damaged or changed entry drops the scan point (full read next time)', async () => {
        const j = JSON.parse(encodeSnapshot(snap([await sale(1n), await sale(2n)]), 'mainnet', REG));
        j.items[1].s = JSON.parse(encodeSnapshot(snap([await sale(3n)]), 'mainnet', REG)).items[0].s;
        const back = await decodeSnapshot(JSON.stringify(j), 'mainnet', REG);
        expect(back!.items).toHaveLength(1);
        expect(back!.newestLt).toBeNull();
        expect(back!.gaps).toEqual([]);
    });
    it('more trades than it can keep: no scan point is saved', async () => {
        const one = await sale(1n);
        const many = Array.from({ length: 3001 }, () => one);
        const j = JSON.parse(encodeSnapshot(snap(many), 'mainnet', REG));
        expect(j.newestLt).toBeNull();
    });
    it('a duplicate entry is kept once; huge scan points and future save times are refused', async () => {
        const j = JSON.parse(encodeSnapshot(snap([await sale(1n)]), 'mainnet', REG));
        j.items.push(j.items[0]);
        j.savedAt = Date.now() + 10 ** 9;
        let back = await decodeSnapshot(JSON.stringify(j), 'mainnet', REG);
        expect(back!.items).toHaveLength(1);
        expect(back!.savedAt).toBeLessThanOrEqual(Date.now());
        j.newestLt = '9'.repeat(40);
        back = await decodeSnapshot(JSON.stringify(j), 'mainnet', REG);
        expect(back!.newestLt).toBeNull();
    });
    it('label lists are capped and odd entries dropped', async () => {
        const j = JSON.parse(encodeSnapshot(snap([await sale(1n)]), 'mainnet', REG));
        const nft = (await sale(1n)).st.s.cfg.nft.toRawString();
        j.names = [[nft, 'x'.repeat(301)], ['k'.repeat(81), 'y'], [a(77).toRawString(), 'not ours'], [nft, 'fine']];
        j.images = [[a(77).toRawString(), 'https://nft.fragment.com/gift/plushpepe-1081.webp']];
        const back = await decodeSnapshot(JSON.stringify(j), 'mainnet', REG);
        expect([...back!.names.entries()]).toEqual([[nft, 'fine']]);
        expect(back!.images.size).toBe(0);
    });
    it('a scan gap must end below where it starts', () => {
        const hash = 'A'.repeat(43) + '=';
        expect(readGaps([{ lt: '100', hash, stop: '50' }])).toHaveLength(1);
        expect(readGaps([{ lt: '100', hash, stop: '100' }])).toBeNull();
        expect(readGaps([{ lt: '100', hash, stop: '150' }])).toBeNull();
    });
});

describe('part 14: more invisible characters stripped, emoji never cut in half', () => {
    it('strips Hangul fillers, grapheme joiner, braille blank, tags and invisible operators', () => {
        for (const c of ['ㅤ', 'ᅟ', 'ᅠ', 'ﾠ', '͏', '⠀', '⁪', '⁯', '\u{E0041}', '\u{E007F}']) {
            expect(stripHidden(`a${c}b`)).toBe('ab');
        }
        expect(stripHidden('Plush Pepe #1')).toBe('Plush Pepe #1');
        expect(stripHidden('🐸 frog')).toBe('🐸 frog');
    });
    it('cuts by whole characters', () => {
        expect(cutChars('ab🐸', 3)).toBe('ab🐸');
        expect(cutChars('ab🐸c', 3)).toBe('ab🐸');
        const long = '🐸'.repeat(70);
        expect(plainLabel(long)).toBe('🐸'.repeat(60));
        expect(plainLabel(long).includes('�')).toBe(false);
    });
    it('gift and wallet notes use the same cleaning', () => {
        expect(giftOriginText({ description: 'Gifted by AㅤB to C' })).toBe('Gifted by AB to C');
        const e = walletExposure([{ collection: null, name: '🐸'.repeat(50), giftOrigin: 'x' }]);
        expect(e!.gifts[0].endsWith('…')).toBe(true);
        expect(/[\uD800-\uDBFF]…$/.test(e!.gifts[0])).toBe(false);
    });
});

describe('part 14: owner page warns when the chain differs from the build', () => {
    it('compares chain owner and fee wallet with the built-in ones', () => {
        const app = src('app/src/App.tsx');
        expect(app).toMatch(/DEPLOY_OWNER && !cfg\.owner\.equals\(DEPLOY_OWNER\)/);
        expect(app).toMatch(/DEPLOY_FEE_WALLET && !cfg\.feeWallet\.equals\(DEPLOY_FEE_WALLET\)/);
    });
});
