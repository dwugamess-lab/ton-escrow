// Server-side on-chain removal scan pages back far enough (item 67 whole-picture review, round 2, Meta W1).
import { Address, beginCell } from '@ton/core';
import { clientReads, ChainUnavailable } from '../chat-server/src/chain';

const wallet = new Address(0, Buffer.alloc(32, 1));
const revoke = new Address(0, Buffer.alloc(32, 2));
const other = new Address(0, Buffer.alloc(32, 3));
const KEY = 'A'.repeat(43);

function tx(lt: number, now: number, to: Address, text: string) {
    const body = beginCell().storeUint(0, 32).storeStringTail(text).endCell();
    return {
        lt: BigInt(lt), now, description: { aborted: false, computePhase: { type: 'vm', success: true }, actionPhase: { success: true } },
        hash: () => Buffer.from(String(lt).padStart(32, '0')),
        outMessages: new Map([[0, { info: { type: 'internal', dest: to }, body }]]),
    };
}

/** A wallet with `count` transactions, newest first, one per hour; `removalAt` is the index of the removal. */
function fakeClient(count: number, removalAt: number) {
    const all = Array.from({ length: count }, (_, i) => tx(1_000_000 - i, 2_000_000_000 - i * 3600, i === removalAt ? revoke : other, i === removalAt ? `twinseal-revoke v1 ${KEY}` : 'hello'));
    const calls: any[] = [];
    return {
        calls,
        client: {
            runMethod: async () => { throw new Error('unused'); },
            getTransactions: async (_a: Address, opts: any) => {
                calls.push(opts);
                const start = opts.lt ? all.findIndex((t) => t.lt.toString() === opts.lt) + (opts.inclusive === false ? 1 : 0) : 0;
                return all.slice(start, start + opts.limit);
            },
        } as any,
    };
}

describe('server on-chain removal scan', () => {
    it('finds a removal older than the newest 50 transactions', async () => {
        const { client, calls } = fakeClient(120, 110);
        const found = await clientReads(client).revocations!(wallet, revoke, 0);
        expect(found.get(KEY)).toBe(2_000_000_000 - 110 * 3600);
        expect(calls.length).toBe(3);
        expect(calls[1]).toMatchObject({ limit: 50, inclusive: false });
    });

    it('stops paging once it is past "since"', async () => {
        const { client, calls } = fakeClient(300, 10);
        const found = await clientReads(client).revocations!(wallet, revoke, 2_000_000_000 - 30 * 3600);
        expect(found.has(KEY)).toBe(true);
        expect(calls.length).toBe(1);
    });

    it('says "can\'t tell" (not "not removed") when it can\'t reach "since"', async () => {
        const { client } = fakeClient(400, 390);
        await expect(clientReads(client).revocations!(wallet, revoke, 0)).rejects.toBeInstanceOf(ChainUnavailable);
    });

    it('each extra page takes read budget, and no budget means "can\'t tell"', async () => {
        const { client, calls } = fakeClient(120, 110);
        let asked = 0;
        await expect(clientReads(client, { beforeRetry: async () => { asked++; return false; } }).revocations!(wallet, revoke, 0)).rejects.toBeInstanceOf(ChainUnavailable);
        expect([calls.length, asked]).toEqual([1, 1]);
    });
});
