// Whole-system review part 23 findings, applied to PR 97's Devices sheet / older messages / removeDevice (part 23B).
import path from 'path';
import { readFileSync } from 'fs';
import { approveCheck } from '../app/src/e2ee/deviceCheck';

const read = (f: string) => readFileSync(path.join(__dirname, '..', f), 'utf8');
const devices = read('app/src/ui/Devices.tsx');
const older = read('app/src/ui/Older.tsx');
const client = read('app/src/e2ee/client.ts');
const locked = read('app/src/ui/Locked.tsx');

describe('part 23B: removal payment', () => {
    it('a failure after the 0.01 GRAM went out is tagged, and the sheet never says "Nothing changed" for it', () => {
        expect(client).toMatch(/if \(removalPaid\(target\)\) throw Object\.assign\(e instanceof Error \? e : new Error\(String\(e\)\), \{ revokeTxSent: true \}\);/);
        expect(client).toMatch(/const \{ state \} = await paidStep\(\(\) => myCheckedLog\(api, me, device\)\);/);
        const i = devices.indexOf('function removeErrorBase');
        const body = devices.slice(i, i + 1500);
        expect(body.indexOf('revokeTxSent')).toBeLessThan(body.indexOf('Nothing changed'));
        expect(devices).toMatch(/\(e\) => deviceRemoveErrorText\(e, nameOf\(d\.name\)\)\);/);
    });
});

describe('part 23B: Devices sheet', () => {
    it('every device name is shown through plainLabel', () => {
        expect(devices).toMatch(/const nameOf = \(n: string\) => plainLabel\(n\) \|\| 'Unnamed device';/);
        for (const n of ['o.waiting.name', 'j.card.name', 'd.name', 'confirm.device.name', 'confirm.join.card.name', 'confirm.name']) expect(devices).toContain(`nameOf(${n})`);
        expect(devices).not.toMatch(/\{(o\.waiting|j\.card|d|confirm\.device|confirm\.join\.card)\.name\}/);
        expect(devices).toContain('alsoRemoves.map(nameOf)');
    });
    it('the approver types the code; the sheet never shows it; a twin code is refused', () => {
        expect(devices).not.toMatch(/paircode inline/);
        expect(devices).not.toMatch(/Does the new device show/);
        expect(devices).toMatch(/disabled=\{busy \|\| check !== 'ok'\}/);
        expect(locked).toMatch(/tap Approve, and type this code there/);
        const a = { code: '123456' }, b = { code: '654321' };
        expect(approveCheck(a, '123456', [a, b])).toBe('ok');
        expect(approveCheck(a, '123 456', [a, b])).toBe('ok');
        expect(approveCheck(a, '123457', [a, b])).toBe('wrong');
        expect(approveCheck(a, '123456', [a, { code: '123456' }])).toBe('twin');
        expect(approveCheck({ code: null }, '', [])).toBe('wrong');
        expect(approveCheck({ code: '12345' }, '12345', [])).toBe('wrong');
    });
    it('one action at a time, newest refresh wins, a stale approve card closes', () => {
        expect(devices).toMatch(/if \(busyNow\.current\) return; \/\/ one action at a time/);
        expect(devices).toMatch(/const no = \+\+loadNo\.current;/);
        expect(devices).toMatch(/if \(no !== loadNo\.current\) return;/);
        expect(devices).toMatch(/cf\?\.kind === 'approve' && !next\.joins\.some\(\(j\) => j\.rid === cf\.join\.rid && j\.state === 'ready' && j\.code === cf\.join\.code\) \? null : cf/);
    });
    it('Close and the backdrop wait while busy; key + kind + date on the remove confirm; honest remove text; new backup code', () => {
        expect(devices).toMatch(/onClick=\{\(\) => \{ if \(!busy\) onClose\(\); \}\}/);
        expect(devices).toMatch(/<button className="ghost" disabled=\{busy\} onClick=\{onClose\}>/);
        expect(devices).toMatch(/key \{keyTag\(confirm\.device\.signPk\)\} · added \{day\(confirm\.device\.addedAt\)\}/);
        expect(devices).toMatch(/Messages it already opened stay on it\./);
        expect(devices).toMatch(/Lost the code or didn't write it down\?/);
        expect(devices).toMatch(/setConfirm\(\{ kind: 'stop'/);
        expect(devices).toMatch(/setConfirm\(\{ kind: 'backupOff' \}\)/);
    });
});

describe('part 23B: older messages', () => {
    it('plain errors that do not stick, one open at a time, opens when locked chat turns on, hidden when off, honest copy text', () => {
        expect(older).toMatch(/if \(items \|\| !v\.active \|\| opening\.current\) return;/);
        expect(older).toMatch(/chatErrorText\(e\)/);
        expect(older).toMatch(/useEffect\(\(\) => \{ if \(open && v\.active && !items\) void load\(\); \}, \[open, v\.active\]\)/);
        expect(older).toMatch(/if \(!v\.active\) \{ openNo\.current\+\+; opening\.current = false; setItems\(null\); setError\(''\); \}/);
        expect(older).toMatch(/Copied \$\{plain\.length\} message/);
        expect(older).toMatch(/don't carry the sender's own signature/);
        expect(older).toMatch(/navigator\.clipboard \? navigator\.clipboard\.writeText/);
    });
});

// Part 23B round 1 (8 AIs): the fixes they asked for.
import { plainLabel } from '../app/src/labelText';
const chat = read('app/src/ui/Chat.tsx');

describe('part 23B round 1', () => {
    it('approving reads the requests again and checks the typed code there, not only on the screen (Meta, Grok, Perplexity)', () => {
        expect(client).toMatch(/export async function approveJoin\(api: ChatClient, me: string, device: DeviceHandle, rid: string, typed: string\)/);
        const i = client.indexOf('export async function approveJoin');
        const body = client.slice(i, i + 2200);
        expect(body.indexOf('api.keyRequests()')).toBeGreaterThan(-1);
        expect(body.indexOf('approveCheck(join, typed')).toBeGreaterThan(body.indexOf('api.keyRequests()'));
        expect(body.indexOf('approveCheck(join, typed')).toBeLessThan(body.indexOf('signRaw'));
        expect(devices).toMatch(/c\.approveJoin\(api\(\), v\.me, v\.device\(\)!, j\.rid, typed\)/);
        expect(devices).toMatch(/onApprove\(confirm\.join, typed\)/);
    });
    it('Start escrow: a ref lock against double taps, and the proposal, chat and pin stop are checked again after the chain read (ChatGPT, Perplexity)', () => {
        expect(chat).toMatch(/if \(tapCheck \|\| escrowLock\.current \|\| !pair\) return;/);
        expect(chat).toMatch(/finally \{ escrowLock\.current = false; setTapCheck\(false\); \}/);
        const i = chat.indexOf('const info = await nftData(itemAddr)', chat.indexOf('const startEscrow'));
        const after = chat.slice(i, i + 1800);
        expect(after).toMatch(/if \(live\.current\.pin\)/);
        expect(after).toMatch(/live\.current\.key !== tapKey \|\| !live\.current\.ready/);
        expect(after.indexOf('live.current.key')).toBeLessThan(after.indexOf('onStartEscrow('));
    });
    it('the removal\'s wallet step is inside the paid wrapper; the wallet-disconnected sentence shows on removal errors (Perplexity)', () => {
        expect(client).toMatch(/paidStep\(async \(\) => \{\n\s+if \(!walletProof\) throw/);
        expect(devices).toMatch(/walletDisconnected\?: boolean \}\)\.walletDisconnected\n\s+\? `\$\{base\} Your trading wallet was disconnected/);
    });
    it('Locked: the join ticket is dropped on a chat or wallet change; wallet removal and restore stop queued checks first (Perplexity, Mistral)', () => {
        expect(locked).toMatch(/ticket\.current = null; \/\/ a join started for the old chat/);
        const r = locked.indexOf('const removeWithWallet = useCallback');
        expect(locked.slice(r, r + 300)).toMatch(/removing\.current = true;\n\s+runNo\.current\+\+;/);
        const s = locked.indexOf('const restore = useCallback');
        expect(locked.slice(s, s + 120)).toMatch(/runNo\.current\+\+;/);
    });
    it('Devices: a gone device shows nothing old; Older: an old open never fills the section later (Gemini, Meta, Perplexity)', () => {
        expect(devices).toMatch(/if \(!device \|\| !v\.me\) \{ setO\(null\); setConfirm\(null\); return; \}/);
        expect(older).toMatch(/if \(no === openNo\.current && activeNow\.current\) setItems/);
        expect(older).toMatch(/openNo\.current\+\+; opening\.current = false; setOpen\(false\); setItems\(null\); setError\(''\);/);
    });
    it('plainLabel never crashes on a name that is not text', () => {
        expect(plainLabel(undefined as unknown as string)).toBe('');
        expect(plainLabel(5 as unknown as string)).toBe('');
        expect(plainLabel('Phone')).toBe('Phone');
    });
});

describe('part 23B round 1, DeepSeek', () => {
    it('setup, restore-with-code and join keep the safety stop that start() shows (never overwritten by "setup")', () => {
        expect(locked).not.toMatch(/await start\(false\);/);
        expect((locked.match(/await start\(false\)\.catch\(\(\) => \{ \/\* shown by start\(\): its safety stop stays \(part 23B\) \*\/ \}\)/g) ?? []).length).toBe(4);
    });
    it('an answer or failure from an older chat or run never lands in, or stops, the current one', () => {
        expect(locked).toMatch(/\}\)\.catch\(\(e\) => \{\n\s+if \(session\.current !== s\) return;/);
    });
    it('after a payment, a safety stop is said as such; the tag no longer depends on the address setting', () => {
        expect(devices).toMatch(/revokeTxSent && isTamperStop\(e\)\)\n\s+return `Your wallet already sent the 0\.01 GRAM, but a safety check stopped/);
        expect(client).not.toMatch(/REVOKE_ADDRESS && removalPaid/);
        expect(read('app/src/ui/Older.tsx')).toMatch(/from \$\{when\(Math\.min\(\.\.\.plain\.map\(\(m\) => m\.at\)\)\)\} to \$\{when\(Math\.max/);
    });
});

describe('part 23B round 2, Perplexity', () => {
    it("approve's own texts reach the person (a wrong code no longer shows \"Chat is unreachable\")", () => {
        expect(devices).toMatch(/await c\.approveJoin\(api\(\), v\.me, v\.device\(\)!, j\.rid, typed\);\n\s+\}, undefined, approveErrorText\);/);
        const i = devices.indexOf('export function approveErrorText');
        const body = devices.slice(i, i + 300);
        expect(body).toMatch(/\/ Nothing was approved\\\.\/\.test\(e\.message\)\) return e\.message;/);
        expect(body).toMatch(/return chatErrorText\(e\);/);
        // every approve refusal in client.ts carries the phrase the sheet passes through
        const throws = client.match(/throw new Error\([^)]*Nothing was approved[^)]*\)/g) || [];
        expect(throws.length).toBeGreaterThanOrEqual(3);
    });
});

describe('part 23B round 2, Meta', () => {
    it('leaving the chat while the item is checked opens no escrow form', () => {
        const chat = read('app/src/ui/Chat.tsx');
        expect(chat).toMatch(/useEffect\(\(\) => \{ gone\.current = false; return \(\) => \{ gone\.current = true; \}; \}, \[\]\);/);
        expect(chat).toMatch(/const info = await nftData\(itemAddr\)\.catch\(\(\) => null\);\n\s+if \(gone\.current\) return;/);
    });
});

describe('part 23B round 2, ChatGPT', () => {
    it('the proposal is read again after the blockchain check, so one that expired meanwhile opens nothing', () => {
        const chat = read('app/src/ui/Chat.tsx');
        expect(chat).toMatch(/live\.current = \{ key: armKey, ready: escrowReady, pin: pinErr, shown \};/);
        const i = chat.indexOf('const info = await nftData(itemAddr)', chat.indexOf('const startEscrow'));
        const body = chat.slice(i, i + 1800);
        expect(body).toMatch(/const again = latestProposal\(usable\(live\.current\.shown\)\);\n\s+if \(!again \|\| again\.seq !== now\.seq \|\| again\.gram !== now\.gram\)/);
        expect(body.indexOf('const again')).toBeLessThan(body.indexOf('finally'));
    });
});

describe('part 23B round 2, Mistral', () => {
    it('the Locked card also says "already paid, safety stop, don\'t retry" for a tamper stop after the payment', () => {
        const l = read('app/src/ui/Locked.tsx');
        const i = l.indexOf('export function removeErrorText');
        const body = l.slice(i, i + 1200);
        expect(body).toMatch(/revokeTxSent && isTamperStop\(e\)\)\n\s+return `Your wallet already sent the 0\.01 GRAM, but a safety check stopped the removal: \$\{stopText\(e\)\} Don't retry until this is cleared\.`;/);
        expect(body.indexOf('isTamperStop(e)')).toBeLessThan(body.indexOf('Tap Remove again'));
    });
});
