// Public checker for Twinseal's daily key check (item 62). Anyone can run it:
//
//   npx tsx scripts/checkKeyRoot.ts <publisher wallet> [root number or "latest"] [wallet:seq:head ...]
//
// It downloads the public map file from the chat server, rebuilds the Merkle root itself, reads the
// root the publisher wallet posted on TON (from toncenter AND tonapi), and prints any difference.
// Optional wallet:seq:head arguments check that a wallet's newest key log step (as you saw it) is the
// one in the map. Exit code 1 = a problem was found.
import { C, DEFAULT_SERVER, Net, checkPublishedMap, fetchRootFile, onChainRoot, parseHead } from './keyRootLib';

async function main() {
    const [publisher, which = 'latest', ...heads] = process.argv.slice(2);
    if (!publisher) { console.log('Usage: npx tsx scripts/checkKeyRoot.ts <publisher wallet> [n|latest] [wallet:seq:head ...]'); process.exit(2); }
    const server = process.env.CHAT_SERVER || DEFAULT_SERVER;
    const file = await fetchRootFile(server, which === 'latest' ? 'latest' : Number(which));
    if (!file) { console.log('No daily key check published yet.'); process.exit(1); }
    const chain = await onChainRoot(file.net as Net, publisher, 30);
    const known = heads.map(parseHead);
    // Only the newest posted root can be read from the chain here. Compare only the same number;
    // any other number is reported as a problem, never as OK (part 24 review).
    const sameN = chain && chain.n === file.n ? chain : null;
    const problems = await checkPublishedMap(C, file, sameN, known);
    if (!chain) problems.push('no root from this publisher on the blockchain in the last 30 days');
    else if (chain.n !== file.n) problems.push(`root #${file.n} can't be compared with the blockchain here: the newest posted there is #${chain.n}`);
    console.log(`Root #${file.n} of ${new Date(file.time * 1000).toISOString()}: ${file.count} wallets, root ${file.root}`);
    console.log(chain ? `Newest on the blockchain: #${chain.n} ${chain.root}` : 'Nothing on the blockchain');
    if (problems.length) { console.log('PROBLEMS:'); for (const p of problems) console.log(' - ' + p); process.exit(1); }
    console.log('OK: the map file gives exactly the root on the blockchain.');
}
main().catch((e) => { console.error('Check failed:', e.message); process.exit(1); });
