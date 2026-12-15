// The keeper's saved state (GitHub Actions cache), read defensively (whole-system review, part 24).
// Every registry transaction with lt <= doneLt has been scanned, except the ranges in `gaps`.
// Gap: scan backwards from (lt, hash) down to (exclusive) downTo.
export interface Gap { lt: string; hash: string; downTo: string; }
/** Closes sent to one contract: how many, and when the last one went (Unix seconds). */
export interface Sent { n: number; at: number; }

/** Is another close due? Not within 30 min of the last one (it may still be landing); after 3 closes that didn't
 *  work, once a day only, so a contract that keeps refusing can't drain the keeper wallet (part 24 review). */
export function sendDue(s: Sent | undefined, now: number): boolean {
    if (!s) return true;
    return now - s.at >= (s.n >= 3 ? 86400 : 1800);
}

/** A number from the environment: a typo must not turn into NaN (which made the page budget or the wait silently
 *  wrong). Missing = the default; anything else must be a finite number of at least `min` (part 24 review). */
export function envNumber(name: string, def: number, min: number, env: Record<string, string | undefined> = process.env): number {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') return def;
    const v = Number(raw);
    if (!Number.isFinite(v) || v < min) throw new Error(`${name} must be a number of at least ${min}, not "${raw}"`);
    return v;
}

/** Text for a GitHub ::warning::/::error:: line: no line breaks or % (they could start a new workflow command). */
export function ghText(m: string): string {
    return m.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

/** After this long the keeper forgets its state and walks the whole history again, so a damaged or tampered
 *  cache (say, open contracts wrongly marked done) can hide a contract for a week at most. */
export const FRESH_AFTER = 7 * 86400;

/** Reads the saved state. Anything odd (bad JSON, wrong shapes, a start time in the future, older than a week)
 *  means a fresh start instead of a crash: the state is only a hint (part 24 review). */
export function parseState(text: string, reg: string, now: number): { doneLt: bigint; gaps: Gap[]; known: [string, 'offer' | 'deal'][]; done: string[]; startedAt: number; cursor: number; sent: Record<string, Sent> } | null {
    try {
        const st = JSON.parse(text);
        if (!st || st.registry !== reg) return null; // new registry: start over
        const startedAt = Number(st.startedAt);
        if (!Number.isSafeInteger(startedAt) || startedAt > now + 60 || now - startedAt > FRESH_AFTER) return null;
        if (typeof st.doneLt !== 'string' || !/^\d{1,25}$/.test(st.doneLt)) return null;
        // Any wrong shape or bad entry = start fresh. Dropping a bad entry and keeping doneLt would leave that
        // contract unknown until the weekly reset (part 24 debate, ChatGPT).
        const arr = (x: unknown) => x === undefined ? [] : Array.isArray(x) ? x : null;
        const gaps = arr(st.gaps), known = arr(st.known), done = arr(st.done);
        if (!gaps || !known || !done) return null;
        if (!gaps.every((g: any) => g && typeof g.lt === 'string' && /^\d{1,25}$/.test(g.lt) && typeof g.hash === 'string' && typeof g.downTo === 'string' && /^\d{1,25}$/.test(g.downTo))) return null;
        if (!known.every((e: any) => Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && (e[1] === 'offer' || e[1] === 'deal'))) return null;
        if (!done.every((a: any) => typeof a === 'string')) return null;
        // A closed mark only makes sense for a contract the state also lists, and no address twice.
        const knownSet = new Set(known.map((e: any) => e[0]));
        if (knownSet.size !== known.length || new Set(done).size !== done.length || !done.every((a: string) => knownSet.has(a))) return null;
        const cursor = Number.isSafeInteger(st.cursor) && st.cursor >= 0 ? st.cursor : 0;
        // Send counts only slow closes down; a bad one is simply dropped (the close is then tried again).
        const sent: Record<string, Sent> = {};
        if (st.sent && typeof st.sent === 'object' && !Array.isArray(st.sent)) {
            for (const [a, v] of Object.entries(st.sent as Record<string, any>)) {
                if (v && Number.isSafeInteger(v.n) && v.n > 0 && Number.isSafeInteger(v.at) && v.at <= now + 60) sent[a] = { n: v.n, at: v.at };
            }
        }
        return { doneLt: BigInt(st.doneLt), gaps, known, done, startedAt, cursor, sent };
    } catch { return null; }
}

