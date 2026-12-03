# Internal security review (pre-audit)

Date: 2026-12-03 · Scope: `contracts/*.tact` (about 600 lines, 4 contracts + shared code) · Compiler: Tact 1.6.13

**This is an internal review by the developer, not an independent audit.** It is meant to cut the
cost and time of an external audit, and to support a capped launch until one is done.

## Result

- 35 automated tests pass: 32 unit and attack tests, plus 3 invariant fuzzers that run
  360 random sequences of honest, mistaken and hostile actions (120 per trade type).
- One fund-handling issue was found and fixed (F-1 below). No open critical or high findings.
- Static analysis (Misti 0.x): 0 security findings; 63 gas-optimisation hints (low/medium "prefer
  `message()` over `send()`", "prefer `throwUnless`"). Left as-is for readability; can be applied
  before audit.

## Invariants checked by the fuzzers (after every random sequence)

1. The NFT always ends with the seller or a buyer, never stuck in a contract.
2. A closed trade contract keeps at most the 0.01 TON storage reserve.
3. The platform fee is charged exactly once, and only when a swap completes.
4. Sellers receive at least price minus fee minus royalty when their item is sold.
5. In a cancelled or expired deal, no party loses more than its own commitment plus gas.
6. Strangers can neither gain nor take anything.

## Threat model coverage

| # | Attack | Defence in code | Test |
|---|---|---|---|
| 1 | Fake NFT / wrong NFT sent to a trade | Only `sender() == cfg.nft` with `prevOwner == seller` activates; anything else is returned | Sale/Offer "returns a different NFT", fuzz `fakeNft` |
| 2 | Spoofed `OwnershipAssigned` from a wallet | Sender address check (enforced by the chain) | Sale "ignores spoofed ownership messages" |
| 3 | Under-payment | `value >= price + TRADE_GAS` before any action | Sale/Deal underpay tests |
| 4 | Half-finished swap | All checks first, then all sends in one action phase; payouts are non-bounceable so they cannot strand funds | Fuzz invariants 1-2 |
| 5 | Two buyers at once | First processed closes the sale; later ones fail and bounce | "cannot be bought twice" |
| 6 | Price raised under a buyer | `Buy.expectedPrice` / `DealPay.expectedPrice` must match | price-change tests |
| 7 | Replay / double settlement | `closed` and `deployed` one-shot flags | "cannot settle twice" |
| 8 | Fee rounding | Integer nanoton math, rounded down; fee + royalty < price enforced | fee assertions in every swap test |
| 9 | Malicious royalty | Royalty comes only from the admin's collection table, hard cap 10% | admin cap test |
| 10 | Terms changed mid-trade | Each trade snapshots fee, royalty, fee wallet and price cap at creation | "fees are snapshotted" |
| 11 | Refund to wrong wallet | Refunds go only to stored seller/buyer; anyone may trigger after expiry | Offer/Deal expiry tests |
| 12 | Stolen admin key | Hard caps (3% fee, 10% royalty, 1 TON min fee); admin cannot touch locked assets; two-step ownership transfer | admin tests |
| 13 | Storage-fee freeze | 0.01 TON reserve; trades are short-lived | invariant 2 |
| 14 | Fake trade contract claiming our registry | Only contracts that received `DeployChild` from the registry are `deployed`; others reject every action | "not deployed by the registry" |

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| F-1 | Low | Cancelling a listing whose NFT never arrived left the bounced 0.05 TON stuck in the closed contract | Fixed: `bounced` handler forwards it to the seller/buyer; covered by fuzz |
| F-2 | Info | An NFT sent to a trade contract with forward amount below ~0.02 TON cannot be auto-returned (we only spend the value that came with it, to prevent balance draining) | Accepted; the Mini App always attaches 0.05+ TON |
| F-3 | Info | A buyer can commit to an OTC deal and never pay; if the seller has not deposited either, nobody is penalised at expiry | Accepted by design: commitments only protect a side that actually deposited |
| F-4 | Info | The registry cannot verify on-chain that an NFT belongs to the collection the seller names. A false claim only changes our fee category; buyers are protected because the app verifies the NFT against the collection before showing it | Accepted; app-side check is mandatory |
| F-5 | Info | TON sent by mistake to the registry cannot be withdrawn (no withdraw function, on purpose) | Accepted |
| F-6 | Info | Leftover gas in a closed OTC deal goes to the seller (who funded creation); the buyer's unused gas is returned as a fixed 0.08 TON | Accepted |

## Audit round 1 (Claude + Gemini, 2026-12-04)

Two AI reviewers audited the code independently, compared findings, argued the fixes, and agreed
on the list below. This is still **not** an independent human audit.

| ID | Severity | Finding | Fix |
|---|---|---|---|
| R1-1 | Critical | Anyone can deploy the Sale/Offer/Deal code with hand-made data (`deployed = true`, own fee wallet); a shared link to it passed the app's check | App recomputes the address from `(registry, id, cfg)` and rejects mismatches. `cfg` is now immutable (Sale's current price moved to its own `price` field) |
| R1-2 | High | A lookalike collection that vouches for its own fake items showed as "Verified collection" | Only vetted collections (per-network allowlist in `app/src/config.ts`) are verified; everything else cannot be bought or paid for in the app |
| R1-3 | High | If the NFT transfer out of a closed trade bounced, the NFT stayed stuck and the buyer had already paid | Contracts record who the NFT is owed to; new `RescueNft` (anyone, closed contracts only) delivers it there |
| R1-4 | Medium | NFT sent with no or too little forward amount (or before deploy) could be stuck forever in a Deal/Offer | Failed returns are recorded (`strayReturnTo`); cancel/close then `RescueNft` returns it. Note: an NFT sent to an Offer with no notification at all has no known owner and stays unrecoverable |
| R1-5 | Medium | Deal "Pay" button worked before verification finished, and before the NFT was in escrow | Pay only when verified, `sellerDeposited`, and the NFT's on-chain owner is the deal |
| R1-6 | Medium | Deal buyer overpayment (0.05 TON on every app payment) went to the seller | Excess refunded immediately |
| R1-7 | Medium | Unfair Deal cancel rule (a buyer who paid lost his commitment to a seller who never deposited) | Before the deadline, the canceller forfeits only if the other side has deposited |
| R1-8 | Low | Fee/royalty category chosen by the caller-named collection | Collection stored in every trade; app requires it to equal the NFT's real collection and checks fee, royalty and royalty address |
| R1-9 | Low | Masterchain addresses could make settlement run out of gas | Registry accepts basechain addresses only |
| R1-10 | Low | Missing `deployed` check in CancelSale/CloseOffer; no gas floor on DealClose | Added |
| R1-11 | Ops | Keeper re-scanned from scratch each run (max ~1000 registry txs), so older expired trades were never auto-closed | Keeper state is cached between runs |

**Round 2** (fresh re-audit of the fixed code): one improvement accepted (`RescueNft` needs
0.07 TON so the NFT always gets at least 0.05 after fees). Gemini raised eight other points; on
checking, each was a misreading (for example the seller's own commitment refund read as a forfeit,
or send mode 64 read as "whole balance"), and Gemini confirmed the corrections. Its last open
concern (NFT return bouncing on Deal cancel/expiry) and its requested boundary checks are now
covered by tests. Gemini did not give a full sign-off; both reviewers agree an independent human
audit is required before mainnet.

Considered and rejected: paying out only after an NFT `excesses` confirmation (a malicious NFT
can fake it, and an honest failing one is covered by bounce + `RescueNft`).

## Not yet covered (do before mainnet)

- Test against the real Telegram username, number and gift NFT contracts (fork mainnet state in the
  Sandbox); TON APIs were not reachable from the build environment.
- Testnet beta with real wallets through the Mini App.
- External audit, or until then: per-trade cap (500 TON, already in code) + public bug bounty.
