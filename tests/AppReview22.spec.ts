// Whole-system review part 22 (locked chat panel, app/src/ui/Locked.tsx): source checks for the fixes.
import path from 'path';
import { readFileSync } from 'fs';
import { plainLabel } from '../app/src/labelText';

const locked = readFileSync(path.join(__dirname, '..', 'app/src/ui/Locked.tsx'), 'utf8');

describe('part 22: locked chat panel', () => {
    it('a batch that failed to open is tried again after the safety stop clears', () => {
        // Rows are marked done only after receive() opened them, so a failed batch is tried again (merged with D1).
        expect(locked).toMatch(/const r = await s\.receive\([^\n]*\n\s*if \(session\.current !== s\) return;[^\n]*\n(\s*\/\/[^\n]*\n)*\s*for \(const m of rows\) done\.current\.add\(rowKey\(m\)\);/);
    });
    it('only the newest start() run changes the card', () => {
        expect(locked).toMatch(/const no = \+\+runNo\.current;/);
        expect(locked).toMatch(/const live = \(\) => no === runNo\.current;/);
        expect(locked).toMatch(/if \(!live\(\)\) return;\n\s*session\.current = opened;/);
    });
    it('the join poll and buttons never leave an unhandled failure', () => {
        expect(locked).toMatch(/clearInterval\(t\); ticket\.current = null; await start\(false\)\.catch\(/);
        expect(locked).toMatch(/const restore = useCallback\(async \(\) => \{[\s\S]{0,600}\} catch \{ runNo\.current\+\+; setState\(failed\); \}/);
        expect(locked).toMatch(/Couldn't reset this device's chat key/);
    });
    it("the other person's device name is shown only when it is one of the app's own names", () => {
        expect(locked).toMatch(/const KNOWN_DEVICE_NAMES = \['iPhone', 'Android phone', 'Mac', 'Telegram Desktop', 'Telegram Web', 'This device'\];/);
        expect(locked).toMatch(/return KNOWN_DEVICE_NAMES\.includes\(n\) \? n : null;/);
        expect(locked).toMatch(/\$\{name \? ` \(\$\{name\}\)` : ''\}\. Their security key changed\./);
        expect(locked).toMatch(/plainLabel\(d\.name\) \|\| 'Unnamed device'/);
        expect(plainLabel('Phone\u202Eevil')).not.toMatch(/\u202E/);
    });
    it('removing a lost device: a sent 0.01 GRAM is never reported as "nothing changed", and a retry does not pay again', () => {
        expect(locked).toMatch(/catch \(e\) \{ setError\(removeErrorText\(e\)\); \}/);
        expect(locked).toMatch(/Your wallet already sent the 0\.01 GRAM removal/);
        const client = readFileSync(path.join(__dirname, '..', 'app/src/e2ee/client.ts'), 'utf8');
        // A paid removal is remembered by the client (item 67 M18), so the payment is skipped on a retry.
        expect(client).toMatch(/if \(!REVOKE_ADDRESS \|\| removalPaid\(target\)\) return;\n\s*await sendTx\(REVOKE_ADDRESS, REVOKE_GRAM, revokePayloadBoc\(target\)\);\n\s*markPaid\(target, true\);/);
        expect(client).toMatch(/if \(removalPaid\(target\)\) throw Object\.assign\(e instanceof Error \? e : new Error\(String\(e\)\), \{ revokeTxSent: true \}\);/);
    });
    it('nothing can be sent through a session once the phase is not ready', () => {
        expect(locked).toMatch(/if \(p\.phase !== 'ready'\) session\.current = null;/);
        expect(locked).toMatch(/if \(!s \|\| phaseNow\.current !== 'ready'\) throw/);
    });
    it('a second guard resets everything if the hook is reused for another chat or wallet', () => {
        expect(locked).toMatch(/const chatKey = `\$\{chat\?\.id \?\? ''\}\|\$\{chat\?\.me \?\? ''\}`;/);
        expect(locked).toMatch(/setOpened\(new Map\(\)\); setNotices\(\[\]\); setMissing\(0\); setWaiting\(\[\]\);/);
    });
    it('small fixes: damaged rows, problem side, notices outside the updater, role wording, join wording', () => {
        expect(locked).toMatch(/if \(!m\.envelope\) return \{ \.\.\.m, text: '', problem: "This locked message arrived damaged/);
        expect(locked).toMatch(/mine: mineBySeq\.get\(p\.seq\) \?\? false/);
        expect(locked).not.toMatch(/setNotices\(\(n\) => \[\.\.\.n, \.\.\.s\.notices\.splice/);
        expect(locked).toMatch(/role === 'seller' \? 'the buyer' : 'the other person'/);
        expect(locked).toMatch(/The request lasts 10 minutes/);
    });
});

describe('part 22 round 1: a removal payment is remembered across reloads', () => {
    it('the client keeps a paid removal for 7 days in local storage, so a reload does not ask for a second payment', () => {
        const { PAID_KEEP_S } = require('../app/src/e2ee/revoke');
        expect(PAID_KEEP_S).toBe(7 * 86400);
        const client = readFileSync(path.join(__dirname, '..', 'app/src/e2ee/client.ts'), 'utf8');
        expect(client).toMatch(/const paid = paidMemory\(\(\) => \(typeof localStorage === 'undefined' \? null : localStorage\)/);
        expect(client).toMatch(/You won't pay again if you retry within 7 days/);
    });
});
