// Lost-device removal pays 0.01 GRAM first, then asks for a free wallet approval of the key-log step.
// If that second step fails, the device that paid remembers it here for 7 days, so a retry (even after
// a reload or a reopened app) only asks for the free approval, not a second payment (part 22 review).
const KEEP_S = 7 * 24 * 3600;

function store(): Storage | null {
    try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

function load(key: string): Record<string, number> {
    const ls = store();
    if (!key || !ls) return {};
    try {
        const o = JSON.parse(ls.getItem(key) || '{}');
        if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
        const now = Date.now() / 1000;
        const out: Record<string, number> = {};
        for (const [t, at] of Object.entries(o)) {
            if (typeof at === 'number' && at > now - KEEP_S && at <= now + 60 && t.length > 0 && t.length <= 100) out[t] = at;
        }
        return out;
    } catch { return {}; }
}

/** Devices whose removal payment already left this wallet from this device in the last 7 days. */
export function readPaid(key: string): Set<string> {
    return new Set(Object.keys(load(key)));
}

/** Remember (paid true) or forget (paid false, after the removal finished) one device's payment. */
export function writePaid(key: string, target: string, paid: boolean): void {
    const ls = store();
    if (!key || !ls) return;
    const o = load(key);
    if (paid) o[target] = Math.floor(Date.now() / 1000); else delete o[target];
    try {
        if (Object.keys(o).length) ls.setItem(key, JSON.stringify(o)); else ls.removeItem(key);
    } catch { /* storage full or blocked: the in-memory copy still covers this visit */ }
}
