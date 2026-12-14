// Names in NFT metadata are written by whoever made the item. Before we show one, strip
// characters that can hide text or flip its direction (8-AI review, part 12).

/** A metadata name as plain text: no control, invisible or text-direction characters, at most 60 characters. */
export function plainLabel(name: string): string {
    return stripHidden(name).slice(0, 60);
}

/** The same cleaning without the length cap (for labels we built ourselves, which may carry a marker). */
export function stripHidden(name: string): string {
    return name.replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '').trim();
}

/** Outside Telegram's username and number collections, a name that starts like a username or
 *  number ("@durov", "+888...") is marked, so it can't pass for the real Telegram item. */
export function notTelegramStyle(label: string, kind: string | null): string {
    if (kind === 'username' || kind === 'number') return label;
    return /^[@+＠＋]/.test(label) ? `${label} (not a Telegram ${label.startsWith('+') || label.startsWith('＋') ? 'number' : 'username'})` : label;
}

/** A label whose item has not been confirmed by the collection it names. */
export function withUnverified(label: string): string {
    return label.endsWith(' (unverified)') ? label : `${label} (unverified)`;
}
