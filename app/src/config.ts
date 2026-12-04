import { Address } from '@ton/core';

export const NETWORK = (import.meta.env.VITE_NETWORK ?? 'testnet') as 'testnet' | 'mainnet';
export const REGISTRY = import.meta.env.VITE_REGISTRY ? Address.parse(import.meta.env.VITE_REGISTRY) : null;
export const APP_NAME = 'Pactly';
// Telegram bot username (without @). Used for deal links that open inside Telegram.
export const BOT_USERNAME = (import.meta.env.VITE_BOT_USERNAME as string | undefined) || '';
// TON Connect chain id: wallets on the other network are refused, so nobody
// sends real TON to a testnet contract (or the reverse).
export const CHAIN_ID = NETWORK === 'mainnet' ? '-239' : '-3';
export const TONCENTER_KEY = import.meta.env.VITE_TONCENTER_KEY as string | undefined;
export const MANIFEST_URL =
    (import.meta.env.VITE_MANIFEST_URL as string | undefined) ?? `${window.location.origin}${window.location.pathname}tonconnect-manifest.json`;
export const ENDPOINT =
    NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC';
export const EXPLORER = NETWORK === 'mainnet' ? 'https://tonviewer.com' : 'https://testnet.tonviewer.com';

// POLICY: only add collections whose items CANNOT be edited (no editor that can
// change an item's content): escrow trades an NFT's address, so an editable item
// could be swapped for something worth less in the middle of a trade.
// Vetted collections, per network. ONLY these can be bought or paid for in the
// app: any other collection, even one that confirms its own items on-chain,
// may be a lookalike made by a scammer. Fee terms always come from the registry.
// Add more (e.g. your testnet collection) with the repo variable KNOWN_COLLECTIONS,
// passed to the build as VITE_KNOWN_COLLECTIONS: {"<collection address>": "<name>"}.
const KNOWN_COLLECTIONS: Record<'mainnet' | 'testnet', Record<string, string>> = {
    mainnet: {
        // verify on tonviewer before launch
        'EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi': 'Telegram Usernames',
        'EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N': 'Anonymous Telegram Numbers',
    },
    testnet: {},
};
const extraCollections: Record<string, string> = (() => {
    try { return JSON.parse((import.meta.env.VITE_KNOWN_COLLECTIONS as string | undefined) || '{}'); } catch { return {}; }
})();
const vetted: { address: Address; name: string }[] = Object.entries({ ...KNOWN_COLLECTIONS[NETWORK], ...extraCollections })
    .flatMap(([a, name]) => { try { return [{ address: Address.parse(a), name }]; } catch { return []; } });

/** Name of a vetted collection, or null. Compared with Address.equals, so the address format does not matter. */
export function knownCollectionName(collection: Address): string | null {
    return vetted.find((c) => c.address.equals(collection))?.name ?? null;
}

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
export const RETIRED_REGISTRIES: string[] = NETWORK === 'testnet' ? [
    'kQDvvVFLZviLxQ6GVPPmues06AFaBmQKsiKC5ReW3iHW2UEW',
    'kQDfaHwu2W0XLoN8ugKi6q2NmMfK5IR6FC2CSX-MA6snMbgj',
    'kQDaHgPVQC7rSLoj6g50fDzhCOTaqBGAlCvfYAQCZpp8tNBF',
    'kQCzcrpQZnCfM09KYe6w_f3PnWHeNhbLEZdl8togCG4Fsy2P',
] : [];
