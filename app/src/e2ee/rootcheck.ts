import { Address } from '@ton/core';
// The daily key check as the app runs it (item 62): newest root from the blockchain (two providers
// must agree), highest root number kept on this device, then my own log and the other person's log
// checked against it with proofs from the chat server. See keyroot.ts for the why.

import type { CryptoFns, Net, StoredEntry } from './keylog';
import { KeyRootError, Proof, ROOT_SCAN_SECONDS, RootRecord, RootState, checkLogAgainstRoot, judgeRoot, newestRoot } from './keyroot';
import type { FetchLike, Providers } from './peer';
import { RevocationError, tonapiTxs, toncenterTxs } from './revoke';
import type { DeviceStore } from './session';

export type RootEnv = {
    c: CryptoFns;
    net: Net;
    fetch: FetchLike;
    providers: Providers;
    publisher: string;                          // the pinned publisher wallet (VITE_E2EE_ROOT)
    store: DeviceStore;
    proof(wallet: string, n: number): Promise<Proof>;
    now?: () => number;
};

/** Newest root posted by the publisher wallet. Both providers must agree, else it throws (visible). */
/** Roots are posted by the publisher to itself; both providers count only those (whole-picture round 2). */
export function toSelf<T extends { to: string | null }>(txs: T[], publisher: string): T[] {
    const me = Address.parse(publisher).toRawString();
    return txs.filter((t) => t.to === me);
}

export async function chainRoot(env: RootEnv): Promise<RootRecord | null> {
    const now = (env.now ?? (() => Math.floor(Date.now() / 1000)))();
    const since = now - ROOT_SCAN_SECONDS;
    let a: RootRecord | null, b: RootRecord | null;
    try {
        const [ta, tb] = await Promise.all([toncenterTxs(env.fetch, env.providers.toncenter, env.publisher, since, env.publisher), tonapiTxs(env.fetch, env.providers.tonapi, env.publisher, since)]);
        a = newestRoot(toSelf(ta, env.publisher), env.net);
        b = newestRoot(toSelf(tb, env.publisher), env.net);
    } catch (e) {
        throw new KeyRootError(`Can't read the daily security check from the blockchain right now${e instanceof RevocationError ? ` (${e.message})` : ''}.`, 'unavailable');
    }
    if ((a === null) !== (b === null) || (a && b && (a.n !== b.n || a.root !== b.root || a.time !== b.time || a.count !== b.count))) {
        throw new KeyRootError('Two blockchain sources disagree about the daily security check. Chat stopped for safety.', 'unavailable');
    }
    return a;
}

/**
 * One check: is the newest root fresh, not lower than before, and do both logs agree with it?
 * The root is read from the blockchain at most every 10 minutes per session.
 */
export function rootChecker(env: RootEnv) {
    let cache: { at: number; root: RootRecord | null } | null = null;
    const now = () => (env.now ?? (() => Math.floor(Date.now() / 1000)))();
    const pinKey = `rootpin:${env.net}`;
    return {
        async check(logs: { wallet: string; entries: StoredEntry[]; who: 'mine' | 'theirs' }[]): Promise<RootState> {
            if (!cache || now() - cache.at > 600) cache = { at: now(), root: await chainRoot(env) };
            const pinned = Number(await env.store.get(pinKey) ?? 0) || 0;
            const state = judgeRoot(cache.root, pinned, now());
            if (!state.root) return state;
            if (state.root.n > pinned) await env.store.set(pinKey, String(state.root.n));
            for (const l of logs) {
                if (!l.entries.length) continue;
                await checkLogAgainstRoot(env.c, env.net, l.wallet, l.entries, state.root, await env.proof(l.wallet, state.root.n), l.who);
            }
            return state;
        },
    };
}
export type RootChecker = ReturnType<typeof rootChecker>;
