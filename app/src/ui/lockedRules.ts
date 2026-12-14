// Locked chat rules without React or build settings, so tests can load them (item 67 review, parts 10-11).
import { Address } from '@ton/core';
import { chatErrorText } from '../chatCore';

/** A device approved with the wallet only waits 24 h; a server time further away than this is not believed (D11). */
export const MAX_PENDING_WAIT_S = 25 * 3600;
/** After this many background key steps fail in a row, the person is told (D8). */
export const SOFT_FAIL_LIMIT = 3;
/** At most this many "seen" hashes from the other side are tracked (D10: the list comes from the server). */
export const MAX_ACK_HASHES = 1000;

/** A server time for "ready at", kept within the real 24-hour wait (D11). */
export const clampReadyAt = (readyAt: number, nowS = Date.now() / 1000) =>
    Math.min(Number.isFinite(readyAt) ? readyAt : 0, Math.floor(nowS) + MAX_PENDING_WAIT_S);

/** Does the waiting (pending) log entry from the server add (or renew) exactly this device key? (D5: parsed, not a text search) */
export function pendingIsDevice(entry: unknown, signPkB64: string): boolean {
    if (typeof entry !== 'string') return false;
    try {
        const e = JSON.parse(entry);
        // A wallet-only renew of an expired device names it as target (whole-picture review, W-F).
        return !!e && ((e.type === 'add' && typeof e.device?.signPk === 'string' && e.device.signPk === signPkB64) ||
            (e.type === 'renew' && typeof e.target === 'string' && e.target === signPkB64));
    } catch { return false; }
}

// Wallets whose security-key history this device has seen. If the server later shows an EMPTY history for
// one of them, locked chat stops instead of quietly starting a fresh setup (D12).
const LOGS_KEY = 'twinseal_e2ee_logs_v1';
export function hadLog(wallet: string): boolean {
    try { return (JSON.parse(localStorage.getItem(LOGS_KEY) || '[]') as string[]).includes(wallet); } catch { return false; }
}
export function rememberLog(wallet: string): void {
    try {
        const a = JSON.parse(localStorage.getItem(LOGS_KEY) || '[]') as string[];
        if (!a.includes(wallet)) localStorage.setItem(LOGS_KEY, JSON.stringify([...a, wallet].slice(-50)));
    } catch { /* private mode: no anchor */ }
}
export const LOG_GONE_TEXT = 'Your security-key history for this wallet is missing on the server, but this device saw it before. Locked chat stopped for safety. Nothing was sent. Contact Twinseal support before you set anything up again.';

/** Did a stop come from data that failed a safety check (not from a busy network)? Those never clear by themselves (R6). */
export function isTamperStop(e: unknown): boolean {
    if (!e || typeof e !== 'object' || 'status' in e) return false;
    const code = (e as any).code, msg = String((e as any).message ?? '');
    return code === 'fork' || code === 'rollback' || code === 'root-mismatch' || code === 'log-gone'
        || (code === 'invalid' && /failed a check|another wallet/.test(msg));
}

export function stopText(e: unknown): string {
    // Our own safety checks carry a code and their own words. A chat server error is never shown word for
    // word here (D14): a hacked server could put any text on the safety card.
    if (e && typeof e === 'object' && !('status' in e) && 'code' in e && (e as any).code && typeof (e as any).message === 'string') return (e as any).message;
    if (e && typeof e === 'object' && 'status' in e) {
        const st = Number((e as any).status);
        if (st === 0 || st >= 500) return chatErrorText(e);
        return `The chat server refused a locked chat step (error ${st}). Nothing was sent. Try again in a minute.`;
    }
    return chatErrorText(e);
}

/** A short piece of a device's public key, so two devices with the same name can be told apart (D14). */
export const keyTag = (signPk: string) => signPk.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();

/** The server's list with one row per device key: a repeated key is dropped and counted (R9). */
export function uniqueDevices<T extends { signPk: string }>(rows: T[]): { rows: T[]; repeated: number } {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const d of rows) { if (seen.has(d.signPk)) continue; seen.add(d.signPk); out.push(d); }
    return { rows: out, repeated: rows.length - out.length };
}

/** Pins are kept per wallet AND chat (item 67 N8): switching the chat wallet on this phone must not look like tampering. */
export const pinKey = (wallet: string | null | undefined, chatId: string): string => {
    let w = '?';
    try { if (wallet) w = Address.parse(wallet).toRawString(); } catch { w = '?'; }
    return `${w}|${chatId}`;
};

/**
 * The chat sign-in code is exactly 48 hex characters (24 random bytes, chat-server newId() twice). Locked-chat device
 * approvals are 96 hex characters (nonce + step hash), so the two can never be swapped (item 67 review, H5).
 */
export const isLoginPayload = (p: unknown): p is string => typeof p === 'string' && /^[0-9a-f]{48}$/.test(p);

/**
 * A locked message this app first saw AFTER its device was removed (item 67 review, H1/A2): hidden behind a tap,
 * never deleted, never used for offers, prices or Start escrow. The date is the removal time; on a fresh install
 * this app can't tell whether the message came before the removal, so it says so.
 */
export const isAfterRemoval = (flags: string[] | undefined): boolean => !!flags?.includes('after-removal');
export function afterRemovalLabel(removedAt: number | undefined, flags: string[] | undefined): string {
    const unknown = !!flags?.includes('seen-time-unknown') || !removedAt;
    const when = removedAt ? new Date(removedAt * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    if (!when) return "From a device that was removed (removal time unknown). Not verified, don't act on it.";
    return unknown
        ? `From a device removed on ${when}. This device can't tell if it was sent before the removal. Not verified, don't act on it.`
        : `From a device removed on ${when}. Not verified, don't act on it.`;
}
/** Messages Start escrow may use: no problem rows, nothing from a removed device, nothing out of order. */
export const usableForDeals = (m: { problem?: string; lockedFlags?: string[] }): boolean =>
    !m.problem && !m.lockedFlags?.includes('removed-device') && !m.lockedFlags?.includes('after-removal') && !m.lockedFlags?.includes('out-of-order');

/** What a waiting wallet-only step does, for the warning cards (whole-picture review, W-F: a waiting removal is not a join). */
export type WaitingKind = 'join' | 'renew' | 'remove';
export function waitingKind(entry: unknown): WaitingKind {
    try { const e = JSON.parse(String(entry)); return e?.type === 'remove' ? 'remove' : e?.type === 'renew' ? 'renew' : 'join'; } catch { return 'join'; }
}
/** The warning line for a waiting wallet-only step. */
export function waitingText(kind: WaitingKind, name: string, readyAt: number, self = false, nowS = Date.now() / 1000): { title: string; body: string } {
    const hours = readyAt > nowS ? Math.max(1, Math.ceil((readyAt - nowS) / 3600)) : 0;
    if (kind === 'remove') {
        return self
            ? { title: 'Your wallet asked to remove THIS device from locked chat.', body: `${hours ? `In about ${hours} hours` : 'Soon'} it can no longer read new locked messages. If this wasn't you, stop it on another of your devices (⋯ then Devices).` }
            : { title: `Your wallet asked to remove ${name} from locked chat.`, body: `${hours ? `It will be removed in about ${hours} hours.` : 'It can be removed now.'} If this wasn't you, tap ⋯ then Devices and stop it.` };
    }
    return {
        title: `${name} was approved with your wallet only and is waiting to ${kind === 'renew' ? 'come back to' : 'join'} your locked chat.`,
        body: `${hours ? `It can ${kind === 'renew' ? 'come back' : 'join'} in about ${hours} hours.` : `It can ${kind === 'renew' ? 'come back' : 'join'} now.`} If this wasn't you, tap ⋯ then Devices and stop it.`,
    };
}
