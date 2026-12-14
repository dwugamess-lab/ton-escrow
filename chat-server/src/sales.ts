// Daily sales recap (item 42, owner idea 11 Dec 2026).
//
// People who turn it on get, once a day, a short list of items sold on Twinseal in the last 24 hours
// from @TwinsealBot: item name and price, the total, and a button to the app's on-chain record.
// It never names a wallet or a person. No message on days with no sales.
//
// What counts as sold: a genuine Twinseal trade (deployed by our registry, at the address the registry
// derives) that this server saw OPEN and then saw closed with the item sent to the buyer:
//   - a listing bought (the item went to someone other than the seller),
//   - an offer accepted (the item went to the offer's buyer),
//   - a private deal paid (the item went to the deal's buyer).
// Cancelled listings, withdrawn offers and refunded deals are not sales. The item must be in an allowed
// collection that confirms it; its name comes from its own on-chain name (like listing alerts).
import { Address, contractAddress } from '@ton/core';
import { Sale } from '../../build/Marketplace/Marketplace_Sale';
import { Offer } from '../../build/Marketplace/Marketplace_Offer';
import { Deal } from '../../build/Marketplace/Marketplace_Deal';
import { ChainUnavailable, DEAL_CODE_HASH, SALE_CODE_HASH } from './chain';
import { KIND_WORD, gram, itemLabel, kindOf } from './items';
import type { RunDeps } from './listings';
import { countTrade } from './stats';

export type TradeKind = 'sale' | 'offer' | 'deal';
type DB = RunDeps['db'];

let offerHash: string | null = null;
/** Code hash of Twinseal's offer contract (from the build, like the app does). */
export async function offerCodeHash(): Promise<string> {
    if (!offerHash) {
        const z = Address.parseRaw('0:' + '0'.repeat(64));
        const init = await Offer.init(z, 0n, { $$type: 'OfferConfig', buyer: z, nft: z, collection: z, price: 0n, feeBps: 0n, royaltyBps: 0n, royaltyAddr: z, feeWallet: z, expiry: 0n });
        offerHash = init.code.hash().toString('hex');
    }
    return offerHash;
}
export async function tradeKind(codeHash: string): Promise<TradeKind | null> {
    if (codeHash === SALE_CODE_HASH) return 'sale';
    if (codeHash === DEAL_CODE_HASH) return 'deal';
    if (codeHash === (await offerCodeHash())) return 'offer';
    return null;
}

/** A trade deployed by the registry. `fresh` = seen by the forward scan (deployed since the last run),
 *  so a close before the first check still happened recently. Look-back rows are not fresh. */
export function noteTrade(db: DB, address: Address, kind: TradeKind, seenAt: number, t: number, fresh: boolean) {
    return db.prepare(`INSERT OR IGNORE INTO trades (address, kind, seen_at, state, seen_open, fresh, next_check) VALUES (?1, ?2, ?3, 'open', 0, ?4, ?5)`)
        .bind(address.toRawString(), kind, seenAt, fresh ? 1 : 0, t);
}

async function getMeta(db: DB, key: string) {
    return (await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
async function putMeta(db: DB, key: string, value: string | null) {
    if (value === null) await db.prepare('DELETE FROM meta WHERE key = ?').bind(key).run();
    else await db.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(key, value).run();
}

const LOOK_BACK_DAYS = 60;      // older trades are ignored by the one-time look back
const PAGES_PER_RUN = 2;

/**
 * One-time look back (a few pages per run): notes older trades so a listing made before this feature
 * started is still counted if it sells later. They count only after the server has seen them open.
 */
export async function lookBack(d: RunDeps, t: number) {
    const reads = d.reads;
    if (!reads?.registryPage) return;
    for (let i = 0; i < PAGES_PER_RUN; i++) {
        const cur = await getMeta(d.db, 'back_cursor');
        if (!cur || d.budget.left < 12 || !(await d.chainBook(1))) return;
        const [lt, hash] = [cur.slice(0, cur.indexOf(':')), cur.slice(cur.indexOf(':') + 1)];
        const page = await reads.registryPage(d.registry, { lt, hash });
        const stmts = [];
        let tooOld = false;
        for (const x of page.deploys) {
            if (x.now < t - LOOK_BACK_DAYS * 86400) { tooOld = true; continue; }
            if (!contractAddress(0, x.init).equals(x.address)) continue;
            const kind = await tradeKind(x.codeHash);
            if (kind) stmts.push(noteTrade(d.db, x.address, kind, x.now, t, false));
        }
        if (stmts.length) await d.db.batch(stmts);
        const more = page.count >= 50 && page.last && !tooOld && `${page.last.lt}:${page.last.hash}` !== cur;
        await putMeta(d.db, 'back_cursor', more ? `${page.last!.lt}:${page.last!.hash}` : null);
        if (!more) return;
    }
}

/** `parties`: the known sides of a sold trade (used only to leave out the owner's test trades). */
type Outcome = { state: 'open' } | { state: 'gone' } | { state: 'sold'; nft: Address; collection: Address; price: bigint; parties: Address[] };

/** What became of this trade? Genuine contracts only (our registry, the derived address). */
export async function tradeOutcome(d: Pick<RunDeps, 'reads' | 'registry'>, address: Address, kind: TradeKind): Promise<Outcome | null> {
    const r = d.reads!;
    if (kind === 'sale') {
        const st = await r.saleState(address);
        if (!st) return null;
        if (!st.deployed || !st.registry.equals(d.registry) || !contractAddress(0, await Sale.init(st.registry, st.id, st.cfg)).equals(address)) return { state: 'gone' };
        if (!st.closed) return { state: 'open' };
        return st.nftTo && !st.nftTo.equals(st.cfg.seller) ? { state: 'sold', nft: st.cfg.nft, collection: st.cfg.collection, price: st.price, parties: [st.cfg.seller, st.nftTo] } : { state: 'gone' };
    }
    if (kind === 'offer') {
        if (!r.offerState) return null;
        const st = await r.offerState(address);
        if (!st) return null;
        if (!st.deployed || !st.registry.equals(d.registry) || !contractAddress(0, await Offer.init(st.registry, st.id, st.cfg)).equals(address)) return { state: 'gone' };
        if (!st.closed) return { state: 'open' };
        // The offer does not record who accepted it: only its buyer is known.
        return st.nftTo && st.nftTo.equals(st.cfg.buyer) ? { state: 'sold', nft: st.cfg.nft, collection: st.cfg.collection, price: st.cfg.price, parties: [st.cfg.buyer] } : { state: 'gone' };
    }
    const st = await r.dealState(address);
    if (!st) return null;
    if (!st.deployed || !st.registry.equals(d.registry) || !contractAddress(0, await Deal.init(st.registry, st.id, st.cfg)).equals(address)) return { state: 'gone' };
    if (!st.closed) return { state: 'open' };
    return st.nftTo && st.nftTo.equals(st.cfg.buyer) ? { state: 'sold', nft: st.cfg.nft, collection: st.cfg.collection, price: st.cfg.price, parties: [st.cfg.seller, st.cfg.buyer] } : { state: 'gone' };
}

const TRADE_CHECKS_PER_RUN = 8;
const TRADE_RECHECK = 3600;          // an open trade is looked at about once an hour
const NOT_FOUND_GIVE_UP = 86400;     // a trade that can't be read as ours for a day is dropped

/** Looks at open trades (oldest check first). Returns how many were newly seen as sold. */
export async function checkTrades(d: RunDeps, t: number): Promise<number> {
    if (!d.reads) return 0;
    let sold = 0;
    const { results } = await d.db.prepare(`SELECT address, kind, seen_at, seen_open, fresh FROM trades WHERE state = 'open' AND next_check <= ? ORDER BY next_check LIMIT ?`)
        .bind(t, TRADE_CHECKS_PER_RUN).all<{ address: string; kind: TradeKind; seen_at: number; seen_open: number; fresh: number }>();
    for (const row of results) {
        if (d.budget.left < 6 || !(await d.chainBook(4))) break; // 1 read, plus 3 for a sale's item
        const addr = Address.parseRaw(row.address);
        let out: Outcome | null;
        try { out = await tradeOutcome(d, addr, row.kind); } catch (e) {
            if (e instanceof ChainUnavailable) break; // try again next run, decide nothing
            // Anything else (an answer we can't read) is treated like "not found yet", so one bad trade can't
            // stop the recap for every later trade (eight-AI cross-check, 14 Dec 2026).
            console.log('trade check failed', row.address.slice(0, 12), String((e as any)?.message || e).slice(0, 120));
            out = null;
        }
        if (out === null) {
            if (t - row.seen_at > NOT_FOUND_GIVE_UP) await d.db.prepare("UPDATE trades SET state = 'gone' WHERE address = ?").bind(row.address).run();
            else await d.db.prepare('UPDATE trades SET next_check = ?2 WHERE address = ?1').bind(row.address, t + 15 * 60).run();
            continue;
        }
        if (out.state === 'open') {
            await d.db.prepare('UPDATE trades SET seen_open = 1, next_check = ?2 WHERE address = ?1').bind(row.address, t + TRADE_RECHECK).run();
            continue;
        }
        if (out.state === 'gone') {
            await d.db.prepare("UPDATE trades SET state = 'gone' WHERE address = ?").bind(row.address).run();
            continue;
        }
        let item: { label: string | null; kind: number } | null;
        try { item = await soldItem(d, out.nft, out.collection); } catch (e) {
            if (e instanceof ChainUnavailable) break;
            console.log('sold item check failed', row.address.slice(0, 12), String((e as any)?.message || e).slice(0, 120));
            await d.db.prepare('UPDATE trades SET next_check = ?2 WHERE address = ?1').bind(row.address, t + TRADE_RECHECK).run();
            continue;
        }
        // The lifetime count (stats.ts) takes every genuine completed trade. The recap only takes one it saw
        // open, or one new since the last run (it closed just now).
        const counted = item ? countTrade(d.db, addr, row.kind, out.price, t, out.parties, d.testWallets ?? []) : null;
        if (!item || !(row.seen_open || row.fresh)) {
            const gone = d.db.prepare("UPDATE trades SET state = 'gone' WHERE address = ?").bind(row.address);
            await d.db.batch(counted ? [counted, gone] : [gone]);
            continue;
        }
        const mark = d.db.prepare("UPDATE trades SET state = 'sold', sold_at = ?2, label = ?3, item_kind = ?4, price = ?5 WHERE address = ?1")
            .bind(row.address, t, item.label, item.kind, Number(out.price));
        await d.db.batch(counted ? [counted, mark] : [mark]);
        sold++;
    }
    return sold;
}

/** The sold item, only if its collection is allowed and confirms it. Name from its own on-chain name. */
export async function soldItem(d: RunDeps, nft: Address, collection: Address): Promise<{ label: string | null; kind: number } | null> {
    if (!d.collections.some((c) => c.equals(collection))) return null;
    const info = await d.reads!.nftData(nft);
    if (!info || !info.collection || !info.collection.equals(collection)) return null;
    const confirmed = await d.reads!.nftAddressByIndex(collection, info.index);
    if (!confirmed || !confirmed.equals(nft)) return null;
    const kind = kindOf(collection);
    return { label: await itemLabel(d.reads!, nft, kind), kind };
}

// ---------- the recap message ----------
export interface SoldItem { label: string | null; item_kind: number; price: number }
export const RECAP_LINES = 10;
export const RECAP_STOP = 'sales_recap_off';

/** Plain text: item names checked on-chain and prices. Never a wallet or a person. */
export function recapText(items: SoldItem[], count: number, total: number): string {
    const head = count === 1 ? `1 item sold on Twinseal in the last day, ${gram(total)}:` : `${count} items sold on Twinseal in the last day, ${gram(total)} in total:`;
    const lines = items.slice(0, RECAP_LINES).map((i) => `• ${i.label ?? KIND_WORD[i.item_kind] ?? 'An item'}: ${gram(i.price)}`);
    if (count > lines.length) lines.push(`…and ${count - lines.length} more`);
    return `${head}\n\n${lines.join('\n')}\n\n`
        + 'Every one settled on-chain through Twinseal escrow: the item and the GRAM changed hands in the same contract. Buyers and sellers are never shown.\n\n'
        + 'You get this once a day when something sold. Change it in the app under Market → Alerts.';
}
export function recapButtons(bot: string) {
    return { inline_keyboard: [[{ text: 'See the on-chain record', url: `https://t.me/${bot}?startapp=record` }], [{ text: 'Stop daily recap', callback_data: RECAP_STOP }]] };
}
export const RECAP_CONFIRM = 'Daily sales recap is on. Once a day you get a short list of items sold on Twinseal, with prices. Nothing is sent on days with no sales. Tap Stop daily recap below or send /stop to turn it off.';

const RECAPS_PER_RUN = 150;
interface RecapSub { tg_id: number; since: number; next_at: number }

export async function sendRecaps(d: RunDeps, t: number): Promise<{ sent: number }> {
    let sent = 0;
    if (!d.sending) return { sent };
    const { results } = await d.db.prepare('SELECT tg_id, since, next_at FROM sales_recap WHERE next_at <= ? ORDER BY next_at LIMIT ?').bind(t, RECAPS_PER_RUN).all<RecapSub>();
    for (const s of results) {
        let next = s.next_at + 86400;
        if (next <= t) next = t + 86400;
        const where = "FROM trades WHERE state = 'sold' AND sold_at > ?1 AND sold_at <= ?2";
        const sum = await d.db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS total ${where}`).bind(s.since, t).first<{ n: number; total: number }>();
        if (!sum || !sum.n) {
            await d.db.prepare('UPDATE sales_recap SET since = ?2, next_at = ?3 WHERE tg_id = ?1').bind(s.tg_id, t, next).run();
            continue; // nothing sold: no message
        }
        if (d.budget.left < 1) break;
        const { results: items } = await d.db.prepare(`SELECT label, item_kind, price ${where} ORDER BY sold_at DESC LIMIT ${RECAP_LINES}`).bind(s.since, t).all<SoldItem>();
        const status = await d.tg('sendMessage', { chat_id: s.tg_id, text: recapText(items, sum.n, sum.total), disable_web_page_preview: true, reply_markup: recapButtons(d.bot) });
        if (status === 200) {
            await d.db.prepare('UPDATE sales_recap SET since = ?2, next_at = ?3 WHERE tg_id = ?1').bind(s.tg_id, t, next).run();
            sent++;
        } else if (status === 403 || status === 400) {
            await d.db.prepare('DELETE FROM sales_recap WHERE tg_id = ?').bind(s.tg_id).run();
        } else if (status === 429) break;
    }
    return { sent };
}

/** Daily: forget closed trades after a week. Open ones stay until they close. */
export function tradesCleanup(db: DB, t: number) {
    return db.prepare("DELETE FROM trades WHERE state != 'open' AND COALESCE(sold_at, seen_at) < ?").bind(t - 7 * 86400);
}
