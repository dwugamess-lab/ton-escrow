import { Address } from '@ton/core';
import { type ItemKind, TG_NUMBERS, TG_USERNAMES } from './telegramItems';
import { TON_DNS } from './tonDomains';
import { GIFT_COLLECTIONS_MAINNET } from './giftCollections';

export const NETWORK = (import.meta.env.VITE_NETWORK ?? 'testnet') as 'testnet' | 'mainnet';
export const REGISTRY = import.meta.env.VITE_REGISTRY ? Address.parse(import.meta.env.VITE_REGISTRY) : null;
export const APP_NAME = 'Twinseal';
// Mainnet deploy settings (only used by the ?admin=deploy page).
export const DEPLOY_OWNER = import.meta.env.VITE_OWNER ? Address.parse(import.meta.env.VITE_OWNER) : null;
export const DEPLOY_FEE_WALLET = import.meta.env.VITE_FEE_WALLET ? Address.parse(import.meta.env.VITE_FEE_WALLET) : null;
export const BETA_CAP_TEXT = '500 GRAM';
// Locked (end-to-end encrypted) chat, items 56-67: OFF unless the build sets VITE_E2EE=1. Stays off for
// everyone until the owner's real-phone test (item 66) passes. The chat server has its own switch (E2EE).
// Preview builds of other branches (Cloudflare Pages) are a test copy of the mainnet app for locked-chat
// tests. Trades are switched off there, so an unreviewed branch can never ask anyone to sign a real trade
// (8-AI review, part 12). Locked chat's own small device-removal payment still works there.
export const TEST_COPY = (import.meta.env.VITE_TEST_COPY as string | undefined) === '1';
export const TEST_COPY_TEXT = 'Nothing was sent. This is a test copy of Twinseal, and trades are switched off here. Use the real app from @TwinsealBot to trade.';
// Where "remove a device" transactions go (item 61). Empty = removing devices is off. Owner decides.
export const E2EE_REVOKE = (import.meta.env.VITE_E2EE_REVOKE as string | undefined) || '';
// The wallet that posts the daily key check on TON (item 62). Empty = that check is off. Owner decides.
export const E2EE_ROOT = (import.meta.env.VITE_E2EE_ROOT as string | undefined) || '';
/** Live app with locked chat switched on but a safety address missing (whole-picture review W-6): then locked
 *  chat stays OFF rather than run with a check silently skipped. Only the test copy may run without them. */
export const E2EE_SETUP_MISSING = !TEST_COPY && (!E2EE_REVOKE || !E2EE_ROOT);
export const E2EE_ON = (import.meta.env.VITE_E2EE as string | undefined) === '1' && !E2EE_SETUP_MISSING;
// Telegram bot username (without @). Used for deal links that open inside Telegram.
export const BOT_USERNAME = (import.meta.env.VITE_BOT_USERNAME as string | undefined) || '';
// TON Connect chain id: wallets on the other network are refused, so nobody
// sends real TON to a testnet contract (or the reverse).
export const CHAIN_ID = NETWORK === 'mainnet' ? '-239' : '-3';
export const TONCENTER_KEY = import.meta.env.VITE_TONCENTER_KEY as string | undefined;
export const MANIFEST_URL =
    (import.meta.env.VITE_MANIFEST_URL as string | undefined) ?? `${window.location.origin}${window.location.pathname}tonconnect-manifest.json`;
// The domain wallets put in their sign-in proofs (ton_proof). Wallets take it from the TON Connect manifest's
// url (APP_URL in the mainnet build), not from the page's own address: on a test copy the two differ.
export const APP_DOMAIN = ((import.meta.env.VITE_APP_DOMAIN as string | undefined) || window.location.hostname).trim();
export const ENDPOINT =
    NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC';
/** toncenter's indexer (v3): used only to list the NFTs a connected wallet owns. */
export const INDEX_API = NETWORK === 'mainnet' ? 'https://toncenter.com/api/v3' : 'https://testnet.toncenter.com/api/v3';
export const EXPLORER = NETWORK === 'mainnet' ? 'https://tonviewer.com' : 'https://testnet.tonviewer.com';

// POLICY: only add collections whose items CANNOT be edited (no editor that can
// change an item's content): escrow trades an NFT's address, so an editable item
// could be swapped for something worth less in the middle of a trade.
// .ton domains are the one exception, on purpose: what is traded is the domain NAME, which
// is fixed when the item is made and can never change. The owner can only edit its DNS
// records (where the name points), and while the domain sits in escrow the owner is the
// escrow contract, so nobody can. The buyer sets the records after buying.
// Vetted collections, per network. ONLY these can be bought or paid for in the
// app: any other collection, even one that confirms its own items on-chain,
// may be a lookalike made by a scammer. Fee terms always come from the registry.
// Add more (e.g. your testnet collection) with the repo variable KNOWN_COLLECTIONS,
// passed to the build as VITE_KNOWN_COLLECTIONS: {"<collection address>": "<name>"}.
const KNOWN_COLLECTIONS: Record<'mainnet' | 'testnet', Record<string, string>> = {
    mainnet: {
        // verify on tonviewer before launch
        [TG_USERNAMES]: 'Telegram Usernames',
        [TG_NUMBERS]: 'Anonymous Telegram Numbers',
        // .ton domains (item 48, 11 Dec 2026): official TON DNS collection, no owner, no royalty.
        // Items have an "editor", but it is always the owner (get_editor returns the owner), and
        // buying is refused when the yearly renewal is under 60 days away (tonDomains.ts).
        [TON_DNS]: 'TON DNS Domains',
    },
    testnet: {},
};
// Telegram gift collections (one per gift type). Same policy, plus each address must be
// checked on-chain before it is added: deployed by Telegram's gift deployer, known item
// code, no royalty, no editor. The list is app/src/giftCollections.ts; the evidence for
// each one is in docs/GIFT_COLLECTIONS.md.
// Never add a gift by its name or picture alone: anyone can copy those.
const GIFT_COLLECTIONS: Record<'mainnet' | 'testnet', Record<string, string>> = {
    mainnet: Object.fromEntries(GIFT_COLLECTIONS_MAINNET.map((g) => [g.address, g.name])),
    testnet: {},   // Telegram gifts exist only on mainnet
};
const extraCollections: Record<string, string> = (() => {
    try { return JSON.parse((import.meta.env.VITE_KNOWN_COLLECTIONS as string | undefined) || '{}'); } catch { return {}; }
})();
const vetted: { address: Address; name: string; kind: ItemKind }[] = [
    ...Object.entries(KNOWN_COLLECTIONS[NETWORK]).map(([a, name]) => ({ a, name, kind: (a === TG_USERNAMES ? 'username' : a === TG_NUMBERS ? 'number' : a === TON_DNS ? 'domain' : 'other') as ItemKind })),
    ...Object.entries(GIFT_COLLECTIONS[NETWORK]).map(([a, name]) => ({ a, name, kind: 'gift' as ItemKind })),
    ...Object.entries(extraCollections).map(([a, name]) => ({ a, name, kind: 'other' as ItemKind })),
].flatMap(({ a, name, kind }) => { try { return [{ address: Address.parse(a), name, kind }]; } catch { return []; } });

/** Name of a vetted collection, or null. Compared with Address.equals, so the address format does not matter. */
export function knownCollectionName(collection: Address): string | null {
    return vetted.find((c) => c.address.equals(collection))?.name ?? null;
}

/** What kind of item a vetted collection holds, or null if it is not vetted. */
export function knownCollectionKind(collection: Address): ItemKind | null {
    return vetted.find((c) => c.address.equals(collection))?.kind ?? null;
}

/** True when at least one gift collection is vetted on this network (wording and filters). */
export const HAS_GIFTS = vetted.some((c) => c.kind === 'gift');
/** True when .ton domains are vetted on this network (mainnet only). */
export const HAS_DOMAINS = vetted.some((c) => c.kind === 'domain');

// Amounts attached to each action (TON). Contracts refund what is not used.
export const GAS = {
    createSale: '0.1',
    nftIntoSale: '0.15', // includes 0.05 forward
    saleForward: '0.05',
    buyExtra: '0.15',
    cancel: '0.1',
    offerExtra: '0.2',
    close: '0.05',
    createDeal: '0.2', // 0.1 commitment + gas
    nftIntoDeal: '0.2', // includes 0.1 forward
    dealForward: '0.1',
    commit: '0.15',
    payExtraCommitted: '0.15',
    payExtraUncommitted: '0.25',
};

// Retired registries (older contract versions). The owner pauses them from the
// "?admin=pause" page so they take no new trades (OpenSea 2022 / Magic Eden 2026).
// Pausing is enforced on-chain: only the registry owner's message is accepted.
// Testnet: none. The earlier testnet registries (up to kQCrjuiO...JF) belong to the
// old owner wallet 0QCXmj...ha_a, which the new owner cannot pause; they hold only
// test coins. Mainnet starts with a fresh registry.
// Mainnet: the first registry (Dec 2026, never traded), replaced after round 7 (H-01).
export const RETIRED_REGISTRIES: string[] = NETWORK === 'mainnet' ? ['EQDgx_VvK8KsGBJ3w3safD1H8DPZp-uwK7gHbEanMwoW2_mR'] : [];

// Deal chat server (chat-server/ in this repo). Empty = chat is switched off and hidden,
// e.g. until the server is online. Set VITE_CHAT_API on the host to switch it on.
export const CHAT_API = ((import.meta.env.VITE_CHAT_API as string | undefined) || '').trim();
