// Names in NFT metadata are written by whoever made the item. Before we show one, strip
// characters that can hide text or flip its direction (8-AI review, part 12).

/** A metadata name as plain text: no control, invisible or text-direction characters, at most 60 characters. */
export function plainLabel(name: string): string {
    // A name read from stored data may not be text at all: never crash on it (part 23B).
    return cutChars(stripHidden(typeof name === 'string' ? name : ''), 60);
}

/** The first `max` characters, never splitting an emoji or other two-part character in half. */
export function cutChars(s: string, max: number): string {
    const cps = Array.from(s);
    return cps.length > max ? cps.slice(0, max).join('') : s;
}

/** Characters that are invisible or change text direction: controls, soft hyphen, combining
 *  grapheme joiner, Hangul fillers, zero-width and direction marks, invisible operators, the
 *  BOM, braille blank and Unicode tag characters (8-AI review, parts 12 and 14). */
export const HIDDEN_CHARS = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}]/gu;

/** The same cleaning without the length cap (for labels we built ourselves, which may carry a marker). */
export function stripHidden(name: string): string {
    return name.replace(HIDDEN_CHARS, '').trim();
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
