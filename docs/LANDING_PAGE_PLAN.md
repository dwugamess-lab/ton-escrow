# Landing page plan (item 7, for the owner's approval)

A simple one-page website that explains Twinseal to people who are not in Telegram yet (from X, search or a
shared link) and sends them to **@TwinsealBot**. It does not replace the app: all trading stays in the Mini App.

Status: **approved by the owner on 8 Dec 2026, as recommended** (A: separate Cloudflare Pages project; the headline below; fees compared per item type with dates; the 3% ceiling shown). **Built 9 Dec 2026 in `site/` (item 17).** Fragment 5% confirmed on fragment.com/about (FAQ, 9 Dec 2026).

## 1. Who it is for and what it must do

- **Visitors:** people who buy or sell Telegram usernames and +888 numbers, and are tired of high fees or
  of trusting a middleman in chat.
- **In 10 seconds they must understand:** what Twinseal is, that it never holds their item or coins, that it
  costs 0% during the beta, and where to start (one button: "Open in Telegram").
- **Honest from the first screen:** it is a beta, not professionally audited yet, with a 500 GRAM limit.

## 2. Where it lives (choose one)

All reasonable options, then the best three compared.

Options: (a) a separate Cloudflare Pages project; (b) a page inside the app's own site; (c) GitHub Pages;
(d) a website builder (Carrd, Framer, Webflow); (e) Telegram's Instant View / a Telegraph page only.
(d) costs money every month and puts the brand on another account; (e) cannot be designed or measured. So:

| | A. Separate Cloudflare Pages project (recommended) | B. Inside the app's site | C. GitHub Pages |
|---|---|---|---|
| Address now | e.g. `twinseal-home.pages.dev`; later `twinseal.app` (item 8) | `twinseal.pages.dev/home` | `dwugamess-lab.github.io/...` |
| Cost | Free | Free | Free |
| Risk to the app | None: a mistake on the website can't touch the app | A website change rebuilds the app that handles money | None |
| Fits the domain plan | Best: `twinseal.app` = website, `app.twinseal.app` = app | Mixed | Poor: GitHub address, harder to move |
| Owner work | One-time: create the project in Cloudflare (Claude guides, ~5 clicks) | None | None |

**Recommendation: A.** Keep the website and the money-handling app apart, and it lines up with item 8 (domain).
The code goes in a new `site/` folder in this repository: plain HTML and CSS, no scripts, no trackers.

## 3. Sections and copy (first draft)

Wording rules: plain words, **GRAM** never TON, never "Twinseal TON Escrow", no promises we can't keep.

### 3.1 Top of the page (hero)
- Logo (brackets around a diamond), mint `#3EE0B0` on navy `#0F1B2D`.
- **Headline:** "Trade Telegram usernames and numbers. Nobody in the middle."
- **Sub-line:** "Every trade gets its own escrow contract. The item and the GRAM swap in one step, or both go back. 0% fee during the beta."
- **Button:** "Open in Telegram" → `https://t.me/TwinsealBot`. Small link under it: "Only @TwinsealBot is ours."
- **Badge:** "Public beta · not yet professionally audited · up to 500 GRAM per trade"

### 3.2 How it works (3 steps, with phone screenshots from the app)
1. **List.** "Pick your username or number and set a price. It moves into its own escrow contract, which only you can cancel."
2. **Buy.** "The buyer pays the contract. In the same step the GRAM goes to the seller and the item to the buyer."
3. **Or make an offer.** "Offer on any username, even one that isn't listed. Your GRAM waits in escrow until the owner accepts, or you take it back."

### 3.3 Why you can trust it
- "**We never hold your item or your GRAM.** There is no Twinseal wallet in the middle."
- "**You see every address before you sign.** In full, never shortened, so look-alike scams don't work."
- "**Only real Telegram items.** We check the item comes from Telegram's own collection before you can buy."
- "**Nobody can take what a trade holds.** Admin settings need 2 of 3 signatures and can never move escrowed items or go above a 3% fee."
- "**The code is public.**" Links: the code on GitHub, the security summary, the bug bounty.

### 3.4 Fees compared (see section 4 for the sources)
- Headline: "0% during the beta. You only pay network gas, and most of it comes back."
- A table: Twinseal vs Fragment vs Getgems vs gift marketplaces, by item type.
- Line under it: "Fees after the beta are not decided yet. They will never go above 3%, and a trade always keeps the fee it started with."

### 3.5 What you can trade
- Telegram usernames and anonymous +888 numbers today. "More collections later, only if their items can't be edited."

### 3.6 Honest beta box
- "Twinseal is new. The contracts passed 106 automated tests, security scanners and several AI-assisted reviews, but **not a professional audit yet**. Start small. A professional audit comes before the limits go up."

### 3.7 Questions (FAQ)
- "Do I need an account?" No: just your TON wallet in Telegram.
- "What if the buyer never pays?" "Your item stays in your listing until you cancel it."
- "What if an offer or private deal runs out of time?" "Everyone gets their deposit back from My trades."
- "Which wallets work?" Any TON Connect wallet, e.g. Tonkeeper.
- "Will you ever DM me?" "No. We never message first and never ask for recovery words."

### 3.8 Footer
- Official links only: @TwinsealBot, the app, the registry on Tonviewer, GitHub, Terms & Privacy, bug bounty.
  X (@TwinsealApp) once item 9 is done.
- "© 2026 Twinseal." No company name or address (none exists yet).

## 4. Fee comparison (checked 8 Dec 2026)

| Platform | Telegram usernames / numbers | Telegram gifts | Other NFTs | Source |
|---|---|---|---|---|
| **Twinseal (beta)** | **0%** + gas | not supported yet | not offered in the app | registry, multisig order #2 |
| Fragment | 5% (re-check on fragment.com before publishing) | — | — | earlier research (Dec 2026); could not confirm on an official page today |
| Getgems | 1% | 2% | 5% | [Getgems help: "What are Getgems' fees?"](https://getgems.helpscoutdocs.com/article/28-what-are-getgems-fees), updated 10 Jul 2026 |
| Portals | — | about 5% | — | [dev.to review, May 2026](https://dev.to/ton-adoption/telegram-gift-marketplaces-2026-portals-vs-tonnel-vs-mrkt-3akb) |
| Tonnel | — | below Portals (no exact figure) | — | same article |
| Telegram's own gift market | — | 2% (since 26 Nov 2026) | — | [news, 26 Nov 2026](https://coinalertnews.com/news/2026/11/26/telegram-gift-trading-fees-ton) |

**Honesty note for the owner.** For usernames and numbers, the real competitor is **Getgems at 1%**, not
"1-5%". "Getgems 1-5%" in our marketing is true overall but would look misleading next to usernames. On the
page we compare **per item type**, with the date, and say "fees change: check each site". Our 0% beats
everyone during the beta; the post-beta default in the code (0.5% for usernames/numbers) would still be lower
than Getgems' 1%. Gift marketplaces aren't shown as competitors while Twinseal doesn't trade gifts.

## 5. Build plan (after approval)

1. `site/index.html` + `site/style.css`: one page, mobile first, the app's colours, no scripts.
2. Screenshots: taken from the live app on a phone-sized window, with test data only.
3. Same security header as the app (no outside scripts), so it can't be used to inject anything.
4. Check: page opens on a phone-sized window, every link works, no "TON" where users see the coin, no "Pactly".
5. Owner: create the Cloudflare Pages project `twinseal-home` from this repo, folder `site/` (Claude marks
   each button).

## 6. Decisions for the owner

1. Hosting: **A (separate Cloudflare project)**, B or C?
2. Headline: keep "Trade Telegram usernames and numbers. Nobody in the middle." or another?
3. Fee table: OK to compare per item type with dates (recommended), even though it shows Getgems at 1%?
4. Show the post-beta fee ceiling ("never above 3%") on the page: yes (recommended) or no?
