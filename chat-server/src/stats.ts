// Lifetime count of completed trades, for the public trade counter on the website (item 44, owner idea
// 11 Dec 2026). Read-only: no wallet, no keys, nothing is ever sent to the blockchain.
//
// What counts: exactly what the sales recap calls a sale (sales.ts, tradeOutcome + soldItem): a genuine
// Twinseal trade (our registry, the address the registry derives) that closed with the item sent to the
// buyer (listing bought, offer accepted, private deal paid), in an allowed collection that confirms the
// item. Unlike the recap it also counts trades that closed before this server first looked: a lifetime
// count only needs the on-chain end state, not the moment it happened.
//
// Left out: every trade where a known side is one of the owner's own test wallets, given in the optional
// secret TEST_WALLETS (comma list). They never appear in the public repository, and the server keeps
// only a hash of the list. When the list changes, the whole count is redone from the registry's history.
//
// Stored (table trade_stats): the trade contract, its kind and price, and when it was counted. Public
// blockchain data, no people, no wallets. GET /api/stats shows only the totals.
import { Address, contractAddress, fromNano } from '@ton/core';
import { ChainUnavailable } from './chain';
import { noteTrade, soldItem, tradeKind, tradeOutcome, TradeKind } from './sales';
import type { RunDeps } from './listings';

type DB = RunDeps['db'];

/** Parses TEST_WALLETS. Entries that are not addresses are skipped (and logged), never guessed. */
export function parseTestWallets(s: string | undefined): Address[] {
    const out: Address[] = [];
    for (const part of String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean)) {
        try { out.push(Address.parse(part)); } catch { console.log('stats: one TEST_WALLETS entry is not an address and is ignored'); }
    }
    return out;
}

/** A hash of the test-wallet list (so a change is noticed without storing the wallets). */
export async function testWalletsKey(list: Address[]): Promise<string> {
    const text = 'v1|' + list.map((a) => a.toRawString()).sort().join(',');
    const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const isTest = (parties: Address[], tests: Address[]) => parties.some((p) => tests.some((w) => w.equals(p)));

/** Counts one completed trade, unless a known side is a test wallet. Counting twice is impossible
 *  (one row per trade contract). Returns null when it must not be counted. */
export function countTrade(db: DB, address: Address, kind: TradeKind, price: bigint, t: number, parties: Address[], tests: Address[]) {
    if (isTest(parties, tests)) return null;
    return db.prepare('INSERT OR IGNORE INTO trade_stats (address, kind, price, counted_at) VALUES (?1, ?2, ?3, ?4)')
        .bind(address.toRawString(), kind, Number(price), t);
}

async function getMeta(db: DB, key: string) {
    return (await db.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
function putMeta(db: DB, key: string, value: string) {
    return db.prepare('INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?2').bind(key, value);
}

const QUEUE_MAX = 200;          // trades waiting to be read; the history is paged only while fewer wait
const CHECKS_PER_RUN = 6;       // trades read per run (each up to 4 reads), inside the 45-request budget
const GIVE_UP_TRIES = 8;        // a trade that can't be read as ours after this many tries is dropped

/**
 * One step of the count (every 15-minute run): if the test-wallet list changed, start again; page through
 * the registry's history (newest first) and queue every trade it deployed; read a few queued trades.
 * An open trade is handed to the sales recap's checks (trades table), which count it when it completes.
 */
export async function statsRun(d: RunDeps, t: number): Promise<{ counted: number }> {
    let counted = 0;
    const key = await testWalletsKey(d.testWallets ?? []);
    if ((await getMeta(d.db, 'stats_key')) !== key) {
        await d.db.batch([
            d.db.prepare('DELETE FROM trade_stats'),
            d.db.prepare('DELETE FROM stats_queue'),
            d.db.prepare("DELETE FROM meta WHERE key = 'stats_done'"),
            putMeta(d.db, 'stats_cursor', 'start'),
            putMeta(d.db, 'stats_key', key),
        ]);
    }
    const reads = d.reads;
    if (!reads) return { counted };

    // 1. Page through the history (one page a run).
    const cur = await getMeta(d.db, 'stats_cursor');
    const queued = (await d.db.prepare('SELECT COUNT(*) AS n FROM stats_queue').first<{ n: number }>())?.n ?? 0;
    if (cur && cur !== 'done' && queued < QUEUE_MAX && d.budget.left >= 8 && reads.registryPage && (await d.chainBook(1))) {
        const i = cur.indexOf(':');
        const page = await reads.registryPage(d.registry, cur === 'start' ? null : { lt: cur.slice(0, i), hash: cur.slice(i + 1) });
        const stmts = [];
        for (const x of page.deploys) {
            if (!contractAddress(0, x.init).equals(x.address)) continue; // the address must be what code + data give
            const kind = await tradeKind(x.codeHash);
            if (kind) stmts.push(d.db.prepare('INSERT OR IGNORE INTO stats_queue (address, kind, tries) VALUES (?1, ?2, 0)').bind(x.address.toRawString(), kind));
        }
        const next = page.count >= 50 && page.last && `${page.last.lt}:${page.last.hash}` !== cur ? `${page.last.lt}:${page.last.hash}` : 'done';
        stmts.push(putMeta(d.db, 'stats_cursor', next));
        await d.db.batch(stmts);
    }

    // 2. Read a few queued trades.
    const { results } = await d.db.prepare('SELECT address, kind, tries FROM stats_queue ORDER BY tries, address LIMIT ?')
        .bind(CHECKS_PER_RUN).all<{ address: string; kind: TradeKind; tries: number }>();
    for (const row of results) {
        if (d.budget.left < 6 || !(await d.chainBook(4))) break;
        const addr = Address.parseRaw(row.address);
        const done = d.db.prepare('DELETE FROM stats_queue WHERE address = ?').bind(row.address);
        try {
            const out = await tradeOutcome(d, addr, row.kind);
            if (out === null) {
                if (row.tries + 1 >= GIVE_UP_TRIES) await done.run();
                else await d.db.prepare('UPDATE stats_queue SET tries = tries + 1 WHERE address = ?').bind(row.address).run();
            } else if (out.state === 'open') {
                // Still open: the recap's checks follow it and count it when it completes.
                await d.db.batch([noteTrade(d.db, addr, row.kind, t, t, false), done]);
            } else if (out.state === 'gone') {
                await done.run();
            } else {
                const item = await soldItem(d, out.nft, out.collection);
                const c = item ? countTrade(d.db, addr, row.kind, out.price, t, out.parties, d.testWallets ?? []) : null;
                await d.db.batch(c ? [c, done] : [done]);
                if (c) counted++;
            }
        } catch (e) {
            if (e instanceof ChainUnavailable) break; // try again next run, decide nothing
            // Anything else (an answer we can't read) counts as one failed try, so one bad row can't stop the
            // count for every later trade (eight-AI cross-check, 14 Dec 2026).
            console.log('stats check failed', row.address.slice(0, 12), String((e as any)?.message || e).slice(0, 120));
            if (row.tries + 1 >= GIVE_UP_TRIES) await done.run();
            else await d.db.prepare('UPDATE stats_queue SET tries = tries + 1 WHERE address = ?').bind(row.address).run();
        }
    }

    // 3. The first full count is finished once the history is read and nothing waits.
    if ((await getMeta(d.db, 'stats_cursor')) === 'done' && !(await getMeta(d.db, 'stats_done'))) {
        const left = (await d.db.prepare('SELECT COUNT(*) AS n FROM stats_queue').first<{ n: number }>())?.n ?? 0;
        if (!left) await putMeta(d.db, 'stats_done', String(t)).run();
    }
    await putMeta(d.db, 'stats_run', String(t)).run();
    return { counted };
}

export interface Stats { completed: number; gram: string; updated: number | null }

/** The public totals. `updated` is null until the first full count is finished (the website waits). */
export async function statsSummary(db: DB): Promise<Stats> {
    const done = await getMeta(db, 'stats_done');
    if (!done) return { completed: 0, gram: '0', updated: null };
    const s = await db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(price), 0) AS total FROM trade_stats').first<{ n: number; total: number }>();
    const run = Number((await getMeta(db, 'stats_run')) ?? done);
    return { completed: s?.n ?? 0, gram: fromNano(BigInt(s?.total ?? 0)), updated: run };
}
