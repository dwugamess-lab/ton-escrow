// The keeper's saved state (GitHub Actions cache), read defensively (whole-system review, part 24).
// Every registry transaction with lt <= doneLt has been scanned, except the ranges in `gaps`.
// Gap: scan backwards from (lt, hash) down to (exclusive) downTo.
export interface Gap { lt: string; hash: string; downTo: string; }

/** After this long the keeper forgets its state and walks the whole history again, so a damaged or tampered
 *  cache (say, open contracts wrongly marked done) can hide a contract for a week at most. */
export const FRESH_AFTER = 7 * 86400;

/** Reads the saved state. Anything odd (bad JSON, wrong shapes, a start time in the future, older than a week)
 *  means a fresh start instead of a crash: the state is only a hint (part 24 review). */
export function parseState(text: string, reg: string, now: number): { doneLt: bigint; gaps: Gap[]; known: [string, 'offer' | 'deal'][]; done: string[]; startedAt: number; cursor: number } | null {
    try {
        const st = JSON.parse(text);
        if (!st || st.registry !== reg) return null; // new registry: start over
        const startedAt = Number(st.startedAt);
        if (!Number.isSafeInteger(startedAt) || startedAt > now + 60 || now - startedAt > FRESH_AFTER) return null;
        if (typeof st.doneLt !== 'string' || !/^\d{1,25}$/.test(st.doneLt)) return null;
        const gaps = Array.isArray(st.gaps) ? st.gaps : [];
        if (!gaps.every((g: any) => g && typeof g.lt === 'string' && /^\d{1,25}$/.test(g.lt) && typeof g.hash === 'string' && typeof g.downTo === 'string' && /^\d{1,25}$/.test(g.downTo))) return null;
        const known = (Array.isArray(st.known) ? st.known : []).filter((e: any) => Array.isArray(e) && typeof e[0] === 'string' && (e[1] === 'offer' || e[1] === 'deal'));
        const done = (Array.isArray(st.done) ? st.done : []).filter((a: any) => typeof a === 'string');
        const cursor = Number.isSafeInteger(st.cursor) && st.cursor >= 0 ? st.cursor : 0;
        return { doneLt: BigInt(st.doneLt), gaps, known, done, startedAt, cursor };
    } catch { return null; }
}

