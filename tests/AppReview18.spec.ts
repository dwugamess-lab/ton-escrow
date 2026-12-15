// AI security review, part 18 (app/src/ui/MyTrades.tsx 52-246, Record.tsx, ListingAlerts.tsx): fixes pinned by source checks.
import path from 'path';
import { readFileSync } from 'fs';

const src = (f: string) => readFileSync(path.join(__dirname, '..', 'app/src', f), 'utf8');
const myTrades = src('ui/MyTrades.tsx');
const record = src('ui/Record.tsx');
const alerts = src('ui/ListingAlerts.tsx');

describe('part 18: Record shows an unreadable delivery as unknown, never as delivered', () => {
    it('a failed item read is "unknown"', () => {
        expect(record).toMatch(/\[k\]: d \? !d\.owner\.equals\(x\.item\.c\.address\) : 'unknown'/);
        expect(record).not.toMatch(/: true \}\)\);/);
    });
    it('rows not confirmed say so', () => {
        expect(record).toMatch(/Couldn't re-check the delivery just now/);
        expect(record).toMatch(/Re-checking the delivery…/);
    });
});

describe('part 18: a deal opened from a link by a wallet that is not a party', () => {
    it('gets a view-only row, never "Buying" or "You paid", and no totals', () => {
        expect(myTrades).toMatch(/if \(!isSeller && !isBuyer\) \{\s*rows\.push\(\{ key: k, seg: s\.closed \? 'history' : 'deals', item: i, title: `Private deal: \$\{n\}`, badge: s\.closed \? 'Closed' : expired \? 'Deadline passed' : 'Not your deal'/);
        const block = myTrades.slice(myTrades.indexOf('if (!isSeller && !isBuyer) {'), myTrades.indexOf('continue;', myTrades.indexOf('if (!isSeller && !isBuyer) {')));
        expect(block).not.toMatch(/flow:/);
        expect(block).toMatch(/not the seller or the buyer/);
    });
    it('the expired close button says deposits go back to both sides', () => {
        expect(myTrades).toMatch(/isSeller \|\| isBuyer \? 'Get deposits back' : 'Close it: deposits go back to both sides'/);
    });
});

describe('part 18: requests that need a network read never fail silently', () => {
    it('Finish and Accept go through prep with a visible message', () => {
        expect(myTrades).toMatch(/onClick=\{prep\(k, \(\) => lockMsg\(/);
        expect(myTrades).toMatch(/onClick=\{prep\(k, async \(\) => \{[\s\S]{0,700}?const m = await txNftToChecked\(s\.cfg\.nft, meA, i\.c\.address, 'sale'\)/);
        expect(myTrades).toMatch(/try \{ m = await build\(\); \} catch \(e\) \{ setPrepErr\(\{ key, text: e instanceof PrepRefusal \? e\.message : PREP_ERR \}\); return; \}/);
        expect(myTrades).toMatch(/Nothing was sent\. Try again in a moment\./);
        expect(myTrades).not.toMatch(/send\(await /);
    });
    it('the deal lock catches a failed read', () => {
        expect(myTrades).toMatch(/try \{ m = await txNftToChecked\(s\.cfg\.nft, me, addr, 'deal'\); \} catch \{ return setPayErr\(PREP_ERR\); \}/);
    });
    it('the domain re-check before paying catches a failed read', () => {
        expect(myTrades).toMatch(/checkDomainNow\(s\.cfg\.nft, Number\(s\.cfg\.expiry\)\)\.catch\(\(\) => null\)/);
        expect(myTrades).toMatch(/Couldn't check the domain right now\. Nothing was sent/);
    });
    it('the item check in a deal has a stale guard and fails closed', () => {
        expect(myTrades).toMatch(/\.then\(\(r\) => \{ if \(live\) setV\(r\); \}\)\s*\.catch\(\(\) => \{ if \(live\) setV\(\{ ok: false/);
        expect(myTrades).toMatch(/if \(live\) setNftHere\(!!d && d\.owner\.equals\(addr\)\)/);
    });
    it('a wallet switch clears an old row error', () => {
        expect(myTrades).toMatch(/setDomains\(\{\}\); setPrepErr\(null\); \}, \[me\]\)/);
    });
});

describe('part 18: listing alerts button and sheet', () => {
    it('recap only shows "Recap", not "On"', () => {
        expect(alerts).toMatch(/: 'Recap'\); else/);
        expect(alerts).not.toMatch(/: 'On'\); else/);
    });
    it('the bot name is checked before it goes into a t.me link', () => {
        expect(alerts).toMatch(/\/\^\[A-Za-z\]\[A-Za-z0-9_\]\{3,31\}\$\//);
        expect(alerts).toMatch(/const bot = botName\(initial\.bot\) \|\| botName\(BOT_USERNAME\) \|\| 'TwinsealBot'/);
    });
    it('each opening reloads from the server and late answers are dropped', () => {
        expect(alerts).toMatch(/const close = \(\) => \{ setOpen\(false\); setSt\(null\); \}/);
        expect(alerts).toMatch(/then\(\(r\) => \{ if \(!live\) return; setSt\(r\)/);
    });
});
