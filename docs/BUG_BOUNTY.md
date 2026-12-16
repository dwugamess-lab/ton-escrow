# Twinseal bug bounty

Twinseal is a non-custodial escrow marketplace on TON: every trade is its own smart contract that swaps an
item and GRAM in one step, or gives both back. It is in a **public beta** (500 GRAM per trade, 0% fee) and has
**not yet had a professional audit**. If you find a way to lose, steal or lock someone's item or GRAM, we want
to hear about it before anyone else does.

What has been checked so far, and every known issue, is in [SECURITY_REVIEW.md](SECURITY_REVIEW.md).
Please read it first: issues listed there as known or accepted are not new findings.

> **Status: rewards are not set yet.** The owner will publish reward amounts on this page. Until then,
> reports are welcome and will be credited, but no payment is promised.

## How to report (privately)

1. Open GitHub's private form:
   **[Report a vulnerability](https://github.com/dwugamess-lab/ton-escrow/security/advisories/new)**
   (needs a free GitHub account). Only you and the Twinseal maintainers can see the report.
2. Include:
   - what goes wrong and who loses what (item, GRAM, or access);
   - the contract(s) and message(s) involved, or the app screen;
   - steps to reproduce, ideally a failing test in `tests/` (Jest + TON Sandbox, `npm test`);
   - a GRAM or TON address if you want to be credited by address, and the name to credit.
3. **Do not** post the issue in public (GitHub issues, Telegram, X) until it is fixed and we agree to publish.

Never send anyone your recovery words. Twinseal will never ask for them, and never messages you first.

Non-security bugs (wording, layout, a broken button) go to ordinary
[GitHub issues](https://github.com/dwugamess-lab/ton-escrow/issues).

## In scope

| Target | Where |
|---|---|
| Smart contracts: registry, Sale (listing), Offer, Deal (private deal) | `contracts/*.tact` |
| Live mainnet registry and the trades it creates | `EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3` |
| The Mini App, where it can make a user sign something they did not mean to (wrong item, wrong amount, wrong address, a fake trade shown as genuine) | `app/`, https://app.twinseal.app (and the old address https://twinseal.pages.dev) |

## What counts

Most serious first:

- **Theft:** anyone other than the rightful party gets an item or GRAM held by a trade.
- **Lockup:** an item or GRAM in a trade can no longer be returned or delivered to its rightful owner.
- **Admin overreach:** the registry owner (a 2-of-3 multisig) can take or move assets held by a trade, or go
  past the hard caps written into the contracts (3% fee, 10% royalty, 1 GRAM minimum private-deal fee).
- **Wrong terms:** a trade settles at a different price, fee, royalty or recipient than the one shown and signed.
- **App deception:** the app shows a trade, item or address as genuine when it is not, or sends a transaction
  that differs from the confirmation screen.
- **Drain of the keeper or fee wallets** by an outsider.

## What does not count

- Known or accepted issues in [SECURITY_REVIEW.md](SECURITY_REVIEW.md), for example R-4 (a seller can
  underpay their own fee by naming another collection; the app blocks such listings), R7-8 (an NFT sent with no
  notification), R7-9 (a non-standard NFT that never answers) and RT-4 (`zod` advisory).
- Gas costs, slow confirmations, or outages of TON, Telegram, toncenter, Cloudflare or a wallet app.
- Losses that need the victim's recovery words, a hacked phone, or the victim signing a transaction that the
  app clearly showed them.
- Fake bots, look-alike websites, phishing and social engineering (please still tell us about impostors).
- Testnet-only problems, the old paused registry `EQDgx_VvK8KsGBJ3w3safD1H8DPZp-uwK7gHbEanMwoW2_mR`, and items
  from collections that are not on the app's vetted list.
- Missing best-practice headers, clickjacking on pages with no actions, or reports from automated scanners with
  no working attack.
- Anything that needs a denial-of-service attack on Telegram, TON or our hosting.

## Rules for testing

- **Use your own trades and wallets.** Test on testnet or in the TON Sandbox (`npm test`) wherever you can.
  The testnet app is at https://dwugamess-lab.github.io/ton-escrow/.
- Never touch, block or front-run other people's trades on mainnet, and never move funds that are not yours.
- No spam, flooding or denial-of-service against the contracts, the app or its data services.
- Stop as soon as you have shown the problem, and report it straight away.
- Give us reasonable time to fix it before you talk about it in public.

We will not take action against anyone who follows these rules in good faith.

## What happens after you report

1. We confirm we have it.
2. We check it, and tell you whether it is valid and how serious we think it is.
3. If it is real, we can pause new trades through the multisig while we fix it. Note that the contracts
   cannot be upgraded: a fix means a new contract version, and open trades stay on the old one.
4. When it is fixed we publish a short note in SECURITY_REVIEW.md and credit you, unless you ask us not to.

Response times are not promised yet: Twinseal is run by a very small team.

## Rewards

To be set by the owner. No amounts are promised until they appear here.
