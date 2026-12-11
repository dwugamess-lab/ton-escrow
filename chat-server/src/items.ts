// Shared by new-listing alerts (listings.ts) and the daily sales recap (sales.ts): kinds of items,
// their labels, and how amounts are written. No React or Cloudflare here, so tests use it directly.
import { Address, fromNano } from '@ton/core';

// Same addresses as app/src/telegramItems.ts (a test checks they match). Every other allowed
// collection is a Telegram gift collection (docs/GIFT_COLLECTIONS.md).
export const TG_USERNAMES = 'EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi';
export const TG_NUMBERS = 'EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N';
export const KIND = { username: 1, number: 2, gift: 4 } as const;
export type KindName = keyof typeof KIND;
export const ALL_KINDS = KIND.username | KIND.number | KIND.gift;
export const KIND_WORD: Record<number, string> = { 1: 'A Telegram username', 2: 'An anonymous number', 4: 'A Telegram gift' };

export function kindOf(collection: Address): number {
    if (collection.equals(Address.parse(TG_USERNAMES))) return KIND.username;
    if (collection.equals(Address.parse(TG_NUMBERS))) return KIND.number;
    return KIND.gift;
}

/** Same rule as the app (app/src/telegramItems.ts, telemintLabel; a test checks they agree):
 *  "88801234567" -> "+88801234567", "durov" -> "@durov", "plushpepe-1081" -> "Plushpepe #1081".
 *  Anything else -> null, so no odd text from a contract can reach a message. */
export function telemintLabel(token: string): string | null {
    const t = token.trim().toLowerCase();
    if (/^\d{4,20}$/.test(t)) return '+' + t;
    const gift = t.match(/^([a-z0-9]+)-(\d{1,9})$/);
    if (gift) return `${gift[1].charAt(0).toUpperCase() + gift[1].slice(1)} #${gift[2]}`;
    if (/^[a-z0-9_]{1,64}$/.test(t)) return '@' + t;
    return null;
}


export const gram = (nano: number | bigint) => `${fromNano(BigInt(nano))} GRAM`;
