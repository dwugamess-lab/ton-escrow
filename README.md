# Escrow Market on TON

Non-custodial marketplace and escrow for Telegram usernames, anonymous numbers, gifts and other TON NFTs.
Every trade is its own smart contract that swaps the NFT and the TON in one transaction, or refunds.

| Part | Where | Status |
|---|---|---|
| Smart contracts (registry, sale, offer, OTC deal) | `contracts/` (Tact) | Done, 35 tests passing |
| Tests: unit, attack, invariant fuzzing | `tests/` | `npm test` |
| Internal security review | `docs/SECURITY_REVIEW.md` | Done (not an external audit) |
| Telegram Mini App (TON Connect) | `app/` | Done, needs hosting + bot |
| Keeper bot (auto-refunds expired deals/offers) | `scripts/keeper.ts` | Done |
| Deploy / admin scripts | `scripts/` | Done |

## Fees (set in the registry, adjustable under hard caps)

| Category | Fee | How it is set |
|---|---|---|
| Telegram usernames, +888 numbers | 0.5% | `config/collections.mainnet.json` + `setCollections` |
| Telegram gifts | 1% | add each gift collection to the same file with `feeBps: 100` |
| Other NFTs | 1.5% + collection royalty | default in the registry |
| OTC escrow deals | 1.5%, min 0.5 TON | default in the registry |
| Launch promo | 0% | `setFees` (and `setCollections` with 0) |

Hard caps compiled into the code: fee ≤ 3%, royalty ≤ 10%, OTC minimum fee ≤ 1 TON. Per-trade cap: 500 TON until audited.

## 1. Build and test (any computer with Node 20+)

```bash
npm install
npm run build      # compiles contracts into build/
npm test           # 35 tests incl. 360 fuzz sequences
npm run fuzz       # longer fuzzing: 3,000 sequences
```

## 2. Deploy on testnet

You need: Tonkeeper (Settings → switch to Testnet), test TON from the Telegram bot `@testgiver_ton_bot`,
and a few test NFTs (mint some on testnet.getgems.io).

```bash
npx blueprint run deployMarketplace --testnet --tonconnect
#  -> owner: your wallet (testnet); fee wallet: any wallet you control
#  -> prints the registry address
```

Put your test NFT collection address in `config/collections.testnet.json`, then:

```bash
npx blueprint run setCollections --testnet --tonconnect
```

## 3. Run the Mini App

```bash
cd app
cp .env.example .env       # set VITE_REGISTRY, VITE_TONCENTER_KEY, VITE_MANIFEST_URL
npm install
npm run dev                # local test in the browser
npm run build              # static site in app/dist
```

1. Host `app/dist` on any static host (GitHub Pages, Netlify, Vercel, Cloudflare Pages).
2. Edit `app/public/tonconnect-manifest.json` with the real URL and an icon, rebuild.
3. In Telegram, open `@BotFather` → `/newbot`, then `/newapp` and give it the hosted URL.
   Deal links can also be opened as `https://t.me/<yourbot>/<app>?startapp=deal_<address>`.

## 4. Run the keeper bot

Use a separate wallet with ~2 TON for gas (it never receives user funds):

```bash
KEEPER_MNEMONIC="..." REGISTRY=EQ... NETWORK=testnet TONCENTER_KEY=... npm run keeper
```

## 5. Before mainnet (needs the owner's decision)

- [ ] Create a 2-of-3 multisig for the admin (owner) address, and a separate fee wallet.
- [ ] Fork-test against the real Telegram username/number/gift NFT contracts.
- [ ] Testnet beta with real users for at least 1 to 2 weeks.
- [ ] External audit, or launch with the 500 TON cap + a public bug bounty.
- [ ] Verify the Telegram collection addresses in `config/collections.mainnet.json` on tonviewer.com.
- [ ] Deploy with `--mainnet`, run `setCollections`, set promo fees, start the keeper.

## Mini App hosting (testnet)

The Mini App is published free on GitHub Pages by `.github/workflows/deploy-pages.yml`
whenever `app/` or the testnet config changes on `main` (needs a public repo and
Settings → Pages → Source: GitHub Actions). Address: https://dwugamess-lab.github.io/ton-escrow/
— set it in @BotFather as the bot's Mini App and menu button. The job writes the
TON Connect manifest for that address.

Telegram Serverless hosting (`deploy-app.yml`, manual) is ready for when the bot leaves
its beta waitlist: save BotFather → bot → Serverless → CLI Access token as secret `TGCLOUD_TOKEN`.

Optional: repo variable `BOT_USERNAME` (default `PactlyMarketBot`) for deal links, and
secret `APP_TONCENTER_KEY` (a free toncenter testnet key) to load faster.
The key ends up in the public page, so never reuse the keeper's key.
