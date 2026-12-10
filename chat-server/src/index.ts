// Cloudflare Worker entry point: the real blockchain reads go through toncenter.
import axios from 'axios';
import { TonClient } from '@ton/ton';
import { clientReads, ReadHooks } from './chain';
import { createServer, Env } from './server';

let cached: { key: string; client: TonClient } | null = null;

function reads(env: Env, hooks?: ReadHooks) {
    const key = `${env.TON_NETWORK}|${env.TONCENTER_API_KEY ? 1 : 0}`;
    if (!cached || cached.key !== key) {
        const client = new TonClient({
            endpoint: env.TON_NETWORK === 'mainnet' ? 'https://toncenter.com/api/v2/jsonRPC' : 'https://testnet.toncenter.com/api/v2/jsonRPC',
            apiKey: env.TONCENTER_API_KEY || undefined,
            httpAdapter: axios.getAdapter('fetch'), // Workers have fetch, not Node's http
        });
        cached = { key, client };
    }
    return clientReads(cached.client as any, hooks); // cheap: the hooks belong to this request
}

export default createServer(reads);
