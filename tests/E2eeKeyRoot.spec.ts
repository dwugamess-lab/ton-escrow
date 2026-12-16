// Item 62 (12 Dec 2026): the daily key check on TON. Sparse Merkle proofs, the checks every app runs,
// and the public checker. Blockchain answers are fakes shaped like toncenter v3 / tonapi v2.
import { createHash, randomBytes } from 'node:crypto';
import { Address } from '@ton/core';
import { StoredEntry, webCryptoFns } from '../app/src/e2ee/keylog';
import {
    EMPTY, KeyRootError, ROOT_BLOCK_SECONDS, ROOT_EPOCH, ROOT_MIN_GAP, checkNextRoot, maxRootN, ROOT_WARN_SECONDS, RootRecord, checkLogAgainstRoot, checkPublishedMap, judgeRoot, leafKey, leafValue,
    makeProof, mapRoot, newestRoot, parseRootComment, rootComment, verifyProof,
} from '../app/src/e2ee/keyroot';
import { MAINNET_PROVIDERS } from '../app/src/e2ee/peer';
import { chainRoot, rootChecker } from '../app/src/e2ee/rootcheck';

const C = webCryptoFns();
const T = 1765500000;
const wal = (i: number) => Address.parseRaw('0:' + createHash('sha256').update('w' + i).digest('hex')).toRawString();
const head = () => randomBytes(32).toString('hex');

async function buildMap(n: number) {
    const map: Record<string, string> = {};
    const heads = new Map<string, { seq: number; head: string }>();
    for (let i = 0; i < n; i++) {
        const h = { seq: 1 + (i % 7), head: head() };
        heads.set(wal(i), h);
        map[await leafKey(C, 'mainnet', wal(i))] = leafValue(h);
    }
    return { map, heads, root: await mapRoot(C, map) };
}
/** A fake key log whose step `seq` has hash `h` (checkLogAgainstRoot only looks at hashes and the first step's time). */
const fakeLog = (seq: number, h: string, at = T - 86400): StoredEntry[] =>
    Array.from({ length: seq }, (_, i) => ({ entry: JSON.stringify({ time: at + i }), auth: { by: 'device' } as any, at: at + i, hash: i === seq - 1 ? h : head() }));

describe('daily key check: proofs (item 62)', () => {
    it('every wallet in the map proves its own head; wallets not in it prove absence', async () => {
        const { map, heads, root } = await buildMap(200);
        for (const i of [0, 1, 57, 133, 199]) {
            const k = await leafKey(C, 'mainnet', wal(i));
            expect(await verifyProof(C, root, k, await makeProof(C, map, k))).toBe(leafValue(heads.get(wal(i))!));
        }
        for (let i = 1000; i < 1040; i++) {
            const k = await leafKey(C, 'mainnet', wal(i));
            expect(await verifyProof(C, root, k, await makeProof(C, map, k))).toBeNull();
        }
    });

    it('a changed sibling, leaf value or a leaf off the path is refused', async () => {
        const { map, root } = await buildMap(50);
        const k = await leafKey(C, 'mainnet', wal(3));
        const p = await makeProof(C, map, k);
        const badSib = { ...p, siblings: p.siblings.map((s, i) => (i === 2 ? 'f'.repeat(64) : s)) };
        await expect(verifyProof(C, root, k, badSib)).rejects.toThrow(KeyRootError);
        await expect(verifyProof(C, root, k, { ...p, leaf: { ...p.leaf!, value: '9:' + head() } })).rejects.toThrow(/doesn't match/);
        // prove absence of a missing key with some other leaf that is NOT on its path
        const absent = await leafKey(C, 'mainnet', wal(5000));
        const other = await makeProof(C, map, k);
        await expect(verifyProof(C, root, absent, other)).rejects.toThrow(KeyRootError);
        // an "empty here" claim for a key that IS in the tree
        await expect(verifyProof(C, root, k, { siblings: p.siblings, leaf: null })).rejects.toThrow(/doesn't match/);
    });

    it('empty and one-wallet trees work', async () => {
        expect(await mapRoot(C, {})).toBe(EMPTY);
        const k = await leafKey(C, 'mainnet', wal(1));
        expect(await verifyProof(C, EMPTY, k, await makeProof(C, {}, k))).toBeNull();
        const one = { [k]: '1:' + head() };
        const r = await mapRoot(C, one);
        expect(await verifyProof(C, r, k, await makeProof(C, one, k))).toBe(one[k]);
        const other = await leafKey(C, 'mainnet', wal(2));
        expect(await verifyProof(C, r, other, await makeProof(C, one, other))).toBeNull();
    });

    it('the same map gives the same root, whatever the order; a different network gives other keys', async () => {
        const { map, root } = await buildMap(30);
        const reversed = Object.fromEntries(Object.entries(map).reverse());
        expect(await mapRoot(C, reversed)).toBe(root);
        expect(await leafKey(C, 'testnet', wal(1))).not.toBe(await leafKey(C, 'mainnet', wal(1)));
    });

    it('the on-chain comment round-trips; junk and other networks are ignored, highest number wins', () => {
        const r: RootRecord = { net: 'mainnet', n: 12, time: T, root: 'a'.repeat(64), count: 3 };
        expect(parseRootComment(rootComment(r))).toEqual(r);
        expect(parseRootComment(rootComment(r) + ' extra')).toBeNull();
        const list = [
            { comment: rootComment(r), ok: true, utime: T + 10 },
            { comment: rootComment({ ...r, n: 13 }), ok: false, utime: T + 20 },          // failed tx
            { comment: rootComment({ ...r, n: 14, net: 'testnet' }), ok: true, utime: T + 30 },
            { comment: rootComment({ ...r, n: 15, time: T + 9999 }), ok: true, utime: T + 40 }, // claims the future
            { comment: 'hello', ok: true, utime: T + 50 },
            { comment: rootComment({ ...r, n: 11 }), ok: true, utime: T + 60 },
        ];
        expect(newestRoot(list, 'mainnet')!.n).toBe(12);
    });
});

describe('daily key check: what each app checks (item 62)', () => {
    it('self-check: my own head on the server must be the one in the root', async () => {
        const me = wal(1);
        const myHead = head();
        const map = { [await leafKey(C, 'mainnet', me)]: leafValue({ seq: 3, head: myHead }) };
        const root: RootRecord = { net: 'mainnet', n: 4, time: T, root: await mapRoot(C, map), count: 1 };
        const proof = await makeProof(C, map, await leafKey(C, 'mainnet', me));
        await expect(checkLogAgainstRoot(C, 'mainnet', me, fakeLog(3, myHead), root, proof, 'mine')).resolves.toBeUndefined();
        // the server shows me a log whose step 3 is different (it showed someone else another history)
        await expect(checkLogAgainstRoot(C, 'mainnet', me, fakeLog(3, head()), root, proof, 'mine')).rejects.toThrow(/Your security keys on Twinseal's server don't match/);
        // or a shorter log than the root knows about
        await expect(checkLogAgainstRoot(C, 'mainnet', me, fakeLog(2, myHead), root, proof, 'mine')).rejects.toThrow(/don't match/);
    });

    it('a log missing from the root is fine only if it started after the root', async () => {
        const map = { [await leafKey(C, 'mainnet', wal(9))]: '1:' + head() };
        const root: RootRecord = { net: 'mainnet', n: 4, time: T, root: await mapRoot(C, map), count: 1 };
        const them = wal(2);
        const proof = await makeProof(C, map, await leafKey(C, 'mainnet', them));
        await expect(checkLogAgainstRoot(C, 'mainnet', them, fakeLog(1, head(), T + 600), root, proof, 'theirs')).resolves.toBeUndefined();
        await expect(checkLogAgainstRoot(C, 'mainnet', them, fakeLog(1, head(), T - 3600), root, proof, 'theirs')).rejects.toThrow(/missing from the daily check/);
        // the server can move its own receive time, but not the time the wallet signed inside the step
        const sneaky = fakeLog(1, head(), T + 600);
        sneaky[0].entry = JSON.stringify({ time: T - 3600 });
        await expect(checkLogAgainstRoot(C, 'mainnet', them, sneaky, root, proof, 'theirs')).rejects.toThrow(/missing/);
    });

    it('warns after 48 hours, stops sending after 72 hours, refuses a lower root number', () => {
        const r: RootRecord = { net: 'mainnet', n: 7, time: T, root: EMPTY, count: 0 };
        expect(judgeRoot(r, 0, T + ROOT_WARN_SECONDS - 60).level).toBe('ok');
        expect(judgeRoot(r, 7, T + ROOT_WARN_SECONDS + 60).level).toBe('warn');
        expect(judgeRoot(r, 7, T + ROOT_BLOCK_SECONDS + 60).level).toBe('block');
        expect(() => judgeRoot(r, 8, T)).toThrow(/went backwards/);
        expect(() => judgeRoot(null, 8, T)).toThrow(/can't be found/);
        expect(judgeRoot(null, 0, T).level).toBe('warn');
    });
});

// fake publisher wallet history on both providers
function chain(records: { r: RootRecord; utime: number }[], opts: { tonapi?: { r: RootRecord; utime: number }[] } = {}) {
    const v3 = MAINNET_PROVIDERS.toncenter.replace(/\/api\/v2$/, '/api/v3');
    const pub = Address.parseRaw('0:' + 'ab'.repeat(32));
    // shaped like the live answers (16 Dec 2026): toncenter /messages?source=, tonapi /events?initiator=true
    const tx = (x: { r: RootRecord; utime: number }, i: number, api: 'c' | 'a') => api === 'c'
        ? { source: pub.toRawString(), destination: pub.toRawString(), created_lt: String(100 + i), created_at: String(x.utime), message_content: { decoded: { '@type': 'text_comment', comment: rootComment(x.r) } } }
        : { event_id: 'e' + i, lt: 100 + i, timestamp: x.utime, in_progress: false, account: { address: pub.toRawString() },
            actions: [{ type: 'TonTransfer', status: 'ok', TonTransfer: { sender: { address: pub.toRawString() }, recipient: { address: pub.toRawString() }, amount: 1, comment: rootComment(x.r) } }] };
    const f = async (url: string) => url.startsWith(v3)
        ? Response.json({ messages: new URL(url).searchParams.get('offset') === '0' ? records.map((x, i) => tx(x, i, 'c')).reverse() : [] })
        : Response.json({ events: new URL(url).searchParams.get('before_lt') ? [] : (opts.tonapi ?? records).map((x, i) => tx(x, i, 'a')).reverse(), next_from: 0 });
    return { fetch: f as any, publisher: pub.toString() };
}
function memStore() { const m = new Map<string, string>(); return { m, get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => { m.set(k, v); } }; }

describe('daily key check: reading the root from the blockchain (item 62)', () => {
    const rec = (n: number, time: number): RootRecord => ({ net: 'mainnet', n, time, root: EMPTY, count: 0 });

    it('takes the newest root; the two sources must agree', async () => {
        const now = T + 3600;
        const ok = chain([{ r: rec(5, T - 86400), utime: T - 86000 }, { r: rec(6, T), utime: T + 60 }]);
        const env = { c: C, net: 'mainnet' as const, fetch: ok.fetch, providers: MAINNET_PROVIDERS, publisher: ok.publisher, store: memStore(), proof: async () => ({ siblings: [], leaf: null }), now: () => now };
        expect((await chainRoot(env))!.n).toBe(6);
        const split = chain([{ r: rec(6, T), utime: T + 60 }], { tonapi: [{ r: rec(5, T - 86400), utime: T - 86000 }] });
        await expect(chainRoot({ ...env, fetch: split.fetch })).rejects.toThrow(/disagree/);
    });

    it('a device keeps the highest root number it saw: an older root later is refused', async () => {
        let now = T + 3600;
        const store = memStore();
        const base = { c: C, net: 'mainnet' as const, providers: MAINNET_PROVIDERS, store, proof: async () => ({ siblings: [], leaf: null }), now: () => now };
        const fresh = chain([{ r: rec(6, T), utime: T + 60 }]);
        expect((await rootChecker({ ...base, fetch: fresh.fetch, publisher: fresh.publisher }).check([])).level).toBe('ok');
        expect(store.m.get('rootpin:mainnet')).toBe('6');
        now += 60;
        const old = chain([{ r: rec(5, T - 86400), utime: T - 86000 }]);
        await expect(rootChecker({ ...base, fetch: old.fetch, publisher: old.publisher }).check([])).rejects.toThrow(/went backwards/);
    });
});

describe('daily key check: the public checker (item 62)', () => {
    it('finds a planted mismatch in the map file, against the blockchain, or for a known wallet', async () => {
        const { map, heads, root } = await buildMap(20);
        const file = { net: 'mainnet' as const, n: 3, time: T, root, count: 20, map };
        const onChain: RootRecord = { net: 'mainnet', n: 3, time: T, root, count: 20 };
        expect(await checkPublishedMap(C, file, onChain, [{ wallet: wal(4), head: heads.get(wal(4))! }])).toEqual([]);
        // one wallet's head swapped in the file
        const k = Object.keys(map)[7];
        const planted = { ...file, map: { ...map, [k]: '2:' + head() } };
        expect((await checkPublishedMap(C, planted, onChain)).join()).toMatch(/map gives root/);
        // the file is honest but the blockchain shows another root
        expect((await checkPublishedMap(C, file, { ...onChain, root: 'b'.repeat(64) })).join()).toMatch(/differs/);
        // a wallet whose head I know is not what the map says
        expect((await checkPublishedMap(C, file, onChain, [{ wallet: wal(4), head: { seq: 1, head: head() } }])).join()).toMatch(/its key log head/);
        // a wallet left out of the file
        const { [Object.keys(map)[0]]: _gone, ...less } = map;
        expect((await checkPublishedMap(C, { ...file, map: less }, onChain)).length).toBeGreaterThan(0);
    });
});

describe('root numbers can not jump (item 67 review, P7-X1 / F32)', () => {
    const k = (i: number) => i.toString(16).padStart(64, '0');
    const h = (i: number) => (i + 10).toString(16).padStart(64, 'a');
    it('apps ignore a root whose number is too high for its date', () => {
        const good: RootRecord = { net: 'mainnet', n: 3, time: T, root: EMPTY, count: 0 };
        const huge: RootRecord = { ...good, n: 999_999_999 };
        expect(maxRootN(ROOT_EPOCH)).toBe(1);
        expect(maxRootN(ROOT_EPOCH + 10 * ROOT_MIN_GAP)).toBe(11);
        const list = [
            { comment: rootComment(good), ok: true, utime: T + 10 },
            { comment: rootComment(huge), ok: true, utime: T + 20 },  // a hacked server got this posted
        ];
        expect(newestRoot(list, 'mainnet')!.n).toBe(3);               // never pinned, so later honest roots still work
    });
    it('the publisher refuses a jump, an old time, or a wallet going backwards', () => {
        const now = T + 86400;
        const posted: RootRecord = { net: 'mainnet', n: 5, time: T, root: EMPTY, count: 2 };
        const prevMap = { [k(1)]: `3:${h(1)}`, [k(2)]: `1:${h(2)}` };
        const next = { n: 6, time: now - 60, count: 3, map: { [k(1)]: `4:${h(3)}`, [k(2)]: `1:${h(2)}`, [k(3)]: `1:${h(4)}` } };
        expect(checkNextRoot(next, posted, prevMap, now)).toEqual([]);
        expect(checkNextRoot({ ...next, n: 9_999 }, posted, prevMap, now).join()).toMatch(/next root must be #6 to #6/);
        expect(checkNextRoot({ ...next, n: 5 }, posted, prevMap, now).join()).toMatch(/next root must be/);
        // three missed days: up to #9 is fine
        expect(checkNextRoot({ ...next, n: 8, time: T + 3 * 86400 }, posted, prevMap, T + 3 * 86400)).toEqual([]);
        expect(checkNextRoot({ ...next, time: now - 40 * 3600 }, posted, prevMap, now).join()).toMatch(/not recent/);
        expect(checkNextRoot({ ...next, map: { ...next.map, [k(1)]: `2:${h(5)}` } }, posted, prevMap, now).join()).toMatch(/went back/);
        expect(checkNextRoot({ ...next, map: { ...next.map, [k(2)]: `1:${h(9)}` } }, posted, prevMap, now).join()).toMatch(/changed history/);
        const { [k(2)]: _gone, ...less } = next.map;
        expect(checkNextRoot({ ...next, map: less }, posted, prevMap, now).join()).toMatch(/disappeared/);
        expect(checkNextRoot(next, posted, null, now).join()).toMatch(/not available/);
        expect(checkNextRoot({ ...next, n: 2 }, null, null, now).join()).toMatch(/first root must be #1/);
        expect(checkNextRoot({ ...next, n: 1 }, null, null, now)).toEqual([]);
    });
});
