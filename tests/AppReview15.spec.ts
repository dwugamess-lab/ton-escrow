// AI security review, part 15 (App.tsx 230-592): fixes pinned by source checks.
import path from 'path';
import { readFileSync } from 'fs';

const app = readFileSync(path.join(__dirname, '..', 'app/src/App.tsx'), 'utf8');

describe('part 15: offer lookup', () => {
    it('only the newest lookup fills the form', () => {
        expect(app).toMatch(/const id = \+\+lookupId\.current;/);
        expect(app).toMatch(/const hit = await resolveTelegramName\(text\);\n\s+if \(!mine\(\)\) return;/);
        expect(app).toMatch(/const c = await confirmedCollection\(nft\);\n\s+if \(!mine\(\)\) return;/);
    });
    it('a failed lookup says so instead of "not a collectible"', () => {
        expect(app).not.toMatch(/resolveTelegramName\(text\)\.catch/);
        expect(app).toMatch(/Couldn't check that item right now/);
    });
    it('Enter does nothing while a lookup runs, and editing clears the old item', () => {
        expect(app).toMatch(/e\.key === 'Enter' && !busy/);
        expect(app).toMatch(/setA\(e\.target\.value\); if \(found\) \{ lookupId\.current\+\+; setFound\(null\)/);
    });
});

describe('part 15: market refresh', () => {
    it('a refresh asked for while one runs is run right after, not dropped', () => {
        expect(app).toMatch(/if \(busy\.current\) \{ again\.current = true; return; \}/);
        expect(app).toMatch(/if \(again\.current\) \{ again\.current = false;/);
    });
    it('a trade the chain says does not exist (3 refreshes) stops holding the scan point', () => {
        expect(app).toMatch(/isDeployed\(c\.address\)\.then\(\(d\) => !d, \(\) => false\)/);
        expect(app).toMatch(/if \(n < 3\) missed = true;/);
        // and never while the registry message is under 2 minutes old
        expect(app).toMatch(/const old = Date\.now\(\) \/ 1000 - \(c\.createdAt \?\? Date\.now\(\) \/ 1000\) > 120;/);
        expect(app).toMatch(/const gone = old && await isDeployed/);
    });
    it('coming back to the app does not refresh while selling', () => {
        expect(app).toMatch(/visibilityState === 'visible' && quietRef\.current === false\) reload\(\); \};/);
    });
    it('a new-listing link waits for the full history before saying "no longer for sale"', () => {
        expect(app).toMatch(/else if \(!wa \|\| \(scan\.complete && !missed\)\) \{ itemLinkUsed = true;/);
    });
    it('an item page whose trade is not in the live list is shown as old data, with no checks', () => {
        expect(app).toMatch(/v=\{ready && fromLive \? checks/);
        expect(app).toMatch(/stale=\{!ready \|\| !fromLive\}/);
    });
});

describe('part 15: other screens', () => {
    it('Finish (step 2) shows an error instead of failing silently', () => {
        expect(app).toMatch(/Couldn't prepare step 2 right now/);
    });
    it('owner and deploy pages say they are team-only', () => {
        expect((app.match(/Team-only page\. Buyers and sellers never need it\./g) || []).length).toBe(2);
    });
});
