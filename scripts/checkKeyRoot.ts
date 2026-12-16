// Public checker for Twinseal's daily key check (item 62). Anyone can run it:
//
//   npx tsx scripts/checkKeyRoot.ts <publisher wallet> [root number or "latest"] [wallet:seq:head ...]
//   (NET=testnet for the test network; the default is mainnet)
//
// It downloads the public map file from the chat server, rebuilds the Merkle root itself, reads the
// root the publisher wallet posted on TON (from toncenter AND tonapi), and prints any difference.
// Optional wallet:seq:head arguments check that a wallet's newest key log step (as you saw it) is the
// one in the map. Exit code 1 = a problem was found.
import { Address } from '@ton/core';
import { C, DEFAULT_SERVER, Net, checkPublishedMap, fetchRootFile, onChainRoot, parseHead } from './keyRootLib';

async function main() {
    const [publisher, which = 'latest', ...heads] = process.argv.slice(2);
    const usage = () => { console.log('Usage: npx tsx scripts/checkKeyRoot.ts <publisher wallet> [n|latest] [wallet:seq:head ...]'); process.exit(2); };
    // Check every argument before going online (part 24 review): a typo must not quietly check something else.
    if (!publisher) usage();
    try { Address.parse(publisher); } catch { console.log(`"${publisher}" is not a wallet address.`); usage(); }
    if (which !== 'latest' && !/^[1-9]\d{0,9}$/.test(which)) { console.log(`"${which}" is not a root number or "latest".`); usage(); }
    let known: ReturnType<typeof parseHead>[] = [];
    try { known = heads.map(parseHead); } catch (e) { console.log((e as Error).message); usage(); }
    // The network is YOUR choice, never the server's: a bad server could otherwise send the check elsewhere.
    const net = (process.env.NET ?? 'mainnet') as Net;
    if (net !== 'mainnet' && net !== 'testnet') { console.log('NET must be mainnet or testnet.'); process.exit(2); }
    const server = process.env.CHAT_SERVER || DEFAULT_SERVER;
    const file = await fetchRootFile(server, which === 'latest' ? 'latest' : Number(which));
    if (!file) { console.log('No daily key check published yet.'); process.exit(1); }
    if (file.net !== net) { console.log(`PROBLEM: the server's file is for ${file.net}, but you are checking ${net}.`); process.exit(1); }
    const chain = await onChainRoot(net, publisher, 30);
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
