// Eight-AI review, part 12 (Mini App core): wallet error wording, labels, NFT reads, market scan.
import { readFileSync } from 'fs';
import { join } from 'path';
import { classifySendError } from '../app/src/errors';
import { plainLabel } from '../app/src/labelText';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const err = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('part 12: "Nothing was sent" only when the wallet really refused', () => {
    it('a lost connection is "not sure", even if its text says cancel or invalid', () => {
        for (const n of ['WalletTransportError', 'TimeoutError', 'TonConnectError', 'TonConnectUIError']) {
            expect(classifySendError(err(n, '[TON_CONNECT_SDK_ERROR] ' + n + '\nrequest cancelled: invalid state')).state).toBe('unknown');
        }
        expect(classifySendError(new Error('Transaction was not sent')).state).toBe('unknown');
    });
    it('a real refusal by the wallet still says nothing was sent', () => {
        expect(classifySendError(err('UserRejectsError', 'User rejects the action in the wallet.')).state).toBe('not_sent');
        expect(classifySendError(err('BadRequestError', 'Request to the wallet contains errors.')).state).toBe('not_sent');
        expect(classifySendError(err('WalletNotConnectedError', 'not connected')).state).toBe('not_sent');
        expect(classifySendError(err('UnknownError', 'boom')).state).toBe('unknown');
    });
});

describe('part 12: item names are plain text', () => {
    it('removes text-direction and invisible characters', () => {
        expect(plainLabel('‮gnp.exe')).toBe('gnp.exe');
        expect(plainLabel('Plush​pepe⁦ #1⁩')).toBe('Plushpepe #1');
        expect(plainLabel('a\u0000b­c﻿')).toBe('abc');
        expect(plainLabel('x'.repeat(80))).toHaveLength(60);
        expect(plainLabel('​‏ ')).toBe('');
    });
    it('chain.ts uses it for metadata names', () => {
        expect(src('app/src/chain.ts')).toContain('const clean = plainLabel(name)');
    });
});

describe('part 12: NFT and market reads', () => {
    it('an NFT that is not set up yet (init = 0) is unreadable', () => {
        expect(src('app/src/chain.ts')).toContain('if (r.stack.readBigNumber() === 0n) return null;');
    });
    it('a failed code-hash setup is retried, not cached', () => {
        expect(src('app/src/chain.ts')).toContain('codeHashes.catch(() => { codeHashes = null; });');
    });
    it('the market scan saves its place only when it read everything new', () => {
        const c = src('app/src/chain.ts');
        expect(c).toMatch(/tx\.lt <= stop\) \{ complete = true; break pages; \}/);
        expect(c).toContain('if (txs.length < 50) { complete = archival; break; }');
        expect(c).toContain('.catch(() => { archival = false;');
        expect(c).toContain('return { children: out, newestLt, complete };');
        const a = src('app/src/App.tsx');
        expect(a).toContain('scanRegistry(40, newestLt.current)');
        expect(a).toContain('if (!missed && scan.complete) newestLt.current = scan.newestLt;');
        expect(a).toContain('if (!scan.complete) setError(');
    });
});
