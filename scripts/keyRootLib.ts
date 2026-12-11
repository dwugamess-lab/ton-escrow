// Shared by the daily key-root publisher and the public checker (item 62).
import { webCryptoFns } from '../app/src/e2ee/keylog';
import { RootRecord, checkPublishedMap, newestRoot } from '../app/src/e2ee/keyroot';
import { MAINNET_PROVIDERS, TESTNET_PROVIDERS } from '../app/src/e2ee/peer';
import { tonapiTxs, toncenterTxs } from '../app/src/e2ee/revoke';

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
    const [a, b] = await Promise.all([toncenterTxs(f, p.toncenter, publisher, since), tonapiTxs(f, p.tonapi, publisher, since)]);
    const ra = newestRoot(a, net), rb = newestRoot(b, net);
    if (JSON.stringify(ra) !== JSON.stringify(rb)) throw new Error(`providers disagree: toncenter ${JSON.stringify(ra)}, tonapi ${JSON.stringify(rb)}`);
    return ra;
}

export { checkPublishedMap };
