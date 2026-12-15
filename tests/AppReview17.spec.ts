// AI security review, part 17 (app/src/ui/Sell.tsx, Picker.tsx, MyTrades.tsx 1-49): fixes pinned by source checks.
import path from 'path';
import { readFileSync } from 'fs';

const src = (f: string) => readFileSync(path.join(__dirname, '..', 'app/src', f), 'utf8');
const sell = src('ui/Sell.tsx');
const picker = src('ui/Picker.tsx');
const myTrades = src('ui/MyTrades.tsx');
const privacy = src('ui/Privacy.tsx');

describe('part 17: signature 2 locks only into the listing made in this flow', () => {
    it('listings that existed at signature 1 are recorded and excluded', () => {
        expect(sell).toMatch(/setBefore\(new Set\(items\.filter\(\(i\) => i\.st\.kind === 'sale' && i\.st\.s\.cfg\.nft\.equals\(picked\.address\)\)/);
        expect(sell).toMatch(/!before\.has\(i\.c\.address\.toRawString\(\)\)/);
    });
    it('a listing with no known creation time is never matched, newest wins', () => {
        expect(sell).toMatch(/i\.c\.createdAt !== undefined && i\.c\.createdAt >= startedAt - 1800/);
        expect(sell).not.toMatch(/createdAt === undefined \|\|/);
        expect(sell).toMatch(/\.sort\(\(a, b\) => \(b\.c\.createdAt \?\? 0\) - \(a\.c\.createdAt \?\? 0\)\)\[0\]/);
    });
    it('a failed lock-step read shows a message instead of a dead button', () => {
        expect(sell).toMatch(/try \{ m = await lockMsg\(picked, meA!, listing\.c\.address, priceN\); \}\s*catch \{ setLockErr\("Couldn't prepare signature 2/);
        expect(sell).toMatch(/Didn't sign it\? Go back/);
    });
    it('no state change during render', () => {
        expect(sell).not.toMatch(/if \(!picked\) \{ setStep\('pick'\); return null; \}/);
        expect(sell).toMatch(/function BackToPick/);
    });
});

describe('part 17: the review step fails closed', () => {
    it('an unreadable .ton domain state blocks Start and offers Try again', () => {
        expect(sell).toMatch(/dom === null \? <div className="warnc small stack">Couldn't check this domain's renewal and auction state/);
        expect(sell).toMatch(/isDomain && \(!dom \|\| dom\.inAuction\)/);
    });
    it('an unreadable top-up is said, not shown as zero', () => {
        expect(sell).toMatch(/setTopUp\(0n\); setTopUpUnknown\(true\)/);
        expect(sell).toMatch(/Couldn't check Telegram's 1 GRAM rule right now/);
    });
    it('late answers for another item or wallet are dropped', () => {
        expect(sell).toMatch(/telemintTopUp\(picked\.address\)\.then\(\(v\) => \{ if \(live\) setTopUp\(v\); \}\)/);
        expect(sell).toMatch(/return \(\) => \{ live = false; \};\n    \}, \[picked\.address\.toString\(\), me, attempt\]\);/);
    });
    it('an item with no collection explains why Start is off', () => {
        expect(sell).toMatch(/disabled=\{!picked\.collection \|\| topUp === null/);
    });
});

describe('part 17: the gift warning cannot be skipped while it loads', () => {
    it('both sell screens wait for the lookup', () => {
        expect(privacy).toMatch(/export function useGiftOriginCheck/);
        expect(sell).toMatch(/disabled=\{!picked \|\| originLoading \|\|/);
        expect(sell).toMatch(/if \(originLoading\) return setErr\('Still checking this item/);
        expect(sell).not.toMatch(/useGiftOrigin\(/);
    });
    it('an old item\'s answer never counts for a new item', () => {
        expect(privacy).toMatch(/return state\.key === (sk|key) \? \{ line: state\.line, loading: state\.loading \} : \{ line: null, loading: !!nft \};/);
    });
});

describe('part 17: My trades background checks', () => {
    it('drop late answers and catch every failure', () => {
        expect(myTrades).toMatch(/let live = true;/);
        expect(myTrades).toMatch(/if \(live\) setOffersOnMine/);
        expect(myTrades).toMatch(/if \(live\) setStuck/);
        expect(myTrades).toMatch(/nftData\(nft\)\.then\(\(d\) => d\?\.owner \?\? null\)\.catch\(\(\) => null\)/);
        expect(myTrades).toMatch(/checkDomainNow\(i\.st\.s\.cfg\.nft\)\.catch\(\(\) => null\)/);
    });
    it('re-run when a trade changes state and clear on wallet switch', () => {
        expect(myTrades).toMatch(/i\.st\.s\.closed \? 1 : 0/);
        expect(myTrades).toMatch(/setDomains\(\{\}\);( setPrepErr\(null\);)? \}, \[me\]\);/);
    });
});

describe('part 17: picker', () => {
    it('stored settings of null do not crash it', () => {
        expect(picker).toMatch(/JSON\.parse\(localStorage\.getItem\('twinseal\.picker'\) \|\| '\{\}'\) \?\? \{\}/);
    });
    it('mentions the paste box only where there is one, and says items are checked', () => {
        expect(picker).toMatch(/\{paste \? ", or paste the item's address below" : ''\}/);
        expect(picker).toMatch(/each item is checked when picked/);
    });
});

describe('part 17 debate (DeepSeek, item D): an unreadable gift page fails closed', () => {
    it('a failed lookup for a Telegram gift still needs the tick', () => {
        expect(privacy).toMatch(/line: l === undefined \? unread : l/);
        expect(privacy).toMatch(/knownCollectionKind\(collection\) === 'gift'/);
        expect(privacy).toMatch(/Couldn't check this gift's public page/);
        expect((sell.match(/useGiftOriginCheck\(picked\?\.address, picked\?\.collection\)/g) || []).length).toBe(2);
    });
    it('the paste path stays on step 1 when a gift page could not be read', () => {
        expect(sell).toMatch(/if \(o === null \|\| \(o === undefined && !giftOriginUnread\(info\.collection\)\)\) setStep\('price'\);/);
    });
});
