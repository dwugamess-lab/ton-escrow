# Twinseal

Non-custodial escrow marketplace for Telegram usernames, anonymous +888 numbers and other NFTs, as a
Telegram Mini App. Every trade is its own smart contract that swaps the item and the GRAM in one
transaction, or refunds both sides. Twinseal never holds anyone's item or coins.

- **Bot:** [@TwinsealBot](https://t.me/TwinsealBot)
- **App:** https://app.twinseal.app (the old address twinseal.pages.dev forwards there)
- **Website:** https://twinseal.app (with a free .ton domain check at [/check](https://twinseal.app/check)). The old address twinseal-home.pages.dev forwards there.
- **X:** [@TwinsealApp](https://x.com/TwinsealApp)
- **Mainnet registry:** `EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3` ([Tonviewer](https://tonviewer.com/EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3))

These are the only official ones. Anything else using the name is not ours.

> GRAM is the native coin of the TON network (formerly Toncoin). It is not a token or jetton.
> Code and command-line tools still call it TON (`toNano`, `ton("0.5")`); the app always says GRAM.

## Status (Dec 2026): live on mainnet, public beta

| Part | Where | Status |
|---|---|---|
| Smart contracts (registry, sale, offer, private deal) | `contracts/` (Tact 1.6.13) | Live on mainnet since Dec 5, 2026 |
| Owner of the registry | 2-of-3 multisig `EQBDG1V9-vl19kRoapjwidMqgxMt7Bqm18tEMpjDVzjdfqhr` | Done |
| Fee wallet | Separate wallet `UQA9glRQICLj3BXhg82VIPIs2GoKqXbPTeyNIu3C_DQi84MW` | Done |
| Tests | `tests/` | **809 tests pass** (`npm test`) |
| Security review | `docs/SECURITY_REVIEW.md` | 7 review rounds and a mainnet smoke test. Internal, **not a professional audit** |
| Mini App | `app/` | Live at https://app.twinseal.app (Cloudflare Pages) |
| Keeper bot (auto-refunds expired deals and offers) | `scripts/keeper.ts` | Built; running it on mainnet is an open owner task |

### Beta limits

| Limit | Value |
|---|---|
| Largest trade | 500 GRAM |
| Platform fee | **0%** during the beta (set by multisig order #2); you only pay network gas |
| Smallest price | 0.1 GRAM |

The limits go up only after a professional audit. Known open item: R-4 (the fee category on-chain follows
the collection the seller names; the app blocks any mismatch). See `docs/SECURITY_REVIEW.md`.

## Fees after the beta

Decided by the owner on 9 December 2026. They switch on only after the professional audit, through
three multisig orders that the owner page (`?admin=pause`, "Fees") prepares. Until then the beta 0% stays.

| Category | Fee after the beta | Where it is set |
|---|---|---|
| Telegram usernames, +888 numbers | 0.5% (Getgems: 1%) | per collection (`SetCollection`, orders 1 and 2) |
| Private deals | 1.5%, minimum 0.5 GRAM | registry default (`otcFeeBps`, `otcMinFee`, order 3) |
| Other NFTs (not on the list) | 1.5% + collection royalty | registry default (`defaultFeeBps`, order 3) |

Hard caps compiled into the contracts, which no owner can exceed: fee ≤ 3%, royalty ≤ 10%,
private-deal minimum fee ≤ 1 GRAM. A trade keeps the fee it was created with, so a fee change never
touches open trades.

Only vetted collections can be bought or paid for in the app. Today that is Telegram Usernames,
Anonymous Telegram Numbers, 95 Telegram gift collections (each checked on-chain, see `docs/GIFT_COLLECTIONS.md`)
and .ton domains from the official TON DNS collection (see `docs/TON_DOMAINS.md`). A collection is added only if
what you buy cannot be changed (see the "bait-and-switch" policy in `docs/SECURITY_REVIEW.md`). A .ton domain's name
can never change; buying one is turned off when its yearly renewal is less than 60 days away.

## How the security was checked

- **807 automated tests**: for the contracts, unit, attack, recovery, exploit-history and race-ordering tests, plus a
  test that runs Telegram's real username contract (copied from mainnet) against the listing contract; the rest
  cover the deal chat server, alerts and app logic.
- **3 invariant fuzzers** (sale, offer, private deal) throw random honest, mistaken and hostile actions at each
  trade type and check six safety rules after every sequence. `npm test` runs 120 sequences per type; the
  security review ran 300 per type (900 in total); `npm run fuzz` runs 1,000 per type.
- **Free scanners** (Misti, TSA) on every contract change: no real security findings.
- **Seven review rounds**, the last by five AI systems (Claude, ChatGPT, Gemini, Grok, DeepSeek) that all
  agreed on the final code. Every High and Medium finding is fixed.
- **Deal chat server**: a separate five-AI review (30 findings, all fixed with tests) and eight free scanners
  (CodeQL, Semgrep and more) on every change. Day-by-day log: "Security updates" in `docs/SECURITY_REVIEW.md`.
- **Locked (end-to-end encrypted) deal chat**: tested on real phones and computers with two wallet apps, then read
  line by line by eight AIs until all agreed. Not independently audited yet. Design: `docs/E2EE_CHAT_DESIGN.md`.

This is not a professional audit, and agreement among AI reviewers does not prove there are no bugs.
Start with small amounts.

Found a security bug? Report it privately: see [docs/BUG_BOUNTY.md](docs/BUG_BOUNTY.md).

## For developers

### 1. Build and test (any computer with Node 20+)

```bash
npm install
npm run build      # compiles the contracts into build/
npm test           # 809 tests, including 120 fuzz sequences per trade type
npm run fuzz       # longer fuzzing: 1,000 sequences per trade type
```

### 2. Deploy your own copy on testnet

You need Tonkeeper (Settings → switch to Testnet), free test coins from the Telegram bot
`@testgiver_ton_bot`, and a few test NFTs (mint some on testnet.getgems.io).

```bash
npx blueprint run deployMarketplace --testnet --tonconnect
#  -> owner: your wallet (testnet); fee wallet: any wallet you control
#  -> prints the registry address
```

Put your test NFT collection address in `config/collections.testnet.json`, then:

```bash
npx blueprint run setCollections --testnet --tonconnect
```

### 3. Run the Mini App locally

```bash
cd app
cp .env.example .env       # set VITE_REGISTRY, VITE_TONCENTER_KEY, VITE_MANIFEST_URL
npm install
npm run dev                # local test in the browser
npm run build              # static site in app/dist
```

To publish your own copy: host `app/dist` on any static host, set the real URL and an icon in
`app/public/tonconnect-manifest.json`, then in Telegram open `@BotFather` → `/newbot` and set the Mini App
and menu button to your URL. Deal links open as `https://t.me/<yourbot>?startapp=deal_<address>`.

### 4. Run the keeper bot

Use a separate wallet with about 2 GRAM for gas (it never receives user funds):

```bash
KEEPER_MNEMONIC="..." REGISTRY=EQ... NETWORK=testnet TONCENTER_KEY=... npm run keeper
```

Anyone can close an expired trade themselves too, so the keeper is a convenience, not a requirement for safety.

## Hosting

- **Mainnet:** Cloudflare Pages project `twinseal`, built from `main` with `cd app && npm ci && npm run build:mainnet`
  into `app/dist`. Every merge to `main` redeploys https://app.twinseal.app (custom domain of the
  project; the address is fixed in `app/scripts/build-mainnet.mjs`). Build settings in Cloudflare: `NODE_VERSION` and `VITE_TONCENTER_KEY` (a throwaway, rate-limited key: it ends up in the public
  page, so never reuse the keeper's key).
- **Testnet:** GitHub Pages, published by `.github/workflows/deploy-pages.yml` whenever `app/` or the testnet
  config changes on `main`: https://dwugamess-lab.github.io/ton-escrow/
- **Telegram Serverless** (`deploy-app.yml`, manual) is ready for when it leaves its beta waitlist: save
  BotFather → bot → Serverless → CLI Access token as the secret `TGCLOUD_TOKEN`.

Optional repo settings: variable `BOT_USERNAME` (default `TwinsealBot`) for deal links, and secret
`APP_TONCENTER_KEY` for a faster testnet page.

## License

Twinseal's code is **public but not open source**. It uses the
[Business Source License 1.1](LICENSE) (BUSL-1.1), the same kind of license Uniswap uses.

- **You may:** read the code, check it for safety, report bugs (see `docs/BUG_BOUNTY.md`), and run it on your
  own computer or a test network to test, learn or do security research.
- **You may not, without written permission from Twinseal:** run this code, or a changed copy of it, as a live
  marketplace, escrow or trading service (for example on mainnet, or with real money or items).
- **On 15 Dec 2030** this version of the code becomes open source under GPL-2.0-or-later.
- **Not covered:** third-party packages keep their own licenses, and the Geist fonts in `site/fonts/` are under
  the SIL Open Font License 1.1.
- The license does not give any right to the Twinseal name or logo.

The exact legal text is in [`LICENSE`](LICENSE).

## Working on this repo with Claude Code

Start with `docs/HANDOVER.md` (what is live, accounts and loose ends). Rules for Claude are in `CLAUDE.md`, the safety guard in `.claude/hooks/guard.mjs`, the task checklist in
`claude-tasks.json` and copy-paste prompts in `docs/CLAUDE_PROMPTS.md`.
