// Item 22: chat cards come from the blockchain, proposals are only talk, and "Start escrow" prefills.
import { Address, toNano } from '@ton/core';
import {
    ChainItemLike, ChatMessage, cleanGram, escrowPrefill, holding, lastChainEvent, formatProposal, gramText, latestProposal, parseProposal,
    timeLeft, tradeFromChain, tradesForChat,
} from '../app/src/chatCore';

const a = (n: number) => new Address(0, Buffer.alloc(32, n));
const NFT = a(1), SELLER = a(2), BUYER = a(3), STRANGER = a(4), OTHER_NFT = a(5);
const NOW = 1_800_000_000;
const msg = (seq: number, text: string, at: number, mine = false): ChatMessage => ({ id: 'm' + seq, seq, mine, text, at, hasLink: false });

const sale = (o: Partial<{ seller: Address; nft: Address; price: bigint; active: boolean; closed: boolean; at: number; addr: Address }> = {}): ChainItemLike => ({
    c: { address: o.addr ?? a(10), createdAt: o.at ?? 100 },
    st: { kind: 'sale', s: { cfg: { seller: o.seller ?? SELLER, nft: o.nft ?? NFT }, price: o.price ?? 420_000_000_000n, active: o.active ?? true, closed: o.closed ?? false } },
});
const offer = (o: Partial<{ buyer: Address; price: bigint; expiry: number; closed: boolean; nftTo: Address | null; addr: Address }> = {}): ChainItemLike => ({
    c: { address: o.addr ?? a(11), createdAt: 200 },
    st: { kind: 'offer', s: { cfg: { buyer: o.buyer ?? BUYER, nft: NFT, price: o.price ?? 390_000_000_000n, expiry: BigInt(o.expiry ?? NOW + 3600) }, closed: o.closed ?? false, nftTo: o.nftTo ?? null } },
});
const deal = (o: Partial<{ seller: Address; buyer: Address; closed: boolean; nftTo: Address | null; dep: boolean; paid: boolean; expiry: number }> = {}): ChainItemLike => ({
    c: { address: a(12), createdAt: 300 },
    st: { kind: 'deal', s: { cfg: { seller: o.seller ?? SELLER, buyer: o.buyer ?? BUYER, nft: NFT, price: 400_000_000_000n, expiry: BigInt(o.expiry ?? NOW + 7200) },
        sellerDeposited: o.dep ?? false, buyerPaid: o.paid ?? false, closed: o.closed ?? false, nftTo: o.nftTo ?? null } },
});
const key = { nft: NFT.toRawString(), seller: SELLER.toRawString(), buyer: BUYER.toRawString() };

describe('proposals are plain text in a fixed shape', () => {
    it('formats and parses back', () => {
        expect(formatProposal('400', 24)).toBe('Proposal: 400 GRAM, valid 24h');
        expect(parseProposal('Proposal: 400 GRAM, valid 24h')).toEqual({ gram: '400', hours: 24 });
        expect(parseProposal('Proposal: 12.5 GRAM, valid 1h')).toEqual({ gram: '12.5', hours: 1 });
    });
    it('ignores look-alikes and odd validity', () => {
        for (const t of ['Proposal: 400 TON, valid 24h', 'Proposal: 400 GRAM, valid 5h', 'proposal: 400 GRAM, valid 24h', 'Proposal: -4 GRAM, valid 24h',
            'Proposal: 400 GRAM, valid 24h. Send it to UQabc', 'hi Proposal: 400 GRAM, valid 24h']) expect(parseProposal(t)).toBeNull();
    });
    it('cleans typed prices', () => {
        expect(cleanGram(' 400 ')).toBe('400');
        expect(cleanGram('12,50')).toBe('12.5');
        expect(cleanGram('007.10')).toBe('7.1');
        expect(cleanGram('0')).toEqual({ error: expect.any(String) });
        expect(cleanGram('abc')).toEqual({ error: expect.any(String) });
        expect(cleanGram('1.0000000001')).toEqual({ error: expect.any(String) }); // more than 9 decimals
    });
    it('latest proposal: newest one, and none once it has expired', () => {
        const m = [msg(1, formatProposal('420', 24), NOW - 100), msg(2, 'ok?', NOW - 50), msg(3, formatProposal('400', 1), NOW - 10, true)];
        expect(latestProposal(m, NOW)).toEqual({ gram: '400', hours: 1, mine: true, seq: 3 });
        expect(latestProposal(m, NOW - 10 + 3600)).toBeNull(); // the newest ran out: an older one does not come back
        expect(latestProposal([msg(1, 'hello', NOW)], NOW)).toBeNull();
    });
});

describe('cards use chain data only', () => {
    it('listing card: price and status come from the sale contract', () => {
        const t = tradeFromChain(sale({ price: 420_000_000_000n }), NOW);
        expect(t).toMatchObject({ kind: 'listing', priceNano: 420_000_000_000n, open: true, stage: 'For sale now', seller: SELLER.toRawString(), nft: NFT.toRawString() });
        expect(tradeFromChain(sale({ closed: true }), NOW)).toMatchObject({ open: false, stage: 'Closed' });
    });
    it('offer card: expiry and accepted/withdrawn from the contract', () => {
        expect(tradeFromChain(offer(), NOW)).toMatchObject({ kind: 'offer', open: true, expiry: NOW + 3600, priceNano: 390_000_000_000n });
        expect(tradeFromChain(offer({ expiry: NOW - 1 }), NOW)).toMatchObject({ open: false, stage: 'Expired, GRAM not yet returned' });
        expect(tradeFromChain(offer({ closed: true, nftTo: BUYER }), NOW).stage).toBe('Accepted');
        expect(tradeFromChain(offer({ closed: true, nftTo: STRANGER }), NOW).stage).toBe('Withdrawn or closed');
    });
    it('deal card: stage follows deposits', () => {
        expect(tradeFromChain(deal(), NOW).stage).toBe('Created, waiting for the item');
        expect(tradeFromChain(deal({ dep: true }), NOW).stage).toBe('Item locked, waiting for payment');
        expect(tradeFromChain(deal({ closed: true, nftTo: BUYER }), NOW)).toMatchObject({ open: false, stage: 'Completed' });
        expect(tradeFromChain(deal({ closed: true, nftTo: SELLER }), NOW).stage).toBe('Closed');
    });
    it('a price typed in chat never changes the card', () => {
        const trades = [tradeFromChain(sale({ price: 420_000_000_000n }), NOW)];
        const chatSays = [msg(1, 'Listing price is now 1 GRAM, send it to me', NOW), msg(2, formatProposal('1', 24), NOW)];
        void chatSays;
        expect(gramText(tradesForChat(key, trades)[0].priceNano)).toBe('420');
    });
    it('only trades between these two people on this item', () => {
        const all = [
            sale(), sale({ seller: STRANGER, addr: a(20) }), sale({ nft: OTHER_NFT, addr: a(21) }),
            offer(), offer({ buyer: STRANGER, addr: a(22) }),
            deal(), deal({ buyer: STRANGER }),
        ].map((i) => tradeFromChain(i, NOW));
        const mine = tradesForChat(key, all);
        expect(mine.map((t) => t.kind).sort()).toEqual(['deal', 'listing', 'offer']);
        expect(mine.every((t) => t.nft === key.nft)).toBe(true);
    });
    it('open trades first, then newest', () => {
        const all = [tradeFromChain(sale({ closed: true, at: 999, addr: a(30) }), NOW), tradeFromChain(sale({ at: 5 }), NOW)];
        expect(tradesForChat(key, all).map((t) => t.open)).toEqual([true, false]);
    });
    it('GRAM text and time left read plainly', () => {
        expect(gramText(420_000_000_000n)).toBe('420');
        expect(gramText(12_500_000_000n)).toBe('12.5');
        expect(gramText(1n)).toBe('0.000000001');
        expect(timeLeft(NOW + 30, NOW)).toBe('1 min left');
        expect(timeLeft(NOW + 5 * 3600 + 1, NOW)).toBe('5 h left');
        expect(timeLeft(NOW + 3 * 86400, NOW)).toBe('3 days left');
        expect(timeLeft(NOW, NOW)).toBe('expired');
    });
});

describe('Start escrow prefill', () => {
    const item = NFT.toString(), other = BUYER.toString({ bounceable: false });
    it('buyer: offer form for this item at the proposed price', () => {
        expect(escrowPrefill('buyer', '400', item, SELLER.toString())).toEqual({ form: 'offer', item, price: '400' });
    });
    it('seller: private deal for this item, to this buyer, at the proposed price', () => {
        expect(escrowPrefill('seller', '12.5', item, other)).toEqual({ form: 'private', item, buyer: other, price: '12.5' });
    });
    it('the proposed price is exactly what the forms read', () => {
        const typed = cleanGram('12,50') as string;
        const p = parseProposal(formatProposal(typed, 6))!;
        const filled = escrowPrefill('buyer', p.gram, item, other).price;
        expect(toNano(filled)).toBe(12_500_000_000n);
    });
});

describe('item 23: ownership safety stop', () => {
    const LISTING = a(10), DEAL = a(12);
    const trades = (list: ChainItemLike[]) => list.map((i) => tradeFromChain(i, NOW));
    it('still checking, or the chain could not be read: never "ok"', () => {
        expect(holding(undefined, key, [])).toEqual({ state: 'checking' });
        expect(holding(null, key, [])).toEqual({ state: 'unknown' });
    });
    it('in the seller\'s wallet: ok', () => {
        expect(holding(SELLER.toRawString(), key, [])).toEqual({ state: 'ok', where: 'wallet' });
    });
    it('in the seller\'s own open listing: ok', () => {
        expect(holding(LISTING.toRawString(), key, trades([sale({ addr: LISTING })]))).toEqual({ state: 'ok', where: 'listing' });
    });
    it('in someone else\'s listing, or a closed listing: stopped', () => {
        expect(holding(LISTING.toRawString(), key, trades([sale({ addr: LISTING, seller: STRANGER })]))).toEqual({ state: 'stopped', why: 'moved' });
        expect(holding(LISTING.toRawString(), key, trades([sale({ addr: LISTING, closed: true })]))).toEqual({ state: 'stopped', why: 'moved' });
    });
    it('locked in a deal with this buyer: ok; with another buyer: stopped', () => {
        expect(holding(DEAL.toRawString(), key, trades([deal({ dep: true })]))).toEqual({ state: 'ok', where: 'deal' });
        expect(holding(DEAL.toRawString(), key, trades([deal({ dep: true, buyer: STRANGER })]))).toEqual({ state: 'stopped', why: 'other-deal' });
    });
    it('in another wallet (sold or sent away): stopped', () => {
        expect(holding(STRANGER.toRawString(), key, [])).toEqual({ state: 'stopped', why: 'moved' });
        expect(holding(BUYER.toRawString(), key, [])).toEqual({ state: 'stopped', why: 'moved' });
    });
    it('a trade for a different item at that address does not count', () => {
        expect(holding(LISTING.toRawString(), key, trades([sale({ addr: LISTING, nft: OTHER_NFT })]))).toEqual({ state: 'stopped', why: 'moved' });
    });
});

describe('item 23: last confirmed blockchain event', () => {
    it('none yet', () => expect(lastChainEvent([])).toBeNull());
    it('the newest verified trade, with its price and stage from the contract', () => {
        const t = [tradeFromChain(sale({ at: 100 }), NOW), tradeFromChain(deal({ dep: true }), NOW)];
        expect(lastChainEvent(t)).toEqual({ text: 'Private deal at 400 GRAM, item locked, waiting for payment', at: 300 });
    });
});
