// The app's own address (item 8, owner's choice 17 Dec 2026): https://app.twinseal.app. Opening the app at the
// old address https://twinseal.pages.dev sends people there with a permanent redirect that keeps the rest of the
// link (Telegram passes its sign-in data after the #, which a browser keeps across a redirect). Only the page
// itself runs through this file (see _routes.json); every other file, including tonconnect-manifest.json and
// icon.png, is still served at both addresses so wallets that saved the old address keep working. Preview copies
// (<branch>.twinseal.pages.dev) are never redirected. Cloudflare does not apply _headers to answers made here,
// so the same headers are set below (a test checks they match the build's _headers).
const APP_HOST = 'app.twinseal.app';
const OLD_HOSTS = new Set(['twinseal.pages.dev']);
const HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Cache-Control': 'no-cache',
};
function withHeaders(res) {
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(HEADERS)) out.headers.set(k, v);
    return out;
}
export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (OLD_HOSTS.has(url.hostname.toLowerCase())) {
            return withHeaders(new Response(null, { status: 301, headers: { Location: 'https://' + APP_HOST + url.pathname + url.search } }));
        }
        return withHeaders(await env.ASSETS.fetch(request));
    },
};
