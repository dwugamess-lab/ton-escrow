// Whole-system review part 23 (locked chat: Devices sheet + older messages): source checks for the fixes.
import path from 'path';
import { readFileSync } from 'fs';

const read = (f: string) => readFileSync(path.join(__dirname, '..', f), 'utf8');
const devices = read('app/src/ui/Devices.tsx');
const older = read('app/src/ui/Older.tsx');
const client = read('app/src/e2ee/client.ts');

describe('part 23: Devices sheet', () => {
    it('a removal whose 0.01 GRAM went out is never reported as "nothing changed", and a retry does not pay again', () => {
        expect(client).toMatch(/if \(!opts\.txAlreadySent\) await sendTx\(REVOKE_ADDRESS, REVOKE_GRAM, revokePayloadBoc\(target\)\);/);
        expect(client).toMatch(/throw Object\.assign\(e instanceof Error \? e : new Error\(String\(e\)\), \{ revokeTxSent: true \}\);\n\s*\}\n\}/);
        expect(client).toMatch(/if \(state\.devices\.get\(target\)\?\.removed !== true\)/);
        expect(client).toMatch(/This device can't remove itself here/);
        expect(devices).toMatch(/txAlreadySent: readPaid\(paidKey\)\.has\(d\.signPk\)/);
        expect(devices).toMatch(/writePaid\(paidKey, d\.signPk, true\)/);
        expect(devices).toMatch(/writePaid\(paidKey, d\.signPk, false\)/);
        const i = devices.indexOf('export function deviceRemoveErrorText');
        const body = devices.slice(i, i + 600);
        expect(body.indexOf('revokeTxSent')).toBeLessThan(body.indexOf('closed|reject|cancel'));
        expect(devices).toMatch(/\}, deviceRemoveErrorText\);/);
    });
    it('every device name is shown without hidden or direction-changing characters', () => {
        expect(devices).toMatch(/const nameOf = \(n: string\) => plainLabel\(n\) \|\| 'Unnamed device';/);
        for (const n of ['o.waiting.name', 'j.card.name', 'd.name', 'confirm.device.name']) expect(devices).toContain(`nameOf(${n})`);
        expect(devices).not.toMatch(/\{(o\.waiting|j\.card|d|confirm\.device)\.name\}/);
    });
    it('one action at a time, and a failed refresh after success is not shown as a failure', () => {
        expect(devices).toMatch(/if \(busy\) return;\n\s*setBusy\(true\);/);
        expect(devices).toMatch(/await load\(\)\.catch\(/);
    });
});

describe('part 23: older messages', () => {
    it('an error does not stick, a double tap opens once, and turning locked chat on opens them', () => {
        expect(older).toMatch(/if \(items \|\| !v\.active \|\| opening\.current\) return;\n\s*opening\.current = true;\n\s*setError\(''\);/);
        expect(older).toMatch(/finally \{ opening\.current = false; \}/);
        expect(older).toMatch(/useEffect\(\(\) => \{ if \(open && v\.active && !items\) void load\(\); \}, \[open, v\.active\]\)/);
        expect(older.indexOf('useEffect(')).toBeLessThan(older.indexOf('if (!chat.legacySection) return null;\n    const show'));
    });
});

describe('part 23: Gemini and Grok notes', () => {
    it('only the newest refresh changes the sheet, and an approve card for a request that ran out closes', () => {
        expect(devices).toMatch(/const no = \+\+loadNo\.current;/);
        expect(devices).toMatch(/if \(no !== loadNo\.current\) return;/);
        expect(devices).toMatch(/cf\?\.kind === 'approve' && !next\.joins\.some\(\(j\) => j\.card\.signPk === cf\.join\.card\.signPk\) \? null : cf/);
    });
    it('a lost backup code can be replaced while the backup is on', () => {
        expect(devices).toMatch(/Lost the code or didn't write it down\? <button className="link" disabled=\{busy\} onClick=\{onBackupOn\}>Make a new code<\/button>/);
    });
});

import { approveCheck, keyId } from '../app/src/e2ee/deviceCheck';

describe('part 23 round 1: approving a device needs the code typed, and risky taps ask first', () => {
    const a = { code: '123456' }, b = { code: '654321' };
    it('only the exact typed code approves; spaces are fine; a twin code is refused', () => {
        expect(approveCheck(a, '123456', [a, b])).toBe('ok');
        expect(approveCheck(a, '123 456', [a, b])).toBe('ok');
        expect(approveCheck(a, '', [a, b])).toBe('wrong');
        expect(approveCheck(a, '123457', [a, b])).toBe('wrong');
        expect(approveCheck(a, '123456', [a, { code: '123456' }])).toBe('twin');
        expect(approveCheck({ code: '' }, '', [])).toBe('wrong');
    });
    it('the key id tells same-named devices apart', () => {
        expect(keyId('ab-c_DEF123xyz')).toBe('ABCDEF');
        expect(keyId('zz9-yy8')).not.toBe(keyId('zz8-yy9'));
    });
    it('the sheet no longer shows the code before approval, and uses the typed check', () => {
        expect(devices).not.toMatch(/paircode inline/);
        expect(devices).not.toMatch(/Does the new device show/);
        expect(devices).toMatch(/disabled=\{busy \|\| check !== 'ok'\}/);
        expect(devices).toMatch(/key \{keyId\(d\.signPk\)\}/);
        expect(devices).toMatch(/key \{keyId\(confirm\.device\.signPk\)\}/);
    });
    it('"Stop it" and "Turn off and delete the backup" ask first; Close and the backdrop wait while busy', () => {
        expect(devices).toMatch(/setConfirm\(\{ kind: 'stop', hash: o\.waiting!\.hash/);
        expect(devices).toMatch(/onClick=\{\(\) => setConfirm\(\{ kind: 'backupOff' \}\)\}>Turn off and delete the backup/);
        expect(devices).toMatch(/onClick=\{\(\) => \{ if \(!busy\) onClose\(\); \}\}/);
        expect(devices).toMatch(/<button className="ghost" disabled=\{busy\} onClick=\{onClose\}>/);
        expect(devices).toMatch(/Messages it already opened stay on it\./);
    });
    it('older messages: plain errors, hidden when locked chat is off, honest copy count and label', () => {
        expect(older).toMatch(/chatErrorText\(e\)/);
        expect(older).toMatch(/if \(!v\.active\) \{ setItems\(null\); setError\(''\); \}/);
        expect(older).toMatch(/\{v\.active && items\?\.map/);
        expect(older).toMatch(/Copied \$\{plain\.length\} message/);
        expect(older).toMatch(/don't carry the sender's own signature/);
        expect(read('app/src/ui/Locked.tsx')).toMatch(/tap Approve, and type this code there/);
    });
});
