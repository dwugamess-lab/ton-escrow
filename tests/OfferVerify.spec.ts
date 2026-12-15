// Security review, 13 Dec 2026: an offer must never show a fake item as "Twinseal-verified".
// Anyone can deploy an NFT whose get_nft_data CLAIMS a known collection (e.g. a fake "@durov" naming
// Telegram Usernames). Only a collection that confirms the item (get_nft_address_by_index) counts.
// app/src/chain.ts reads Vite settings at import time, so these checks read the source.
import { readFileSync } from 'fs';

const root = __dirname + '/..';
const src = (p: string) => readFileSync(`${root}/${p}`, 'utf8');
const body = (s: string, start: string) => { const i = s.indexOf(start); expect(i).toBeGreaterThanOrEqual(0); return s.slice(i, s.indexOf('\n}\n', i)); };

describe('offers on items that claim a known collection', () => {
    const chain = src('app/src/chain.ts');

    it('confirmedCollection names a collection only after the collection confirms the item', () => {
        const f = body(chain, 'export async function confirmedCollection');
        expect(f).toContain('nftBelongsTo(nft, info)');
        expect(f).toMatch(/\(await nftBelongsTo\(nft, info\)\) \? known : null/);
    });

    it('the confirm sheet for deposits (describeNft) uses the confirmed name, never the claim', () => {
        const f = body(chain, 'export async function describeNft');
        expect(f).toContain('confirmedCollection(nft)');
        expect(f).not.toContain('knownCollectionName');
    });

    it('OfferForm checks the item before review and offers on its real collection', () => {
        const f = body(src('app/src/ui/Market.tsx'), 'export function OfferForm');
        expect(f).toContain('await confirmedCollection(nft)');
        expect(f).toContain('txCreateOffer(nft, c.collection,');
        expect(f).not.toMatch(/knownCollectionName\(collection\)/);
        // anything not confirmed carries the word "Unverified", which makes the confirm sheet demand the extra tick
        expect(f).toMatch(/c\.name \?\? \(.*'Unverified collection'/);
    });

    it('Make an offer (any item) marks it verified only when the collection confirms it', () => {
        const f = body(src('app/src/App.tsx'), 'function AnyOffer');
        expect(f).toContain('await confirmedCollection(nft)');
        expect(f).toContain('verified: !!c.name');
        expect(f).toContain('{!found.verified &&');
        expect(f).not.toContain('nftData(nft)');
    });

    it('the confirm sheet treats any "Unverified" label as needing the extra tick', () => {
        expect(src('app/src/ui/common.tsx')).toContain("/unverified|unknown/i.test(m.item.collection)");
    });
});

describe('signing screens never pick up the wrong listing or a last-second price (security review, 13 Dec 2026)', () => {
    it('Sell step 4 locks the item only into the listing made in this flow, and shows its price', () => {
        const sell = src('app/src/ui/Sell.tsx');
        const find = sell.slice(sell.indexOf('const listing = items.filter'), sell.indexOf('const live ='));
        expect(find).toContain('i.st.s.price === priceN');
        expect(find).toContain('startedAt - 1800'); // 8-AI review part 17: wider slack, older listings excluded by the list taken at signature 1
        expect(find).toContain('!before.has(');
        expect(sell).toContain("['Listing price (buyers pay this)'");
        expect(sell).toContain('lockMsg(picked, meA!, listing.c.address, priceN)');
        expect(src('app/src/ui/MyTrades.tsx')).toContain('lockMsg({ address: s.cfg.nft, name: n }, meA, i.c.address, s.price)');
    });

    it('chat Start escrow ignores flagged proposals, waits after a price change, and warns above the listing', () => {
        const chat = src('app/src/ui/Chat.tsx');
        expect(chat).toContain('latestProposal(usable(shown))');
        expect(chat).toContain('const usable = (list: typeof shown) => list.filter(usableForDeals);');
        expect(chat).toContain('disabled={!escrowReady || tapCheck || !!pinErr}');
        expect(chat).toContain('if (pinErr) { setNote(pinErr); return; }');
        expect(chat).toContain("hold.state !== 'ok' || !escrowReady) return;");
        expect(chat).toContain('That is more than the listed price');
    });
});

