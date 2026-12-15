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
