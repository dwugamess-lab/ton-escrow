// Locked chat reads public blockchain providers (toncenter, tonapi) straight from the phone. Without an
// API key they allow about 1 request per second, and the rest of the app reads toncenter too, so a
// "too busy" answer (429) is normal. It must not stop locked chat for safety: wait and try again.
// Every other answer is passed back unchanged, so real problems still stop the chat visibly.

export const RETRY_STATUSES = new Set([429, 502, 503, 504]);
export const MAX_ATTEMPTS = 5;

export type RetryDeps = {
    fetch: (url: string, init?: RequestInit) => Promise<Response>;
    /** Waits for this provider's turn in its queue (rate limit). */
    slot: () => Promise<void>;
    sleep: (ms: number) => Promise<void>;
};

export async function fetchWithRetries(deps: RetryDeps, url: string, init?: RequestInit): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
        await deps.slot();
        let r: Response | null = null;
        try { r = await deps.fetch(url, init); } catch (e) { if (attempt >= MAX_ATTEMPTS) throw e; }
        if (r && (r.ok || !RETRY_STATUSES.has(r.status) || attempt >= MAX_ATTEMPTS)) return r;
        await deps.sleep(1500 * attempt);
    }
}
