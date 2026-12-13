// Posts the chat server's daily key root on TON from the dedicated publisher wallet (item 62).
// Runs from GitHub Actions (.github/workflows/keyroot.yml) once a day. It never trusts the server's
// root: it rebuilds the root from the public map file first and refuses to post if they differ.
// The transaction goes from the publisher wallet to itself with a text comment, so it costs only the
// network fee (about 0.003-0.01 GRAM a day). This wallet holds a little GRAM for fees, nothing else.
//
//   KEYROOT_MNEMONIC="..." NETWORK=mainnet TONCENTER_KEY=... npx tsx scripts/publishKeyRoot.ts
import { Address, comment, internal, toNano } from '@ton/core';
import { TonClient } from '@ton/ton';
import { rootComment } from '../app/src/e2ee/keyroot';
import { checkNextRoot } from '../app/src/e2ee/keyroot';
import { C, DEFAULT_SERVER, Net, checkPublishedMap, fetchRootFile, onChainRoot } from './keyRootLib';
import { openBotWallet, rpc } from './wallet';

async function main() {
    const net = (process.env.NETWORK === 'testnet' ? 'testnet' : 'mainnet') as Net;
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
    // 30 days back: after a long outage the job must still find the last posted root (a gap is refused below).
    const posted = await onChainRoot(net, Address.parse(w.address).toRawString(), 30);
    if (posted && posted.n >= file.n) { console.log(`Root #${posted.n} is already on the blockchain. Nothing to do.`); return; }
    // Never trust the server's root number: it may grow by at most one a day, must be newer, and no wallet may go
    // backwards compared with the last posted map (item 67 review: a huge number would stop locked chat
    // for everyone, because apps refuse a lower number later).
    const prev = posted ? await fetchRootFile(server, posted.n) : null;
    if (prev && (prev.root !== posted!.root || (await checkPublishedMap(C, prev, posted)).length)) throw new Error(`REFUSING to post: the server's map for root #${posted!.n} doesn't match the blockchain`);
    const next = checkNextRoot(file, posted, prev ? prev.map : null, Math.floor(Date.now() / 1000));
    if (next.length) throw new Error('REFUSING to post this root:\n - ' + next.join('\n - ') + '\nThe owner must look at the chat server before the daily check can continue.');
    if (w.balance < toNano('0.05')) console.log('WARNING: publisher wallet is low on GRAM, please top it up.');

    const text = rootComment(file);
    const seqno = await rpc(() => w.getSeqno());
    await rpc(() => w.send(seqno, [internal({ to: Address.parse(w.address), value: toNano('0.001'), bounce: false, body: comment(text) })]));
    console.log(`Posted: ${text}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
