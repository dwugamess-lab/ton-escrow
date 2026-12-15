// AI security review, part 16 (app/src/ui/common.tsx + Market.tsx): fixes pinned by source checks.
import path from 'path';
import { readFileSync } from 'fs';

const src = (f: string) => readFileSync(path.join(__dirname, '..', 'app/src', f), 'utf8');
const common = src('ui/common.tsx');
const market = src('ui/Market.tsx');
const chain = src('chain.ts');
const sell = src('ui/Sell.tsx');
const myTrades = src('ui/MyTrades.tsx');
const app = src('App.tsx');

describe('part 16: "Twinseal-verified" comes from an explicit flag', () => {
    it('TxItem carries verified, and the sheet needs it to be true', () => {
        expect(chain).toMatch(/export interface TxItem \{ name: string; collection: string; address: string; verified\?: boolean \}/);
        expect(common).toMatch(/const unverified = !!m\.item && \(m\.item\.verified !== true \|\| \/unverified\|unknown\/i\.test\(m\.item\.collection\)\);/);
    });
    it('every place that builds an item sets the flag from its own check', () => {
        expect(market).toMatch(/address: s\.cfg\.nft\.toString\(\), verified: !!v\?\.ok \}/);
        expect(market).toMatch(/address: nft\.toString\(\), verified: !!c\.name \}/);
        expect(myTrades).toMatch(/address: s\.cfg\.nft\.toString\(\), verified: !!v\?\.ok \}/);
        expect((sell.match(/address: picked\.address\.toString\(\), verified: picked\.vetted \}/g) || []).length).toBe(2);
        expect(chain).toMatch(/verified: !!c\.collection && !!c\.name \};/);
        // no item literal without the flag
        for (const s of [market, myTrades, sell]) expect(s).not.toMatch(/address: [^}]*\.toString\(\) \},/);
    });
});

describe('part 16: the pre-sign sheet', () => {
    it('short ("plain") sheets still show the full address the wallet sends to', () => {
        expect(common).toMatch(/\{!nftMove && <AddrBlock title=\{m\.dest\?\.title \?\? 'Sent to this address'\}/);
        expect(common).not.toMatch(/!m\.plain && nftMove/);
        expect(common).not.toMatch(/!m\.plain && !nftMove && <AddrBlock title=\{m\.dest/);
    });
    it('a move without an item card still shows where the item moves to', () => {
        expect(common).toMatch(/\{!nftMove && m\.moveTo && <AddrBlock title="Where the item moves to"/);
    });
    it('each message gets a fresh sheet (tick boxes never carry over)', () => {
        expect(common).toMatch(/<ConfirmSheet key=\{`\$\{pending\.address\}\|\$\{pending\.amount\}\|\$\{pending\.payload \?\? ''\}`\}/);
    });
});

describe('part 16: sending', () => {
    it('one wallet request at a time', () => {
        expect(common).toMatch(/if \(!pending \|\| busy\.current\) return;/);
        expect(common).toMatch(/try \{ await send\(m\); \} finally \{ busy\.current = false; \}/);
    });
    it('a new request stops the old status checks, and they re-check after every wait', () => {
        expect(common).toMatch(/const request = \(m: TxMessage\) => \{ poll\.current\+\+;/);
        expect(common).toMatch(/const r = await checkDelivery\(dest, from, sentAt, m\.payload\)\.catch\(\(\) => null\);\n\s+if \(id !== poll\.current\) break;/);
    });
    it('keeps checking quietly after "still waiting" until the wallet deadline has passed', () => {
        expect(common).toMatch(/validUntil: sentAt \+ 300/);
        expect(common).toMatch(/for \(let i = 0; i < 84 && id === poll\.current; i\+\+\)/); // 84 x 4 s = 336 s > 300 s
        expect(common).toMatch(/if \(i === 24 && from\) \{\n\s+setStatus\(\{ state: 'slow'/);
    });
    it('names that fail to load are tried again', () => {
        expect(common).toMatch(/\}, \(\) => \{ if \(live && left > 0\) timer = setTimeout\(\(\) => load\(left - 1\), 4000\); \}\);/);
    });
});

describe('part 16: market checks', () => {
    it('a check that failed because of the network is retried on the next refresh, a few times', () => {
        expect(market).toMatch(/export const RETRY_LABELS = \/\^\(Could not verify\|Could not read fee terms\|Collection does not confirm this item\)\/;/);
        expect(market).toMatch(/export const MAX_CHECK_RETRIES = 3;/);
        expect(market).toMatch(/\}, \[sales\.map\(\(s\) => s\.c\.address\.toString\(\)\)\.join\(','\), round\]\);/);
        expect(market).toMatch(/if \(running\.current\.has\(k\)\) return;/);
        expect(app).toMatch(/useChecks\(ready \? sales : \[\], updated\)/);
    });
    it('the retry labels match what verifyItem returns for network trouble', () => {
        const re = /^(Could not verify|Could not read fee terms|Collection does not confirm this item)/;
        for (const l of ['Could not verify (network error), try again later', 'Could not read fee terms', 'Collection does not confirm this item']) {
            expect(chain).toContain(`label: '${l}'`);
            expect(re.test(l)).toBe(true);
        }
        for (const l of ['Unlisted collection, not verified', 'Not a recognised NFT', 'Trade names a different collection', 'Fee terms do not match this collection']) expect(re.test(l)).toBe(false);
    });
    it('a failed domain or collection lookup shows a message instead of nothing', () => {
        expect(market).toMatch(/checkDomainNow\(s\.cfg\.nft\)\.catch\(\(\) => null\)/);
        expect(market).toMatch(/Couldn't check this domain right now\. Nothing was sent\./);
        expect(market).toMatch(/catch \{ c = \{ collection: null, name: null \}; \}/);
    });
});
