# Twinseal handover (from the Claude chat to Claude Code)

Written 8 Dec 2026, at the end of the Claude chat where Twinseal was built, launched and renamed.
From now on all Twinseal work happens in **Claude Code** on this repository. This file collects everything
that used to live only in that chat, so nothing is lost.

**Claude Code: read this file, `CLAUDE.md` and `claude-tasks.json` at the start of every session.**
If something here disagrees with `docs/SECURITY_REVIEW.md` or the code, the code and the review win;
fix this file in the same pull request.

---

## 1. The owner (how to work with them)

- The owner **does not code**. Explain everything in plain, everyday words, with simple comparisons
  ("GitHub is the filing cabinet, Claude Code is the worker"). Short, no jargon.
- For any step the owner must do: **open the real web page in their Chrome, put a red box on the exact
  button, say "Click this", and say in one sentence what the click is for.** One click at a time; check the
  page again after each click. If the page can't be opened (e.g. Telegram on their phone), use a marked
  screenshot instead. (Also in `CLAUDE.md`.)
- The owner wants **no "Pactly"** anywhere and **GRAM** (never TON) in everything users see.
- **"Spar" / "brainstorm"** = a 5-AI debate: Claude + ChatGPT + Gemini + Grok + DeepSeek, through the
  owner's own Chrome where all four are signed in. Label every proposal with the AI that made it; every AI
  challenges the others; aim for one proposal all 5 agree on; stop after 5 rounds and report who disagreed
  and why. Claude is the controller and does not give in just because 4 others agree. Must run on Opus.
- Merges: Claude opens a pull request, then marks the **"Merge pull request"** button for the owner. The
  guard blocks Claude from merging or pushing to `main` itself.
- The owner does not plan to hire a lawyer (cost). They want daily posts on X and other platforms later.
- Long-term plan: after TON succeeds, the same app on **Ethereum**. So the brand must stay chain-neutral
  (never "Twinseal TON Escrow").

## 2. What is live right now (checked 8 Dec 2026, 23:55 SGT)

| Thing | Value | Checked |
|---|---|---|
| Telegram bot | **@TwinsealBot** (name "Twinseal") | Menu button "Open Twinseal" and main Mini App both point to the app; avatar, description, about text and 6 preview images set |
| App | **https://app.twinseal.app** (old https://twinseal.pages.dev forwards) | Serves commit `bc0ab5f` (PR #24); title "Twinseal"; no "Pactly" in the bundle; mainnet registry built in; toncenter key built in |
| TON Connect name | "Twinseal", icon `https://twinseal.pages.dev/icon.png` | `/tonconnect-manifest.json` |
| Mainnet registry | `EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3` (deployed 5 Dec 2026) | `config/registry.mainnet.json` |
| Owner of the registry | 2-of-3 multisig `EQBDG1V9-vl19kRoapjwidMqgxMt7Bqm18tEMpjDVzjdfqhr`, made on multisig.ton.org. Signers: owner's daily phone, home PC, and a backup phone kept apart | |
| Fee wallet | `UQA9glRQICLj3BXhg82VIPIs2GoKqXbPTeyNIu3C_DQi84MW` | |
| Earlier mainnet registry | `EQDgx_VvK8KsGBJ3w3safD1H8DPZp-uwK7gHbEanMwoW2_mR`, paused (multisig order #3), never held a trade | |
| Beta limits | 500 GRAM per trade, **0% fee** (multisig order #2), 0.1 GRAM minimum price | |
| Vetted collections (mainnet) | Telegram Usernames `EQCA14o1-…zwnPi`, Anonymous Telegram Numbers `EQAOQdwd…si5N` | `config/collections.mainnet.json` |
| Tests | 106 of 106 pass (`npm test`, about 2 minutes) | Run 8 Dec |
| Testnet app | https://twinseal-app.github.io/ton-escrow/ (GitHub Pages, `deploy-pages.yml`). Testnet owner/fee wallet: the owner's everyday wallet ending `7hrS`. Testnet cap: 4,000 GRAM | |

**Deleted on 8 Dec 2026 (with the owner's approval):** the old bot @PactlyMarketBot, and the old
Cloudflare Pages project `pactly-app` (pactly-app.pages.dev). Neither can come back. The repository was
renamed in PR #20; the app moved to twinseal.pages.dev.

### Accounts and where things are set

| Where | What is there | Who can change it |
|---|---|---|
| GitHub `twinseal-app/ton-escrow` (organization `twinseal-app`, owned by the owner's account `dwugamess-lab`; moved there 19 Dec 2026, old links forward) | All code, rules, checklist, docs, workflows | Claude via pull requests; owner merges |
| Cloudflare (account Dwu.gamess@gmail.com) → Workers & Pages → **twinseal** | Builds `main` automatically. Build command `cd app && npm ci && npm run build:mainnet`, output `app/dist`. Variables: `APP_URL=https://twinseal.pages.dev`, `NODE_VERSION=22`, `VITE_TONCENTER_KEY` (secret, never read or copy it) | Owner (Claude guides with marked buttons) |
| Telegram @BotFather (owner's account) | @TwinsealBot settings: menu button, Mini App URL, description, about, avatar | Claude in the owner's Telegram Web when asked; owner approves |
| Telegram Desktop on the owner's PC, or the phone app | Where bot **previews** can be added (not Telegram Web). **Videos fail silently from Desktop** (tested again 9 Dec 2026): add videos from the phone app. New previews are added in front of the old ones, so add them last-to-first | Claude via computer use, or the owner |
| @tonapibot | The toncenter API key "Pactly app" (mainnet). The name is internal; users never see it | Owner |
| Cloudflare → Workers & Pages → **twinseal-home** → Settings → Bindings | D1 binding `VISITS` = database `twinseal-site` (the website's own database since 19 Dec 2026; before that `twinseal-chat`), for the private website visitor count (item 50) and the /check counters. The chat worker reads it as `SITE_DB`. Without it nothing is counted and the site works as before | Owner |
| Cloudflare → Workers & Pages → **twinseal-home** → Settings → Variables and Secrets (Production) | Secret `TONCENTER_API_KEY` = a toncenter key from @tonapibot (the "Pactly app" key or a new one), for the free .ton check at /check (item 68). Without it toncenter's free limit, shared by many sites on Cloudflare, often answers "too many requests" and the page says "try again in a minute". Takes effect at the next deployment | Owner |
| multisig.ton.org | All admin actions on the mainnet registry (fees, collections, pause) | Owner only, 2 of 3 signatures |

## 3. The checklist

`claude-tasks.json` is the single to-do list. Items 1-2 are done. **Next: item 3 (Terms & Privacy screen).**
Items 8-16 were added with this handover so the loose ends from the chat are not forgotten. Items with
`"owner": true` need the owner: prepare everything, then guide them click by click.

Note on item 1: its test ("`git grep -i pactly` returns nothing") is about the app and code. Two files
mention the old name on purpose and are not leftovers: `claude-tasks.json` (item 1's own text) and this
handover (history of the rename). Use `git grep -i pactly -- ':!claude-tasks.json' ':!docs/HANDOVER.md'`,
which must return nothing.

## 4. Loose ends from the chat (also added to the checklist)

1. **Domain (16 Dec 2026): twinseal.app.** The owner bought `twinseal.app` at Cloudflare Registrar (same
   Cloudflare account; US$8.20 the first year, auto-renews at US$14.20/year, expires 16 Dec 2027). `twinseal.com` is
   owned by a domain reseller since 2017 and listed at US$6,995, so it was not bought. The **website** project
   `twinseal-home` serves `twinseal.app` and `www.twinseal.app`; `site/_worker.js` forwards `www` and the old
   `twinseal-home.pages.dev` address to `https://twinseal.app` (preview copies are not forwarded). The **app** moved to
   `app.twinseal.app` (owner's choice 17 Dec 2026: before locked chat goes on, because locked-chat device keys,
   wallet sign-in proofs (`FRONTEND_DOMAIN`) and saved browser data are tied to the app's address). It is a custom
   domain of the Pages project `twinseal`; `app/public/_worker.js` forwards the old `twinseal.pages.dev` page there,
   and the TON Connect manifest stays on `twinseal.pages.dev` (outside the zone's Bot Fight Mode). The address is
   fixed in `app/scripts/build-mainnet.mjs` (LIVE_APP_URL) and `chat-server/wrangler.toml` (FRONTEND_DOMAIN). Email at the domain (e.g. forwarding to Gmail with Cloudflare Email Routing) is not set up yet.
2. **Locked chat (end-to-end encrypted deal chat), LIVE for everyone since 17 Dec 2026** (PR 113). Switches:
   `E2EE` in `chat-server/wrangler.toml` and `config/locked-chat.json` (app). Removal address = fee wallet; daily key
   check publisher = owner's wallet `UQBQ69OEiO6sYHQz4bAvcQPyqE6boD2nZFje1E0pfeT_EiO6` (12-word phrase in GitHub
   environment `wallets` secret `KEYROOT_MNEMONIC_MAINNET`; top it up, about 1 GRAM lasts months; job
   `.github/workflows/keyroot.yml`). Owner follow-ups: after test devices pair the new ones, remove the test origin
   from `FRONTEND_ORIGINS`, delete `E2EE_TESTERS`, turn preview builds off (item 73); from 4 Jan 2027 wait for
   `/health` `legacyChatsLeft` 0, delete secret `MSG_KEY`, set `LEGACY_DONE = "1"` (item 64).
3. **X account (item 9, done 9 Dec 2026):** https://x.com/TwinsealApp, made by the owner with Google sign-in.
   It has the logo, a header (files in `app/public/brand/`), the bio with @TwinsealBot and the link
   twinseal.pages.dev. No posts yet. Passkey setup was skipped; the owner can add one under X security settings.
4. **All 8 mainnet smoke tests passed** (done 9 Dec 2026). Test 8, a private deal (item 12): the second
   wallet UQDi1Ql8aGWA8KeF3sBLdvZfUaF9FDprIMelOpskwr17Qdsv sold @alangesohne for 0.1 GRAM to the main wallet
   UQBvP_86...Gnva. Deal contract EQAziWo7G6oq6CZgPjg7HZX0NRPav3GhqA84vYQo7Pi-M_Qj: created 16:19 UTC,
   item locked 16:22, buyer paid 16:25, item to buyer and 0.2 + 0.151 GRAM back to the seller, deal left with
   0.01 GRAM reserve. @alangesohne is back in the main wallet. Tests 5 (offer + accept, item 10) and 6 (offer +
   withdraw, item 11) passed the same day; tests 1-4 and 7 (list, buy @ajpmotos 0.2 GRAM, cancel
   @alangesohne) passed earlier.
5. **Two cancelled @alangesohne listings** show in My trades → History. The chat remembered only one
   cancel. Check on-chain (registry history) whether there were really two listings, and tell the owner.
   If there was only one, it is a display bug.
6. **Preview video** still shows the old "Pactly" name, so it is not on @TwinsealBot. Remake it from the
   new screenshots. Earlier uploads of the old video failed silently in Telegram Desktop 3 times (also a
   720p version with sound), so test with a short clip first.
7. **Old testnet copy on GitHub Pages.** The owner was asked whether to take it down and did not answer.
   It is testnet only (no real money). Ask once.
8. **Fees after the beta** (item 16): decided 9 Dec 2026 as 0.5% usernames/numbers, 1.5% private deals
   (min 0.5 GRAM) and other collections. Switch on only after the professional audit: owner page
   `?admin=pause` → Fees → "Prepare 1 of 3", "2 of 3", "3 of 3", each pasted into multisig.ton.org
   ("Arbitrary order") and approved by two signers. Item 16 stays open until those orders are signed.
9. **Keeper bot on mainnet** (item 5, done 9 Dec 2026): `keeper.yml` sweeps testnet and mainnet every
   15 min (GitHub often runs it only every few hours). Mainnet keeper wallet
   UQBpuftv4S3pJLV5etHar3tg3Lw3lGz4xGb90WQA4bHI3S3x (v4), secret `KEEPER_MNEMONIC_MAINNET`. It had about 3 GRAM;
   the job log warns below 0.5 GRAM, then top it up to about 2. The owner chose to reuse an old wallet that
   also holds two .ton domains and NFTs; moving them out would limit the damage if the secret ever leaked.
10. **Professional audit** before raising the 500 GRAM limit or switching fees on.
11. **Later ideas the owner agreed to:** a separate landing page (item 7), a tutorial video (script = item
    6), a @TwinsealUpdates announcement channel, bot notifications, daily X posts.

- **19 Dec 2026: repo moved to the organization `twinseal-app`** (the name `twinseal` was already taken by
  someone else). GitHub forwards old `dwugamess-lab/ton-escrow` links and git remotes. Secrets, the `wallets`
  environment, the "Protect main" ruleset and the scanners moved with it. The Cloudflare GitHub app is installed on
  `twinseal-app` for this repo only, and the Pages projects `twinseal` and `twinseal-home` and the Worker
  `twinseal-chat` were disconnected and reconnected to `twinseal-app/ton-escrow` (Cloudflare does not follow a
  transfer by itself). After a reconnect, Pages resets "Preview branch" to "All": it was set back to None on both.
  The testnet copy moved to `https://twinseal-app.github.io/ton-escrow/` (GitHub does not forward Pages addresses).
  The chat Worker address still says `dwu-gamess` (that is the Cloudflare account's subdomain, not GitHub).

## 5. Brand

- Name chosen 7 Dec 2026 by all 5 AIs after checks: **Twinseal**. Reasons: chain-neutral; no Twinseal mark
  in software, finance or online services (WIPO: 21 marks, none in classes 9/36/42; Singapore IPOS: none;
  nearest are TWINSCAN by ASML and TWINSET fashion); domains and handles free. Old name Pactly was dropped
  because "Pactly Private Limited" is a Singapore contract-software company (passing-off risk).
- Logo: two square brackets around a diamond (the item sealed between two parties), mint `#3EE0B0` on navy
  `#0F1B2D`. Files in `app/public/brand/` (`twinseal-logo-*.svg/png`, avatar, mark). Agreed by the 5 AIs.
- Six bot preview images ("Twinseal preview 1-6.png") are on the owner's PC in
  `Downloads\Twinseal previews\`. They were made by replacing "Pactly" in real phone screenshots.

## 6. Other projects (do not mix with Twinseal)

- **wallet-messenger** (TON wallet-to-wallet messaging app) is a **separate** project with its own repo,
  bot and rules. Its Claude Code setup was done in another chat. Keep its work there.
- An anti-spam bot, a Jupiter Perps trading bot and Telegram @designers concepts are also separate.

## 7. How the owner uses Claude Code for Twinseal

1. Open Claude Code on this project (on a computer: `git pull` first; online: open it from GitHub).
2. Type: **"Read docs/HANDOVER.md, then do the next item in claude-tasks.json."**
3. Claude does one item, tests it, opens a pull request and marks the Merge button for you.
4. For anything risky (deploys, wallets, keys, contracts), the guard stops Claude and it hands the step to
   you, click by click.
5. If Claude Code asks to approve the project's settings the first time, say yes.

More copy-paste prompts: `docs/CLAUDE_PROMPTS.md`.
