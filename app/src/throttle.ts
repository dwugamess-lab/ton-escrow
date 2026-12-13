import axios, { AxiosAdapter, AxiosError } from 'axios';

/**
 * toncenter allows about 1 request per second without an API key (10 with one).
 * The app fires many reads at once, so every request goes through one queue,
 * spaced out, and a "429 Too Many Requests" is retried after a pause instead of
 * showing up as a missing listing or a failed check.
 */
import { TONCENTER_KEY } from './config';
import { fetchWithRetries } from './e2ee/retryFetch';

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

/** tonapi without a key also allows about 1 request per second: its own queue. */
let tonapiNext = 0;
function tonapiSlot(): Promise<void> {
    const now = Date.now();
    const at = Math.max(now, tonapiNext);
    tonapiNext = at + 1100;
    return new Promise((r) => setTimeout(r, at - now));
}

/**
 * fetch() for locked chat's own blockchain checks (wallet keys, removed devices). toncenter requests
 * share the app's toncenter queue and API key; tonapi requests get their own queue. Busy answers are
 * retried (see e2ee/retryFetch.ts).
 */
export function chainFetch(url: string, init?: RequestInit): Promise<Response> {
    const isToncenter = /^https:\/\/(testnet\.)?toncenter\.com\//.test(url);
    const isTonapi = /^https:\/\/(testnet\.)?tonapi\.io\//.test(url);
    const headers = new Headers(init?.headers);
    if (isToncenter && TONCENTER_KEY && !headers.has('X-API-Key')) headers.set('X-API-Key', TONCENTER_KEY);
    return fetchWithRetries({
        fetch: (u, i) => fetch(u, i),
        slot: async () => { if (isToncenter) await slot(); else if (isTonapi) await tonapiSlot(); },
        sleep: (ms) => new Promise((z) => setTimeout(z, ms)),
    }, url, { ...init, headers });
}
