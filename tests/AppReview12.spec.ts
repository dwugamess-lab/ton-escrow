// Eight-AI review, part 12 (Mini App core): wallet error wording, labels, NFT reads, market scan.
import { readFileSync } from 'fs';
import { join } from 'path';
import { classifySendError } from '../app/src/errors';
import { plainLabel } from '../app/src/labelText';
import { decodeSnapshot, readGaps } from '../app/src/marketCache';
import { Address } from '@ton/core';

const src = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const err = (name: string, message: string) => Object.assign(new Error(message), { name });

describe('part 12: "Nothing was sent" only when the wallet really refused', () => {
    it('judges by error type only: words in a message never make it "not sent"', () => {
        for (const m of ['cancelled', 'invalid transaction', 'User rejects', 'declined', 'Wrong network', 'not connected', 'insufficient funds']) {
            expect(classifySendError(new Error(m)).state).toBe('unknown');
        }
        for (const n of ['WalletTransportError', 'TimeoutError', 'TonConnectError', 'TonConnectUIError', 'UnknownAppError', 'AbortError']) {
            expect(classifySendError(err(n, '[TON_CONNECT_SDK_ERROR] ' + n + '\nrequest cancelled: invalid state')).state).toBe('unknown');
        }
        expect(classifySendError(new Error('Transaction was not sent')).state).toBe('unknown');
        expect(classifySendError('cancel').state).toBe('unknown');
        expect(classifySendError(undefined).state).toBe('unknown');
    });
    it('a real refusal by the wallet still says nothing was sent', () => {
        expect(classifySendError(err('UserRejectsError', 'User rejects the action in the wallet.')).state).toBe('not_sent');
        expect(classifySendError(err('BadRequestError', 'Request to the wallet contains errors.')).state).toBe('not_sent');
        expect(classifySendError(err('WalletNotConnectedError', 'x')).state).toBe('not_sent');
        // a wallet error answer never claims "Nothing was sent", even about the balance
        const low = classifySendError(err('UnknownError', 'Insufficient balance'));
        expect(low.state).toBe('unknown');
        expect(low.text).toMatch(/enough GRAM/);
        expect(low.text).toMatch(/Check My trades/);
        expect(classifySendError(err('UnknownError', 'boom')).state).toBe('unknown');
    });
    it('the SDK names the errors itself, so minifying cannot change them', () => {
        // the copy the app is built with (app/package-lock.json), not the repo root's older one
        const sdk = readFileSync(join(__dirname, '..', 'app/node_modules/@tonconnect/sdk/lib/esm/index.mjs'), 'utf8');
        for (const n of ['UserRejectsError', 'BadRequestError', 'WalletNotConnectedError', 'UnknownError', 'WrongAddressError', 'ParseHexError', 'MethodNotSupportedError']) {
            expect(sdk).toContain(`${n}.errorName = '${n}';`);
        }
    });
    it('the owner page and the old sender no longer print "Not sent" for every error', () => {
        expect(src('app/src/App.tsx')).not.toContain("'Not sent: '");
    });
});

describe('part 12: test copies never send trades', () => {
    it('preview builds set VITE_TEST_COPY and the live build clears it', () => {
        const b = src('app/scripts/build-mainnet.mjs');
        expect(b).toMatch(/branch !== 'main'\) \{[\s\S]*?env\.VITE_TEST_COPY = '1';/);
        expect(b).toContain("env.VITE_TEST_COPY = ''; // the live app");
        expect(b).toContain("if (env.VITE_CHAT_API && !/^https:\\/\\/[^/\\s]+/.test(env.VITE_CHAT_API)) throw new Error(");
    });
    it('every trade send stops first in a test copy, and the app says so', () => {
        const a = src('app/src/App.tsx');
        expect(a.match(/if \(TEST_COPY\) \{ setStatus\(TEST_COPY_TEXT\); return; \}/g)).toHaveLength(2);
        expect(a).toContain('{TEST_COPY && <div className="warnc">Test copy of Twinseal');
        expect(src('app/src/ui/common.tsx')).toMatch(/if \(TEST_COPY\) \{ setStatus\(\{ state: 'not_sent'/);
        // every sendTransaction in the app is one of those three, or locked chat's device removal
        const all = ['app/src/App.tsx', 'app/src/ui/common.tsx', 'app/src/ui/Chat.tsx'].map((f) => (src(f).match(/tc\.sendTransaction\(/g) ?? []).length);
        expect(all).toEqual([2, 1, 1]);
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
    it('the market scan carries unread stretches over to the next scan', () => {
        const c = src('app/src/chain.ts');
        expect(c).toContain('export type ScanGap = { lt: string; hash: string; stop: string | null };');
        expect(c).toContain('const fresh = await walk({}, since, true);');
        expect(c).toContain('const still = await walk({ lt: g.lt, hash: g.hash }, g.stop, false);');
        expect(c).toContain("if (archival || (stop === null && txs.length === 0 && lt === undefined)) return null;");
        expect(c).toContain('!m.init?.code || !m.init.data) continue;');
        const a = src('app/src/App.tsx');
        expect(a).toContain('scanRegistry(40, newestLt.current, scanGaps.current)');
        expect(a).toContain('if (!missed) { newestLt.current = scan.newestLt; scanGaps.current = scan.gaps; }');
        expect(a).toContain('if (!scan.complete) setError(');
        expect(a).toContain('scanGaps.current = snap.gaps ?? [];');
    });
    it('saved gaps are checked field by field', () => {
        const h = 'A'.repeat(43) + '=';
        expect(readGaps(undefined)).toEqual([]);
        expect(readGaps([{ lt: '123', hash: h, stop: null }, { lt: '9', hash: h, stop: '5' }])).toEqual([{ lt: '123', hash: h, stop: null }, { lt: '9', hash: h, stop: '5' }]);
        expect(readGaps([{ lt: '12x', hash: h, stop: null }])).toBeNull();
        expect(readGaps([{ lt: '1', hash: 'short', stop: null }])).toBeNull();
        expect(readGaps([{ lt: '1', hash: h, stop: 5 }])).toBeNull();
        expect(readGaps('x')).toBeNull();
        expect(readGaps(new Array(51).fill({ lt: '1', hash: h, stop: null }))).toBeNull();
    });
    it('damaged gaps also drop the saved scan point, so nothing is skipped', async () => {
        const reg = new Address(0, Buffer.alloc(32, 7));
        const snap = (gaps: unknown) => JSON.stringify({ v: 2, network: 'mainnet', registry: reg.toRawString(), items: [], newestLt: '500', gaps });
        const ok = await decodeSnapshot(snap([{ lt: '400', hash: 'B'.repeat(43) + '=', stop: '100' }]), 'mainnet', reg);
        expect(ok?.newestLt).toBe('500');
        expect(ok?.gaps).toHaveLength(1);
        const bad = await decodeSnapshot(snap([{ lt: 'x' }]), 'mainnet', reg);
        expect(bad?.newestLt).toBeNull();
        expect(bad?.gaps).toEqual([]);
    });
});

describe('8-AI review part 13: Telegram-looking names only from Telegram collections', () => {
    const chainSrc = () => readFileSync(join(__dirname, '..', 'app/src/chain.ts'), 'utf8');
    it('the metadata link is read for @names and +numbers only in Telegram collections', () => {
        const s = chainSrc();
        expect(s).toMatch(/\(kind === 'username' \|\| kind === 'number' \|\| kind === 'gift'\) \? labelFromUri\(uri\)/);
        expect(s).toContain('return notTelegramStyle(clean, kind)');
    });
    it('a made-up "@durov" name outside Telegram collections is marked', async () => {
        const { notTelegramStyle } = await import('../app/src/labelText');
        expect(notTelegramStyle('@durov', null)).toBe('@durov (not a Telegram username)');
        expect(notTelegramStyle('+88801234567', 'other')).toBe('+88801234567 (not a Telegram number)');
        expect(notTelegramStyle('＠durov', 'gift')).toMatch(/not a Telegram username/);
        expect(notTelegramStyle('@durov', 'username')).toBe('@durov');
        expect(notTelegramStyle('Cool Cat #5', null)).toBe('Cool Cat #5');
    });
    it('the 1 GRAM top-up goes only to an item its Telegram collection confirms', () => {
        expect(chainSrc()).toContain('isUsernameOrNumberCollection(info.collection) && await nftBelongsTo(nft, info)');
    });
    it('names restored from the saved market are cleaned too', () => {
        expect(chainSrc()).toMatch(/stripHidden\(v\)/);
    });
});

describe('8-AI review part 13: delivery check, names, top-up, Sell picker', () => {
    const f = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    it('the delivery check matches the exact body that was sent, not just the newest message', () => {
        const s = f('app/src/chain.ts');
        expect(s).toContain('if (!want || !im.body.hash().equals(want)) continue;');
        expect(s).toContain('getTransactions(dest, { limit: 40 })');
        expect(f('app/src/ui/common.tsx')).toContain('checkDelivery(dest, from, sentAt, m.payload)');
    });
    it('names are cached only for the items we asked the indexer about', () => {
        expect(f('app/src/chain.ts')).toContain('if (!asked.has(raw)) continue;');
    });
    it('no top-up when the item cannot be read (a name getter alone never decides where GRAM goes)', () => {
        const s = f('app/src/chain.ts');
        const body = s.slice(s.indexOf('export async function telemintTopUp'), s.indexOf('/** txNftTo plus any Telemint top-up'));
        expect(body).not.toContain('get_telemint_token_name');
        expect(body).toContain('return 0n;');
    });
    it('the Sell screens confirm the picked item with its collection before saying verified', () => {
        const s = f('app/src/ui/Sell.tsx');
        expect(s).not.toContain('vetted: n.group.vetted');
        expect(s.match(/useConfirmPick\(picked, setPicked\);/g)?.length).toBe(2);
        expect(f('app/src/ui/Picker.tsx')).not.toContain('Twinseal-verified');
    });
});

describe('part 13 debate: a label that names a known collection needs that collection to confirm the item', () => {
    const f = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
    it('withUnverified marks a label once', () => {
        const { withUnverified } = require('../app/src/labelText');
        expect(withUnverified('@durov')).toBe('@durov (unverified)');
        expect(withUnverified('@durov (unverified)')).toBe('@durov (unverified)');
    });
    it('every known-collection label path (indexer, name getter, get_domain, owned items) needs proof', () => {
        const s = f('app/src/chain.ts');
        const names = s.slice(s.indexOf('export async function nftNames'), s.indexOf('/** After a wallet reports "sent"'));
        expect(names).toContain('if (claimsKnownCollection(n)) needsProof.add(raw);');
        expect(names.match(/needsProof\.add\(a\.toRawString\(\)\)/g)?.length).toBe(2);   // getter + get_domain
        expect(names).toContain('await proveItems(addrs);');
        expect(names).toContain('shownLabel(k, n)');
        const owned = s.slice(s.indexOf('export async function ownedNfts'), s.indexOf('export async function confirmedCollection'));
        expect(owned).toContain('needsProof.add(address.toRawString())');
        expect(owned).toContain('await proveItems(');
        expect(owned).toContain("proven.get(k) === false");
        const prove = s.slice(s.indexOf('async function proveItems'), s.indexOf('/** The label to show'));
        expect(prove).toContain("'get_nft_address_by_index'");
        expect(prove).toContain('.equals(a)');
        // a network error leaves the item undecided (asked again later), never refused
        expect(prove).toMatch(/catch \{ \/\* not decided/);
        expect(prove).not.toMatch(/catch[^}]*proven\.set/);
        // least-asked first, so retries move through a long list
        expect(prove).toContain('proofTries');
    });
    it('only confirmed labels go into the saved market copy, and old copies are dropped', () => {
        const s = f('app/src/chain.ts');
        expect(s).toContain("if (n && (!needsProof.has(k) || proven.get(k) === true)) names.set(k, n);");
        expect(f('app/src/marketCache.ts')).toContain('const VERSION = 2;');
        const { decodeSnapshot: dec } = require('../app/src/marketCache');
        const reg = Address.parse('0:' + 'a'.repeat(64));
        return dec(JSON.stringify({ v: 1, network: 'mainnet', registry: reg.toRawString(), items: [], newestLt: '5' }), 'mainnet', reg).then((r: unknown) => expect(r).toBeNull());
        expect(f('app/src/ui/common.tsx')).toContain('unprovenCount(addrs) > 0');
    });
});
