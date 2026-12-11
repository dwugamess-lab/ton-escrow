// Shared by new-listing alerts (listings.ts) and the daily sales recap (sales.ts): kinds of items,
// their labels, and how amounts are written. No React or Cloudflare here, so tests use it directly.
import { Address, fromNano } from '@ton/core';

// Same addresses as app/src/telegramItems.ts (a test checks they match). Every other allowed
// collection is a Telegram gift collection (docs/GIFT_COLLECTIONS.md).
export const TG_USERNAMES = 'EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi';
export const TG_NUMBERS = 'EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N';
// Official TON DNS collection (.ton domains), same as app/src/tonDomains.ts (a test checks).
export const TON_DNS = 'EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz';
export const KIND = { username: 1, number: 2, gift: 4, domain: 8 } as const;
export type KindName = keyof typeof KIND;
export const ALL_KINDS = KIND.username | KIND.number | KIND.gift | KIND.domain;
export const KIND_WORD: Record<number, string> = { 1: 'A Telegram username', 2: 'An anonymous number', 4: 'A Telegram gift', 8: 'A .ton domain' };

export function kindOf(collection: Address): number {
    if (collection.equals(Address.parse(TG_USERNAMES))) return KIND.username;
    if (collection.equals(Address.parse(TG_NUMBERS))) return KIND.number;
    if (collection.equals(Address.parse(TON_DNS))) return KIND.domain;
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

/** Same rule as the app (app/src/tonDomains.ts, domainLabel; a test checks they agree):
 *  "alexbecker" or "alexbecker.ton" -> "alexbecker.ton". Anything else -> null. */
export function domainLabel(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const t = raw.trim().toLowerCase().replace(/\.ton$/, '');
    if (!/^[a-z0-9](?:[a-z0-9-]{0,124}[a-z0-9])?$/.test(t)) return null;
    return t + '.ton';
}

/** An item's label from its own on-chain name: get_domain for .ton domains, Telegram's
 *  get_telemint_token_name for the rest. Never metadata. */
export async function itemLabel(reads: { tokenName?: (nft: Address) => Promise<string | null>; domainName?: (nft: Address) => Promise<string | null> }, nft: Address, kind: number): Promise<string | null> {
    if (kind === KIND.domain) {
        const d = reads.domainName ? await reads.domainName(nft) : null;
        return d ? domainLabel(d) : null;
    }
    const token = reads.tokenName ? await reads.tokenName(nft) : null;
    return token ? telemintLabel(token) : null;
}

export const gram = (nano: number | bigint) => `${fromNano(BigInt(nano))} GRAM`;
