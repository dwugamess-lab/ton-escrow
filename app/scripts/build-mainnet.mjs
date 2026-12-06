// Mainnet build for Cloudflare Pages (or any static host).
// Build command:  cd app && npm ci && npm run build:mainnet     Output: app/dist
// Environment variable on the host: APP_URL = the public address, e.g. https://twinseal.pages.dev
// Optional: VITE_TONCENTER_KEY (a mainnet toncenter API key for the app).
import { readFileSync, writeFileSync } from 'fs';
import { execSync } from 'child_process';

const cfg = JSON.parse(readFileSync(new URL('../../config/registry.mainnet.json', import.meta.url), 'utf8'));
const appUrl = (process.env.APP_URL || '').replace(/\/$/, '');
if (!/^https:\/\//.test(appUrl)) throw new Error("Set APP_URL to the app's https address (e.g. https://twinseal.pages.dev).");
const env = {
    ...process.env,
    VITE_NETWORK: 'mainnet',
    VITE_REGISTRY: cfg.registry,
    VITE_OWNER: cfg.owner,
    VITE_FEE_WALLET: cfg.feeWallet,
    VITE_BOT_USERNAME: process.env.VITE_BOT_USERNAME || 'TwinsealBot',
    VITE_KNOWN_COLLECTIONS: '', // mainnet: only the list built into config.ts
};
console.log(`Mainnet build: registry ${cfg.registry}, owner ${cfg.owner}, fee wallet ${cfg.feeWallet}, url ${appUrl}`);
execSync('npm run build', { stdio: 'inherit', env });
const manifest = { url: appUrl, name: 'Twinseal', iconUrl: `${appUrl}/icon.png` };
writeFileSync(new URL('../dist/tonconnect-manifest.json', import.meta.url), JSON.stringify(manifest, null, 2));
// Security headers (Cloudflare Pages reads dist/_headers).
writeFileSync(new URL('../dist/_headers', import.meta.url), `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=()
`);
console.log('Wrote dist/tonconnect-manifest.json and dist/_headers');
