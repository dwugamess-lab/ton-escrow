import axios, { AxiosAdapter, AxiosError } from 'axios';

/**
 * toncenter allows about 1 request per second without an API key (10 with one).
 * The app fires many reads at once, so every request goes through one queue,
 * spaced out, and a "429 Too Many Requests" is retried after a pause instead of
 * showing up as a missing listing or a failed check.
 */
import { TONCENTER_KEY } from './config';

/** One queue for every toncenter request (v2 RPC and the v3 indexer share the same rate limit). */
const gapMs = TONCENTER_KEY ? 120 : 1100;
let next = 0;
function slot() {
    const now = Date.now();
    const at = Math.max(now, next);
    next = at + gapMs;
    return new Promise((r) => setTimeout(r, at - now));
}
const RETRY = new Set([429, 502, 503, 504]);

export function throttledAdapter(_hasKey: boolean): AxiosAdapter {
    const base = axios.getAdapter(axios.defaults.adapter);
    return async (config) => {
        for (let attempt = 0; ; attempt++) {
            await slot();
            try {
                return await base(config);
            } catch (e) {
                const status = (e as AxiosError)?.response?.status;
                if (attempt < 4 && status !== undefined && RETRY.has(status)) {
                    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
                    continue;
                }
                throw e;
            }
        }
    };
}

/** fetch() for the toncenter indexer, through the same queue, with the same retries. */
export async function indexFetch(url: string): Promise<any> {
    const headers: Record<string, string> = TONCENTER_KEY ? { 'X-API-Key': TONCENTER_KEY } : {};
    for (let attempt = 0; ; attempt++) {
        await slot();
        let r: Response | null = null;
        try { r = await fetch(url, { headers }); } catch { /* network blip: retry below */ }
        if (r && r.ok) return r.json();
        if (attempt < 4 && (!r || RETRY.has(r.status))) { await new Promise((z) => setTimeout(z, 1500 * (attempt + 1))); continue; }
        throw new Error('lookup failed' + (r ? ` (${r.status})` : ''));
    }
}
