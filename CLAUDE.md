# Twinseal (repo: ton-escrow) — instructions for Claude

Twinseal is a non-custodial escrow marketplace Mini App on TON (Telegram bot @TwinsealBot).
It is **live on mainnet** with real user money. Treat every change as if it could lose someone's GRAM.

## Project facts
- Contracts: `contracts/*.tact` (Tact 1.6.13). The mainnet registry is already deployed and owned by a
  2-of-3 multisig. Contract changes mean a redeploy and a new security review, so they are rare.
- App: `app/` (Vite + React + TON Connect). Mainnet app on Cloudflare Pages, testnet on GitHub Pages.
- Show the coin as **GRAM**, not TON, everywhere users see it.
- The brand must not be tied to TON (an Ethereum version comes later): no "Twinseal TON Escrow".
- Beta limits: 500 GRAM per trade, 0% fees + gas.
- Security notes and open items: `docs/SECURITY_REVIEW.md`. Read it before touching contracts.
- **Start of every session:** read `docs/HANDOVER.md` (what is live, accounts, loose ends, how the owner
  works) and `claude-tasks.json`.

## Hard limits (enforced by `.claude/hooks/guard.mjs`, not just asked)
You cannot, and must not try to work around:
- deploy or run admin scripts (`blueprint run`, `deployTestnet`, `keeper`, anything with `--mainnet`);
- read or write `.env` files, mnemonics, keys or secrets;
- edit `config/*.mainnet.json` or `contracts/*.tact` (unless the owner sets `TWINSEAL_ALLOW_CONTRACT_EDIT=1`);
- force-push, push to `main`, `git reset --hard`, `rm -rf`, or trigger GitHub workflows.
When a task needs one of these, stop and tell the owner the exact command to run themselves.

## How to work
1. **Big jobs: plan first, build later.** For anything bigger than a small fix, the first round only
   adds items to `claude-tasks.json`. Do not write code in that round.
2. **One item per round.** Pick the first item with `"done": false`, do only that, run its test.
3. **Never edit or delete other items' text.** Only flip `"done"` to `true`, and only after its
   `"test"` passes (normally `npm test` in the root, plus `cd app && npm run build` for app changes).
   Add a short `"note"` with what you did.
4. **Be ambitious.** Build the complete, polished version, including edge cases, loading and error
   states and clear wording, not the minimum that passes.
5. **Say "I don't know".** If the code, docs or chain data don't answer something, say so and ask.
   Never guess addresses, amounts, fees or contract behaviour.
6. **Broad, then narrow.** For design choices, list all reasonable options first, then compare the best 3.

7. **Security log.** Every PR that improves security also adds a dated, plain-English entry (Singapore date,
   newest first) to "Security updates" in `docs/SECURITY_REVIEW.md` and to the "Security updates" list in
   `site/index.html` (and the app's "Beta and safety" sheet when it applies). Facts only: never "audited" or
   "fully secure" unless true, and no details of a weakness until it is fixed.
8. **Public facts stay current, in the same PR.** If a change makes any public fact out of date, fix it in
   that same PR, so it is right the moment it merges: the website (`site/index.html`, including "Protects you
   today" / "Not done yet", the FAQ and numbers), the app's safety and Terms text, `README.md` and the security
   log. Typical facts: test count, real trade count (from the app's on-chain record, never guessed), supported
   items and collections, limits, fees, what is or isn't done yet.

## Handing steps to the owner
The owner does not code. When a step needs the owner (merge, deploy, secrets, wallets, settings):
- Do not give written instructions only. Open the actual web page in the owner's browser, highlight the
  exact button or field (e.g. a red outline), and tell them: "Click this."
- Say the purpose of each click in one plain sentence (what it does and why it is needed).
- One click at a time. After each click, check the page again before giving the next one.
- If the step can't be done on a page Claude can open (e.g. Telegram on their phone), say so and use a
  screenshot with the button marked instead.

## Examples of good work here
- Good user message: "Nothing was sent. Your wallet closed before signing. Try again." (plain, says
  what is known). Bad: "[TON_CONNECT_SDK_ERROR] BadRequestError…".
- Good amount display: `12.5 GRAM`. Bad: `12500000000 nanoTON` or `12.5 TON`.
- Good change: fix + new test in `tests/` that fails before and passes after (see PR #15, Telemint top-up).

## Advisor and model rules (apply to every project)
- If an advisor model is set, you MUST consult it: before choosing a plan or approach, when an error repeats or the cause is unclear, before marking any task done, and for anything involving payments, wallets, keys, smart contracts or user data. Do not skip it to save time or tokens.
- If the task touches payments, wallets, smart contracts or security and you are not running as Opus (or a stronger model), stop first and tell the owner in plain words: "This is high-risk work. Please type /model opus before I continue."
- The owner is not a coder. Explain decisions in plain, simple English.
- When the owner says "spar" or "brainstorm": this must be run by Opus. If you are not Opus, stop and say "Sparring needs Opus. Please type /model opus first." If an advisor is set, also consult it at every step where proposals are judged.
