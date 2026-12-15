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
    const good = { registry: reg, doneLt: '123', gaps: [{ lt: '100', hash: 'aGFzaA==', downTo: '50' }], known: [['EQa', 'offer'], ['EQb', 'deal']], done: ['EQa'], startedAt: now - 3600, cursor: 4 };
    it('reads a good saved state', () => {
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
        // one bad entry = fresh start, never a silently shorter list (part 24 debate)
        expect(parseState(JSON.stringify({ ...good, known: [...good.known, ['EQc', 'bogus']] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, known: [...good.known, 7] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, done: ['EQa', 5] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, known: 'x' }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, gaps: {} }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, done: ['EQa', 'EQzzz'] }), reg, now)).toBeNull(); // closed mark for an unknown contract
        expect(parseState(JSON.stringify({ ...good, done: ['EQa', 'EQa'] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, known: [...good.known, ['EQa', 'deal']] }), reg, now)).toBeNull();
        expect(parseState(JSON.stringify({ ...good, cursor: -2 }), reg, now)!.cursor).toBe(0);
    });
    it('the keeper reads its state only through parseState, sweeps in turns with a time limit, and checks NETWORK', () => {
        expect(keeper).toMatch(/parseState\(/);
        expect(keeper).not.toMatch(/JSON\.parse\(/);
        expect(keeper).toMatch(/list\[\(cursor \+ checked\) % list\.length\]/);
        expect(keeper).toMatch(/if \(Date\.now\(\) > until\)/);
        expect(keeper).toMatch(/if \(NETWORK !== .testnet. && NETWORK !== .mainnet.\) throw/);
    });
    it('the wallet version follows the used wallet; coins sent to the other address never move the bot', () => {
        expect(pickVersion(undefined, 12, -1)).toBe(true); // v5 used
        expect(pickVersion(undefined, -1, 9)).toBe(false); // v4 used
        expect(pickVersion(undefined, 12, 0)).toBe(true); // someone deployed + funded v4: seqno 0 loses
        expect(pickVersion(undefined, 0, 3)).toBe(false);
        expect(pickVersion(undefined, -1, -1)).toBe(true); // neither used: W5, whatever the balances
        expect(pickVersion(undefined, 0, 0)).toBe(true);
        expect(pickVersion(undefined, 0, -1)).toBe(true);
        expect(pickVersion(undefined, -1, 0)).toBe(true); // someone deployed v4 before the bot's first send: still W5
        expect(pickVersion('v4', 9, -1)).toBe(false); // owner's choice wins
        expect(() => pickVersion('v3', 1, -1)).toThrow(/v5 or v4/);
        expect(pickVersion.length).toBe(3); // no balance argument at all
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
        expect(sc.indexOf('Nothing was sent')).toBeLessThan(sc.indexOf('market.send('));
        expect(sc).toMatch(/feeBps must be a whole number from 0 to 300/);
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

describe('part 24 debate: closed marks are re-checked', () => {
    it('a few contracts marked closed are read again each run, and an open one loses its mark', () => {
        expect(keeper).toMatch(/const closed = \[\.\.\.known\]\.filter\(\(\[a\]\) => done\.has\(a\)\);/);
        expect(keeper).toMatch(/list\.push\(closed\[i\]\)/);
        expect(keeper).toMatch(/if \(done\.has\(addrS\)\) \{[\s\S]{0,200}?done\.delete\(addrS\); \}/);
        expect(keeper.indexOf('done.delete(addrS)')).toBeGreaterThan(keeper.indexOf('if (st.closed) { done.add(addrS); return; }'));
    });
});

describe('part 24 (Meta piece 2): bot wallet secret', () => {
    it('a missing secret gives a clear error, before any network call', async () => {
        const { openBotWallet } = require('../scripts/wallet');
        await expect(openBotWallet({} as any, undefined, true, (f: any) => f())).rejects.toThrow(/secret words are missing/);
        await expect(openBotWallet({} as any, '   ', true, (f: any) => f())).rejects.toThrow(/secret words are missing/);
    });
});

describe('part 24 (Perplexity half 2): checker and scanner', () => {
    it('checkKeyRoot checks its arguments and takes the network from the user, not the server', () => {
        const src = readFileSync(__dirname + '/../scripts/checkKeyRoot.ts', 'utf8');
        expect(src).toMatch(/Address\.parse\(publisher\)/);
        expect(src).toMatch(/process\.env\.NET \?\? 'mainnet'/);
        expect(src).toMatch(/if \(file\.net !== net\)/);
        expect(src).toMatch(/onChainRoot\(net, publisher, 30\)/);
        expect(src).not.toMatch(/file\.net as Net/);
    });
    it('the secret scan looks for wallet recovery words and the scanners run without the token', () => {
        const wf = readFileSync(__dirname + '/../.github/workflows/chat-security-scan.yml', 'utf8');
        expect(wf).toMatch(/--config \.github\/security\/gitleaks\.toml/);
        const cfg = readFileSync(__dirname + '/../.github/security/gitleaks.toml', 'utf8');
        expect(cfg).toMatch(/useDefault = true/);
        const re = new RegExp(/regex = '''(.*)'''/.exec(cfg)![1].replace('(?i:mnemonic)', '(?:[Mm][Nn][Ee][Mm][Oo][Nn][Ii][Cc])'));
        expect(re.test('const w = "abandon ability able about above absent absorb abstract absurd abuse access accident";')).toBe(true);
        expect(re.test('KEEPER_MNEMONIC=alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima')).toBe(true);
        expect(re.test('"this is a normal sentence that should not trip the rule at all ok"')).toBe(false);
        // every step that runs a downloaded scanner has no GH_TOKEN
        for (const step of wf.split(/\n      - /)) {
            if (/\/tmp\/(gl|th)\/(gitleaks|trufflehog) |osv-scanner_linux_amd64 scan/.test(step)) expect(step).not.toMatch(/GH_TOKEN/);
        }
        // a scanner that did not finish is an error, not "0 findings"
        expect(wf).toMatch(/Gitleaks did not finish/);
        expect(wf).toMatch(/TruffleHog did not finish/);
        expect(wf).toMatch(/OSV-Scanner did not finish/);
        expect(wf).toMatch(/npm audit failed/);
        expect(wf).toMatch(/message hidden: it can quote the value/);
    });
});

describe('part 24 debate round 2: the saved keeper state lives one week', () => {
    it('the cache key carries the ISO week, so a new week always starts fresh', () => {
        const wf = readFileSync(__dirname + '/../.github/workflows/keeper.yml', 'utf8');
        expect(wf).toMatch(/date -u \+%G-W%V/);
        const keys = wf.match(/(?:key|restore-keys): keeper-state-[^\n]*/g)!;
        expect(keys.length).toBe(3);
        for (const k of keys) expect(k).toMatch(/steps\.week\.outputs\.week/);
    });
});

describe('part 24 (Meta piece 6): scanner downloads are pinned and checked against hashes kept in the repo', () => {
    const wf = readFileSync(__dirname + '/../.github/workflows/chat-security-scan.yml', 'utf8');
    it('every release download names a fixed version and no checksum file from the same release is trusted', () => {
        const dls = wf.match(/gh release download[^\n]*/g)!;
        expect(dls.length).toBe(3);
        for (const d of dls) expect(d).toMatch(/gh release download v\d+\.\d+\.\d+ /);
        expect(wf).not.toMatch(/checksums\.txt|SHA256SUMS|--ignore-missing/);
        expect((wf.match(/echo '[0-9a-f]{64} {2}\/tmp\/[^']+' \| sha256sum -c -/g) || []).length).toBe(3);
    });
    it('zizmor is installed from one exact wheel hash, no dependencies', () => {
        expect(wf).not.toMatch(/pipx install zizmor/);
        expect(wf).toMatch(/zizmor==1\.33\.1 --hash=sha256:[0-9a-f]{64}/);
        expect(wf).toMatch(/--no-deps --only-binary=:all: --require-hashes/);
    });
});

describe('part 24 (Meta, round 1 M6-4): serious scanner findings are not lost in long logs', () => {
    const wf = readFileSync(__dirname + '/../.github/workflows/chat-security-scan.yml', 'utf8');
    it('each scanner writes a count to the run summary and raises a warning annotation when it finds something serious', () => {
        for (const name of ['Semgrep', 'Gitleaks', 'TruffleHog', 'npm audit', 'OSV-Scanner', 'zizmor']) {
            expect(wf).toMatch(new RegExp('echo "' + name + '[^\\n]*(GITHUB_STEP_SUMMARY)'));
            expect(wf).toMatch(new RegExp('\\[ "\\$n" = 0 \\] \\|\\| echo "::warning::' + name));
        }
        expect(wf).toMatch(/zizmor did not finish/);
    });
});
