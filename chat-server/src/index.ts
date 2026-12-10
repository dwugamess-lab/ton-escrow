// Cloudflare Worker entry point: the real blockchain reads go through toncenter.
import axios from 'axios';
import { TonClient } from '@ton/ton';
import { clientReads } from './chain';
import { createServer, Env } from './server';

let cached: { key: string; reads: ReturnType<typeof clientReads> } | null = null;

function reads(env: Env) {
    const key = `${env.TON_NETWORK}|${env.TONCENTER_API_KEY ? 1 : 0}`;
    if (!cached || cached.key !== key) {
        const client = new TonClient({
            endpoint: env.TON_NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC',
            apiKey: env.TONCENTER_API_KEY || undefined,
            httpAdapter: axios.getAdapter('fetch'), // Workers have fetch, not Node's http
        });
        cached = { key, reads: clientReads(client as any) };
    }
    return cached.reads;
}

export default createServer(reads);
