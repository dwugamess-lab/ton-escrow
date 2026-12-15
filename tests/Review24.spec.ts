// Whole-system review part 24 (keeper and scripts): source checks for the fixes.
import { readFileSync } from 'fs';
import { rpc } from '../scripts/wallet';

const keeper = readFileSync(__dirname + '/../scripts/keeper.ts', 'utf8');

describe('part 24: the keeper sweep', () => {
    it('one offer or deal that cannot be read does not stop the sweep for the others', () => {
        const loop = keeper.slice(keeper.indexOf('for (const [addrS, kind] of known)'), keeper.indexOf('} catch (e) {\n            console.error'));
        expect(loop).toMatch(/try \{\n\s*await sweepOne\(addrS, kind, now, bot\);\n\s*\} catch \(e\) \{/);
        expect(loop).toMatch(/if \(skipped >= 5\) \{[^}]*break; \}/);
        expect(keeper).toMatch(/getState\(\), 3\)/);
    });
    it('rpc gives up after the number of tries it is given', async () => {
        jest.useFakeTimers();
        let calls = 0;
        const p = rpc(async () => { calls++; throw new Error('down'); }, 2);
        const done = p.catch((e) => e.message);
        await jest.runAllTimersAsync();
        expect(await done).toBe('down');
        expect(calls).toBe(2);
        jest.useRealTimers();
    });
});

describe('part 25 (Claude pass): workflows', () => {
    it('every checkout leaves no git token on disk', () => {
        const fs = require('fs') as typeof import('fs');
        const dir = __dirname + '/../.github/workflows/';
        for (const f of fs.readdirSync(dir).filter((x: string) => x.endsWith('.yml'))) {
            const w = fs.readFileSync(dir + f, 'utf8');
            const n = (w.match(/uses: actions\/checkout@/g) || []).length;
            const safe = (w.match(/uses: actions\/checkout@[0-9a-f]{40}[^\n]*\n\s+with: \{[^}]*persist-credentials: false/g) || []).length;
            expect(`${f} ${safe}`).toBe(`${f} ${n}`);
        }
    });
});
