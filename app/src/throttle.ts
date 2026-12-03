import axios, { AxiosAdapter, AxiosError } from 'axios';

/**
 * toncenter allows about 1 request per second without an API key (10 with one).
 * The app fires many reads at once, so every request goes through one queue,
 * spaced out, and a "429 Too Many Requests" is retried after a pause instead of
 * showing up as a missing listing or a failed check.
 */
export function throttledAdapter(hasKey: boolean): AxiosAdapter {
    const base = axios.getAdapter(axios.defaults.adapter);
    const gapMs = hasKey ? 120 : 1100;
    let next = 0;
    const slot = () => {
        const now = Date.now();
        const at = Math.max(now, next);
        next = at + gapMs;
        return new Promise((r) => setTimeout(r, at - now));
    };
    return async (config) => {
        for (let attempt = 0; ; attempt++) {
            await slot();
            try {
                return await base(config);
            } catch (e) {
                const status = (e as AxiosError)?.response?.status;
                if (attempt < 4 && (status === 429 || status === 502 || status === 503 || status === 504)) {
                    await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
                    continue;
                }
                throw e;
            }
        }
    };
}
