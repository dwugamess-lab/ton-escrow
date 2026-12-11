// Item 61 (12 Dec 2026): removing a device on-chain. The app reads the wallet's own transactions from
// two public providers and both must agree. The provider answers here are FAKES shaped like
// toncenter v3 and tonapi v2 (not yet checked against the live services: part of item 66).
import { Address, Cell } from '@ton/core';
import { MAINNET_PROVIDERS } from '../app/src/e2ee/peer';
import { MAX_PAGES, REVOKE_PREFIX, RevocationError, revokeComment, revokePayloadBoc, scanRevocations } from '../app/src/e2ee/revoke';

const WALLET = Address.parseRaw('0:' + 'a1'.repeat(32)).toRawString();
const REVOKE = Address.parseRaw('0:' + 'ee'.repeat(32));
const OTHER = Address.parseRaw('0:' + 'cc'.repeat(32));
const K1 = 'A'.repeat(42) + 'Q';
const K2 = 'B'.repeat(42) + 'g';

type T = { lt: number; utime: number; to: Address | null; comment?: string; ok?: boolean };
const v3 = MAINNET_PROVIDERS.toncenter.replace(/\/api\/v2$/, '/api/v3');

function fakeChain(txs: T[], opts: { tonapiTxs?: T[]; down?: 'toncenter' | 'tonapi'; junk?: 'toncenter' | 'tonapi' } = {}) {
    const calls: string[] = [];
    const fetchFn = async (url: string) => {
        calls.push(url);
        const u = new URL(url);
        if (url.startsWith(v3)) {
            if (opts.down === 'toncenter') return new Response('busy', { status: 503 });
            if (opts.junk === 'toncenter') return Response.json({ nope: 1 });
            const since = Number(u.searchParams.get('start_utime'));
            const off = Number(u.searchParams.get('offset')), lim = Number(u.searchParams.get('limit'));
            const list = [...txs].sort((a, b) => b.lt - a.lt).filter((t) => t.utime >= since).slice(off, off + lim);
            return Response.json({ transactions: list.map((t) => ({
                lt: String(t.lt), now: t.utime, description: { aborted: t.ok === false, compute_ph: { success: t.ok !== false } },
                out_msgs: t.to ? [{ destination: t.to.toRawString().toUpperCase(), message_content: { decoded: t.comment !== undefined ? { type: 'text_comment', comment: t.comment } : null } }] : [],
            })) });
        }
        if (url.startsWith(MAINNET_PROVIDERS.tonapi)) {
            if (opts.down === 'tonapi') return new Response('busy', { status: 503 });
            if (opts.junk === 'tonapi') return Response.json({ nope: 1 });
            const before = u.searchParams.get('before_lt');
            const lim = Number(u.searchParams.get('limit'));
            const list = [...(opts.tonapiTxs ?? txs)].sort((a, b) => b.lt - a.lt).filter((t) => !before || t.lt < Number(before)).slice(0, lim);
            return Response.json({ transactions: list.map((t) => ({
                lt: t.lt, utime: t.utime, success: t.ok !== false, aborted: false,
                out_msgs: t.to ? [{ destination: { address: t.to.toRawString() }, decoded_op_name: t.comment !== undefined ? 'text_comment' : undefined, decoded_body: t.comment !== undefined ? { text: t.comment } : undefined }] : [],
            })) });
        }
        throw new Error('unexpected url ' + url);
    };
    return { fetchFn: fetchFn as any, calls };
}
const scan = (f: ReturnType<typeof fakeChain>, since = 1000) => scanRevocations(f.fetchFn, MAINNET_PROVIDERS, WALLET, REVOKE.toString(), since);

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
        for (let i = 0; i < 250; i++) txs.push({ lt: 100 + i, utime: 1000 + i, to: OTHER, comment: 'hi' });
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

    it('fails visibly when a source is down or answers something unexpected', async () => {
        for (const opts of [{ down: 'toncenter' }, { down: 'tonapi' }, { junk: 'toncenter' }, { junk: 'tonapi' }] as const) {
            await expect(scan(fakeChain([], opts))).rejects.toThrow(/Can't check removed devices/);
        }
    });

    it('stops instead of reading forever on a wallet with a huge history', async () => {
        const txs: T[] = [];
        for (let i = 0; i < (MAX_PAGES + 1) * 100; i++) txs.push({ lt: 10 + i, utime: 2000, to: OTHER });
        await expect(scan(fakeChain(txs))).rejects.toThrow(/too many transactions/);
    });
});
