// New-listing alerts (item 39, owner idea 11 Dec 2026).
//
// People who turn alerts on in the app get a short summary of NEW Twinseal listings from @TwinsealBot,
// in their own chat with the bot, every 4, 8, 12 or 24 hours. Nothing is sent when nothing new matches.
//
// Where listings come from: the registry's own deploy messages (like the app's Market). A listing is
// only shown when ALL of these hold, checked on the blockchain, never taken from anyone's word:
//   - our Sale code, deployed by our registry, at the address the registry derives (not a copy);
//   - active: the item is inside the listing, and the listing is not closed;
//   - the item's collection is on the allowed list (COLLECTIONS) and the collection confirms the item;
//   - the name comes from the item's own on-chain name (Telegram's get_telemint_token_name), never metadata.
//
// Like the chat, this can never move GRAM or items: no wallet, no keys, read-only blockchain access.
import { Address, contractAddress, toNano } from '@ton/core';
import { Sale } from '../../build/Marketplace/Marketplace_Sale';
import { ChainReads, ChainUnavailable, SALE_CODE_HASH } from './chain';

// ---------- kinds of items (shared with the sales recap: items.ts) ----------
import { KIND, KIND_WORD, itemLabel, kindOf, gram } from './items';
import { checkTrades, lookBack, noteTrade, sendRecaps, tradeKind } from './sales';
import { statsRun } from './stats';
export { TG_USERNAMES, TG_NUMBERS, TON_DNS, KIND, ALL_KINDS, kindOf, telemintLabel, domainLabel } from './items';
export type { KindName } from './items';
import type { KindName } from './items';
export const EVERY_HOURS = [4, 8, 12, 24] as const;

// ---------- what the blockchain reads must offer ----------
/** A contract the registry deployed: the code and data it was deployed with. */
export interface Deploy { lt: string; hash?: string; now: number; address: Address; codeHash: string; init: { code: import('@ton/core').Cell; data: import('@ton/core').Cell } }
export interface ListingReads {
    /** Contracts deployed by the registry in its newest transactions (one toncenter request). */
    registryDeploys(registry: Address): Promise<Deploy[]>;
    /** Telegram's own name of an item, or null. */
    tokenName(nft: Address): Promise<string | null>;
    /** A .ton domain's own name (get_domain), without ".ton". */
    domainName?(nft: Address): Promise<string | null>;
    /** Sales recap (item 42): an offer contract's state, or null. */
    offerState(address: Address): Promise<import('../../build/Marketplace/Marketplace_Offer').OfferState | null>;
    /** One page (50) of the registry's transactions from `before` back (null = the newest), for the sales
     *  recap's one-time look back and the public trade count. */
    registryPage(registry: Address, before: { lt: string; hash: string } | null): Promise<{ deploys: Deploy[]; last: { lt: string; hash: string } | null; count: number }>;
}

// ---------- the settings a person chooses ----------
export interface AlertChoice { every: number; kinds: number; maxPrice: bigint | null }

/** Checks what the app sent. Anything unexpected is refused, nothing is guessed. */
export function parseChoice(b: any): AlertChoice | string {
    const every = b?.every;
    if (!EVERY_HOURS.includes(every)) return 'Choose every 4, 8, 12 or 24 hours';
    if (!Array.isArray(b?.kinds) || b.kinds.length === 0 || b.kinds.length > 4) return 'Choose at least one kind of item';
    let kinds = 0;
    for (const k of b.kinds) {
        if (typeof k !== 'string' || !Object.prototype.hasOwnProperty.call(KIND, k)) return 'Unknown kind of item'; // not 'toString' etc. (review, 13 Dec 2026)
        kinds |= KIND[k as KindName];
    }
    let maxPrice: bigint | null = null;
    const mp = b?.maxPrice;
    if (mp !== null && mp !== undefined && mp !== '') {
        if (typeof mp !== 'string' || !/^\d{1,6}(\.\d{1,9})?$/.test(mp)) return 'Max price must be a number of GRAM, like 50 or 12.5';
        maxPrice = toNano(mp);
        if (maxPrice <= 0n || maxPrice > toNano('100000')) return 'Max price must be more than 0 and at most 100000 GRAM';
    }
    return { every, kinds, maxPrice };
}

export function kindNames(kinds: number): KindName[] {
    return (Object.keys(KIND) as KindName[]).filter((k) => kinds & KIND[k]);
}

// ---------- the message ----------
export interface DigestItem { address: string; label: string | null; kind: number; price: number }
export const MAX_LINES = 10;
export const MAX_ITEM_BUTTONS = 4;


/** The summary's text. Plain text (no formatting codes), only names checked on-chain and numbers. */
export function digestText(items: DigestItem[], total: number, everyH: number): string {
    const head = total === 1 ? '1 new item on Twinseal' : `${total} new items on Twinseal`;
    const lines = items.slice(0, MAX_LINES).map((i) => `• ${i.label ?? KIND_WORD[i.kind] ?? 'An item'}: ${gram(i.price)}`);
    if (total > lines.length) lines.push(`…and ${total - lines.length} more`);
    const when = everyH === 24 ? 'once a day' : `every ${everyH} hours`;
    return `${head} since your last alert:\n\n${lines.join('\n')}\n\n`
        + 'Prices as listed; some may have sold already. Always buy inside the app: Twinseal never asks you to send GRAM to anyone.\n\n'
        + `You get this ${when} when something new matches your choices. Change it in the app under Market → Alerts.`;
}

/** Buttons: open a few items straight in the app, the Market, and stop alerts with one tap. */
export function digestButtons(bot: string, items: DigestItem[], testnet: boolean) {
    const rows: { text: string; url?: string; callback_data?: string }[][] = [];
    for (const i of items.slice(0, MAX_ITEM_BUTTONS)) {
        // The app opens a listing from t.me/<bot>?startapp=item_<listing address> (only if it is on its own Market list).
        const a = Address.parseRaw(i.address).toString({ urlSafe: true, bounceable: true, testOnly: testnet });
        rows.push([{ text: `${i.label ?? KIND_WORD[i.kind] ?? 'Item'} · ${gram(i.price)}`, url: `https://t.me/${bot}?startapp=item_${a}` }]);
    }
    rows.push([{ text: 'Open Market', url: `https://t.me/${bot}?startapp=market` }]);
    rows.push([{ text: 'Stop alerts', callback_data: STOP_DATA }]);
    return { inline_keyboard: rows };
}
export const STOP_DATA = 'listing_alerts_off';

export function confirmText(c: AlertChoice): string {
    const when = c.every === 24 ? 'once a day' : `every ${c.every} hours`;
    const kinds = kindNames(c.kinds).map((k) => ({ username: 'usernames', number: 'numbers', gift: 'gifts', domain: '.ton domains' })[k]).join(', ');
    const price = c.maxPrice === null ? '' : `, up to ${gram(c.maxPrice)}`;
    return `New-listing alerts are on: ${kinds}${price}, ${when}.\n\n`
        + 'You only get a message when something new is listed. Tap Stop alerts below or send /stop to turn them off at any time.';
}

// ---------- one run (every 15 minutes, cron) ----------
/** At most this many outside requests (toncenter + Telegram) per run. The free plan allows 50. */
export const RUN_BUDGET = 45;
const CHECKS_PER_RUN = 6;        // listings checked per run (each up to 4 reads); the rest wait for the next run
const DUE_PER_RUN = 150;         // people looked at per run (keeps database queries far below the free plan's 1,000)
const WAIT_GIVE_UP = 6 * 3600;   // a listing whose item has not arrived after 6 hours is dropped
const RECHECK = 15 * 60;

/** Outside requests left in this run. The server's wrappers take one for every toncenter read (retries
 *  included) and every Telegram call; when none is left they refuse, so a run can't pass the limit. */
export interface Budget { left: number }
export interface RunDeps {
    db: import('./server').D1;
    reads: (ChainReads & Partial<ListingReads>) | null;
    registry: Address;
    collections: Address[];
    /** Calls the Telegram Bot API. Returns the HTTP status (0 = could not reach Telegram). */
    tg: (method: string, payload: unknown) => Promise<number>;
    /** Books n toncenter reads from the shared per-minute budget; false = none left. */
    chainBook: (n: number) => Promise<boolean>;
    bot: string;
    testnet: boolean;
    sending: boolean;            // false while alerts or chat are switched off: listings are still noted
    budget: Budget;
    /** The owner's own test wallets (secret TEST_WALLETS): their trades are left out of the public count. */
    testWallets?: Address[];
}
export interface RunResult { found: number; listed: number; dropped: number; sent: number; quiet: number; removed: number; sold: number; recaps: number; outside: number }

export async function meta(db: RunDeps['db'], key: string): Promise<string | null> {
    return (await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
export async function setMeta(db: RunDeps['db'], key: string, value: string) {
    await db.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(key, value).run();
}

/** Older registry pages one run may read when the newest page is full (each costs one toncenter read). */
export const EXTRA_SCAN_PAGES = 4;

/** Notes new listings from the registry. The first run only records where to start (no old listings). */
async function scan(d: RunDeps, t: number): Promise<number> {
    if (!d.reads?.registryDeploys || d.budget.left < 3 || !(await d.chainBook(1))) return 0;
    const deploys = await d.reads.registryDeploys(d.registry);
    const last = await meta(d.db, 'scan_lt');
    // A busy stretch: the newest page is full and still newer than where the last run stopped. Read older
    // pages too (a few at most), so listings and trades in between are not skipped (whole-system review,
    // 13 Dec 2026; before, they were lost for good).
    if (last !== null && d.reads.registryPage && deploys.length >= 40) {
        const seen = new Set(deploys.map((x) => x.address.toRawString()));
        let oldest = deploys.reduce((a, b) => (BigInt(a.lt) < BigInt(b.lt) ? a : b));
        for (let page = 0; page < EXTRA_SCAN_PAGES && BigInt(oldest.lt) > BigInt(last) && oldest.hash; page++) {
            if (d.budget.left < 4 || !(await d.chainBook(1))) break;
            const older = await d.reads.registryPage(d.registry, { lt: oldest.lt, hash: oldest.hash });
            const fresh = older.deploys.filter((x) => !seen.has(x.address.toRawString()));
            if (!fresh.length) break;
            for (const x of fresh) { seen.add(x.address.toRawString()); deploys.push(x); }
            oldest = fresh.reduce((a, b) => (BigInt(a.lt) < BigInt(b.lt) ? a : b));
            if (older.count < 50) break;
        }
    }
    let top = last ? BigInt(last) : 0n;
    let found = 0;
    const stmts = [];
    for (const x of deploys) {
        const lt = BigInt(x.lt);
        if (lt > top) top = lt;
        if (last !== null && lt <= BigInt(last)) continue;
        // The address must be what the code + data really give (the RPC can't slip in another).
        if (!contractAddress(0, x.init).equals(x.address)) continue;
        // Every Twinseal trade (listing, offer, private deal) is noted for the daily sales recap. On the
        // first run they are older trades (counted only once seen open) and no listing alert goes out.
        const kind = await tradeKind(x.codeHash);
        if (kind) stmts.push(noteTrade(d.db, x.address, kind, x.now, t, last !== null));
        if (last === null) continue;
        if (x.codeHash !== SALE_CODE_HASH) continue;
        stmts.push(d.db.prepare('INSERT OR IGNORE INTO listings (address, seen_at, state, checks, next_check) VALUES (?1, ?2, \'wait\', 0, ?3)')
            .bind(x.address.toRawString(), x.now, t));
        found++;
    }
    if (last !== null && deploys.length >= 50 * (1 + EXTRA_SCAN_PAGES) && deploys.every((x) => BigInt(x.lt) > BigInt(last))) console.log('listing alerts: more than one page of registry activity since the last run; some listings may be missed');
    if (stmts.length) await d.db.batch(stmts);
    if (top.toString() !== last) await setMeta(d.db, 'scan_lt', top.toString()); // first run: where to start
    if (last === null && deploys.length) {
        // First run: the sales recap looks back once through older history for trades still open (sales.ts).
        const oldest = deploys.reduce((a, b) => (BigInt(a.lt) < BigInt(b.lt) ? a : b));
        if (oldest.hash) await setMeta(d.db, 'back_cursor', `${oldest.lt}:${oldest.hash}`);
    }

    return found;
}

type Verdict = { ok: true; nft: string; kind: number; label: string | null; price: bigint } | { ok: false; wait: boolean };

/** Is this a genuine, open, filled listing of an allowed, confirmed item? Fails closed. */
export async function checkListing(reads: ChainReads & Partial<ListingReads>, sale: Address, registry: Address, collections: Address[]): Promise<Verdict> {
    const st = await reads.saleState(sale);
    if (!st) return { ok: false, wait: true };       // not readable as a listing yet
    if (!st.deployed || st.closed || !st.registry.equals(registry)) return { ok: false, wait: false };
    if (!contractAddress(0, await Sale.init(st.registry, st.id, st.cfg)).equals(sale)) return { ok: false, wait: false };
    if (!st.active) return { ok: false, wait: true };  // the seller has not sent the item in yet
    const collection = st.cfg.collection;
    if (!collections.some((c) => c.equals(collection))) return { ok: false, wait: false };
    const info = await reads.nftData(st.cfg.nft);
    if (!info || !info.owner.equals(sale) || !info.collection || !info.collection.equals(collection)) return { ok: false, wait: false };
    const confirmed = await reads.nftAddressByIndex(collection, info.index);
    if (!confirmed || !confirmed.equals(st.cfg.nft)) return { ok: false, wait: false };
    const kind = kindOf(collection);
    return { ok: true, nft: st.cfg.nft.toRawString(), kind, label: await itemLabel(reads, st.cfg.nft, kind), price: st.price };
}

async function verify(d: RunDeps, t: number): Promise<{ listed: number; dropped: number }> {
    let listed = 0, dropped = 0;
    if (!d.reads) return { listed, dropped };
    const { results } = await d.db.prepare('SELECT address, seen_at, checks FROM listings WHERE state = \'wait\' AND next_check <= ? ORDER BY next_check LIMIT ?')
        .bind(t, CHECKS_PER_RUN).all<{ address: string; seen_at: number; checks: number }>();
    for (const r of results) {
        if (d.budget.left < 6 || !(await d.chainBook(4))) break; // 4 reads + room for retries
        let v: Verdict;
        try { v = await checkListing(d.reads, Address.parseRaw(r.address), d.registry, d.collections); } catch (e) {
            if (e instanceof ChainUnavailable) break; // try again next run, decide nothing
            // Anything else (a row or an answer we can't handle) drops only this listing, so one bad row
            // can't stop every later check and alert (whole-system review, 13 Dec 2026).
            console.log('listing check failed', r.address.slice(0, 12), String((e as any)?.message || e).slice(0, 120));
            await d.db.prepare('UPDATE listings SET state = \'no\' WHERE address = ?').bind(r.address).run();
            dropped++;
            continue;
        }
        if (v.ok) {
            await d.db.prepare('UPDATE listings SET state = \'ok\', nft = ?2, kind = ?3, label = ?4, price = ?5, ready_at = ?6 WHERE address = ?1')
                .bind(r.address, v.nft, v.kind, v.label, Number(v.price), t).run();
            listed++;
        } else if (!v.wait || t - r.seen_at > WAIT_GIVE_UP) {
            await d.db.prepare('UPDATE listings SET state = \'no\' WHERE address = ?').bind(r.address).run();
            dropped++;
        } else {
            await d.db.prepare('UPDATE listings SET checks = checks + 1, next_check = ?2 WHERE address = ?1').bind(r.address, t + RECHECK * (r.checks + 1)).run();
        }
    }
    return { listed, dropped };
}

interface Sub { tg_id: number; every_h: number; kinds: number; max_price: number | null; since: number; next_at: number }

async function send(d: RunDeps, t: number): Promise<{ sent: number; quiet: number; removed: number }> {
    let sent = 0, quiet = 0, removed = 0;
    if (!d.sending) return { sent, quiet, removed };
    const { results } = await d.db.prepare('SELECT * FROM listing_alerts WHERE next_at <= ? ORDER BY next_at LIMIT ?').bind(t, DUE_PER_RUN).all<Sub>();
    for (const s of results) {
        const every = s.every_h * 3600;
        let next = s.next_at + every;
        if (next <= t) next = t + every;
        const where = `FROM listings WHERE state = 'ok' AND ready_at > ?1 AND ready_at <= ?2 AND (kind & ?3) != 0 AND (?4 IS NULL OR price <= ?4)`;
        const { results: items } = await d.db.prepare(`SELECT address, label, kind, price ${where} ORDER BY ready_at DESC, price ASC LIMIT ${MAX_LINES + 1}`)
            .bind(s.since, t, s.kinds, s.max_price).all<DigestItem>();
        if (!items.length) {
            // Nothing new: no message, just move the window.
            await d.db.prepare('UPDATE listing_alerts SET since = ?2, next_at = ?3 WHERE tg_id = ?1').bind(s.tg_id, t, next).run();
            quiet++;
            continue;
        }
        if (d.budget.left < 1) break;
        const total = items.length > MAX_LINES
            ? ((await d.db.prepare(`SELECT COUNT(*) AS n ${where}`).bind(s.since, t, s.kinds, s.max_price).first<{ n: number }>())?.n ?? items.length)
            : items.length;
        const status = await d.tg('sendMessage', {
            chat_id: s.tg_id, text: digestText(items, total, s.every_h), disable_web_page_preview: true,
            reply_markup: digestButtons(d.bot, items, d.testnet),
        });
        if (status === 200) {
            await d.db.prepare('UPDATE listing_alerts SET since = ?2, next_at = ?3 WHERE tg_id = ?1').bind(s.tg_id, t, next).run();
            sent++;
        } else if (status === 403 || status === 400) {
            // Blocked the bot, deleted their account, or never started the bot: stop for good.
            await d.db.prepare('DELETE FROM listing_alerts WHERE tg_id = ?').bind(s.tg_id).run();
            removed++;
        } else if (status === 429) {
            break; // Telegram asks us to slow down: the rest go next run
        }
        // Anything else (Telegram down): try again next run, the window stays.
    }
    return { sent, quiet, removed };
}

export async function runListingAlerts(d: RunDeps, t = Math.floor(Date.now() / 1000)): Promise<RunResult> {
    const start = d.budget.left;
    let found = 0, listed = 0, dropped = 0, sold = 0;
    try {
        found = await scan(d, t);
        ({ listed, dropped } = await verify(d, t));
        await lookBack(d, t);
        sold = await checkTrades(d, t);
        await statsRun(d, t);
    } catch (e: any) {
        if (!(e instanceof ChainUnavailable)) throw e;
        console.log('listing alerts: blockchain not readable now; trying again next run');
    }
    const s = await send(d, t);
    const r = await sendRecaps(d, t);
    return { found, listed, dropped, ...s, sold, recaps: r.sent, outside: start - d.budget.left };
}

/** Daily: forget listings after a week (alerts only ever look at the last day). */
export function listingCleanup(db: RunDeps['db'], t: number) {
    return db.prepare('DELETE FROM listings WHERE seen_at < ?').bind(t - 7 * 86400);
}
