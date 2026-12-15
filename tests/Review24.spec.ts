// Whole-system review part 24 (keeper and scripts): source checks for the fixes.
import { readFileSync } from 'fs';
import { pickVersion, rpc } from '../scripts/wallet';
import { FRESH_AFTER, parseState } from '../scripts/keeperState';
import { parseHead } from '../scripts/keyRootLib';

const keeper = readFileSync(__dirname + '/../scripts/keeper.ts', 'utf8');

describe('part 24: the keeper sweep', () => {
    it('one offer or deal that cannot be read does not stop the sweep for the others', () => {
        const loop = keeper.slice(keeper.indexOf('for (; checked < list.length; checked++)'), keeper.indexOf('} catch (e) {\n            console.error'));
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

describe('part 24 round 1: keeper state, wallet choice, scripts', () => {
    const reg = 'EQreg', now = 1_800_000_000;
    const good = { registry: reg, doneLt: '123', gaps: [{ lt: '100', hash: 'aGFzaA==', downTo: '50' }], known: [['EQa', 'offer'], ['EQb', 'deal'], ['EQc', 'bogus'], 7], done: ['EQa', 5], startedAt: now - 3600, cursor: 4 };
    it('reads a good saved state and drops bad entries', () => {
        const st = parseState(JSON.stringify(good), reg, now)!;
        expect(st.doneLt).toBe(123n);
        expect(st.known).toEqual([['EQa', 'offer'], ['EQb', 'deal']]);
        expect(st.done).toEqual(['EQa']);
        expect(st.cursor).toBe(4);
        expect(st.startedAt).toBe(now - 3600);
    });
    it('starts fresh (never crashes) on a damaged, foreign, future or week-old state', () => {
        expect(parseState('{not json', reg, now)).toBeNull();
        expect(parseState('null', reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, registry: 'EQother' }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, startedAt: now + 3600 }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, startedAt: now - FRESH_AFTER - 1 }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, startedAt: undefined }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, doneLt: '12x' }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, gaps: [{ lt: 1 }] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, cursor: -2 }), reg, now)!.cursor).toBe(0);
    });
    it('the keeper reads its state only through parseState, sweeps in turns with a time limit, and checks NETWORK', () => {
        expect(keeper).toMatch(/parseState\(/);
        expect(keeper).not.toMatch(/JSON\.parse\(/);
        expect(keeper).toMatch(/list\[\(cursor \+ checked\) % list\.length\]/);
        expect(keeper).toMatch(/if \(Date\.now\(\) > until\)/);
        expect(keeper).toMatch(/if \(NETWORK !== .testnet. && NETWORK !== .mainnet.\) throw/);
    });
    it('the wallet version follows the deployed wallet, so a gift to the other address cannot move the bot', () => {
        expect(pickVersion(undefined, true, false, 1n, 10n ** 12n)).toBe(true); // v5 deployed, v4 got dust
        expect(pickVersion(undefined, false, true, 10n ** 12n, 1n)).toBe(false); // v4 deployed, v5 got dust
        expect(pickVersion(undefined, false, false, 5n, 3n)).toBe(true); // neither deployed: balance
        expect(pickVersion(undefined, true, true, 3n, 5n)).toBe(false); // both deployed: balance
        expect(pickVersion('v4', true, false, 9n, 0n)).toBe(false); // owner's choice wins
        expect(() => pickVersion('v3', true, false, 0n, 0n)).toThrow(/v5 or v4/);
    });
    it('checkKeyRoot reads wallet:seq:head from the end (raw addresses have a colon)', () => {
        expect(parseHead('0:abcd:7:HEAD')).toEqual({ wallet: '0:abcd', head: { seq: 7, head: 'HEAD' } });
        expect(parseHead('EQabc:2:h')).toEqual({ wallet: 'EQabc', head: { seq: 2, head: 'h' } });
        expect(() => parseHead('EQabc:2')).toThrow();
        expect(() => parseHead('0:abc:x:h')).toThrow();
    });
    it('checkKeyRoot never says OK for a root it could not compare with the chain', () => {
        const src = readFileSync(__dirname + '/../scripts/checkKeyRoot.ts', 'utf8');
        expect(src).toMatch(/chain && chain\.n === file\.n \? chain : null/);
        expect(src).toMatch(/else if \(chain\.n !== file\.n\) problems\.push/);
    });
    it('owner scripts ask before guessing a 0% royalty or deploying a registry', () => {
        const sc = readFileSync(__dirname + '/../scripts/setCollections.ts', 'utf8');
        expect(sc).toMatch(/catch \(err\) \{[\s\S]*?await ui\.prompt\([\s\S]*?continue;/);
        const dm = readFileSync(__dirname + '/../scripts/deployMarketplace.ts', 'utf8');
        expect(dm.indexOf('ui.prompt(')).toBeGreaterThan(0);
        expect(dm.indexOf('ui.prompt(')).toBeLessThan(dm.indexOf('market.send('));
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
