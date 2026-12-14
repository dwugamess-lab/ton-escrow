// .ton domains (TON DNS). No Vite or React here, so the tests can check these rules directly.
//
// Facts from the official contract (github.com/ton-blockchain/dns-contract, func/nft-item.fc and
// dns-utils.fc) and checked on mainnet on 11 Dec 2026 (docs/TON_DOMAINS.md):
//   - A domain must be renewed once a year: 1 year = 31,622,400 seconds (366 days) after its
//     `last_fill_up_time`. After that, anyone can start an auction for it and the owner loses it.
//   - Every owner action renews it, and so does every TRANSFER: the item stores now() as its new
//     last_fill_up_time. So locking a domain in a Twinseal escrow contract renews it for a year,
//     and so does delivering it to the buyer.
//   - `get_editor` returns the owner, so "who can change where the domain points" always moves
//     with the domain. Nothing extra to hand over.
//   - The item keeps 1 GRAM for itself and sends the rest of the transfer value back, so no
//     top-up is needed (unlike Telegram usernames and numbers).
// The real risk for a buyer is a listing that sits in escrow for almost a year: if the yearly
// renewal falls due while it is listed, the domain could be auctioned away. So buying is
// refused when fewer than DOMAIN_MIN_DAYS remain, and the seller is asked to list again.
import { Address } from '@ton/core';

/** The official TON DNS collection (.ton domains), mainnet. No owner, no royalty. */
export const TON_DNS = 'EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz';
/** Code hash of the domain items, the same on every item checked (docs/TON_DOMAINS.md). */
export const TON_DNS_ITEM_CODE_HASH = 'i1/8nr/TkGTY1fVuRlnIJrt1k5I/XKSHKL5NYK9vUfk=';
/** one_year in the contract (dns-utils.fc): 366 days. */
export const DNS_ONE_YEAR = 31_622_400;
/** Least time a domain must have left before its yearly renewal, for a buyer to pay. */
export const DOMAIN_MIN_DAYS = 60;
const DAY = 86_400;

const DNS = Address.parse(TON_DNS);
/** True only for the official TON DNS collection. */
export function isTonDnsCollection(collection: Address | null | undefined): boolean {
    return !!collection && DNS.equals(collection);
}

/** "alexbecker" or "alexbecker.ton" -> "alexbecker.ton". Anything that is not a plain
 *  domain name (lowercase letters, digits, "-") -> null, so odd text never reaches the screen. */
export function domainLabel(raw: unknown): string | null {
    if (typeof raw !== 'string') return null;
    const t = raw.trim().toLowerCase().replace(/\.ton$/, '');
    if (!/^[a-z0-9](?:[a-z0-9-]{0,124}[a-z0-9])?$/.test(t)) return null;
    return t + '.ton';
}

/** What the chain says about a domain right now. */
export interface DomainStatus { lastFillUp: number; inAuction: boolean }

/** When the yearly renewal falls due (unix seconds). */
export function domainExpiresAt(lastFillUp: number): number {
    return lastFillUp + DNS_ONE_YEAR;
}

export type DomainCheck =
    | { ok: true; expiresAt: number; daysLeft: number }
    | { ok: false; expiresAt: number | null; short: string; reason: string };

/** "12 Dec 2027" (UTC date, so everyone sees the same day). */
export function dayText(unix: number): string {
    return new Date(unix * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/**
 * Can a buyer safely pay for this domain? Fails closed.
 *  - in an auction (expired and released, or never claimed): never;
 *  - its yearly renewal must be at least DOMAIN_MIN_DAYS after `until` (the trade's deadline,
 *    or now when there is none).
 */
export function domainTradeCheck(st: DomainStatus | null, nowSec: number, untilSec?: number): DomainCheck {
    // Fails closed on any odd input: an unreadable time must never let a buyer pay (8-AI review, part 14).
    const badTime = !Number.isFinite(nowSec) || (untilSec !== undefined && !Number.isFinite(untilSec));
    if (badTime || !st || !Number.isFinite(st.lastFillUp) || st.lastFillUp <= 0 || st.lastFillUp > nowSec + DAY) {
        return { ok: false, expiresAt: null, short: 'Renewal date unreadable', reason: "Could not read the domain's renewal date. Try again in a moment." };
    }
    const expiresAt = domainExpiresAt(st.lastFillUp);
    if (st.inAuction) {
        return { ok: false, expiresAt, short: 'In a TON DNS auction', reason: 'This domain is in a TON DNS auction, so it cannot be traded right now.' };
    }
    const from = Math.max(nowSec, untilSec ?? 0);
    const daysLeft = Math.floor((expiresAt - nowSec) / DAY);
    if (expiresAt - from < DOMAIN_MIN_DAYS * DAY) {
        const when = expiresAt <= nowSec ? 'is overdue' : `is due on ${dayText(expiresAt)}`;
        return { ok: false, expiresAt, short: 'Renewal due too soon', reason: `This domain's yearly renewal ${when}. To keep buyers safe, Twinseal needs at least ${DOMAIN_MIN_DAYS} days left. The seller can cancel and list it again: that renews it for a year.` };
    }
    return { ok: true, expiresAt, daysLeft };
}

/** From this many days before the renewal, My trades asks the seller to renew (cancel and list again). */
export const DOMAIN_REMIND_DAYS = 90;

/**
 * Security review 13 Dec 2026: a .ton domain locked in a listing can't be renewed by the listing
 * contract, and TON DNS lets anyone start an auction for a domain whose yearly renewal is overdue.
 * So a domain left unsold in a listing for a year could be auctioned away from its seller. Only the
 * seller can prevent that (cancel = the domain comes back and is renewed; list again if they like).
 * This turns the domain's current state into the seller's note in My trades. null = nothing to say
 * (or not checked yet, or the date can't be read right now: never a guess).
 */
export function sellerRenewalNote(c: DomainCheck | undefined, nowSec: number): { badge: string; text: string } | null {
    if (!c) return null;
    if (c.ok) {
        if (c.daysLeft >= DOMAIN_REMIND_DAYS) return null;
        const off = c.expiresAt - DOMAIN_MIN_DAYS * DAY;
        return { badge: 'Renew soon', text: `Its yearly renewal is due on ${dayText(c.expiresAt)}. From ${dayText(off)} buyers can't buy it. Cancel the listing and list it again to renew it for a year: a listing can't renew it for you.` };
    }
    if (c.expiresAt === null) return null; // unreadable right now: checked again next time
    if (c.short === 'In a TON DNS auction') {
        return { badge: 'In an auction', text: 'Its yearly renewal was missed and it is now in a TON DNS auction, so someone else may take it. Cancel the listing now.' };
    }
    if (c.expiresAt <= nowSec) {
        return { badge: 'Renewal overdue', text: `Its yearly renewal was due on ${dayText(c.expiresAt)}. Anyone can now start an auction and take it. Cancel the listing now: it comes back to you and is renewed for a year.` };
    }
    return { badge: 'Renew now', text: `Its yearly renewal is due on ${dayText(c.expiresAt)}, so buyers can't buy it. Cancel the listing now and list it again: that renews it for a year. If you do nothing, after that date anyone can start an auction and take it.` };
}
