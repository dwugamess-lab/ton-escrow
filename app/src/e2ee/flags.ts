// Link and wallet-address warnings for a chat message. Shared: the chat server uses it for normal
// messages, and for locked messages (item 60) the app runs the same check on the phone, because the
// server can't read them.
import { Address } from '@ton/core';

// Common top-level domains seen in scam links (on top of any "scheme://", "www." and t.me links).
const TLDS = 'com|net|org|io|app|xyz|me|ton|link|ly|ru|cc|top|site|online|dev|co|info|biz|us|uk|to|gg|vip|club|live|shop|store|pro|cloud|tech|space|website|click|fun|icu|cyou|lol|ink|run|bot|wallet|finance|exchange|network|org\\.ua|in|ai|so|sh|gl|lt|pw|tk|ml|ga|cf|gq|su';
const SCHEME_RE = /\b[a-z][a-z0-9+.-]{1,30}:\/\//i;                 // https://, ton://transfer/..., tg://, tonkeeper://
const LINK_RE = new RegExp(`(www\\.|\\bt\\.me\\/|\\btelegram\\.(me|dog)\\/|\\b[a-z0-9][a-z0-9-]*\\.(${TLDS})\\b)`, 'i');
const FRIENDLY_RE = /(?:^|[^A-Za-z0-9_+/-])([EUk0][Qf][A-Za-z0-9_+/-]{46})(?![A-Za-z0-9_+/-])/g; // TON wallet address, user-friendly form
const RAW_RE = /(?:^|[^0-9a-f:])-?[01]:[0-9a-f]{64}(?![0-9a-f])/i;    // TON wallet address, raw form
const DNS_RE = /\b[a-z0-9][a-z0-9-]{2,125}\.(ton|t\.me)\b/i;         // name.ton: wallets accept these as a payee

/**
 * What the app should warn about in a message. Checked on a copy with look-alike characters
 * folded (full-width letters, "t\u200B.me") so simple tricks don't hide a link.
 *   hasLink:    a web or app link (most chat scams start with one)
 *   hasAddress: a wallet address or .ton name ("pay me here" is the classic escrow scam)
 */
export function messageFlags(text: string): { hasLink: boolean; hasAddress: boolean } {
    // Every invisible format character (Unicode category Cf: zero-width, bidi controls, tags, soft hyphen) is removed,
    // and ideographic full stops count as dots (item 67 review, M8). Only this copy is changed; the text is shown as sent.
    const folded = text.normalize('NFKC').replace(/[\p{Cf}\u180E\u034F\u115F\u1160\u3164\uFFA0]/gu, '').replace(/[\u3002\uFF61]/g, '.');
    let hasAddress = RAW_RE.test(folded) || DNS_RE.test(folded);
    for (const m of folded.matchAll(FRIENDLY_RE)) {
        try { Address.parseFriendly(m[1]); hasAddress = true; break; } catch { /* not a real address (checksum) */ }
    }
    return { hasLink: SCHEME_RE.test(folded) || LINK_RE.test(folded), hasAddress };
}
