// Locked chat reads public blockchain providers (toncenter, tonapi) straight from the phone. Without an
// API key they allow about 1 request per second, and the rest of the app reads toncenter too, so a
// "too busy" answer (429) is normal. It must not stop locked chat for safety: wait and try again.
// Every other answer is passed back unchanged, so real problems still stop the chat visibly.

export const RETRY_STATUSES = new Set([429, 502, 503, 504]);
export const MAX_ATTEMPTS = 5;
/** One request that never answers must not hold the shared queue forever (item 67 review, P3-C4). */
export const FETCH_TIMEOUT_MS = 15_000;

export type RetryDeps = {
    fetch: (url: string, init?: RequestInit) => Promise<Response>;
    /** Waits for this provider's turn in its queue (rate limit). */
    slot: () => Promise<void>;
    sleep: (ms: number) => Promise<void>;
    /** Per attempt; a timeout counts as a failed attempt and is tried again. */
    timeoutMs?: number;
};

async function withTimeout(deps: RetryDeps, url: string, init: RequestInit | undefined): Promise<Response> {
    const ms = deps.timeoutMs ?? FETCH_TIMEOUT_MS;
    const ctl = new AbortController();
    const outer = init?.signal;
    const stop = () => ctl.abort();
    if (outer) { if (outer.aborted) ctl.abort(); else outer.addEventListener('abort', stop, { once: true }); }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { ctl.abort(); reject(new Error('timed out')); }, ms); });
    try { return await Promise.race([deps.fetch(url, { ...init, signal: ctl.signal }), timeout]); } finally {
        clearTimeout(timer);
        outer?.removeEventListener('abort', stop);   // no listener left behind per attempt (whole-picture review, Meta W2)
    }
}

export async function fetchWithRetries(deps: RetryDeps, url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
        await deps.slot();
        let r: Response | null = null;
        // A caller that cancelled (its own signal) is never retried: only timeouts and network failures are.
        try { r = await withTimeout(deps, url, init); } catch (e) { if (init?.signal?.aborted || attempt >= MAX_ATTEMPTS) throw e; }
        if (r && (r.ok || !RETRY_STATUSES.has(r.status) || attempt >= MAX_ATTEMPTS)) return r;
        await deps.sleep(1500 * attempt);
    }
}
