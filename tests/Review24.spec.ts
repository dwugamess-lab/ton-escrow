// Whole-system review part 24 (keeper and scripts): source checks for the fixes.
import { readFileSync } from 'fs';
import { pickVersion, rpc } from '../scripts/wallet';
import { FRESH_AFTER, envNumber, ghText, parseState, sendDue } from '../scripts/keeperState';
import { parseHead } from '../scripts/keyRootLib';

const keeper = readFileSync(__dirname + '/../scripts/keeper.ts', 'utf8');

describe('part 24: the keeper sweep', () => {
    it('one offer or deal that cannot be read does not stop the sweep for the others', () => {
        const loop = keeper.slice(keeper.indexOf('for (; checked < list.length; checked++)'), keeper.indexOf('} catch (e) {\n            console.error'));
        expect(loop).toMatch(/try \{\n\s*await sweepOne\(addrS, kind, now, bot\);\n\s*inARow = 0;\n\s*\} catch \(e\) \{/);
        expect(loop).toMatch(/if \(\+\+inARow >= 5\) \{[^}]*break; \}/);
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
    it('the wallet version follows the used wallet, so a gift or a deploy of the other address cannot move the bot', () => {
        expect(pickVersion(undefined, 12, -1, 1n, 10n ** 12n)).toBe(true); // v5 used, v4 got dust
        expect(pickVersion(undefined, -1, 9, 10n ** 12n, 1n)).toBe(false); // v4 used, v5 got dust
        expect(pickVersion(undefined, 12, 0, 1n, 10n ** 12n)).toBe(true); // someone deployed + funded v4: seqno 0 loses
        expect(pickVersion(undefined, 0, 3, 10n ** 12n, 1n)).toBe(false);
        expect(pickVersion(undefined, -1, -1, 5n, 3n)).toBe(true); // neither used: balance
        expect(pickVersion(undefined, 0, 0, 3n, 5n)).toBe(false);
        expect(pickVersion('v4', 9, -1, 9n, 0n)).toBe(false); // owner's choice wins
        expect(() => pickVersion('v3', 1, -1, 0n, 0n)).toThrow(/v5 or v4/);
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

describe('part 24 round 1 (Perplexity, Meta): keeper keeps working', () => {
    it('a failed registry scan does not stop the closes for known contracts', () => {
        const main = keeper.slice(keeper.indexOf('async function main()'));
        expect(main).toMatch(/try \{\n\s*await discover\(hashes\);\n\s*\} catch \(e\) \{/);
        // the sweep has its own try, after the discover one
        expect(main.indexOf('const list = [...known]')).toBeGreaterThan(main.indexOf('await discover(hashes);\n        } catch'));
    });
    it('a contract that keeps refusing its close is retried less often', () => {
        const now = 1_800_000_000;
        expect(sendDue(undefined, now)).toBe(true);
        expect(sendDue({ n: 1, at: now - 600 }, now)).toBe(false);
        expect(sendDue({ n: 1, at: now - 1800 }, now)).toBe(true);
        expect(sendDue({ n: 3, at: now - 7200 }, now)).toBe(false);
        expect(sendDue({ n: 3, at: now - 86400 }, now)).toBe(true);
        expect(keeper).toMatch(/if \(!sendDue\(sent\[addrS\], now\)\) return;/);
        expect(keeper).toMatch(/sent\[addrS\] = \{ n: \(sent\[addrS\]\?\.n \?\? 0\) \+ 1, at: now \};/);
    });
    it('the saved send counts are read safely', () => {
        const reg = 'EQreg', now = 1_800_000_000;
        const st = parseState(JSON.stringify({ registry: reg, doneLt: '1', startedAt: now, sent: { EQa: { n: 2, at: now - 5 }, EQb: { n: 'x', at: 1 }, EQc: { n: 1, at: now + 9999 } } }), reg, now)!;
        expect(st.sent).toEqual({ EQa: { n: 2, at: now - 5 } });
        expect(parseState(JSON.stringify({ registry: reg, doneLt: '1', startedAt: now, sent: [1] }), reg, now)!.sent).toEqual({});
    });
    it('the next close waits until the wallet seqno really moved; failures are counted in a row', () => {
        expect(keeper).toMatch(/if \(\(await bot\.getSeqno\(\)\) > seqno\) return;/);
        expect(keeper).not.toMatch(/sleep\(15000\)/);
        expect(keeper).toMatch(/inARow = 0;/);
        expect(keeper).toMatch(/if \(\+\+inARow >= 5\)/);
    });
    it('state is written whole (temp file + rename) and saved during long sweeps', () => {
        expect(keeper).toMatch(/writeFileSync\(STATE_FILE \+ '\.tmp'/);
        expect(keeper).toMatch(/renameSync\(STATE_FILE \+ '\.tmp', STATE_FILE\)/);
        expect(keeper).toMatch(/if \(checked % 20 === 19\) saveState\(/);
    });
    it('number settings must be real numbers', () => {
        expect(envNumber('X', 150, 1, {})).toBe(150);
        expect(envNumber('X', 150, 1, { X: '20' })).toBe(20);
        expect(() => envNumber('X', 150, 1, { X: 'one-fifty' })).toThrow(/X must be a number/);
        expect(() => envNumber('X', 150, 1, { X: '0' })).toThrow();
        expect(keeper).not.toMatch(/Number\(process\.env\./);
    });
    it('error text cannot start a new workflow command', () => {
        expect(ghText('bad\n::add-mask::x 100%')).toBe('bad%0A::add-mask::x 100%25');
        expect(keeper).not.toMatch(/::(error|warning)::\$\{m\}/);
        const dt = readFileSync(__dirname + '/../scripts/deployTestnet.ts', 'utf8');
        expect(dt).not.toMatch(/::(error|notice)::\$\{m\}/);
    });
    it('pauseRegistry checks every address first, refuses the live registry and asks', () => {
        const pr = readFileSync(__dirname + '/../scripts/pauseRegistry.ts', 'utf8');
        expect(pr.indexOf('Address.parse(a))')).toBeLessThan(pr.indexOf('market.send('));
        expect(pr).toMatch(/is the LIVE registry/);
        expect(pr.indexOf('ui.prompt(')).toBeLessThan(pr.indexOf('market.send('));
        const sf = readFileSync(__dirname + '/../scripts/setFees.ts', 'utf8');
        expect(sf.indexOf('ui.prompt(')).toBeGreaterThan(0);
        expect(sf.indexOf('ui.prompt(')).toBeLessThan(sf.indexOf('market.send('));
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
