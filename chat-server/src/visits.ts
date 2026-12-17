// Private website visitor count (item 50, owner request 11 Dec 2026).
//
// The website (site/_worker.js, on Cloudflare's server) adds each home-page view to visit_days and a
// one-day code per visitor to visit_seen. Here, the daily clean-up sums up every finished day (number of
// codes = rough number of different visitors), deletes the codes and the day's salt, and sends the owner
// (secret REPORTS_TO) one short line from @TwinsealBot. /visits gives the owner today's numbers so far.
// Only totals per day are kept. Nobody but the owner ever gets these numbers.
import type { D1 } from './server';

const HOUR = 3600;
/** Singapore date 'YYYY-MM-DD' for a unix time in seconds (Singapore is UTC+8 all year). */
export const sgDay = (t: number) => new Date((t + 8 * HOUR) * 1000).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
/** 'Thu 11 Dec' */
export const dayLabel = (day: string) => {
    const d = new Date(day + 'T00:00:00Z');
    return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()]} ${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
};
const n = (x: number) => String(x).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const plural = (x: number, one: string, many: string) => `${n(x)} ${x === 1 ? one : many}`;

/** The owner's Telegram id from REPORTS_TO, or null if it is not set to a plain number. */
export function ownerId(v: string | undefined): number | null {
    const s = String(v || '').trim();
    if (!/^\d{1,15}$/.test(s)) return null;
    const id = Number(s);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

/**
 * Sums up every day before today: visitors = number of one-day codes. Then deletes those codes and the
 * old salts, so nothing that came from an IP address outlives its day by more than a day.
 */
export async function visitsRollup(db: D1, t: number): Promise<number> {
    const today = sgDay(t);
    const days = (await db.prepare('SELECT day, COUNT(*) AS c FROM visit_seen WHERE day < ?1 GROUP BY day').bind(today).all<{ day: string; c: number }>()).results;
    const stmts = days.map((d) => db.prepare(
        'INSERT INTO visit_days (day, views, bots, visitors) VALUES (?1, 0, 0, ?2) ON CONFLICT(day) DO UPDATE SET visitors = ?2',
    ).bind(d.day, d.c));
    stmts.push(
        db.prepare('UPDATE visit_days SET visitors = 0 WHERE day < ?1 AND visitors IS NULL').bind(today),
        db.prepare('DELETE FROM visit_seen WHERE day < ?1').bind(today),
        db.prepare('DELETE FROM visit_salt WHERE day < ?1').bind(today),
        // The website's daily fair-use counters for /check (site/_worker.js): only today's is needed.
        db.prepare("DELETE FROM meta WHERE key LIKE 'lookups:____-__-__' AND key < 'lookups:' || ?1").bind(today),
    );
    await db.batch(stmts);
    return days.length;
}


/**
 * Owner setting 3 (16 Dec 2026): the website gets its own database (bound as VISITS on twinseal-home and as
 * SITE_DB here), so a flood of /check lookups can never use up the chat's database. Until the website is
 * switched over, and for anything it wrote before, this moves every FINISHED day's numbers (and the
 * lifetime /check total) from the chat database into the website's, adding to what is already there, then
 * deletes them from the chat database. It starts only once the website writes to its own database. Today's rows stay where they are until tomorrow, so nothing is
 * counted twice or lost whichever database the website writes to. Without SITE_DB it does nothing.
 */
export async function visitsMove(db: D1, site: D1 | undefined, t: number): Promise<number> {
    if (!site || site === db) return 0;
    await visitsRollup(db, t);   // sum up the chat database's finished days first (visitors from its codes)
    const today = sgDay(t);
    // Only once the website really writes to its own database (it made today's salt or counted a view
    // there): before that, the website still reads its public /check total from the chat database.
    const live = await site.prepare('SELECT (SELECT COUNT(*) FROM visit_salt WHERE day = ?1) + (SELECT COUNT(*) FROM visit_days WHERE day = ?1) AS c')
        .bind(today).first<{ c: number }>().catch(() => null);
    if (!live?.c) return 0;
    const days = (await db.prepare('SELECT day, views, bots, visitors FROM visit_days WHERE day < ?1').bind(today).all<Row>()).results;
    const checksRows = (await db.prepare("SELECT key, value FROM meta WHERE (key LIKE 'checks:____-__-__' AND key < 'checks:' || ?1) OR key = 'checks:total'").bind(today).all<{ key: string; value: string }>()).results;
    if (!days.length && !checksRows.length) return 0;
    const add = (v: unknown) => { const x = Number(v ?? 0); return Number.isSafeInteger(x) && x >= 0 ? x : 0; };
    await site.batch([
        ...days.map((d) => site.prepare(
            'INSERT INTO visit_days (day, views, bots, visitors) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(day) DO UPDATE SET views = views + ?2, bots = bots + ?3, visitors = COALESCE(visitors, 0) + ?4',
        ).bind(d.day, add(d.views), add(d.bots), add(d.visitors))),
        ...checksRows.map((r) => site.prepare(
            "INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + ?2 AS TEXT)",
        ).bind(r.key, String(add(r.value)))),
    ]);
    await db.batch([
        db.prepare('DELETE FROM visit_days WHERE day < ?1').bind(today),
        db.prepare("DELETE FROM meta WHERE (key LIKE 'checks:____-__-__' AND key < 'checks:' || ?1) OR key = 'checks:total'").bind(today),
    ]);
    return days.length + checksRows.length;
}

/** .ton checks run on the website (its /check page): a count per Singapore day and a lifetime total in
 *  `meta` ('checks:YYYY-MM-DD', 'checks:total'). Only numbers, never which names or who. */
async function checks(db: D1, key: string): Promise<number> {
    const row = await db.prepare('SELECT value FROM meta WHERE key = ?1').bind(key).first<{ value: string }>();
    const v = Number(row?.value ?? 0);
    return Number.isSafeInteger(v) && v >= 0 ? v : 0;
}
async function checksLine(db: D1, day: string, label: string): Promise<string> {
    const [d, total] = [await checks(db, 'checks:' + day), await checks(db, 'checks:total')];
    return `.ton checks (/check) ${label}: ${n(d)}. All time: ${n(total)}.`;
}

type Row = { day: string; views: number; bots: number; visitors: number | null };

async function rows(db: D1, from: string, to: string) {
    return (await db.prepare('SELECT day, views, bots, visitors FROM visit_days WHERE day >= ?1 AND day <= ?2 ORDER BY day')
        .bind(from, to).all<Row>()).results;
}
const sum = (rs: Row[], k: 'views' | 'bots' | 'visitors') => rs.reduce((a, r) => a + (r[k] ?? 0), 0);

/** The owner's daily line about yesterday (Singapore day). Null when counting has not started yet. */
export async function visitsReport(db: D1, t: number): Promise<string | null> {
    const first = await db.prepare('SELECT MIN(day) AS d FROM visit_days').first<{ d: string | null }>();
    if (!first?.d) return null;
    const yesterday = addDays(sgDay(t), -1);
    if (first.d > yesterday) return null;
    const [y] = await rows(db, yesterday, yesterday);
    const week = await rows(db, addDays(yesterday, -6), yesterday);
    const all = await rows(db, first.d, yesterday);
    const lines = [
        'Website visits (twinseal.app), private to you:',
        '',
        `${dayLabel(yesterday)} (Singapore time): ${plural(y?.views ?? 0, 'page view', 'page views')} by about ${plural(y?.visitors ?? 0, 'person', 'people')}.`,
        `Last 7 days: ${plural(sum(week, 'views'), 'view', 'views')}, about ${n(sum(week, 'visitors'))} daily visitors added up.`,
        `Since ${dayLabel(first.d)}: ${plural(sum(all, 'views'), 'view', 'views')}.`,
    ];
    if (y?.bots) lines.push(`Not counted: ${plural(y.bots, 'visit', 'visits')} by bots and link previews.`);
    lines.push(await checksLine(db, yesterday, dayLabel(yesterday)));
    lines.push('', 'Rough numbers: people on the same Wi-Fi count as one, one person on two devices as two. Send /visits for today so far.');
    return lines.join('\n');
}

/** Answer to the owner's /visits: today so far and yesterday. */
export async function visitsNow(db: D1, t: number): Promise<string> {
    const today = sgDay(t);
    const [d] = await rows(db, today, today);
    if (!d) {
        const any = await db.prepare('SELECT COUNT(*) AS c FROM visit_days').first<{ c: number }>();
        if (!any?.c) return 'No website visits counted yet. If the website was visited after the update, check that its Cloudflare project has the VISITS database binding (docs/HANDOVER.md).';
    }
    const seen = await db.prepare('SELECT COUNT(*) AS c FROM visit_seen WHERE day = ?1').bind(today).first<{ c: number }>();
    const [y] = await rows(db, addDays(today, -1), addDays(today, -1));
    const lines = [`Website visits today so far (${dayLabel(today)}, Singapore time): ${plural(d?.views ?? 0, 'page view', 'page views')} by about ${plural(seen?.c ?? 0, 'person', 'people')}.`];
    if (d?.bots) lines.push(`Bots and link previews, not counted: ${n(d.bots)}.`);
    if (y) lines.push(`Yesterday: ${plural(y.views, 'view', 'views')}${y.visitors !== null ? `, about ${plural(y.visitors, 'person', 'people')}` : ''}.`);
    lines.push(await checksLine(db, today, 'today so far'));
    return lines.join('\n');
}

/**
 * Daily step (run by the clean-up cron, 03:17 UTC = 11:17 Singapore): sum up, then send yesterday's line
 * to the owner once. Returns whether a message was sent.
 */
export async function visitsDaily(db: D1, t: number, owner: number | null, say: (chatId: number, text: string) => Promise<boolean>): Promise<boolean> {
    await visitsRollup(db, t);
    if (owner === null) return false;
    const yesterday = addDays(sgDay(t), -1);
    const sent = await db.prepare('SELECT value FROM meta WHERE key = \'visits_sent\'').first<{ value: string }>();
    if (sent?.value === yesterday) return false;
    const text = await visitsReport(db, t);
    if (!text) return false;
    if (!(await say(owner, text))) return false;
    await db.prepare('INSERT INTO meta (key, value) VALUES (\'visits_sent\', ?1) ON CONFLICT(key) DO UPDATE SET value = ?1').bind(yesterday).run();
    return true;
}
