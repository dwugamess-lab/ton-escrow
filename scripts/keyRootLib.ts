// Shared by the daily key-root publisher and the public checker (item 62).
import { webCryptoFns } from '../app/src/e2ee/keylog';
import { RootRecord, checkPublishedMap, newestRoot } from '../app/src/e2ee/keyroot';
import { MAINNET_PROVIDERS, TESTNET_PROVIDERS } from '../app/src/e2ee/peer';
import { tonapiTxs, toncenterTxs } from '../app/src/e2ee/revoke';
import { toSelf } from '../app/src/e2ee/rootcheck';

export const C = webCryptoFns();
export type Net = 'mainnet' | 'testnet';
export type RootFile = RootRecord & { v: 1; map: Record<string, string> };
export const DEFAULT_SERVER = 'https://twinseal-chat.dwu-gamess.workers.dev';

export async function fetchRootFile(server: string, n: number | 'latest'): Promise<RootFile | null> {
    const res = await fetch(`${server.replace(/\/$/, '')}/keyroot/${n}.json`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`chat server answered ${res.status}`);
    return (await res.json()) as RootFile;
}

/** Newest root the publisher wallet posted, read from BOTH public providers (they must agree). */
export async function onChainRoot(net: Net, publisher: string, days = 5): Promise<RootRecord | null> {
    const p = net === 'mainnet' ? MAINNET_PROVIDERS : TESTNET_PROVIDERS;
    const since = Math.floor(Date.now() / 1000) - days * 86400;
    const f = (u: string, i?: RequestInit) => fetch(u, i);
    const [a, b] = await Promise.all([toncenterTxs(f, p.toncenter, publisher, since, publisher), tonapiTxs(f, p.tonapi, publisher, since)]);
    const ra = newestRoot(toSelf(a, publisher), net), rb = newestRoot(toSelf(b, publisher), net);
    if (JSON.stringify(ra) !== JSON.stringify(rb)) throw new Error(`providers disagree: toncenter ${JSON.stringify(ra)}, tonapi ${JSON.stringify(rb)}`);
    return ra;
}

export { checkPublishedMap };

/** wallet:seq:head, read from the END: a raw wallet address (0:abc...) has a colon of its own. */
export function parseHead(h: string) {
    const b = h.lastIndexOf(':'), a = h.lastIndexOf(':', b - 1);
    if (a <= 0 || b <= a + 1 || b === h.length - 1) throw new Error(`"${h}" is not wallet:seq:head`);
    const seq = Number(h.slice(a + 1, b));
    if (!Number.isInteger(seq) || seq < 0) throw new Error(`"${h}": seq must be a whole number`);
    return { wallet: h.slice(0, a), head: { seq, head: h.slice(b + 1) } };
}
