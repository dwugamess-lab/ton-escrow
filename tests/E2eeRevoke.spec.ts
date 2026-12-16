// Item 61 (12 Dec 2026): removing a device on-chain. The app reads the wallet's own transactions from
// two public providers and both must agree. The provider answers here are FAKES shaped like
// toncenter v3 and tonapi v2 (answer shapes checked against the live services on 16 Dec 2026).
import { Address, Cell } from '@ton/core';
import { MAINNET_PROVIDERS } from '../app/src/e2ee/peer';
import { fetchWithRetries, MAX_ATTEMPTS } from '../app/src/e2ee/retryFetch';
import { MAX_PAGES, REVOKE_PREFIX, RevocationError, revokeComment, revokePayloadBoc, scanRevocations } from '../app/src/e2ee/revoke';

const WALLET = Address.parseRaw('0:' + 'a1'.repeat(32)).toRawString();
const REVOKE = Address.parseRaw('0:' + 'ee'.repeat(32));
const OTHER = Address.parseRaw('0:' + 'cc'.repeat(32));
const K1 = 'A'.repeat(42) + 'Q';
const K2 = 'B'.repeat(42) + 'g';

type T = { lt: number; utime: number; to: Address | null; comment?: string; ok?: boolean };
const v3 = MAINNET_PROVIDERS.toncenter.replace(/\/api\/v2$/, '/api/v3');

// Fakes shaped like the live answers checked on 16 Dec 2026 (toncenter v3 /messages?source=, tonapi v2
// /accounts/{id}/events?initiator=true). Each honours its filter: incoming transfers (to: null) and failed
// sends never show up there, and are only returned when a request forgets the filter.
function fakeChain(txs: T[], opts: { tonapiTxs?: T[]; down?: 'toncenter' | 'tonapi'; junk?: 'toncenter' | 'tonapi' } = {}) {
    const calls: string[] = [];
    const fetchFn = async (url: string) => {
        calls.push(url);
        const u = new URL(url);
        if (url.startsWith(v3)) {
            if (opts.down === 'toncenter') return new Response('busy', { status: 503 });
            if (opts.junk === 'toncenter') return Response.json({ nope: 1 });
            const own = u.pathname.endsWith('/messages') && Address.parse(u.searchParams.get('source')!).toRawString() === WALLET;
            const since = Number(u.searchParams.get('start_utime'));
            const off = Number(u.searchParams.get('offset')), lim = Number(u.searchParams.get('limit'));
            const dq = u.searchParams.get('destination');
            const dest = dq ? Address.parse(dq).toRawString() : null;
            const list = [...txs].filter((t) => (own ? t.to && t.ok !== false : true)).filter((t) => !dest || (t.to && t.to.toRawString() === dest)).sort((a, b) => b.lt - a.lt).filter((t) => t.utime >= since).slice(off, off + lim);
            return Response.json({ messages: list.map((t) => ({
                source: t.to ? WALLET.toUpperCase() : OTHER.toRawString(), destination: (t.to ?? Address.parseRaw(WALLET)).toRawString().toUpperCase(),
                created_lt: String(t.lt), created_at: String(t.utime),
                message_content: { decoded: t.comment !== undefined ? { '@type': 'text_comment', comment: t.comment } : { '@type': 'empty_cell' } },
            })) });
        }
        if (url.startsWith(MAINNET_PROVIDERS.tonapi)) {
            if (opts.down === 'tonapi') return new Response('busy', { status: 503 });
            if (opts.junk === 'tonapi') return Response.json({ nope: 1 });
            const own = u.searchParams.get('initiator') === 'true';
            const before = u.searchParams.get('before_lt');
            const lim = Number(u.searchParams.get('limit'));
            const since = Number(u.searchParams.get('start_date'));
            const list = [...(opts.tonapiTxs ?? txs)].filter((t) => (own ? !!t.to : true)).sort((a, b) => b.lt - a.lt).filter((t) => t.utime >= since).filter((t) => !before || t.lt < Number(before)).slice(0, lim);
            return Response.json({ events: list.map((t) => ({
                event_id: 'e' + t.lt, lt: t.lt, timestamp: t.utime, in_progress: false, account: { address: WALLET },
                actions: [{ type: 'TonTransfer', status: t.ok === false ? 'failed' : 'ok', TonTransfer: {
                    sender: { address: t.to ? WALLET : OTHER.toRawString() }, recipient: { address: (t.to ?? Address.parseRaw(WALLET)).toRawString() }, amount: 10_000_000,
                    ...(t.comment !== undefined ? { comment: t.comment } : {}) } }],
            })), next_from: list.length ? list[list.length - 1].lt : 0 });
        }
        throw new Error('unexpected url ' + url);
    };
    return { fetchFn: fetchFn as any, calls };
}
const naps: number[] = [];
const scan = (f: ReturnType<typeof fakeChain>, since = 1000) => scanRevocations(f.fetchFn, MAINNET_PROVIDERS, WALLET, REVOKE.toString(), since, async (ms) => { naps.push(ms); });

describe('on-chain device removal (item 61)', () => {
    it('makes a plain text comment transaction body', () => {
        const c = Cell.fromBase64(revokePayloadBoc(K1)).beginParse();
        expect(c.loadUint(32)).toBe(0);
        expect(c.loadStringTail()).toBe(REVOKE_PREFIX + K1);
        expect(() => revokeComment('not a key')).toThrow(RevocationError);
    });

    it('finds removals sent to the revocation address, earliest time wins; ignores everything else', async () => {
        const f = fakeChain([
            { lt: 10, utime: 2000, to: REVOKE, comment: revokeComment(K1) },
            { lt: 11, utime: 3000, to: REVOKE, comment: revokeComment(K1) },     // same key again: earliest counts
            { lt: 12, utime: 2500, to: OTHER, comment: revokeComment(K2) },      // wrong address
            { lt: 13, utime: 2600, to: REVOKE, comment: revokeComment(K2), ok: false }, // failed transaction
            { lt: 14, utime: 2700, to: REVOKE, comment: 'twinseal-revoke v1 short' },   // junk key
            { lt: 15, utime: 2800, to: REVOKE },                                  // no comment
            { lt: 16, utime: 2900, to: null },                                    // incoming only
            { lt: 5, utime: 500, to: REVOKE, comment: revokeComment(K2) },        // before the start time
        ]);
        const r = await scan(f);
        expect([...r]).toEqual([[K1, 2000]]);
    });

    it('reads every page back to the start time', async () => {
        const txs: T[] = [];
        for (let i = 0; i < 250; i++) txs.push({ lt: 100 + i, utime: 1000 + i, to: REVOKE, comment: 'hi' });
        txs.push({ lt: 99, utime: 1000, to: REVOKE, comment: revokeComment(K2) }); // oldest, on the last page
        const f = fakeChain(txs);
        expect([...(await scan(f))]).toEqual([[K2, 1000]]);
        expect(f.calls.filter((u) => u.startsWith(v3)).length).toBe(3);
        expect(f.calls.filter((u) => u.includes('before_lt')).length).toBe(2);
    });

    it('fails visibly when the two sources disagree (one hides a removal)', async () => {
        const all: T[] = [{ lt: 10, utime: 2000, to: REVOKE, comment: revokeComment(K1) }];
        await expect(scan(fakeChain(all, { tonapiTxs: [] }))).rejects.toThrow(/disagree/);
        await expect(scan(fakeChain([], { tonapiTxs: all }))).rejects.toThrow(/disagree/);
    });

    it('checks a disagreement again a few times, waiting longer each time, before stopping (item 67 N6)', async () => {
        naps.length = 0;
        const all: T[] = [{ lt: 10, utime: 2000, to: REVOKE, comment: revokeComment(K1) }];
        const f = fakeChain(all, { tonapiTxs: [] });
        await expect(scan(f)).rejects.toThrow(/disagree/);
        expect(naps).toEqual([2000, 4000, 8000]);
        // a source that is only behind: agrees on a later try, no stop
        naps.length = 0;
        let calls = 0;
        const lagging = fakeChain(all, { tonapiTxs: [] }), caught = fakeChain(all);
        const fetchFn = (u: string, i?: any) => ((u.includes('tonapi') && ++calls > 1) ? caught.fetchFn(u, i) : lagging.fetchFn(u, i));
        expect([...(await scanRevocations(fetchFn as any, MAINNET_PROVIDERS, WALLET, REVOKE.toString(), 1000, async (ms) => { naps.push(ms); }))]).toEqual([[K1, 2000]]);
        expect(naps).toEqual([2000]);
    });

    it('fails visibly when a source is down or answers something unexpected', async () => {
        for (const opts of [{ down: 'toncenter' }, { down: 'tonapi' }, { junk: 'toncenter' }, { junk: 'tonapi' }] as const) {
            await expect(scan(fakeChain([], opts))).rejects.toThrow(/Can't check removed devices/);
        }
    });

    it('5,000 tiny transfers sent TO the wallet do not stop the check (whole-picture review W-3)', async () => {
        const txs: T[] = [];
        for (let i = 0; i < 5000; i++) txs.push({ lt: 10 + i, utime: 2000, to: null });
        txs.push({ lt: 6000, utime: 2100, to: REVOKE, comment: revokeComment(K1) });
        const f = fakeChain(txs);
        expect([...(await scan(f))]).toEqual([[K1, 2100]]);
        expect(f.calls.every((u) => u.includes('/messages?source=') || u.includes('/events?initiator=true'))).toBe(true);
        expect(f.calls.length).toBe(2);
    });

    it('toncenter asks only for sends TO the removal address, and an answer to anywhere else is refused (whole-picture round 2)', async () => {
        const f = fakeChain([{ lt: 11, utime: 2000, to: REVOKE, comment: revokeComment(K1) }]);
        await scan(f);
        expect(f.calls.filter((u) => u.startsWith(v3)).every((u) => new URL(u).searchParams.get('destination') === REVOKE.toRawString())).toBe(true);
        const bad = async (u: string, i?: any) => {
            const r = await f.fetchFn(u, i);
            if (!u.includes('toncenter')) return r;
            const j: any = await r.json();
            j.messages.forEach((m: any) => { m.destination = OTHER.toRawString().toUpperCase(); });
            return Response.json(j);
        };
        await expect(scanRevocations(bad as any, MAINNET_PROVIDERS, WALLET, REVOKE.toString(), 1000, async () => {})).rejects.toThrow(/Can't check removed devices/);
    });

    it('an answer that is not from this wallet is refused, not counted', async () => {
        const f = fakeChain([{ lt: 11, utime: 2000, to: REVOKE, comment: revokeComment(K1) }]);
        const bad = async (u: string, i?: any) => {
            const r = await f.fetchFn(u, i);
            if (!u.includes('toncenter')) return r;
            const j: any = await r.json();
            j.messages.forEach((m: any) => { m.source = OTHER.toRawString(); });
            return Response.json(j);
        };
        await expect(scanRevocations(bad as any, MAINNET_PROVIDERS, WALLET, REVOKE.toString(), 1000, async () => {})).rejects.toThrow(/Can't check removed devices/);
    });

    it('stops instead of reading forever on a wallet with a huge history', async () => {
        const txs: T[] = [];
        for (let i = 0; i < (MAX_PAGES + 1) * 100; i++) txs.push({ lt: 10 + i, utime: 2000, to: REVOKE });
        await expect(scan(fakeChain(txs))).rejects.toThrow(/too many transactions/);
    });

    // Item 66 phone test (13 Dec): the seller phone showed "Can't check removed devices right now
    // (toncenter 429)" because the check called toncenter with no key, no queue and no retry.
    describe('busy providers (429) are retried, not treated as a safety stop', () => {
        const deps = (fetchFn: (u: string) => Promise<Response>) => {
            const sleeps: number[] = []; let slots = 0;
            return { d: { fetch: fetchFn, slot: async () => { slots++; }, sleep: async (ms: number) => { sleeps.push(ms); } }, sleeps, slots: () => slots };
        };
        const busyFirst = (n: number, status = 429) => {
            const f = fakeChain([{ lt: 5, utime: 2000, to: REVOKE, comment: revokeComment(K1) }]);
            const left = new Map<string, number>();
            return async (url: string) => {
                const k = url.startsWith(v3) ? 'tc' : 'ta';
                const used = left.get(k) ?? 0;
                if (used < n) { left.set(k, used + 1); return new Response('slow down', { status }); }
                return f.fetchFn(url);
            };
        };

        it('a scan whose providers say "too busy" twice still finds the removal', async () => {
            const { d, sleeps } = deps(busyFirst(2));
            const r = await scanRevocations((u, i) => fetchWithRetries(d, u, i), MAINNET_PROVIDERS, WALLET, REVOKE.toString(), 1000);
            expect([...r.keys()]).toEqual([K1]);
            expect(sleeps.length).toBe(4); // 2 busy answers from each provider, each followed by a pause
        });

        it('a provider that stays busy still stops the chat visibly, after a few tries', async () => {
            const { d, slots } = deps(busyFirst(99));
            await expect(scanRevocations((u, i) => fetchWithRetries(d, u, i), MAINNET_PROVIDERS, WALLET, REVOKE.toString(), 1000))
                .rejects.toThrow(/Can't check removed devices right now \((toncenter|tonapi) 429\)/);
            expect(slots()).toBeLessThanOrEqual(2 * MAX_ATTEMPTS);
        });

        it('waits its turn before every request, and does not retry real errors (404) or good answers', async () => {
            let n = 0;
            const { d, sleeps, slots } = deps(async () => { n++; return new Response('no', { status: 404 }); });
            expect((await fetchWithRetries(d, 'https://toncenter.com/x')).status).toBe(404);
            expect([n, slots(), sleeps.length]).toEqual([1, 1, 0]);
        });

        it('retries a dropped connection, then gives up with the error', async () => {
            let n = 0;
            const { d } = deps(async () => { n++; throw new Error('offline'); });
            await expect(fetchWithRetries(d, 'https://tonapi.io/x')).rejects.toThrow('offline');
            expect(n).toBe(MAX_ATTEMPTS);
        });

        it('a request that never answers times out and is tried again (item 67 review, P3-C4)', async () => {
            let n = 0;
            const { d } = deps(async () => { n++; return n < 3 ? new Promise<Response>(() => { /* hangs */ }) : new Response('{}', { status: 200 }); });
            const r = await fetchWithRetries({ ...d, timeoutMs: 20 }, 'https://toncenter.com/x');
            expect(r.status).toBe(200);
            expect(n).toBe(3);
        });

        it('a request the caller cancelled is not tried again, and leaves no listener behind (whole-picture review, Meta W2)', async () => {
            let n = 0;
            const ctl = new AbortController();
            const { d } = deps(async () => { n++; ctl.abort(); throw new Error('aborted'); });
            await expect(fetchWithRetries(d, 'https://toncenter.com/x', { signal: ctl.signal })).rejects.toThrow('aborted');
            expect(n).toBe(1);
            const sig = new AbortController().signal;
            let added = 0, removed = 0;
            const add = sig.addEventListener.bind(sig), rem = sig.removeEventListener.bind(sig);
            (sig as any).addEventListener = (...a: any[]) => { added++; return (add as any)(...a); };
            (sig as any).removeEventListener = (...a: any[]) => { removed++; return (rem as any)(...a); };
            const ok = deps(async () => new Response('{}', { status: 200 }));
            await fetchWithRetries(ok.d, 'https://toncenter.com/x', { signal: sig });
            expect([added, removed]).toEqual([1, 1]);
        });
    });
});

describe('a paid removal is not paid twice (item 67 M18)', () => {
    it('remembers a paid removal for 7 days (part 22 review), then forgets it', () => {
        const { paidMemory, PAID_KEEP_S } = require('../app/src/e2ee/revoke');
        expect(PAID_KEEP_S).toBe(7 * 86400);
        const mem: Record<string, string> = {};
        let now = 1_000_000;
        const p = paidMemory(() => ({ getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v; } }), 'paid', () => now);
        expect(p.has('dev1')).toBe(false);
        p.mark('dev1', true);
        expect(p.has('dev1')).toBe(true);
        expect(p.has('dev2')).toBe(false);
        now += PAID_KEEP_S - 1;
        expect(p.has('dev1')).toBe(true);
        now += 1;
        expect(p.has('dev1')).toBe(false);
        p.mark('dev2', true);
        p.mark('dev2', false);
        expect(p.has('dev2')).toBe(false);
        mem.paid = 'junk';
        expect(p.has('dev1')).toBe(false);
        const broken = paidMemory(() => null, 'paid', () => now);
        broken.mark('x', true);
        expect(broken.has('x')).toBe(false);
    });
});
