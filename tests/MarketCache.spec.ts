import path from 'path';
// Use the same copy of @ton/core as the app code (app/node_modules when installed), so the
// addresses built here are the same kind of object the app's generated code expects.
const core: typeof import('@ton/core') = require(require.resolve('@ton/core', { paths: [path.join(__dirname, '../app/src')] }));
const { Address, contractAddress, toNano } = core;
type Address = import('@ton/core').Address;
import { Sale, SaleState } from '../app/src/contracts/Marketplace_Sale';
import { cacheKey, decodeSnapshot, encodeSnapshot, CachedItem } from '../app/src/marketCache';

// 13 Dec 2026: the app keeps the last visit's market on the device and shows it at once while it
// reads the chain again. The copy is for display only; these tests check that it comes back
// exactly as saved and that a copy from somewhere else, or a changed one, is refused.
const REG = Address.parse('EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3');
const OTHER_REG = Address.parse('EQDgx_VvK8KsGBJ3w3safD1H8DPZp-uwK7gHbEanMwoW2_mR');
const a = (n: number) => new Address(0, Buffer.alloc(32, n));

async function sale(id: bigint, closed: boolean, registry = REG): Promise<CachedItem> {
    const cfg = { $$type: 'SaleConfig' as const, seller: a(1), nft: a(2 + Number(id)), collection: a(3), price: toNano('12.5'), feeBps: 0n, royaltyBps: 0n, royaltyAddr: a(4), feeWallet: a(5), maxPrice: toNano('500') };
    const s: SaleState = { $$type: 'SaleState', registry, id, cfg, deployed: true, active: !closed, closed, nftTo: closed ? a(9) : null, price: toNano('12.5') };
    const address = contractAddress(0, await Sale.init(registry, id, cfg));
    return { c: { kind: 'sale', address, createdAt: 1765600000 + Number(id) }, st: { kind: 'sale', s } };
}

describe('market snapshot on the device', () => {
    it('comes back exactly as saved: trades, names, pictures and scan position', async () => {
        const items = [await sale(1n, false), await sale(2n, true)];
        const names = new Map([[items[0].st.s.cfg.nft.toRawString(), '@alangesohne']]);
        const images = new Map([[items[1].st.s.cfg.nft.toRawString(), 'https://nft.fragment.com/gift/plushpepe-1081.webp']]);
        const text = encodeSnapshot({ items, names, images, savedAt: 123, newestLt: '61000000000001' }, 'mainnet', REG);
        const back = await decodeSnapshot(text, 'mainnet', REG);
        expect(back).not.toBeNull();
        expect(back!.items).toHaveLength(2);
        expect(back!.items[0].c.address.equals(items[0].c.address)).toBe(true);
        expect(back!.items[0].c.createdAt).toBe(items[0].c.createdAt);
        const s0 = back!.items[0].st.s as SaleState;
        expect(s0.price).toBe(toNano('12.5'));
        expect(s0.active).toBe(true);
        expect((back!.items[1].st.s as SaleState).nftTo!.equals(a(9))).toBe(true);
        expect(back!.names.get(items[0].st.s.cfg.nft.toRawString())).toBe('@alangesohne');
        expect(back!.images.size).toBe(1);
        expect(back!.newestLt).toBe('61000000000001');
        expect(back!.savedAt).toBe(123);
    });

    it('is ignored for another network or another registry', async () => {
        const text = encodeSnapshot({ items: [await sale(1n, false)], names: new Map(), images: new Map(), savedAt: 1, newestLt: null }, 'mainnet', REG);
        expect(await decodeSnapshot(text, 'testnet', REG)).toBeNull();
        expect(await decodeSnapshot(text, 'mainnet', OTHER_REG)).toBeNull();
        expect(cacheKey('mainnet')).not.toBe(cacheKey('testnet'));
    });

    it('leaves out a trade whose address is not the one our registry derives', async () => {
        const good = await sale(1n, false);
        const fake = { ...(await sale(2n, false)), c: { kind: 'sale' as const, address: a(77) } };
        const foreign = await sale(3n, false, OTHER_REG); // a trade of another registry
        const text = encodeSnapshot({ items: [good, fake, foreign], names: new Map(), images: new Map(), savedAt: 1, newestLt: null }, 'mainnet', REG);
        const back = await decodeSnapshot(text, 'mainnet', REG);
        expect(back!.items.map((i) => i.c.address.toRawString())).toEqual([good.c.address.toRawString()]);
    });

    it('survives damaged storage without crashing', async () => {
        expect(await decodeSnapshot(null, 'mainnet', REG)).toBeNull();
        expect(await decodeSnapshot('{not json', 'mainnet', REG)).toBeNull();
        expect(await decodeSnapshot(JSON.stringify({ v: 2, network: 'mainnet', registry: REG.toRawString(), items: [{ k: 'sale', a: 'x', s: '!!' }], newestLt: 'abc' }), 'mainnet', REG))
            .toEqual({ items: [], names: new Map(), images: new Map(), savedAt: 0, newestLt: null, gaps: [] });
    });
});
