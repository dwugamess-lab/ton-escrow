// Public checker for Twinseal's daily key check (item 62). Anyone can run it:
//
//   npx tsx scripts/checkKeyRoot.ts <publisher wallet> [root number or "latest"] [wallet:seq:head ...]
//
// It downloads the public map file from the chat server, rebuilds the Merkle root itself, reads the
// root the publisher wallet posted on TON (from toncenter AND tonapi), and prints any difference.
// Optional wallet:seq:head arguments check that a wallet's newest key log step (as you saw it) is the
// one in the map. Exit code 1 = a problem was found.
import { C, DEFAULT_SERVER, Net, checkPublishedMap, fetchRootFile, onChainRoot } from './keyRootLib';

async function main() {
    const [publisher, which = 'latest', ...heads] = process.argv.slice(2);
    if (!publisher) { console.log('Usage: npx tsx scripts/checkKeyRoot.ts <publisher wallet> [n|latest] [wallet:seq:head ...]'); process.exit(2); }
    const server = process.env.CHAT_SERVER || DEFAULT_SERVER;
    const file = await fetchRootFile(server, which === 'latest' ? 'latest' : Number(which));
    if (!file) { console.log('No daily key check published yet.'); process.exit(1); }
    const chain = await onChainRoot(file.net as Net, publisher, 30);
    const known = heads.map((h) => { const [wallet, seq, head] = h.split(':'); return { wallet, head: { seq: Number(seq), head } }; });
    // compare with the on-chain record of the same number when the file isn't the newest
    const sameN = chain && chain.n === file.n ? chain : chain && chain.n > file.n ? null : chain;
    const problems = await checkPublishedMap(C, file, sameN, known);
    if (!chain) problems.push('no root from this publisher on the blockchain in the last 30 days');
    console.log(`Root #${file.n} of ${new Date(file.time * 1000).toISOString()}: ${file.count} wallets, root ${file.root}`);
    console.log(chain ? `Newest on the blockchain: #${chain.n} ${chain.root}` : 'Nothing on the blockchain');
    if (problems.length) { console.log('PROBLEMS:'); for (const p of problems) console.log(' - ' + p); process.exit(1); }
    console.log('OK: the map file gives exactly the root on the blockchain.');
}
main().catch((e) => { console.error('Check failed:', e.message); process.exit(1); });
