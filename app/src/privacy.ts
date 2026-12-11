// Deal chat privacy helpers (items 50 and 51, 11 Dec 2026). No Vite or React here, so the
// tests can check these rules directly.
//
// In deal chat the other person sees your wallet address, never your Telegram name, username
// or ID. But a wallet address is public: anyone can look up what it holds. Two things in a
// wallet can point to the person behind it:
// - Telegram gifts can carry "original details" in their public metadata and on their
//   t.me/nft page: "Gifted by NAME to NAME on DATE", plus both Telegram user ids (checked
//   live on toncenter, 11 Dec 2026: about 1 in 10 of the gifts we sampled).
// - A Telegram username or +888 number can be the one on the owner's Telegram account, and a
//   .ton name may be one the owner uses elsewhere.
// The app warns about both. It never says a wallet is "clean": a check of what a wallet holds
// can't see its history or what its owner said elsewhere.
import { Address } from '@ton/core';
import { TG_NUMBERS, TG_USERNAMES } from './telegramItems';

/** The official TON DNS (.ton names) collection. */
export const TON_DNS = 'EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz';

// Control characters, invisible characters and text-direction tricks: metadata is written by
// whoever sent the gift, so a name could try to rearrange the sentence it sits in.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f­؜᠎​-‏‪-‮⁠-⁩﻿]/g;
const MAX_LINE = 160;
const MAX_NAME = 40;

function clean(s: unknown, max: number): string {
    if (typeof s !== 'string') return '';
    const t = s.replace(/[\t\n\v\f\r\u2028\u2029]/g, ' ').replace(HIDDEN, '').replace(/\s+/g, ' ').trim();
    return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

/**
 * The public "Gifted by … to … on …" line of a Telegram gift, from the indexer's token_info
 * (toncenter v3: description, extra.original_details). null when the gift shows none.
 * Callers must check that the item is from a vetted gift collection first.
 */
export function giftOriginText(tokenInfo: unknown): string | null {
    const ti: any = tokenInfo;
    if (!ti || typeof ti !== 'object') return null;
    const desc = typeof ti.description === 'string' ? ti.description : '';
    const at = desc.search(/\bGifted (by|to)\b/);
    if (at >= 0) {
        const line = clean(desc.slice(at), MAX_LINE);
        if (line) return line;
    }
    const od = ti.extra?.original_details;
    if (od && typeof od === 'object' && (od.recipient_telegram_id != null || od.sender_telegram_id != null || od.recipient_name || od.sender_name)) {
        const by = clean(od.sender_name, MAX_NAME);
        const to = clean(od.recipient_name, MAX_NAME);
        return clean(`Gifted${by ? ` by ${by}` : ''} to ${to || 'a Telegram user'}.`, MAX_LINE);
    }
    return null;
}

/** What the wallet check needs to know about one item the wallet holds. */
export type HeldItem = { collection: Address | null; name: string; giftOrigin?: string | null };
/** Items in a wallet that can point to its owner, by kind (display names). */
export type Exposure = { usernames: string[]; numbers: string[]; domains: string[]; gifts: string[] };

const same = (a: Address | null, b: string) => { try { return !!a && a.equals(Address.parse(b)); } catch { return false; } };

/** Sorts a wallet's items into the kinds that can point to its owner. null when none was found. */
export function walletExposure(items: HeldItem[]): Exposure | null {
    const e: Exposure = { usernames: [], numbers: [], domains: [], gifts: [] };
    for (const it of items) {
        const name = clean(it.name, MAX_NAME) || 'An item';
        if (same(it.collection, TG_USERNAMES)) e.usernames.push(name);
        else if (same(it.collection, TG_NUMBERS)) e.numbers.push(name);
        else if (same(it.collection, TON_DNS)) e.domains.push(name);
        else if (it.giftOrigin) e.gifts.push(name);
    }
    for (const k of Object.keys(e) as (keyof Exposure)[]) e[k].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    return e.usernames.length + e.numbers.length + e.domains.length + e.gifts.length ? e : null;
}

/** Remembers which findings someone dismissed: the note comes back when something new shows up. */
export function exposureKey(wallet: string, e: Exposure): string {
    let w = wallet;
    try { w = Address.parse(wallet).toRawString(); } catch { /* keep as given */ }
    const all = [...e.usernames.map((n) => 'u:' + n), ...e.numbers.map((n) => 'n:' + n), ...e.domains.map((n) => 'd:' + n), ...e.gifts.map((n) => 'g:' + n)];
    // A short, stable fingerprint (FNV-1a): only used as a local storage key on this device.
    let h = 0x811c9dc5;
    for (const ch of all.join('|')) { h ^= ch.codePointAt(0)!; h = Math.imul(h, 0x01000193) >>> 0; }
    return `twinseal_wallet_note_v1:${w}:${h.toString(16)}`;
}

function list(names: string[]): string {
    const shown = names.slice(0, 3);
    const more = names.length - shown.length;
    return shown.join(', ') + (more > 0 ? ` and ${more} more` : '');
}

/** Plain sentences for the wallet note, one per kind found. */
export function exposureLines(e: Exposure): string[] {
    const out: string[] = [];
    if (e.usernames.length) out.push(`${list(e.usernames)}: if this is the username on your Telegram account, t.me opens your profile.`);
    if (e.numbers.length) out.push(`${list(e.numbers)}: if this is your Telegram account's number, people who save it may find your profile.`);
    if (e.domains.length) out.push(`${list(e.domains)}: if you use this name anywhere else, people can recognise you.`);
    if (e.gifts.length) out.push(`${list(e.gifts)}: ${e.gifts.length > 1 ? "these gifts' public pages say" : "this gift's public page says"} who sent and received it.`);
    return out;
}

export const EXPOSURE_TITLE = 'This wallet can point to you';
export const EXPOSURE_INTRO = 'The other person sees your wallet address, and anyone can look up what it holds. We found:';
export const EXPOSURE_TIP = 'For more privacy, chat and trade from a separate wallet that holds only what you are selling or the GRAM you are paying with.';
