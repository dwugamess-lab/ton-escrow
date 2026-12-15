// Locked chat: device names (item 67 review, M20). A key log is readable by the other people you chat with,
// so a name like "Kave's iPhone" would tell them more than they need. In the log a device's name is sealed
// (crypto_box_seal) to the person's own account key: their own devices open it, everyone else sees only
// "Phone" or "Computer". A first device (no account key yet) is written as the plain kind word.
// Kept free of import.meta so the tests can import it.
import { AccountKey, e2eeReady } from './core';
import { b64url, fromB64url } from './keylog';

export const SEALED_NAME_PREFIX = 's1:';
export const kindName = (kind: 'phone' | 'desktop'): string => (kind === 'desktop' ? 'Computer' : 'Phone');
export const isSealedName = (name: string): boolean => name.startsWith(SEALED_NAME_PREFIX);

/** What goes into the log for a new device: sealed to the current account key, or the plain kind word. */
export async function logDeviceName(name: string, kind: 'phone' | 'desktop', accountPk: string | null | undefined): Promise<string> {
    if (!accountPk) return kindName(kind);
    const s = await e2eeReady();
    const clean = name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) || kindName(kind);
    return SEALED_NAME_PREFIX + b64url(s.crypto_box_seal(new TextEncoder().encode(clean), fromB64url(accountPk)));
}

/** The name to show on the person's own devices: opened with any account key generation they hold. */
export async function ownDeviceName(card: { name: string; kind: 'phone' | 'desktop' }, keys: AccountKey[]): Promise<string> {
    if (!isSealedName(card.name)) return card.name;
    const s = await e2eeReady();
    let box: Uint8Array;
    try { box = fromB64url(card.name.slice(SEALED_NAME_PREFIX.length)); } catch { return kindName(card.kind); }
    for (const k of keys) {
        try {
            const t = new TextDecoder('utf-8', { fatal: true }).decode(s.crypto_box_seal_open(box, k.pk, k.sk));
            if (t.length >= 1 && t.length <= 40 && !/[\u0000-\u001f\u007f]/.test(t)) return t;
        } catch { /* not this generation */ }
    }
    return kindName(card.kind);
}

/** The name other people see: never the real name (older plain names included). */
export const publicDeviceName = (card: { kind: 'phone' | 'desktop' }): string => kindName(card.kind);
