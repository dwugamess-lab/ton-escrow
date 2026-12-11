// Telegram's own NFTs: usernames, +888 numbers and gifts. No Vite or React here, so the
// tests can check these rules directly.
//
// All three answer Telegram's `get_telemint_token_name` getter, but they are different
// contracts. Only usernames and numbers refuse a transfer that would leave the item with
// less than 1 GRAM (error 206, tests/Telemint.spec.ts). Gift items run other code: on
// mainnet (checked 11 Dec 2026) gift items holding about 0.03 GRAM accept ordinary
// transfers with 0.0025 to 0.2 GRAM attached. So the 1 GRAM top-up is for usernames and
// numbers only: adding it to a gift would just hand the seller's GRAM to the buyer.
import { Address, toNano } from '@ton/core';

export const TG_USERNAMES = 'EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi';
export const TG_NUMBERS = 'EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N';
const NAME_COLLECTIONS = [Address.parse(TG_USERNAMES), Address.parse(TG_NUMBERS)];

/** True only for the Telegram Usernames and Anonymous Numbers collections. */
export function isUsernameOrNumberCollection(collection: Address | null | undefined): boolean {
    return !!collection && NAME_COLLECTIONS.some((c) => c.equals(collection));
}

/** Least balance Telegram's username/number items accept after a transfer. */
export const TELEMINT_MIN_BALANCE = toNano('1');

/** GRAM to add to a deposit so the item keeps its 1 GRAM after the transfer. 0 for
 *  everything except usernames and numbers (pass isUsernameOrNumberCollection(...)). Capped at 1 GRAM; includes a small margin
 *  for storage fees between now and delivery. */
export function telemintTopUpFor(isUsernameOrNumber: boolean, itemBalance: bigint): bigint {
    if (!isUsernameOrNumber) return 0n;
    if (itemBalance >= TELEMINT_MIN_BALANCE + toNano('0.01')) return 0n;
    const need = TELEMINT_MIN_BALANCE - itemBalance + toNano('0.02');
    return need > TELEMINT_MIN_BALANCE ? TELEMINT_MIN_BALANCE : need;
}

/** "plushpepe" -> "Plushpepe". Telegram's short gift names have no spaces, so this is only
 *  a fallback: the indexer's name ("Plush Pepe #1081") is always preferred. */
function cap(word: string): string {
    return word.charAt(0).toUpperCase() + word.slice(1);
}

/** A display label from Telegram's own token name:
 *  "88801234567" -> "+88801234567", "durov" -> "@durov", "plushpepe-1081" -> "Plushpepe #1081".
 *  Usernames can only use a-z, 0-9 and "_", so a "-" always means a gift. */
export function telemintLabel(token: string): string | null {
    const t = token.trim().toLowerCase();
    if (/^\d{4,20}$/.test(t)) return '+' + t;
    const gift = t.match(/^([a-z0-9]+)-(\d{1,9})$/);
    if (gift) return `${cap(gift[1])} #${gift[2]}`;
    if (/^[a-z0-9_]{1,64}$/.test(t)) return '@' + t;
    return null;
}

/** A label from an item's metadata link (nft.fragment.com/username|number|gift/...json). */
export function labelFromUri(uri: string): string | null {
    const u = uri.match(/\/username\/([a-z0-9_]{1,64})\.json$/i);
    if (u) return '@' + u[1].toLowerCase();
    const num = uri.match(/\/number\/(\d{4,20})\.json$/);
    if (num) return '+' + num[1];
    const gift = uri.match(/\/gift\/([a-z0-9]+-\d{1,9})\.json$/i);
    if (gift) return telemintLabel(gift[1]);
    return null;
}

/** The picture of a Telegram gift, from its metadata link. Only Fragment's own gift links
 *  are accepted ("https://nft.fragment.com/gift/vicecream-330610.json"), and the picture
 *  link is built here on the same host, so metadata can never point the app at another
 *  site. Callers must also check that the item's collection is on our gift list. */
export function giftImageFromUri(uri: unknown): string | null {
    if (typeof uri !== 'string') return null;
    const m = uri.match(/^https:\/\/nft\.fragment\.com\/gift\/([a-z0-9]{1,40}-\d{1,9})\.json$/);
    return m ? `https://nft.fragment.com/gift/${m[1]}.webp` : null;
}

export type ItemKind = 'username' | 'number' | 'gift' | 'domain' | 'other';
