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

// Labels for collections we know. Fee terms always come from the registry itself.
export const KNOWN_COLLECTIONS: Record<string, string> = {
    // mainnet (verify on tonviewer before launch)
    'EQCA14o1-VWhS2efqoh_9M1b_A9DtKTuoqfmkn83AbJzwnPi': 'Telegram Usernames',
    'EQAOQdwdw8kGftJCSFgOErM1mBjYPe4DBPq8-AhF6vr9si5N': 'Anonymous Telegram Numbers',
};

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
