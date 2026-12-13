import { Address } from '@ton/core';
import { readFileSync } from 'fs';
import { DNS_ONE_YEAR, DOMAIN_MIN_DAYS, DOMAIN_REMIND_DAYS, TON_DNS, domainExpiresAt, domainLabel, domainTradeCheck, isTonDnsCollection, sellerRenewalNote } from '../app/src/tonDomains';
import { TON_DNS as SERVER_DNS, domainLabel as serverLabel, kindOf, KIND, KIND_WORD, itemLabel } from '../chat-server/src/items';

// Item 48: .ton domains. The yearly-renewal rule, names, and the same collection everywhere.
const root = __dirname + '/..';
const DAY = 86_400;
const NOW = 1_800_000_000;

describe('.ton domains: names', () => {
    it('shows a plain name with .ton, and refuses anything odd', () => {
        expect(domainLabel('alexbecker')).toBe('alexbecker.ton');
        expect(domainLabel('alexbecker.ton')).toBe('alexbecker.ton');
        expect(domainLabel('  Wallet-1 ')).toBe('wallet-1.ton');
        for (const bad of ['', '-abc', 'abc-', 'a b', 'bad!name', 'x.y', '<script>', 'a'.repeat(130), 42, null, undefined]) expect(domainLabel(bad)).toBeNull();
    });

    it('the chat server names domains exactly like the app', () => {
        for (const t of ['alexbecker', 'alexbecker.ton', 'Wallet-1', '-abc', 'bad!name', '', 'a'.repeat(130)]) expect(serverLabel(t)).toBe(domainLabel(t));
    });
});

describe('.ton domains: yearly renewal (60-day rule)', () => {
    const fresh = { lastFillUp: NOW - 10 * DAY, inAuction: false };

    it('uses the contract\'s own year: 366 days after the last renewal', () => {
        expect(DNS_ONE_YEAR).toBe(366 * DAY);
        expect(domainExpiresAt(NOW)).toBe(NOW + 366 * DAY);
    });

    it('allows a domain with plenty of time left', () => {
        const c = domainTradeCheck(fresh, NOW);
        expect(c.ok).toBe(true);
        if (c.ok) expect(c.daysLeft).toBe(356);
    });

    it('refuses at pay time when fewer than 60 days are left', () => {
        const due = NOW + (DOMAIN_MIN_DAYS - 1) * DAY;   // renewal due in 59 days
        const c = domainTradeCheck({ lastFillUp: due - DNS_ONE_YEAR, inAuction: false }, NOW);
        expect(c.ok).toBe(false);
        if (!c.ok) { expect(c.reason).toMatch(/at least 60 days/); expect(c.reason).toMatch(/list it again/); }
        const edge = NOW + DOMAIN_MIN_DAYS * DAY;          // exactly 60 days: allowed
        expect(domainTradeCheck({ lastFillUp: edge - DNS_ONE_YEAR, inAuction: false }, NOW).ok).toBe(true);
    });

    it('counts from the trade deadline when there is one (private deals)', () => {
        const due = NOW + 100 * DAY;
        const st = { lastFillUp: due - DNS_ONE_YEAR, inAuction: false };
        expect(domainTradeCheck(st, NOW).ok).toBe(true);
        expect(domainTradeCheck(st, NOW, NOW + 30 * DAY).ok).toBe(true);
        expect(domainTradeCheck(st, NOW, NOW + 50 * DAY).ok).toBe(false);
    });

    it('refuses an overdue domain, a domain in an auction, and an unreadable one (fails closed)', () => {
        const overdue = domainTradeCheck({ lastFillUp: NOW - DNS_ONE_YEAR - DAY, inAuction: false }, NOW);
        expect(overdue.ok).toBe(false);
        if (!overdue.ok) expect(overdue.reason).toMatch(/overdue/);
        const auction = domainTradeCheck({ ...fresh, inAuction: true }, NOW);
        expect(auction.ok).toBe(false);
        if (!auction.ok) expect(auction.short).toBe('In a TON DNS auction');
        for (const bad of [null, { lastFillUp: 0, inAuction: false }, { lastFillUp: NaN, inAuction: false }]) expect(domainTradeCheck(bad as any, NOW).ok).toBe(false);
    });
});

describe('.ton domains: one collection, the same everywhere', () => {
    it('is the official TON DNS collection, a plain mainnet address', () => {
        const p = Address.parseFriendly(TON_DNS);
        expect(p.isTestOnly).toBe(false);
        expect(p.address.workChain).toBe(0);
        expect(SERVER_DNS).toBe(TON_DNS);
        expect(isTonDnsCollection(Address.parse(TON_DNS))).toBe(true);
        expect(isTonDnsCollection(Address.parse('EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi'))).toBe(false);
        expect(isTonDnsCollection(null)).toBe(false);
    });

    it('is vetted in the app (mainnet) and allowed by the chat server', () => {
        const config = readFileSync(root + '/app/src/config.ts', 'utf8');
        expect(config).toMatch(/\[TON_DNS\]: 'TON DNS Domains'/);
        const wrangler = readFileSync(root + '/chat-server/wrangler.toml', 'utf8');
        expect(wrangler.match(/^COLLECTIONS = "([^"]*)"/m)?.[1].split(',')).toContain(TON_DNS);
        expect(readFileSync(root + '/docs/TON_DOMAINS.md', 'utf8')).toContain(TON_DNS);
    });

    it('the chat server calls it a .ton domain and names it with get_domain', async () => {
        const dns = Address.parse(TON_DNS);
        expect(kindOf(dns)).toBe(KIND.domain);
        expect(KIND_WORD[KIND.domain]).toBe('A .ton domain');
        const nft = Address.parseRaw('0:' + 'ab'.repeat(32));
        const reads = { tokenName: async () => 'durov', domainName: async () => 'alexbecker' };
        expect(await itemLabel(reads, nft, KIND.domain)).toBe('alexbecker.ton');
        expect(await itemLabel(reads, nft, KIND.username)).toBe('@durov');
        expect(await itemLabel({ tokenName: async () => 'durov' }, nft, KIND.domain)).toBeNull();
    });
});

// Security review 13 Dec 2026: a listing can't renew a .ton domain, and an overdue domain can be auctioned
// away by anyone. My trades must tell the seller in time, and say plainly what to do.
describe('.ton domains: renewal reminder for sellers (security review 13 Dec 2026)', () => {
    const at = (daysLeft: number, inAuction = false) => domainTradeCheck({ lastFillUp: NOW + daysLeft * DAY - DNS_ONE_YEAR, inAuction }, NOW);

    it('says nothing while plenty of time is left, or while the check is still running', () => {
        expect(sellerRenewalNote(undefined, NOW)).toBeNull();
        expect(sellerRenewalNote(at(300), NOW)).toBeNull();
        expect(sellerRenewalNote(at(DOMAIN_REMIND_DAYS), NOW)).toBeNull();
    });

    it('reminds the seller from 90 days before, before buying turns off', () => {
        const n = sellerRenewalNote(at(DOMAIN_REMIND_DAYS - 1), NOW)!;
        expect(n.badge).toBe('Renew soon');
        expect(n.text).toMatch(/Cancel the listing and list it again/);
        expect(n.text).toMatch(/can't renew it for you/);
    });

    it('asks for action once buyers are blocked (under 60 days)', () => {
        const n = sellerRenewalNote(at(DOMAIN_MIN_DAYS - 1), NOW)!;
        expect(n.badge).toBe('Renew now');
        expect(n.text).toMatch(/anyone can start an auction/);
    });

    it('is urgent when the renewal is overdue or the domain is already in an auction', () => {
        expect(sellerRenewalNote(at(-3), NOW)!.badge).toBe('Renewal overdue');
        expect(sellerRenewalNote(at(100, true), NOW)!.badge).toBe('In an auction');
    });

    it('never guesses when the date could not be read', () => {
        expect(sellerRenewalNote(domainTradeCheck(null, NOW), NOW)).toBeNull();
    });

    it('My trades uses the note for the seller\'s own live domain listings', () => {
        const src = readFileSync(root + '/app/src/ui/MyTrades.tsx', 'utf8');
        expect(src).toMatch(/sellerRenewalNote\(domains\[k\], now\)/);
        expect(src).toMatch(/isTonDnsCollection\(i\.st\.s\.cfg\.collection\)/);
    });
});
