// Posts the chat server's daily key root on TON from the dedicated publisher wallet (item 62).
// Runs from GitHub Actions (.github/workflows/keyroot.yml) once a day. It never trusts the server's
// root: it rebuilds the root from the public map file first and refuses to post if they differ.
// The transaction goes from the publisher wallet to itself with a text comment, so it costs only the
// network fee (about 0.003-0.01 GRAM a day). This wallet holds a little GRAM for fees, nothing else.
//
//   KEYROOT_MNEMONIC="..." NETWORK=mainnet TONCENTER_KEY=... npx tsx scripts/publishKeyRoot.ts
import { readFileSync } from 'fs';
import { Address, comment, internal, toNano } from '@ton/core';
import { TonClient } from '@ton/ton';
import { rootComment } from '../app/src/e2ee/keyroot';
import { checkNextRoot } from '../app/src/e2ee/keyroot';
import { C, DEFAULT_SERVER, Net, checkPublishedMap, fetchRootFile, onChainRoot } from './keyRootLib';
import { openBotWallet, rpc } from './wallet';

/** Pure checks before posting (item M + whole-picture W-6), exported for tests. Returns 'post', 'nothing' or throws. */
export function decide(file: { n: number; root: string; time: number; count: number }, posted: { n: number; root: string; time: number; count: number } | null): 'post' | 'nothing' {
    if (posted && posted.n > file.n) throw new Error(`REFUSING: the blockchain already has root #${posted.n} but the chat server's newest is #${file.n}. The server lost data or was rolled back: the owner must look at it.`);
    if (posted && posted.n === file.n) {
        if (posted.root !== file.root || posted.time !== file.time || posted.count !== file.count) throw new Error(`REFUSING: root #${file.n} on the blockchain differs from the chat server's root #${file.n}. The owner must look at the chat server.`);
        return 'nothing';
    }
    return 'post';
}

export function networkOf(v: string | undefined): Net {
    if (v === 'mainnet' || v === 'testnet') return v;
    throw new Error(`NETWORK must be exactly "mainnet" or "testnet", not "${v ?? ''}"`);
}

/** The wallet this job signs with must be the publisher the app checks (VITE_E2EE_ROOT), else the post is useless or worse. */
export function samePublisher(walletAddress: string, expected: string | undefined): void {
    if (!expected) throw new Error('EXPECTED_PUBLISHER is not set (repo variable E2EE_ROOT): refusing to post from a wallet nobody checks.');
    let a: string, b: string;
    try { a = Address.parse(walletAddress).toRawString(); b = Address.parse(expected).toRawString(); } catch { throw new Error('EXPECTED_PUBLISHER is not a valid address'); }
    if (a !== b) throw new Error(`REFUSING: this job's wallet ${walletAddress} is not the publisher the app checks (${expected}).`);
}

/**
 * The publisher the app checks. On mainnet it comes from the reviewed file config/locked-chat.json (the same
 * file the live app build reads), so the two can't drift apart; the repo variable E2EE_ROOT, if also set,
 * must name the same wallet.
 */
export function expectedPublisher(net: Net, fromVar: string | undefined, file: { publisher?: unknown } | null): string | undefined {
    const fromFile = net === 'mainnet' ? String(file?.publisher ?? '').trim() : '';
    const v = String(fromVar ?? '').trim();
    if (fromFile && v) {
        let same = false;
        try { same = Address.parse(fromFile).toRawString() === Address.parse(v).toRawString(); } catch { same = false; }
        if (!same) throw new Error('REFUSING: repo variable E2EE_ROOT and config/locked-chat.json name different publishers.');
    }
    return fromFile || v || undefined;
}

/** Read from the repo root, where the keyroot job runs. */
export function readLockedChatFile(): { publisher?: unknown } | null {
    try { return JSON.parse(readFileSync('config/locked-chat.json', 'utf8')); } catch { return null; }
}

export const MIN_BALANCE = toNano('0.01');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
    const net = networkOf(process.env.NETWORK);
    const server = process.env.CHAT_SERVER || DEFAULT_SERVER;
    const file = await fetchRootFile(server, 'latest');
    if (!file) { console.log('Locked chat is off or no root yet: nothing to post.'); return; }
    if (file.net !== net) throw new Error(`server is on ${file.net}, this job is for ${net}`);
    const problems = await checkPublishedMap(C, file, null);
    if (problems.length) throw new Error('REFUSING to post, the map file does not match its root:\n - ' + problems.join('\n - '));
    if (Math.floor(Date.now() / 1000) - file.time > 36 * 3600) throw new Error(`newest root #${file.n} is more than 36 hours old: is the chat server's daily job running?`);

    const endpoint = net === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC';
    const client = new TonClient({ endpoint, apiKey: process.env.TONCENTER_KEY || undefined });
    const w = await openBotWallet(client, process.env.KEYROOT_MNEMONIC!, net === 'testnet', rpc);
    samePublisher(w.address, expectedPublisher(net, process.env.EXPECTED_PUBLISHER, readLockedChatFile()));
    // 30 days back: after a long outage the job must still find the last posted root (a gap is refused below).
    const posted = await onChainRoot(net, Address.parse(w.address).toRawString(), 30);
    if (decide(file, posted) === 'nothing') { console.log(`Root #${file.n} is already on the blockchain. Nothing to do.`); return; }
    // Never trust the server's root number: it may grow by at most one a day, must be newer, and no wallet may go
    // backwards compared with the last posted map (item 67 review: a huge number would stop locked chat
    // for everyone, because apps refuse a lower number later).
    const prev = posted ? await fetchRootFile(server, posted.n) : null;
    if (prev && (prev.root !== posted!.root || (await checkPublishedMap(C, prev, posted)).length)) throw new Error(`REFUSING to post: the server's map for root #${posted!.n} doesn't match the blockchain`);
    const next = checkNextRoot(file, posted, prev ? prev.map : null, Math.floor(Date.now() / 1000));
    if (next.length) throw new Error('REFUSING to post this root:\n - ' + next.join('\n - ') + '\nThe owner must look at the chat server before the daily check can continue.');
    if (w.balance < MIN_BALANCE) throw new Error(`The publisher wallet has ${Number(w.balance) / 1e9} GRAM, too little to post safely. Top it up (about 1 GRAM lasts months).`);
    if (w.balance < toNano('0.05')) console.log('WARNING: publisher wallet is low on GRAM, please top it up.');

    const text = rootComment(file);
    const seqno = await rpc(() => w.getSeqno());
    await rpc(() => w.send(seqno, [internal({ to: Address.parse(w.address), value: toNano('0.001'), bounce: false, body: comment(text) })]));
    // Confirm it landed (item M): the wallet's seqno moves on, then both providers show this root.
    for (let i = 0; ; i++) {
        if (i >= 30) throw new Error('Sent, but the wallet did not confirm it within about 3 minutes. Check the publisher wallet on an explorer.');
        await sleep(6000);
        if ((await rpc(() => w.getSeqno())) > seqno) break;
    }
    for (let i = 0; ; i++) {
        await sleep(10_000);
        const seen = await onChainRoot(net, Address.parse(w.address).toRawString(), 2).catch(() => null);
        if (seen && seen.n === file.n && seen.root === file.root) break;
        if (i >= 17) throw new Error(`Sent, but root #${file.n} doesn't show on both providers yet after 3 minutes. Look again later; apps keep the old root meanwhile.`);
    }
    console.log(`Posted and confirmed: ${text}`);
}
if (require.main === module) main().catch((e) => { console.error(e.message); process.exit(1); });
