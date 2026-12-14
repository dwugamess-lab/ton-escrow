// Item 65 (12 Dec 2026): the optional backup code. Argon2id (libsodium) + secretbox, stored in
// Telegram CloudStorage (4,096-character limit).
import { e2eeReady, newAccountKey } from '../app/src/e2ee/core';
import { b64url } from '../app/src/e2ee/keylog';
import {
    BACKUP_MAX_CHARS, BACKUP_WARNING, BackupError, BackupKey, CODE_ALPHABET, backupGenOf, confirmGroups, deriveBackupKey, groupsMatch, makeCode, newSalt, normalizeCode,
    openBackup, openBackupFull, sealBackup,
} from '../app/src/e2ee/backup';

beforeAll(async () => { await e2eeReady(); });
const keys = (n: number): BackupKey[] => Array.from({ length: n }, (_, i) => { const k = newAccountKey(); return { gen: i + 1, pk: b64url(k.pk), sk: b64url(k.sk) }; });

describe('backup code (item 65)', () => {
    it('codes look like TS-XXXX-XXXX-XXXX-XXXX-XXXX, are random, and typing mistakes are forgiven', async () => {
        const c = await makeCode();
        expect(c).toMatch(new RegExp(`^TS(-[${CODE_ALPHABET}]{4}){5}$`));
        const seen = new Set<string>();
        for (let i = 0; i < 200; i++) seen.add(await makeCode());
        expect(seen.size).toBe(200);
        const norm = normalizeCode(c)!;
        expect(normalizeCode(c.toLowerCase().replace(/-/g, ' '))).toBe(norm);
        expect(normalizeCode(norm)).toBe(norm);
        expect(normalizeCode('TS-0000-1111-2222-3333-444O')).toBe(normalizeCode('TS-0000-1111-2222-3333-4440'));
        expect(normalizeCode('TS-1234')).toBeNull();
        expect(normalizeCode('abandon ability able about above absent absorb abstract')).toBeNull();
        expect(BACKUP_WARNING).toMatch(/NOT your wallet recovery phrase/);
    });

    it('backs up and restores the account keys with the right code; a wrong code fails', async () => {
        const code = await makeCode();
        const salt = await newSalt();
        const k = keys(3);
        const { blob, kept } = await sealBackup(await deriveBackupKey(code, salt), salt, k);
        expect(kept).toBe(3);
        expect(blob).not.toContain(k[0].sk);
        const back = await openBackup(code.toLowerCase(), blob);
        expect(back.sort((a, b) => a.gen - b.gen)).toEqual(k);
        const other = await makeCode();
        await expect(openBackup(other, blob)).rejects.toThrow(BackupError);
        await expect(openBackup('not a code', blob)).rejects.toThrow(/isn't a Twinseal backup code/);
        await expect(openBackup(code, blob.replace(/"ct":"./, '"ct":"A'))).rejects.toThrow(BackupError);
    }, 30000);

    it('item 67 review E3: the backup number is inside the locked part, and a changed outer number is refused', async () => {
        const code = await makeCode();
        const salt = await newSalt();
        const k = keys(2);
        const { blob } = await sealBackup(await deriveBackupKey(code, salt), salt, k, undefined, undefined, 7);
        expect(backupGenOf(blob)).toBe(7);
        expect(backupGenOf(null)).toBe(0);
        const full = await openBackupFull(await deriveBackupKey(code, salt), blob);
        expect(full.gen).toBe(7);
        expect(full.keys.length).toBe(2);
        expect((await openBackup(code, blob)).length).toBe(2);
        // someone bumps the outer number to make an old backup look newest: it no longer opens as valid
        await expect(openBackupFull(await deriveBackupKey(code, salt), blob.replace('"g":7', '"g":9'))).rejects.toThrow(/damaged/);
        // a backup from before numbers still opens (number 0)
        const old = await sealBackup(await deriveBackupKey(code, salt), salt, k);
        expect((await openBackupFull(await deriveBackupKey(code, salt), old.blob)).gen).toBe(0);
    }, 60000);

    it('item 67 review C3: the person types two different groups of the new code back before it is saved', async () => {
        for (let i = 0; i < 300; i++) {
            const [a, b] = confirmGroups(new Uint8Array([Math.floor(Math.random() * 256), Math.floor(Math.random() * 256)]));
            expect(a).toBeGreaterThanOrEqual(1); expect(b).toBeLessThanOrEqual(5); expect(a).toBeLessThan(b);
        }
        const code = 'TS-AB12-CD34-EF56-GH78-JK90';
        expect(groupsMatch(code, [2, 4], ['CD34', 'GH78'])).toBe(true);
        expect(groupsMatch(code, [2, 4], ['cd34 ', 'gh-78'])).toBe(true);
        expect(groupsMatch(code, [1, 5], ['AB12', 'JK9O'])).toBe(true);   // O read as 0
        expect(groupsMatch(code, [2, 4], ['CD34', 'GH79'])).toBe(false);
        expect(groupsMatch(code, [2, 4], ['GH78', 'CD34'])).toBe(false);
    });

    it('always fits Telegram CloudStorage: oldest keys are dropped first', async () => {
        const code = await makeCode();
        const salt = await newSalt();
        const many = keys(80);
        const { blob, kept } = await sealBackup(await deriveBackupKey(code, salt), salt, many);
        expect(blob.length).toBeLessThanOrEqual(BACKUP_MAX_CHARS);
        expect(kept).toBeGreaterThan(20);
        expect(kept).toBeLessThan(80);
        const back = await openBackup(code, blob);
        expect(Math.max(...back.map((x) => x.gen))).toBe(80); // the newest is always kept
    }, 30000);

    it('a key pair that does not match is dropped on restore', async () => {
        const code = await makeCode();
        const salt = await newSalt();
        const k = keys(2);
        k[0] = { ...k[0], sk: keys(1)[0].sk };
        const back = await openBackup(code, (await sealBackup(await deriveBackupKey(code, salt), salt, k)).blob);
        expect(back.map((x) => x.gen)).toEqual([2]);
    }, 30000);
});
