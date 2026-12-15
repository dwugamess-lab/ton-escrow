// Whole-system review part 22 (locked chat panel, app/src/ui/Locked.tsx): source checks for the fixes.
import path from 'path';
import { readFileSync } from 'fs';
import { plainLabel } from '../app/src/labelText';

const locked = readFileSync(path.join(__dirname, '..', 'app/src/ui/Locked.tsx'), 'utf8');

describe('part 22: locked chat panel', () => {
    it('a batch that failed to open is tried again after the safety stop clears', () => {
        expect(locked).toMatch(/catch \(e\) \{\n\s*\/\/ Not opened[^\n]*\n\s*for \(const m of rows\) done\.current\.delete\(m\.seq\);\n\s*throw e;/);
    });
    it('only the newest start() run changes the card', () => {
        expect(locked).toMatch(/const no = \+\+runNo\.current;/);
        expect(locked).toMatch(/const live = \(\) => no === runNo\.current;/);
        expect(locked).toMatch(/if \(!live\(\)\) return;\n\s*session\.current = opened;/);
    });
    it('the join poll and buttons never leave an unhandled failure', () => {
        expect(locked).toMatch(/clearInterval\(t\); await start\(false\)\.catch\(/);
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
        expect(locked).toMatch(/\{ txAlreadySent: paidRemoval\.current\.has\(target\) \}/);
        const client = readFileSync(path.join(__dirname, '..', 'app/src/e2ee/client.ts'), 'utf8');
        expect(client).toMatch(/if \(paid && !opts\.txAlreadySent\) await sendTx\(REVOKE_ADDRESS, REVOKE_GRAM, revokePayloadBoc\(target\)\);/);
        expect(client).toMatch(/if \(paid\) throw Object\.assign\(e instanceof Error \? e : new Error\(String\(e\)\), \{ revokeTxSent: true \}\);/);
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
        expect(locked).toMatch(/the request lasts about 14 minutes/);
    });
});
