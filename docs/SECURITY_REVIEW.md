# Internal security review (pre-audit)

Date: 2026-12-03, last updated 2026-12-16 (whole-system review finished) · Scope: `contracts/*.tact` (about 600 lines, 4 contracts + shared code) · Compiler: Tact 1.6.13

**This is an internal review by the developer, not an independent audit.** It combines free scanner
results, a TON audit checklist pass, seven rounds of review (the last by five AI systems: Claude, ChatGPT,
Gemini, Grok and DeepSeek), a mainnet smoke test and, in December 2026, a whole-system review of all code by eight
AI systems (Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity, Mistral and Meta AI). It is meant to cut the cost and time of a professional
audit, and to support a capped beta until one is done. A professional audit is planned before the beta limits go up.

## Security updates

Every change that makes Twinseal safer, by day, newest first. Dates are Singapore time (UTC+8), the day the
change went live. Days with no security change are left out. Each entry is short; the full details are in the
sections further down. Rules for this log: only facts, nothing called "audited" or "fully secure", and no details
of a weakness until it is fixed. Twinseal's contracts have **not** had a professional audit yet.

### 19 Dec 2026
- **Website on its own database.** The website's visitor and .ton-check counters moved to a database of their own,
  apart from deal chat's, so heavy use of the website can't use up the chat's database. Numbers from before the
  move are carried over by the daily clean-up. Test: `tests/SiteVisits.spec.ts`.
- **Locked chat: the owner's early test history.** Each person's app re-checks the other person's whole list of
  device keys under today's rules. The only lists made before those rules (the device-removal limits from the
  14-16 Dec review, and wallet approvals naming the old address twinseal.pages.dev from before the 17 Dec move)
  are the owner's 4 test wallets, which had locked chat early; they stopped with a safety warning. Their history
  up to the point already posted on the blockchain in daily key check #1 (18 Dec 2026) is now replayed without
  those two later rules, and nothing else: the exact wallets and the last step of each are written in the code
  (`LEGACY_HISTORY` in `app/src/e2ee/keylog.ts`), so anyone can compare them with check #1. Any newer step, and
  every other wallet, gets today's rules in full. Old-address approvals also count only if the wallet signed them
  before the move (tests in `tests/E2eePeer.spec.ts`).
- **Locked chat test copy closed.** The test copy of the app used during the phone tests (a preview address on
  twinseal.pages.dev) can no longer talk to the chat server: only the live app's addresses are allowed
  (`FRONTEND_ORIGINS` in `chat-server/wrangler.toml`, test in `tests/LockedChatSwitch.spec.ts`).

### 17 Dec 2026
- **Locked chat for everyone.** End-to-end encrypted deal chat ("locked chat", design in
  `docs/E2EE_CHAT_DESIGN.md`) is switched on for all users (server `E2EE = "1"`, app switch in
  `config/locked-chat.json`). Once both people in a chat turn it on with their wallets, new messages are sealed on
  their own devices and the server cannot read them. Device removals are 0.01 GRAM transactions from the person's
  own wallet to the fee wallet, and a daily fingerprint (Merkle root) of every wallet's key list is posted on the
  blockchain from a separate publisher wallet, so a swapped key can be caught. Tested on real devices (two Android
  phones, an iPhone, Telegram Web and Telegram Desktop, Tonkeeper and My Wallet; item 66) and read line by line by
  eight AIs until all agreed (item 67). **Not independently audited yet.** Older messages: from 4 Jan 2027 the
  server seals each chat's older messages to the people in it and deletes the readable copies; after that the
  owner deletes the server key (`MSG_KEY`). Until then, and in chats where someone has not turned locked chat on,
  the server can technically read messages. No forward secrecy, on purpose: chat history is dispute evidence.
- **App on its own address.** The app moved to https://app.twinseal.app, on the twinseal.app domain Twinseal owns;
  opening the old address https://twinseal.pages.dev forwards there. Wallets now sign chat sign-in proofs for
  app.twinseal.app, and the chat server accepts only that domain. The TON Connect file that wallets read stays on
  the old address so the domain's bot protection can never block a wallet from reading it.
- **App build tool updated.** Vite, the tool that builds the Mini App, moved to version 6.4, which fixes published
  problems in its developer server (they affected developers' computers, not the live app). GitHub's library
  warnings switched on yesterday were all checked; the remaining ones are in developer-only tools or wait for a fix
  from the library's makers, and are watched.

### 16 Dec 2026
- **Website on its own address.** The website moved to https://twinseal.app, a domain Twinseal owns (the app itself
  stays at twinseal.pages.dev for now). The old website address and www.twinseal.app forward there. On top of the
  existing overall limit, each visitor (by IP address) can now run at most 5 .ton checks per 10 seconds; faster
  requests are blocked for 10 seconds, so one visitor can't use up the check's blockchain lookups for everyone.
  Cloudflare's Bot Fight Mode is switched on for twinseal.app, which challenges known bad bots. The website's .ton
  check also has its own blockchain-service (toncenter) key now, separate from the one the app and deal chat use,
  so heavy use of the check can't use up the app's lookups. Tests: `tests/SiteCounter.spec.ts` ("own domain").
- **Helper bot's wallet words locked to the main branch.** The secret words of the mainnet helper bot's wallet now
  live only in a protected GitHub environment that only jobs from the main branch can use; the old copy that any
  job in the repository could read was deleted. The first run after the move opened the right wallet.
- **Code repository settings.** The main branch (the code the live app and helper bot run) is now protected: it
  can't be deleted or have its history rewritten, and every change must go through a pull request. GitHub's secret
  scanning with push protection (blocks a key or password from being pushed into the public code by mistake) and
  Dependabot alerts and security fixes for the libraries we use are switched on.
- **Helper bot watch.** After every run, the helper bot (which refunds expired offers and deals) now reports to an
  outside service. If its reports stop or a run fails, the owner gets an alert, so a stopped bot can't go unnoticed.
- **Whole-system review finished.** Eight AI systems (Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity, Mistral
  and Meta AI) read every line of the contracts, the Mini App, the chat server, the website, the helper bot and its
  scripts, and the GitHub jobs, in 25 parts, then checked how the parts work together (buying, selling, offers,
  private deals, chat, locked chat, the helper bot and the website end to end). Every part, and the final
  "whole picture" pass, was argued over until all eight agreed. This is an AI review, not a professional audit.
- **Helper bot (refunds after a deadline).** One unreadable offer or deal no longer stops the whole sweep; the bot's
  saved progress is checked and rebuilt from scratch every week; it waits for each transaction before the next; and
  it stops with a red error if the contract code it was built with is not exactly the code that is live.
- **GitHub jobs.** No job leaves a GitHub token on disk; jobs that hold a wallet's secret words or publish the app
  run only on the main branch, without install scripts; the app is built in one job and published from a fresh one
  that alone holds the hosting key, and only after its files are checked; security scanners are pinned to exact
  versions and checked against fingerprints kept in the code; a scanner that crashes or finishes without a report
  now turns the run red instead of passing quietly.
- **Accepting an offer.** The app reads the offer again just before you sign and stops if it was withdrawn or ran
  out, and no longer says "Sold" before the offer contract has paid. A sent message is only counted as delivered
  when the app can read it and it matches exactly what you signed.
- **Locked chat (still switched off except for testers).** Checks for removed devices and the daily key check now
  read only the wallet's own sends to the removal address (or the key publisher's posts to itself), so a flood of
  tiny transfers to someone's wallet can no longer stop their locked chats. The live app keeps locked chat off if
  either of its two safety addresses is missing, and the daily key job checks its network, its wallet and the last
  posted key list, and confirms each post landed.

### 15 Dec 2026
- **Eight-AI cross-check, part 22 (the locked-chat panel; locked chat is still switched off except for testers).**
  A locked message that failed to open during a short outage is opened again once the safety check clears, instead of
  staying on "Opening…". Overlapping start-up checks can no longer overwrite each other, and a damaged locked message
  now says so. The other person's device name only appears in "added a new phone" lines when it is one of the names
  the app itself gives (so a made-up name can't look like an instruction from Twinseal). Removing a lost device with
  your wallet now tells you when the 0.01 GRAM already went out, and a retry only asks for the free approval, not a
  second payment. Nothing can be sent through locked chat unless it is fully ready on this device.
- **Eight-AI cross-check, part 21 (the deal chat screen).** A chat whose item or address can't be read now shows a
  warning and turns Start escrow off instead of stopping the screen. Your own message no longer makes the app skip a
  message the other person sent at the same moment. Start escrow re-checks at the moment you tap that the proposal is
  still the newest and not expired and reads who holds the item again, and waits 3 seconds after any change of price, item, person or role. The "listed"
  price chip shows the exact listed price. Sending, reporting and blocking can't be doubled or undone by a slow
  answer, report errors show inside the report sheet, and the ownership check runs again when you come back to the
  app. Device approval checks the network and disconnects a wrong wallet, and the chat screen can only ask your wallet
  for a device removal (exact amount, address and comment). The banner now says "Chat messages can't move money".
- **Eight-AI cross-check, part 20 (deal chat core and the start of the chat screen).** Signing in to the deal chat
  no longer stops with an error when a saved wallet address can't be read, and the wallet window's listener is
  removed after each sign-in and device approval, and the app accepts only the wallet that just signed. If signing in had to disconnect your trading wallet, the message now
  says so. A "Proposal: 0 GRAM" chat line is no longer treated as a price, and an expired offer or deal card now says
  the GRAM or deposits are not yet returned instead of just "Expired".
- **Eight-AI cross-check, part 19 (Terms & Privacy, privacy notes, end of the alerts sheet).** The Terms' short
  version and privacy section now name everything the server keeps when you use them: the deal chat and also
  new-listing alerts and the daily sales recap. They now say that blocking the bot deletes alert settings only the next
  time the bot tries to send a list, not at once, and the device-storage list now includes the saved copy of the market list. The public
  "Gifted by" line of one gift can no longer show for a different item in chat, a gift's warning in Sell is checked
  again when the item's collection arrives late, a failed lookup of that line in chat is tried again, and the wallet
  privacy note no longer shows the previous wallet's findings after a wallet switch and checks the wallet again after
  10 minutes.
- **Eight-AI cross-check, part 18 (My trades, the on-chain record and new-listing alerts).** The on-chain record's
  "Recent sales" no longer counts a sale as delivered when the item can't be read; it says the delivery couldn't be
  re-checked. A private deal opened from a link by a wallet that is neither the seller nor the buyer is now shown
  for viewing only, never as "Buying" or "You paid" and never in that wallet's totals. Finish, Accept offer, Lock
  in a deal and the .ton re-check before paying now say "Nothing was sent" when a network read fails, instead of
  doing nothing; a failed item check in a deal keeps paying turned off. The alerts button says "Recap" (not "On")
  when only the daily recap is on, the bot name is checked before it goes into a link, and the alerts sheet always
  reloads your current settings when opened.
- **Eight-AI cross-check, part 17 (the Sell screens, the item picker and My trades).** Signature 2 of a new listing now
  locks the item only into the listing made in that same flow: listings of the item that already existed when you
  started are left out, and so is any listing whose creation time is unknown. If the app can't prepare signature 2
  on a busy network, it now says so (nothing is sent) instead of a button that does nothing. A .ton domain whose
  renewal and auction state can't be read can no longer be listed until a retry reads it, and an unreadable
  Telegram top-up is shown as unknown instead of zero. The "this gift's public page names people" note can't be
  skipped while it is still loading, or when the page can't be read. My trades drops late answers that belong to a wallet you switched away from,
  re-checks when a trade changes state, and one unreadable .ton domain no longer hides the others' renewal notes.
- **Eight-AI cross-check, part 16 (the market screen and the "check before you sign" sheet).** The sign sheet now
  shows "Twinseal-verified" only when the screen that built it has confirmed the item with its collection (an
  explicit yes/no, not the collection's name text), and the short sheets (change price, cancel, withdraw, commit)
  now also show the full address your wallet sends to. Only one wallet request can be opened at a time, so a quick
  double tap can't ask twice, and an older send can no longer overwrite the status of a newer one. After "Still
  waiting for the network", the app keeps checking until the wallet's own 5-minute deadline has passed, so a late
  confirmation still shows. A listing whose check failed because the network was busy is checked again on the next
  refresh (a few times), instead of keeping Buy off for the whole visit, and a failed domain or item lookup now
  says so instead of doing nothing.

### 14 Dec 2026
- **Eight-AI cross-check, more fixes.** On a busy day, new-listing alerts and the daily sales recap now read older
  pages of registry activity instead of skipping the listings and trades in between. One trade whose state the
  server can't read no longer stops the public trade counter and the daily sales recap for every other trade. A plain repeat of the same chat
  report on the same day is now accepted at once, without extra work for the server. On the website, the free .ton check now
  makes sure a domain's name really belongs to the item it shows, the daily write caps hold across every copy of
  the server code, a down chat server no longer slows the home page, and an auction that has ended is no
  longer shown as still running. Its answer pages are kept out of search engines, and its privacy line now says
  that the blockchain service it asks sees the name. After the AIs debated these fixes, the check now asks the TON DNS
  collection first which item holds a name, labels a confirmed copy as a copy, keeps its fair-use cap even when its
  database is down, shows raw addresses with more characters, spaces out its blockchain requests even when many
  checks arrive at once, and never treats a pasted wallet address as a name. In the app, a lost wallet connection
  never says "Nothing was sent" any more (the wallet may have signed), the market no longer quietly leaves out older
  trades when its history is long and says so if it can't read everything at once, an item that isn't set up yet is
  treated as unreadable, hidden or text-flipping characters are removed from item names, and test copies of the
  app built from other branches can no longer send trades. From the next part of the app: a name that looks like a
  Telegram username or number ("@name", "+888...") or a .ton name is only shown as real once Telegram's (or TON DNS's)
  own collection confirms the item (until then it says "(unverified)"), and anywhere else it
  is marked "not a Telegram username"; after you send, the app confirms the exact message you signed, not just the
  newest one from your wallet; the extra 1 GRAM some Telegram items need is only added for an item its Telegram
  collection confirms; and the Sell screen asks the collection itself before it calls an item verified.
  From part 14: the .ton renewal check refuses to let a buyer pay if any date it works with is unreadable or in the
  future; the market copy kept on your device can no longer make the app skip trades (if any saved trade can't be
  read back, or there are too many to keep, the app reads the whole history again); more kinds of invisible
  characters (such as Hangul fillers and hidden tag characters) are removed from names, and long names are never
  cut in the middle of an emoji; and the owner page warns if the owner or fee wallet on the chain differ from the
  ones the app was built for.
  From part 15: in "Make an offer", a slow answer for an earlier search can no longer put a different item under
  the price you typed, and a lookup that fails says so instead of "not a Telegram collectible"; an item page whose
  trade could not be read just now is shown as old data with Buy off; a trade the chain says was never set up can
  no longer make the market re-read the same history on every refresh; a new-listing link waits until the history
  is fully read before saying the listing is gone; refreshes asked for while one runs are no longer dropped; and the
  owner and deploy pages say they are for the team only.

### 13 Dec 2026
- **Whole-system review, eight-AI cross-check (in progress).** ChatGPT, Gemini, Grok, DeepSeek, Perplexity, Mistral
  and Meta AI are reading all the code line by line, in parts, with Claude; it is not finished yet. Fixed so far from
  their findings, each with a test: the one-time move of old (pre-locked-chat) messages never wipes a message it could
  not read, and only wipes the messages it actually copied; locked chat's "no plain message after a locked one" and
  "each locked message only once" rules hold even for two messages sent at the same moment; a request sent in pieces
  without a size is read only up to the size limit; reports are checked against the daily limit first; the bot's /stop
  and "Stop alerts" always switch alerts off; and one bad listing can no longer stall new-listing alerts.
- **Whole-system review, part 1.** Everything that changed since the chat review (gifts, .ton domains, alerts,
  the .ton check, the visitor count, the faster market, locked chat's links to the rest) was read again by Claude,
  together with the contracts, the helper bot and the GitHub jobs. Three things were fixed, each with a test;
  the eight-AI cross-check follows. See "Whole-system review (13 Dec 2026)" below.
- **Whole-system review, part 2 (Claude's line-by-line pass of all code).** Offers now check that an item's
  collection really confirms it before showing it as verified, so a copy that only claims to be a Telegram username,
  number, gift or .ton domain gets the "unverified" warning and the extra tick box. The sell flow locks an item only into
  the listing made in that same flow and shows the listing price on the lock step. In deal chat, Start escrow ignores
  proposals from removed devices or out of order, waits 3 seconds after the price changes, and warns when the price is
  above the listing. The free .ton check asks the TON DNS collection to confirm an item before calling it official, and
  stops writing counters once its limit is reached. The helper bot closes only offers and deals its registry really
  created, whatever its saved state says. A public status page keeps its count for 5 minutes. GitHub jobs: the hosting
  token reaches only the steps that need it; the scan jobs skip install scripts. New safety tip on the website and in
  chat: never send an item or GRAM by hand to an address someone gives you.
- **.ton sellers are reminded to renew.** A listing can't renew a .ton domain for its seller, and TON DNS lets anyone
  auction a domain whose yearly renewal is overdue. From 90 days before the renewal, My trades now asks the seller to
  cancel and list again (that renews it), and says plainly what happens otherwise. The listing screen says so too.
- **Fair use of the free .ton check.** The website now makes at most 40 fresh blockchain lookups a minute and 5,000 a
  day in total, so made-up names can't use up its blockchain service key. Answers already looked up are not limited.
  Only two counters are kept, never names or who asked.
- **Safer helper bot jobs.** The GitHub jobs that hold a wallet's secret words (the helper bot, the daily key check and
  the testnet deploy) now install libraries without running the libraries' own install scripts.

### 12 Dec 2026
- **Free .ton check on the website.** At twinseal-home.pages.dev/check anyone can type a .ton name, or paste an NFT
  address, and see facts read from the blockchain: whether the item is in the official TON DNS collection (with the
  official item code), who holds it now, its latest transfers and when its yearly renewal is due. A look-alike NFT
  from another collection is labelled "Not an official .ton domain". Every answer says what the check does not
  prove (that a person, a deal or a price is safe or fair); there are no price guesses or "safe" labels. The page
  is built on the server, so the website still runs no scripts; its security header now lets forms be sent only to
  the website itself (`form-action 'self'`, was `'none'`). Nothing about who checks what is logged.
  Tests: `tests/SiteCheck.spec.ts`.

### 11 Dec 2026
- **.ton domains, with a renewal check.** Only the official TON DNS collection (no owner, no royalty) is accepted.
  A domain must be renewed once a year or it can be auctioned away, so buying or paying is turned off when its
  renewal is less than 60 days away (or would be by a private deal's deadline), when it is in an auction, or when
  the date can't be read. This is checked when the item opens and again right before your wallet opens. Every
  sale renews a domain for a year, and who can edit it always moves with it (checked on the blockchain). See
  `docs/TON_DOMAINS.md`. (PR #74)
- **Privacy warnings in deal chat.** In a chat the other person sees only your wallet address, but a wallet is
  public. Telegram gifts can carry public "original details" ("Gifted by NAME to NAME", with both Telegram user
  ids) in their metadata and on their t.me/nft page, and a Telegram username, +888 number or .ton name in a wallet
  can be tied to its owner. Before someone lists a gift that shows such a line (or puts it in a private deal), the
  app now shows the exact line and asks them to confirm; a chat about that gift shows it too. The Chats screen
  looks once at what the chat wallet holds and, if it finds one of these, says so and suggests a separate wallet.
  The "Before you chat" sheet gained "Your wallet is public", shown once more to everyone. Read-only, app only:
  no contract or chat server change. (PR #76)
- **Deal chat server reviewed line by line.** Five AI systems (Claude, ChatGPT, Gemini, Grok, DeepSeek) argued
  over the code for five rounds until all five agreed. 30 problems were found and fixed, each with its own test
  (3 High, 15 Medium, 11 Low, 1 Info). Chat has no wallet and no keys, so none of them could move GRAM or items.
  See "Deal chat server review" below. (PR #54)
- **Free security scanners on every change.** Eight free scanners now check the chat server, the app, the keeper
  bot, the admin scripts, the website, the libraries we use and every commit ever made (looking for leaked keys),
  on every change and every Monday. Result: no new security problems. See "Free scanners on the chat server and
  app" below. (PR #55, #56)
- **Chat reads the blockchain more carefully.** A failed blockchain read is tried again, and is never treated as
  "this item doesn't exist". (PR #51)
- **Honest chat keeping time.** The "Before you chat" note now states the real rule: quiet chats are archived
  after 30 days and deleted one year after the last message. (PR #52)
- **Telegram gifts only after on-chain checks.** Each of the 95 gift collections was checked on the blockchain
  against six rules: made by Telegram's gift deployer, no owner who could change it, no royalty, items that
  nobody can edit, a known fixed item code, and Fragment's gift data. One collection was held back because it
  broke a strict rule. See `docs/GIFT_COLLECTIONS.md`. (PR #62, #65)
- **39 more gift collections, same six checks.** The top 100 gift collections on Getgems were checked on the
  blockchain the same way. All 39 new ones passed every rule; the 5 left out have prices above the 500 GRAM beta
  limit or were held back. 95 gift collections are now supported. (PR #71)
- **Gift pictures can't be swapped for something else.** A picture is shown only for vetted gift collections,
  from a link the app builds itself on Fragment's site. A link written inside an item's own data is never
  loaded. (PR #64)
- **No wasted top-up on gifts.** The extra GRAM that Telegram usernames need for a deposit is no longer added
  to gift deposits, so sellers don't lose up to about 1 GRAM. This was fixed before any gift could be listed.
  (PR #61)
- **New-listing alerts and daily sales recap built safety-first.** A listing is only announced after the
  blockchain confirms it is a genuine Twinseal listing of a real item. Item names come from the item's own
  on-chain name, never from text someone typed. Alerts are off until you turn them on, have a Stop button, and
  never contain a wallet address or a person's name. Only Telegram can send commands to the bot's server. See
  "New-listing alerts" below. (PR #66, #67, #68)
- **Scam warnings on the website.** "Chat can't move money" and "Twinseal staff never appear in your deal chat".
  (PR #57)

### 10 Dec 2026
- **Deal chat designed so it can't touch money.** The chat server has no wallet and no keys and never sends
  anything to the blockchain. Signing in needs Telegram's signed login plus a signature from your wallet. Only the
  buyer and the seller can open a chat, and who the seller is comes from the blockchain, not from what anyone
  types. (PR #43)
- **Chat safety stop.** If the seller no longer holds the item, the chat shows a red "Stopped" card and turns
  "Start escrow" off. It never turns on without a successful blockchain check. (PR #47)
- **No scam links in chat alerts.** Bot alerts about new messages never include the message text. Old chats are
  cleaned up on a schedule. (PR #48)
- **Chat opened to testers first.** Only two test accounts could use chat while the security review ran. It was
  opened to everyone on 11 Dec, after the review. (PR #50)

### 9 Dec 2026
- **Terms & Privacy in the app.** Plain words on who holds what (never Twinseal), what the 2-of-3 owner can and
  cannot do, the beta limits and risks, and that there is no professional audit yet. (PR #26)
- **Bug bounty page.** How to report a security bug privately, what is in scope and the testing rules. Reward
  amounts are not set yet. (PR #27, `docs/BUG_BOUNTY.md`)
- **Helper bot (keeper) live on mainnet.** It closes expired offers and private deals, so deposits go back even
  if nobody taps the refund button. It has its own separate wallet that can only pay gas: the contracts always
  send refunds to the people who deposited, never to the bot. (PR #31, #32)

### 8 Dec 2026
- **Safety guard for the AI that helps build Twinseal.** It is blocked by a program, not just asked, from
  deploying, running admin scripts, reading secrets or recovery words, changing the smart contracts or mainnet
  settings, and pushing straight to the live code. Every change goes through a pull request that the owner
  reviews and merges. (PR #21)

### 6 Dec 2026
- **Security summary brought up to date:** mainnet status, the 2-of-3 multisig owner and the mainnet smoke
  test. This is the starting point of this log. (PR #17)
- **Clearer screens before you sign.** The item comes first, every amount is itemised, every address is labelled
  (Pay to, Goes to, You get, Buyer, Seller), and the button names the exact action. Lock and deposit screens show
  the item's address and the listing's full address. (PR #16, #18)

### 3 to 5 Dec 2026 (before this log)
- Free contract scanners (Misti, TSA), a TON audit checklist pass, seven review rounds (the last by five AI
  systems), invariant fuzzers, and the mainnet launch with a 2-of-3 multisig owner and a 500 GRAM limit per
  trade. Details in the sections below. (PR #3 to #15)

**Adding to this log:** every pull request that improves security adds a dated entry here (and on the website's
"Security updates" list, and in the app's "Beta and safety" sheet when it applies), in plain words and with the
same rules as above.

## Result (as of Dec 6, 2026)

- **106 automated tests pass**: unit, attack, recovery, exploit-history and race-ordering tests, plus a test
  that runs Telegram's real username contract (copied from mainnet) against our listing contract.
- **3 invariant fuzzers** run 300 random sequences of honest, mistaken and hostile actions per trade type
  (900 in total) and check the rules in "Invariants checked by the fuzzers" after every one. They pass.
- **Seven review rounds.** Every finding rated High or Medium is fixed. Round 7 (five AI systems) ended with all
  five agreeing on the final code. Accepted low-risk limitations are listed with each round below; R-4 (below)
  is the one Low item still open on-chain, and the app blocks it.
- **Compiler:** Tact 1.6.13, still the latest release (checked Dec 6, 2026).

## Mainnet status (Dec 6, 2026)

| Item | Status |
|---|---|
| Registry (current code, after round 7) | `EQB6U6IYcHaIbNFuFxgKVf2DTDhl-bEpk9akSyo69K0ni9W3`, deployed Dec 5, 2026 |
| Owner | 2-of-3 multisig `EQBDG1V9-vl19kRoapjwidMqgxMt7Bqm18tEMpjDVzjdfqhr` (three separate signer wallets) |
| Fee wallet | Separate wallet `UQA9glRQICLj3BXhg82VIPIs2GoKqXbPTeyNIu3C_DQi84MW` |
| Limits | 500 GRAM per trade; 0% fees during the beta (set by multisig order #2) |
| Earlier registry | `EQDgx_VvK8KsGBJ3w3safD1H8DPZp-uwK7gHbEanMwoW2_mR` paused by multisig order #3. It never held a trade |
| App | `https://app.twinseal.app` (since 17 Dec 2026; `https://twinseal.pages.dev` forwards there), its own origin with nothing else published on it |

## Mainnet smoke test (Dec 5, 2026)

| ID | Severity | Finding | Status |
|---|---|---|---|
| S-1 | Medium (funds safe) | Telegram's username contract (Telemint) refuses any transfer that would leave the username holding less than 1 GRAM (error 206). @ajpmotos held 0.856 GRAM, so the app's standard 0.15 GRAM deposit would bounce. The wallet showed "Transaction verification failed". No GRAM or NFT was lost: the transfer would simply be refused | Fixed in the app (PR #15): before any deposit the app adds the missing amount (capped at 1 GRAM, shown on the confirmation screen); it stays inside the username and goes to the buyer. A test runs Telegram's real contract code: refused at 0.15, live with the top-up, then sold and delivered. Contracts unchanged |
| S-2 | Low (UX) | A price typed as ".2" was rejected with an unclear message | Fixed (PR #15) |
| S-3 | Low (UX) | A wallet error reached the screen as raw text ("[TON_CONNECT_SDK_ERROR] BadRequestError…") | Fixed in the redesign (PR #16): plain-language messages that say only what is known (nothing was sent / sent and waiting / confirmed / not sure) |

## Automated scanners (free)

Both run on every contract change through `.github/workflows/security-scan.yml`.
The deal chat server and the app have their own free scanners (CodeQL, Semgrep and more): see "Free scanners on the chat server and app" at the end.

| Tool | What it does | Result |
|---|---|---|
| Misti 0.9 (nowarp), all detectors, with Souffle | Static analysis of the Tact source, 40+ TON-specific detectors | 0 security findings. 88 gas or style hints ("use `message()`", "use `throwUnless`", condition order). `UnboundMap` on `collections` is a false positive: only the owner adds entries and `RemoveCollection` deletes them. |
| TSA 0.5.3 (tonsec.dev) | Symbolic execution of the compiled TVM code of all 4 contracts, looking for runtime crashes (overflows, cell under/overflow). Run twice: with arbitrary storage, and with real live storage from the Sandbox (`scripts/tsaData.ts`) | **Live storage: no real issues.** Every result is an intended rejection: our own `require` checks, exit 130 (unknown message), exit 9 (malformed or truncated message body) and exit 11 (external messages, which the contracts refuse). Arbitrary storage also gives exit 5 (value too large to store) in `STU`/`STGRAMS`; these need storage values the contracts can never write (e.g. a stored amount near 2^120 nanoTON), so they are false positives. Limitation: live-storage runs start from freshly opened trades, not from every later state; the fuzzers cover those |

## Checklist review

Checked against the Certora TON audit guide (Nov 2026) and the arXiv TON audit checklist
(2509.10823). Items that do not apply: external messages, signatures, seqno replay, upgrades
(no `SETCODE`), randomness, jettons.

| Checklist item | How the contracts handle it |
|---|---|
| Sender authentication | NFT messages accepted only from `cfg.nft`; admin only from `owner`; child admin only from `registry`; only the registry can mark a trade `deployed` |
| Notifications only when forward amount > 0 (Certora 4) | Was a gap: R-5. Fixed with `RetryDelivery` and `RescueStray` |
| Non-atomic flows, failed downstream steps (Certora 6, 12, 13, 26) | Was a gap: a failed NFT transfer after payouts had no recovery (R-3). Fixed: recipient stored, `RetryDelivery` |
| Bounced messages, no double refund (Certora 11, 14) | Only NFT transfers are bounceable; payouts are not. `bounced` only forwards leftover gas from a closed contract and changes no accounting |
| Overlapping requests, races (arXiv 7-10) | One-shot `closed` flag; first message wins, later ones fail and bounce. Fuzzed |
| Attached value vs. fees (Certora 23, 27, 33) | Every entry checks value up front; payouts use mode 1; tests assert exact payouts |
| Mode 128 reachable only safely (Certora 25) | `refundRest` (mode 128 plus 0.01 TON reserve) runs only when a trade closes, and only to the stored buyer or seller |
| Return excess to sender (arXiv 23) | Was a gap in Deal: R-6. Fixed |
| Trailing data, cell parsing (Certora 28-30) | Tact-generated parsers; `forwardPayload` is `remaining` by standard |
| Unbounded data and loops (Certora 31-32, arXiv 20, 24) | No loops. One map, admin-only |
| Storage fees, freezing (Certora 34, arXiv 6) | A live listing loses about 0.002 TON a year to storage (measured over a simulated 10 years); 0.01 TON reserve kept on close |
| Privileged configuration (Certora 37) | Hard caps in code; trades snapshot their terms; two-step owner transfer. New admin power: `RescueStray`, limited to NFTs no trade owes anyone |
| Integer issues (arXiv 18) | Unsigned coins; fee + royalty < price enforced; rounds down |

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
| R-1 | High (app) | A scammer can deploy a collection and an item that confirm each other; the app showed any such item as "✓ Verified collection". In an OTC deal the victim would pay for a worthless NFT | Fixed: green check only for collections on our known list. Others show "Unlisted collection, check the address" and need an explicit confirmation before Buy or Pay |
| R-2 | Medium (app) | Deal "Pay" button was enabled while the item check was loading or had failed | Fixed: Pay stays disabled until the check succeeds, as on the Buy page |
| R-3 | Medium | If an NFT transfer fails after a swap, payouts have already gone out and the NFT stayed in the closed contract with no way out. The Sale did not even store the buyer | Fixed: every trade stores the NFT's recipient (`nftTo`); anyone can send `RetryDelivery`, which can only send the NFT to that recipient |
| R-4 | Low | A seller calling the registry directly can name a cheaper collection to pay a lower fee or no royalty | Still open on-chain (known as F-4). In the app, listings whose fee terms do not match the NFT's real collection cannot be bought. Only the seller can underpay their own fee, and fees are 0% during the beta. On-chain `get_static_data` check planned with the next contract version |
| R-5 | Low (found by us too; we rated it Medium) | An NFT sent without a forward amount (the default in many wallets) never notifies the contract. In a Deal or Offer it was stuck for good | Fixed: Deal records the seller as recipient on close, so `RetryDelivery` returns it. Offer and other strays: admin `RescueStray` through the registry, only for closed trades and never for an NFT a trade owes someone |
| R-6 | Low (found by us too) | An OTC buyer's overpayment went to the seller. The app itself always sent about 0.05 TON extra | Fixed: `buyerExtra` is tracked and always returned to the buyer |
| R-7 | Ops | The keeper bot scanned only the latest ~1,000 registry transactions per run | Fixed: it keeps its scan position between runs (GitHub Actions cache) and walks all older history over several runs |
| A-1 | Critical (app) | Anyone can deploy the Sale/Offer/Deal code with hand-made data (`deployed = true`, own fee wallet); a shared link to it passed `readVerified` | Fixed: trade `cfg` is immutable (Sale's current price has its own `price` field) and the app recomputes the address from `(registry, id, cfg)`, rejecting any mismatch |
| A-2 | High (app) | Unlisted collections could still be bought after ticking "I checked the address" | Changed: only vetted collections (per-network allowlist, repo variable `KNOWN_COLLECTIONS` for extra ones) can be bought or paid for; verification fails closed |
| A-3 | Medium (app) | Deal buyer could pay before the NFT was in escrow (ties up the buyer's TON until the deadline) | Fixed: Pay only when verified, `sellerDeposited`, and the NFT's on-chain owner is the deal |
| A-4 | Medium | Deal cancel rule: a buyer who paid lost his commitment to a seller who never deposited | Fixed: before the deadline the canceller forfeits only if the OTHER side has deposited |
| A-5 | Low | R-4 (fee category by named collection) | Narrowed: collection stored in every trade; app requires it to equal the NFT's real collection and checks fee, royalty and royalty address. On-chain `get_static_data` check still open (see R-4); planned with the next contract version |
| A-6 | Low | Masterchain addresses could make settlement run out of gas; no `deployed` check in CancelSale/CloseOffer; no gas floor on DealClose | Fixed |

## Audit round 4 (Claude + Gemini, Dec 4 2026): every remaining Low / Info item

| ID | Severity | Finding | Status |
|---|---|---|---|
| R4-1 | Low | Deprecated send mode name `SendPayGasSeparately` | Renamed to `SendPayFwdFeesSeparately` (same mode). `SendIgnoreErrors` kept on the final leftover sweep on purpose: without it a failed sweep would undo a settled trade |
| R4-2 | Low | CancelSale balance floor tight | Raised to NFT transfer + reserve + 0.03 TON (the app attaches 0.1) |
| R4-4 | Low | `bounced` used `nftTo!!` | Guarded: `closed && nftTo != null` |
| R4-5 | Low | Admin rescue could target a masterchain address; rescues not visible | Basechain destination required; every rescue emits a public log message |
| R4-6 | Low | DealClose 0.03 TON floor questioned | Kept (closing is paid from the deal's own balance); test closes the heaviest case at exactly 0.03 TON |
| R4-7 | Info | Single admin key, no timelock | Done on mainnet: the owner is a 2-of-3 multisig |
| R4-8 | Low | The app's toncenter key is in the public JS bundle | By design: `APP_TONCENTER_KEY` must be a separate, throwaway, rate-limited key (it is separate from the keeper's) |
| R4-10 | Low | Deploy job reused the keeper wallet secret | Uses `DEPLOYER_MNEMONIC` when set, else the keeper's |
| R4-11 | Info | GitHub Actions pinned by mutable tags | Every action pinned to a full commit SHA |
| R4-12 | Info | Security scan only on PRs | Also on push to `main` and weekly |
| R4-13 | Info | Deal links: malformed links gave no message; a genuine Sale/Offer address opened from a deal link was shown as a deal | Clear errors; deal links accept only deal contracts |
| C4-1 | Low | A third party's NFT sent to a Sale/Deal with too little value could end up with the seller | Below 0.03 TON the contract keeps the NFT and records its sender instead of attempting a return; cancel/close and `RetryDelivery` return it to that sender (also possible while the trade is open). A record therefore always means "we hold this sender's NFT", so it can never misdirect a later transfer |
| C4-2 | Info | Fee category still follows the caller-named collection on-chain (R-4) | Accepted: the app refuses any trade whose stored collection differs from the NFT's real one; an on-chain check would add async races and a fake NFT can lie anyway |

Rejected after checking: R4-3 (ChangePrice already returns gas), R4-9 (keeper rescans history on a cache miss, never skips), M4-1/M4-2 (covered by minimum-funding tests and keeper pacing), M4-3 (an Offer now returns or records a late `cfg.nft`; the admin path only remains for an NFT sent with no notification at all).

## Audit round 5 (Claude + Gemini, Dec 4 2026): tiniest possible flaws

Gemini read every file directly from the repository at the reviewed commit (verified by exact quotes).

| ID | Severity | Finding | Status |
|---|---|---|---|
| C5-1 | Low | An NFT sent to an open Offer with a tiny forward amount (0.001 TON, reproduced in the Sandbox) ran out of gas (exit -14): the NFT stayed in the offer with nothing recorded | Fixed: once a notification is confirmed to come from the trade's own NFT contract, the contract's balance pays its gas (`setGasLimit`); acceptance now works down to 0.0003 TON. Strangers cannot trigger this (tested) |
| C5-2 | Low (app) | Deal transaction texts still described the old cancel rule | Fixed wording: you lose your commitment only if the other side already deposited |
| R5-1 | Low (app) | A listing whose check failed once (network error) stayed unbuyable until a full page reload | Failed checks are re-run on every refresh |
| R5-2 | Low | A large Deal overpayment (e.g. a typo) waited until the deal ended | Overpayment above 0.1 TON is returned at once; smaller amounts with the final payout. (Gemini's proposed overflow cap was not needed: all the TON in existence fits in the field) |
| R5-3 | Low | Keeper marked a trade done right after sending a close, so a dropped close was never retried | A trade is marked done only after the next sweep reads it as closed on-chain |
| R5-4 | Info (app) | Some Telegram clients pass the start parameter only in the URL | `tgWebAppStartParam` (query or hash) is also read |
| R5-5 | Info (CI) | The Telegram-hosting CLI was fetched with `npx --yes` | Locked in `app/package-lock.json` with its integrity hash; no install scripts |

## Red-team brainstorm (Claude + Gemini, Dec 4 2026)

Each side listed attack ideas independently; every idea was checked against the code, and those that could be were reproduced in the Sandbox.

| ID | Severity | Attack | Status |
|---|---|---|---|
| RT-1 | **High (platform funds)** | **Keeper drain for profit:** create minimum-size offers (or deals) that expire in 1 hour; the keeper attaches 0.05 TON to close each, and that 0.05 went to the trade's owner. Reproduced: the attacker gained ~0.035 TON per cycle, repeatable until the keeper wallet is empty | Fixed: a third party closing an expired trade gets its attached TON back (minus the compute fee) as the first action. Keeper cost per close is now ~0.0014 TON and the attacker loses ~0.013 TON per cycle (tested) |
| RT-2 | Low (app) | **Poisoned data layer:** a faulty or malicious RPC could insert an arbitrary address into the market list (the scan trusted the reported destination) | Fixed: a listed address must equal the address of its deployed code+data, and every listed trade must pass the same registry/address recomputation as shared links |
| RT-3 | Low (app) | **Injected script** via a compromised dependency or page parameter | Content-Security-Policy: only the app's own bundle and Telegram's official script may run (checked in a headless browser: the app and the wallet dialog work) |
| RT-4 | Info | `zod` (inside `@ton/ton`) has a memory-exhaustion advisory with no fixed 3.x release; worst case a malicious RPC freezes the user's own tab | Accepted; revisit when `@ton/ton` updates |
| RT-5 | Info (ops) | Lookalike Telegram bots, cloned Mini Apps and fake TON Connect manifests (social engineering) | Not fixable in code. Publish the official bot, app URL and registry address in one place; wallets show the real domain when signing |
| RT-6..10 | Info | Gemini's remaining ideas (RPC lag hiding listings, cross-contract Offer-vs-Sale races, keeper history starvation under spam, collection getters that stall, environment misconfiguration) | Already handled: fail-closed checks with retry, each trade contract enforces its own state, keeper persists gaps, getters wrapped in try/catch, deploy script refuses mismatched registry/network |

## Exploit history replay (2016-2026)

Rule set by the developer: **an attack method that has already been used elsewhere must not work on Twinseal.** Claude and Gemini each built an independent catalogue of exploit classes from the last ten years (Gemini: 22 classes), merged them, and every class that can apply to a TON NFT escrow is replayed as an attack test in `tests/ExploitHistory.spec.ts` (plus the existing recovery and fuzz suites). All attacks fail.

| Class (real incidents) | Applies? | How Twinseal is tested / protected |
|---|---|---|
| Re-entrancy / double spend (The DAO 2016, Curve-Vyper 2023) | Yes (async form) | Two buyers racing one listing: one wins, the other is refunded; a deal can't be paid twice. State is closed before any payout |
| Missing access control (Parity 2017, Poly Network 2021, Gondi 2026) | Yes | Every state-changing message from a stranger is refused (cancel, reprice, close early, retry, rescue, DeployChild, all admin messages) |
| Ownership takeover / re-initialisation (Parity 2017, Nomad 2022) | Yes | Two-step owner transfer only; replayed DeployChild refused; attacker-deployed copies are not ours (app recomputes address + registry) |
| Counterfeit contract with genuine code (TAC TON bridge 2026, fake TON deposits 2023) | Yes | Counterfeit NFT with the real NFT code cannot fake a deposit or acceptance (contracts check the exact NFT address, not its code); hand-made notifications ignored |
| Zero / edge inputs (Treasure 2022) | Yes | Zero and below-minimum prices, zero/oversized durations, `expectedPrice 0`, underpayment: all refused |
| Integer overflow / truncation (BEC 2018, Cetus 2025) | Yes | Fee + royalty + seller share never exceed the price at any price (rounding loses at most a few nanoton); absurd prices cannot overflow |
| Stale orders after price change (Treasure/OpenSea 2022) | Yes | A buy at the old price is refused and refunded |
| Old contracts still live after migration (OpenSea 2022, Magic Eden 2026) | Yes | A paused registry takes no new trades while its existing trades stay safe and cancellable. **Action: pause retired registries** with `scripts/pauseRegistry.ts` (owner wallet) |
| Gas/refund extraction (Twinseal RT-1) | Yes | Third-party closer gets only its own gas back; the trade owner gains nothing |
| Failed transfers stranding assets (async bounces) | Yes | Recovery suite: retry delivery to the recorded recipient only |
| Spoofed bounces / external-message replay (Wormhole 2022, TON 2023) | Yes | A message that only looks like a bounce changes nothing; no external messages are accepted at all |
| Donation attacks (ERC4626 inflation 2022-23) | Yes | Unsolicited TON changes no payout |
| Storage-rent freeze (TON) | Yes | A listing left open 5 years can still be bought |
| Admin-key abuse (Beanstalk 2022, Bybit 2025, Drift/Kelp 2026) | Yes | Owner cannot exceed hard caps, cannot move escrowed NFTs, and fee changes never touch existing trades. Mainnet owner is a 2-of-3 multisig |
| Address poisoning (2023-2025) | Yes (app) | Fixed: the confirmation screen and the deal-creation text show the **full** address, never the shortened first/last characters that look-alike addresses imitate |
| RPC/indexer poisoning | Yes (app) | Listings bound to their deployed code+data and recomputed address; checks fail closed |
| Front-end / npm supply chain (BadgerDAO 2021, Ledger Connect Kit 2023, Bybit UI 2025) | Yes (app/CI) | Lockfiles with integrity hashes, actions pinned to SHAs, CSP; `npm audit`: one advisory in `zod` (no fix available, accepted) |
| Phishing clones / lookalike bots (Getgems drainers 2024-2026) | Yes (ops) | Not fixable in code: publish the official bot, app URL and registry address; keep the bot token and GitHub account behind 2FA |
| Compiler bugs (Vyper 2023) | Watch | Tact 1.6.13 is still the latest release (checked Dec 6, 2026); re-check advisories before every upgrade |
| Editable NFT content bait-and-switch (mutable-metadata swaps 2021-2023; editable TON items) | Yes, by policy (found by Gemini) | Escrow trades the NFT's address, not its content: an item whose editor can change its content during a trade is a bait-and-switch risk. **Policy: only collections whose items cannot be edited may be added to the vetted list** (`KNOWN_COLLECTIONS`); check each collection's item code before adding it. One deliberate exception (11 Dec 2026): .ton domains, whose traded value is the domain name, which can never change; the owner can only edit where it points, nobody can while it is in escrow, and the editor is always the owner (`docs/TON_DOMAINS.md`) |
| Shared web origin (Telegram Mini App WebView storage on a shared origin) | Yes (ops, found by Gemini) | The app is served from `dwugamess-lab.github.io`, an origin shared by every GitHub Pages site on that account, so any other page published there could read the TON Connect session stored by the app. Done: the app is served from `twinseal.pages.dev`, its own origin, with nothing else published on it |
| Oracle/flash-loan manipulation, bridges, signature replay, upgradeable proxies, weak entropy, governance votes, unbounded loops | No | Twinseal has no oracle, pool, loan, bridge, signatures, upgrade path, randomness, voting or loops over user data |



## Audit round 6 (app and settings changes after round 5)

Scope: the owner page (`?admin=pause`), GRAM wording, the live price cap, the redeployed testnet registry with owner and fee wallet `0QBWgd…7hrS`, and a wider pass over the app. Contracts are unchanged. Reviewed by Claude and Gemini.

| ID | Severity | Finding | Status |
|---|---|---|---|
| R6-1 | Medium | The price cap can be set to any value, including 0 (no cap), with no warning; a social-engineered owner could sign it without noticing. The owner page also sent this action without the full-address confirmation screen (Gemini wrongly assumed it used one) | Fixed: the change goes through the confirmation screen, showing the old and new cap. There is a loud warning when removing the cap or raising it more than 10 times. The cap box starts empty instead of pre-filled. The contract still accepts any value: raising the cap cannot move anyone's funds, so a contract change and new deploy was not worth it. The real protection is a multisig owner on mainnet |
| R6-2 | Low | Price inputs accepted negative numbers and values below the minimum or above the cap; the wallet signed and the contract refused | Fixed: `parsePrice` accepts digits and a dot only, up to 9 decimals, within the contract's amount range, no less than the 0.1 minimum and no more than the live cap. A comma gets a clear message |
| R6-3 | Low | Name confusion: GRAM (the native coin, formerly Toncoin) versus an unrelated GRAM jetton | Fixed: the confirmation screen says amounts are the native coin of the TON network, never a GRAM token or jetton. Contracts only ever take the native coin |
| R6-4 | Low (ops) | Owner = fee wallet = everyday hot wallet on testnet | Done on mainnet: multisig owner and a separate fee wallet |
| R6-5 | Info | Old testnet registries (owner `…ha_a`) are unpaused | Checked on-chain: all five have `nextId 0` (no trades ever), hold only test coins, and the app ignores them. Links to them show "not genuine" (fails closed) |
| R6-6 | Info | Keeper after the registry change | Checked in the run log: no `REGISTRY` repository variable is set, so the keeper follows `config/registry.testnet.json` (the new registry). GitHub's scheduled runs can lag by an hour or more; anyone can still close an expired trade themselves |
| R6-7 | Info | Oversized cap input (beyond the contract's amount range) threw an error in the page | Fixed by `parseGram` |

## Audit round 7: five-AI review (Claude, ChatGPT, Grok, DeepSeek, Gemini), Dec 2026

Scope: all four contracts and the shared code. ChatGPT, Grok and DeepSeek each reviewed the source on their own. Every finding was then sent to all the other reviewers, and each fix was argued over until all five agreed. Claude ran the review and did not accept a fix just because a majority liked it. Three rounds of argument: final verdict **AGREE ALL from all five** on commit `22c0445`.

For each race fix, a test was written that sets up the exact message order on a chain with no queued messages. Each one was checked to fail on the commit before the fix and pass after it.

| ID | Severity | Finding | Status |
|---|---|---|---|
| R7-1 (ChatGPT H-01) | High | Someone other than the expected party sends the trade's NFT with a notification. The contract tries to send it back. If that return transfer fails, the NFT stays in the contract with no record of who sent it, so neither a retry nor an owner rescue can return it | Fixed: the return is marked (`RETURN_TAG` and a per-return sequence number in the queryId, with the contract itself as the response destination). A bounce with the matching mark records the sender, so a retry sends the NFT back to them. Tests for Sale, Deal, Offer and a finished trade |
| R7-2 (ChatGPT, sparring round 1) | High | Race: while a marked return could still bounce, a cancel, close or retry could send the NFT elsewhere first, and the bounce then recorded the wrong owner | Fixed: no path that can move the NFT runs while a return is unresolved (`returnPending()`). A return counts as resolved only on the NFT's own `Excesses` receipt for that exact return, or on its bounce. Elapsed time never counts, since TON gives no delivery deadline (a 1-hour fallback window was removed after ChatGPT, DeepSeek and Gemini objected). A seller can still cancel a listing during a pending return: the listing closes and the seller is refunded without touching the NFT |
| R7-3 (sparring) | Medium | A late receipt from an earlier return could clear the lock of a later one | Fixed: per-return sequence number. Worst-order test (receipt #1 delivered after bounce #2 was sent) fails on the old commit |
| R7-4 (ChatGPT A-02, DeepSeek) | Medium | The owner's stray rescue on an Offer could take the NFT while its return was still pending | Fixed: rescue refused while a return is pending |
| R7-5 (sparring) | Medium | A buyer could pick the return mark as their own queryId to impersonate a return | Fixed: user queryIds that carry the mark are changed to 0 before any NFT transfer |
| R7-6 (DeepSeek B1) | Low | A bounce or receipt carrying very little value could run out of gas before recording | Fixed: `setGasLimit` in both handlers. Test with the minimum value |
| R7-7 (DeepSeek) | Info | Claims about late deposits and refused trade creation | Refuted with tests: nobody loses funds, and a refused `CreateDeal` bounces back minus gas |
| R7-8 (ChatGPT A-03) | Low | An NFT sent with no notification (`forward_amount = 0`) gives the contract no way to learn who sent it, so Sale and Deal deliver it to the recorded trade party and Offer leaves it for a logged owner rescue | Accepted as a documented limitation (agreed by all five). A contract cannot attribute a transfer it was never told about. The app always deposits with a notification and warns against manual transfers |
| R7-9 (DeepSeek) | Info | A non-standard item that never sends a receipt or a bounce leaves the return lock set for good: the trade can still be closed and refunded, but that NFT cannot be retried | Accepted: the sender chose to send an unexpected item, and no other party's assets are affected. Only allowlisted collections are offered in the app |

Result: 105 tests and 300 fuzz runs per contract pass. Testing also found duplicated test blocks in `FiveAiReview.spec.ts`; they were removed, which accounts for the earlier count of 109.

**What this is, and is not.** These are reviews by AI systems, guided by the developer. They are not a professional audit, and agreement among models does not prove the absence of bugs. A human audit is still planned before the beta's limits are raised.

## Deal chat server review: five-AI spar (Claude, ChatGPT, Gemini, Grok, DeepSeek), 11 Dec 2026

Scope: `chat-server/` (Cloudflare Worker `twinseal-chat`, D1) and the app's chat client (`app/src/chatCore.ts`, `app/src/ui/Chat.tsx`) at commit `58f440e`. Focus: login, who can read which chat, spam limits, data leaks. Claude read every line first and wrote 15 findings; the four other AIs got the full code and the findings, attacked it, and argued until they agreed. The chat server has no wallet and no keys and never sends anything to the blockchain, so **no finding could move GRAM or items**. Chat stayed limited to the testers list during the review. Tests: `tests/ChatServer.spec.ts`, section "security review 11 Dec 2026" (one test per attack).

| ID (found by) | Severity | Finding | Status |
|---|---|---|---|
| C1 (Claude, DeepSeek) | High | Telegram login data (valid 24 h) was sent in a header that Cloudflare's automatic request logs record, so anyone who could read the logs could act as that person in chat for a day | Fixed: request logs off (`invocation_logs = false`), login data moved to `Authorization: tma …` (a header Cloudflare hides), bot token removed from every error log |
| C2 (Claude, DeepSeek, Gemini, ChatGPT) | Medium | A wallet proof made a wallet move to the newest Telegram account at once. A proof tricked out of someone on a look-alike site (TON Connect cannot stop this) silently took over their chats | Fixed: a wallet already in use moves only after 24 h; the first account is told by the bot at once and stops it by confirming again ("Confirm again" in Chats, red notice in the app); the new account must confirm a second time after the wait. The move itself is one database transaction that re-checks the request (see C20) |
| C3 (Claude, ChatGPT, Gemini) | Medium | Anyone could start a chat with the owner of any username or number through the API (phishing at scale) | Fixed: new chats only from a genuine open Twinseal listing; `CHAT_ANY_ITEM = "1"` allows any item |
| C4 (Gemini, ChatGPT, DeepSeek) | Medium | A seller who sold or gave the item away kept writing to buyers as "the seller" (only the app's screen warned) | Fixed: before a seller's message the server checks the item is in their wallet, their own genuine open listing, a genuine open Twinseal deal between these two people, or already with this buyer (answer reused 2 min; a "no" 1 min). See C19, C26 |
| C5 (Claude, Grok, Gemini) | Medium | Spam limits were checked before the insert, so many requests at once got past them | Fixed: limits checked inside the insert itself; fixed-window counters for everything else |
| C6 (ChatGPT, Gemini, Grok) | Medium | Limits were per wallet, so one Telegram account could reset them by switching wallets; a blocked person could come back with a new wallet | Fixed: limits also per Telegram account (sign-in codes, chat opens, new chats, messages, history checks, at most 3 new wallets a day); a block also covers the Telegram account |
| C7 (Claude, Grok, Gemini, ChatGPT) | Medium | A failed blockchain read counted as an answer (a listed item's "seller" became the listing contract; a real item looked fake) | Fixed: a failed read answers "try again" (503) and nothing is saved |
| C8 (DeepSeek, Gemini, ChatGPT) | Medium | Blockchain lookups ran before any limit, so a loop could use up the toncenter allowance | Fixed: per-account limits first, cheap proof checks before the key lookup, and a global cap on toncenter requests (`MAX_CHAIN_READS_PER_MINUTE`, 120 a minute for everyone together, retries included; see C23, C28) |
| C9 (Gemini) | Medium | The chat list ran one database query per chat; D1's free plan allows 50 per request, so the list broke above ~45 chats. The history check had no bound | Fixed: one query for the list (newest 60 chats, see C25), message key imported once, the 20-second refresh decrypts only previews that changed, history check paged (500) and limited (10 an hour) |
| C10 (Claude) | Medium | Read ticks could be set for messages never delivered (`?after=` far ahead) | Fixed: only up to the last message actually returned, never backwards |
| C11 (ChatGPT) | Low | A report kept a chat forever (no limit), against the 1-year promise | Fixed: a report holds its chat at most 180 days (`REPORT_HOLD_DAYS`) |
| C12 (Claude) | Low | Hidden text-direction characters could disguise an address or a price; link check missed `ton://`, `tg://`, zero-width and full-width tricks; wallet addresses were not flagged | Fixed: such characters removed; better link check; addresses and `.ton` names flagged and the app warns "Never send GRAM straight to an address from chat" |
| C13 (Claude) | Low | Every person who opened the app got a database row, against the Privacy page | Fixed: a row only once a wallet is confirmed; old rows cleaned up |
| C14 (DeepSeek, ChatGPT) | Low | The hash chain was described as proof that nothing was removed; it cannot show deletion of the newest messages, and a database writer can rebuild it | Fixed: described as a tamper hint, not proof |
| C15 (Claude, test) | Low | Unblocking failed once the blocked person had switched wallets | Fixed |
| C16 (Claude) | Low | No request size limit | Fixed: 16 KB |
| C17 (Claude) | Info | Reports reached nobody; every call cost two requests (browser pre-check) | Fixed: optional secret `REPORTS_TO` (the owner's Telegram ID) gets a note without the chat text; pre-check cached 2 h |
| C18 (DeepSeek, round 3) | Medium | Loading a long chat (up to 500 messages, each decrypted) or a full chat list over and over had no limit of its own, so one account could burn the CPU and database allowance | Fixed (replaced in round 4 by C27): a load of more than 50 messages, or a list with more than 10 changed previews, counted against 60 an hour per Telegram account |
| C19 (ChatGPT, DeepSeek, round 3) | High | The new "seller still holds it" check (C4) trusted any contract with Twinseal's deal or offer code, so a former seller could deploy a hand-made copy naming themselves and keep writing as "the seller" | Fixed: a deal or offer counts only if the registry's own address for it matches (rebuilt from its data, like listings), it is for this item, and it names these two people (an offer: this buyer) |
| C20 (Grok, ChatGPT, round 3) | High | Wallet move (C2): if the first account confirmed again at the same moment the waiting account finished, both could end up linked, or the cancel could be lost | Fixed: the move is one transaction that only happens while the waiting request still exists and is old enough; afterwards the server reads back who holds the wallet and says "try again" if it lost |
| C21 (DeepSeek, round 3) | Low | A "busy" answer (C8) used up the person's one-time sign-in code | Fixed: the budget is booked before the code is used |
| C22 (Gemini, round 3) | Low | Blocks made by a wallet stayed forever after that wallet left chat | Fixed: removed by the daily clean-up a year after the blocking wallet is no longer linked to anyone (Terms say so) |
| C23 (Gemini, ChatGPT, round 3) | Medium | The global cap (C8) counted checks, but one check can make up to 4 blockchain reads, each tried up to 3 times: 40 checks could mean 480 toncenter requests | Fixed: the cap now counts toncenter requests. A check books all the reads it may make before it starts, and every retry books one more; when none is left the read stops and the person sees "try again" |
| C24 (Gemini, round 3) | Low | The block/unblock limit was per wallet, so switching wallets reset it | Fixed: per Telegram account |
| C25 (ChatGPT, rounds 3 and 4) | Low | The list shows the newest 60 chats (C9) and older ones were silently missing | Fixed: pages of 60, newest first; "Show older chats" in the app loads the next page (every chat exactly once, also when two chats changed in the same second) |
| C26 (Grok, DeepSeek, ChatGPT, round 4) | Medium | The seller check (C19) also accepted a closed deal still holding the item, and any genuine offer from this buyer, although an offer does not record who accepted it (a former seller could write while the item passed through someone else's sale to this buyer) | Fixed: only an open deal counts, and offers do not count (an offer holds the item only for the moment it passes it on to the buyer; checked in `contracts/offer.tact`) |
| C27 (DeepSeek, Gemini, ChatGPT, round 4) | Medium | The C18 limit only counted loads above a threshold, so a loop of loads just under it (50 messages, 10 previews) was never counted | Fixed: every load that decrypts more than 2 messages or previews counts them all against `MAX_DECRYPTS_PER_HOUR` (5000) per Telegram account; the usual refresh (0 to 2 new messages) stays free |
| C28 (ChatGPT, DeepSeek, Gemini, round 4) | Medium | A chat-open request booked 4 reads from everyone's budget before checking the item, so one account could use up the whole budget with made-up items (chat "busy" for everyone) | Fixed: text that is not an item address is refused first; one Telegram account may use at most 30 of the 120 reads a minute (`MAX_CHAIN_READS_PER_ACCOUNT_MINUTE`); reads a check books but does not make are given back, so the budget follows real toncenter requests |
| C29 (ChatGPT, round 5) | Medium | Retries of failed reads were booked only from everyone's budget, so one account whose checks kept failing could use far more than its 30 a minute | Fixed: every retry books one unit from the account's budget and from everyone's; refused if either is used up; retry units are never given back |
| C30 (DeepSeek, round 5) | Low | A load that started in the middle of a chat (`?after=` past unread messages) marked the skipped messages as read | Fixed: read ticks only move on from where that person had already read (or from the start) |

Rounds and final verdicts. Five rounds (10 to 11 Dec 2026). After each round the code was fixed and the other four AIs attacked the new code (the full code in rounds 1 to 3, the exact changes in rounds 4 and 5). Each AI was asked two questions: (a) is chat safe for the testers now, and (b) is it safe to open to everyone after the owner steps below.

| Round | (a) safe for testers now | (b) safe to open after the owner steps | What moved it |
|---|---|---|---|
| 2 | Grok yes; Gemini, ChatGPT, DeepSeek no | (not asked yet) | C9, C11, C14, C18 |
| 3 | Grok, Gemini, DeepSeek yes; ChatGPT no | Grok, Gemini yes; DeepSeek, ChatGPT no | C18 to C25 |
| 4 | Grok, Gemini, DeepSeek yes; ChatGPT no | Grok, Gemini yes; DeepSeek, ChatGPT no | C25 to C28 |
| 5 | **all five yes** (ChatGPT after C29) | **all five yes** (ChatGPT after C29) | C29, C30 |

Owner steps before (b): a separate toncenter API key used only by the chat server; Cloudflare Workers Paid plan ($5 a month); the `REPORTS_TO` secret; keep `CHAT_ANY_ITEM` off; keep the `TESTERS` list until the owner decides, then delete it. ChatGPT added: check that the reviewed commit is the one deployed.

Accepted risks (written down, not fixed):
- **Look-alike sites (TON Connect proof relay).** A fake site can still get a wallet to sign our sign-in code. Since C2 it needs two such signatures 24 hours apart, and the wallet's current account is warned in between. Chat can never move GRAM or items.
- **Not end-to-end encrypted** (until 17 Dec 2026; see locked chat in the security updates). Whoever runs the server (or has the database plus the `MSG_KEY` secret) can read messages that are not locked. The app says so.
- **24-hour Telegram login.** Telegram's signed login data stays valid 24 h (`INIT_DATA_MAX_AGE`). With logs off, the remaining places to steal it are the person's own device or Telegram itself.
- **Shared toncenter key.** The chat server uses the app's toncenter key, which is built into the public app, so anyone can use up its rate limit without our server. A separate key for the chat server is an owner step.
- **Free plan capacity.** Cloudflare's free plan (100,000 requests a day, 10 ms CPU per request, D1 limits) can be used up by someone with many Telegram accounts. Then chat stops until 00:00 UTC; trades are not affected. The $5 Workers Paid plan is recommended before opening chat to everyone.
- **Scam detection is a pattern match.** Someone can write an address in words. The app's warnings and Start escrow (which checks everything on the blockchain) are the real protection.
- **Short bursts.** Every limit counts in fixed time windows, so someone can use one window's allowance at its very end and the next one's at the start (up to twice the limit for a moment). The limits are set with that in mind.
- **Answers reused for 2 minutes.** After the item leaves the seller, they may still get messages out for up to 2 minutes (the check's answer is reused to save blockchain reads).

## Free scanners on the chat server and app, 11 Dec 2026

After the five-AI review above, every free scanner that fits this code was run on `chat-server/src` and `app/src` (24 TypeScript files), on the whole git history and on the three dependency lists. They now run on every change to `chat-server/`, `app/` or the workflows, and every Monday, through `.github/workflows/chat-security-scan.yml` (first run on commit `11a1d42`). Each job prints its findings into its log (never secret values) and does not fail the run, so a person sorts real problems from false alarms.

| Tool | What it checks | Result |
|---|---|---|
| CodeQL 2.27.6 (GitHub), `security-extended` + `security-and-quality` | How data moves from a request to risky places (injection, unsafe HTML, leaks, weak crypto, slow regular expressions); also the GitHub Actions files | 24 of 24 files read. **0 security findings.** 6 tidy-up notes (unused imports): 2 removed; 4 are in files the Tact compiler makes (`app/src/contracts/`), left as made. Workflows: 0 |
| Semgrep 1.189, community packs `default`, `javascript`, `typescript`, `react`, `nodejs`, `owasp-top-ten`, `cwe-top-25`, `jwt`, `xss`, `secrets`, `github-actions` | Known bad patterns | **0 in the chat server and app code.** 2 in the new workflow (the CodeQL step named by a version tag that can be moved): fixed, now pinned to the exact commit GitHub used |
| ESLint security rules (`eslint-plugin-security`, `no-unsanitized`, Microsoft SDL, React), lock file in `.github/security/` | Unsafe HTML, `eval`, unsafe regular expressions, weak random numbers, unsafe links | 16 warnings, all false alarms: 12 "object injection" (lookups with fixed keys, array positions or keys the code makes itself, e.g. `{ market: 'Market', … }[tab]`); 4 "unsafe regular expression" (every repeat is bounded or fixed-length, such as `\d{1,9}` or `([0-9a-f]{2})*`, so they run in linear time) |
| njsscan 1.0.2 (run once here; it skips TypeScript, so it read the compiled JavaScript) | Node.js security patterns | 2 false alarms: a constant named `TG_USERNAMES` (a collection address, not a login name) and `/^\d+$/` (linear) |
| Gitleaks 8.30.1 and TruffleHog 3.100.1 | Keys, tokens, passwords and recovery phrases in every commit ever made (the repository is public) | **0 in 137 commits on all branches.** Values are never printed, and TruffleHog does not try found keys against live services |
| npm audit and OSV-Scanner 2.7.1 | Known security holes in the libraries (`package-lock.json`, `app/package-lock.json`, `chat-server/package-lock.json`) | Chat server's own list: 0. **Shipped code:** only zod 3.25.76, inside `@ton/ton`, which the app and the chat server use to read toncenter's answers: GHSA-mrhx-c7xc-m3w5 (memory use while validating very large size-limited lists). Not reachable: `@ton/ton` has no size-limited lists, and the data comes from toncenter, not from people; there is no fixed zod 3. **Build and test tools only** (never reach users): vite 5 and esbuild (holes in the developer's local preview server), elliptic (part of the browser add-ons; checked: not in the built app), protobufjs, glob and jest (contract compiler and tests) |
| zizmor 1.33.1 | GitHub Actions safety | New workflow: clean. Older workflows, accepted as low: `deploy-pages.yml` gives the Pages permissions to both jobs instead of only the deploy job (testnet page only; a bad build step could change the uploaded files anyway, and the change can't be tried before merging); 6 checkouts leave GitHub's short-lived token in the work folder (it only leaks if that folder is uploaded, which none of them do); 1 note about a value that comes from GitHub's own deploy step |

### The rest of the code: keeper bot, admin scripts, website and contracts (11 Dec 2026)

The same workflow now also scans the keeper bot and admin scripts (`scripts/`, 8 files; the keeper's wallet recovery words are a GitHub secret it reads when it runs) and the website (`site/`). The whole git history, the libraries and the workflows were already covered above.

| Part | Scanners | Result |
|---|---|---|
| Keeper bot and admin scripts | CodeQL, Semgrep (11 packs), ESLint security rules, njsscan | **0 security findings.** ESLint: 6 "file name is not fixed" warnings, all false alarms (the keeper's state file comes from the workflow's own setting; the others are fixed names or a folder given by the person running the script). The recovery words are only turned into a key; no log line prints them |
| Website | CodeQL (it reads the page), Semgrep | **0 findings.** Its headers allow no scripts at all (`default-src 'none'`), no framing and no type guessing. Since 12 Dec 2026 forms may be sent only to the website itself (`form-action 'self'`), for the .ton check |
| Mini App page | Read by hand | Scripts may only come from the app itself and telegram.org (`script-src 'self' https://telegram.org` in `app/index.html`), so outside scripts cannot run. Extra headers would add little; framing must stay allowed because Telegram shows the app in a frame |
| Tact contracts | Misti 0.9 (all detectors) and TSA v0.5.3, on every contract change and every Monday | Last run 7 Dec on main: only gas and style hints from Misti, and only intended rejections from TSA (as in "Automated scanners (free)" above). No other free scanner reads Tact: CodeQL and Semgrep don't, TONScanner (research paper arXiv 2501.06459) reads only FunC and is an anonymous research download, so it was not run, and Trail of Bits' "TON vulnerability scanner" is a review checklist, not a program. Both defect lists were checked by hand instead: no randomness is used; fees multiply before dividing (`amount * bps / 10000`); payouts use `bounce: false`, so they cannot strand GRAM in a closed contract, and NFT transfers that bounce are handled (`bounced()` in Sale, Offer and Deal); an NFT's "you now own it" message is only trusted from the expected NFT (`ctx.sender == self.cfg.nft`); the FunC-only defects (true written as a positive number, a missing `impure`, a reused global name, a missing `end_parse`) cannot be written in Tact |

Result for the whole repository: **no new security problems** (chat server, app, keeper bot, scripts, website; contracts unchanged since their last scans). The scanners do not replace the line-by-line review above or a professional audit. Since 16 Dec 2026 GitHub's own Secret Protection (secret scanning with push protection, which stops a key from being pushed by mistake) and Dependabot alerts and security updates are switched on for the repository.

## New-listing alerts (item 39, 11 Dec 2026)

The chat server (Cloudflare Worker) can now send opt-in summaries of new listings from @TwinsealBot.
Like the chat, it has no wallet and no keys and only reads the blockchain. Code: `chat-server/src/listings.ts`;
tests: `tests/ListingAlerts.spec.ts`.

| Risk | What stops it |
|---|---|
| A fake or copied listing is advertised to many people | Listings come only from the registry's own deploy messages, with our Sale code at the address that code + data give. Before an item is shown: deployed, not closed, our registry, the address the registry derives, active (the item is inside), collection on `COLLECTIONS`, the item's `get_nft_data` names the listing as owner and the same collection, and the collection's `get_nft_address_by_index` confirms the item. Anything that can't be read is "try again", never "yes". |
| Scam text or links inside an alert | Names come only from the item's own `get_telemint_token_name`, through the same strict pattern as the app (`@name`, `+number`, `Gift #n`); anything else shows as "A Telegram gift" etc. Prices are numbers. Plain text, no formatting codes, link previews off. Buttons only point to `t.me/<bot>`. |
| Spamming people who never asked | Off by default. Only the Telegram account that asked (signed Telegram login) gets alerts, in its own chat with the bot. Turning on first sends a confirmation; if Telegram refuses (never started or blocked the bot), nothing is saved. If Telegram later says the person blocked the bot, their row is deleted. |
| Forged "Stop alerts" or commands | `/tg/webhook` accepts only calls carrying the webhook secret (HMAC of the bot token, never stored; compared in constant time). A tap only removes the tapper's own alerts. Private chats only. Replies limited to 10 an hour per account. |
| Taking over the bot's webhook from another service | The server sets the webhook only if the bot has none, or already points here. |
| Using up the free plan or the shared toncenter key | Each 15-minute run makes at most 45 outside requests (free plan: 50), counted in code for every read, retry and Telegram call; reads also come out of the shared per-minute toncenter budget. At most 6 listings checked and 150 people looked at per run; the rest wait for the next run. At most 2000 people can have alerts on (`MAX_LISTING_ALERT_USERS`). 20 changes an hour per account. |
| Kill switch | `CHAT_PAUSED = "1"` or `ALERTS = "0"`: no alerts are sent and nobody can turn them on (listings are still noted). |

Stored: Telegram user id, the chosen kinds, how often, max price, and two times; deleted when the person turns
alerts off, taps Stop alerts, sends /stop or blocks the bot. Listings (public blockchain data) are deleted after 7 days.

Accepted: a listing can sell between its check and the summary, so the message says "some may have sold already";
the app checks everything again when it is opened. If more than 50 registry transactions happen within 15 minutes,
some listings are skipped in alerts (logged); they still show on the Market.

### Daily sales recap (item 42, 11 Dec 2026)

Same server, same limits and the same switches (`CHAT_PAUSED`, `ALERTS`) as the listing alerts. Code: `chat-server/src/sales.ts`.

| Risk | What stops it |
|---|---|
| Fake "sales" to make the market look busy | Only trades the registry deployed (our code, at the address code + data give), with our registry and the derived address re-checked when read. Counted only when the server saw the trade open and then closed with the item sent to the buyer (listing bought, offer accepted, deal paid); trades that closed before the server saw them open are ignored. The item must be in an allowed collection that confirms it. Someone can still buy their own item from a second wallet: that is a real on-chain trade, and the recap counts it like the app's on-chain record does. |
| Exposing buyers or sellers | The message holds only item names (from the item's own on-chain name), prices and a total. No wallet, no Telegram name. |
| Spam / free plan | Off by default, confirmation first, deleted when the bot is blocked, Stop button and `/stop`. Open trades are re-read about once an hour, at most 8 a run, inside the 45-request budget. |

## Whole-system review (13 Dec 2026)

Scope: the whole system and how its parts connect, with the most attention on what changed since the deal chat
review of 11 Dec: Telegram gifts, .ton domains, new-listing alerts and the sales recap, the trade counter, the free
.ton check (`site/_worker.js`), the private visitor count, the market snapshot (PR #91), and where locked chat
touches the rest of the app and the chat server. The contracts have not changed since review round 7; they were
checked again against the new item types. Locked chat's own cryptography has its own review (item 67).
Reviewed by Claude at commit `0325bed`; the eight-AI cross-check (Claude, ChatGPT, Gemini, Grok, DeepSeek,
Perplexity, Mistral, Meta AI) followed: all code in 25 parts, then a "whole picture" pass over how the parts work
together, each argued over until all eight agreed (finished 16 Dec 2026). This is an AI review, not a professional audit.

| ID | Severity | Finding | Status |
|---|---|---|---|
| W-1 | Medium | A .ton domain locked in a listing can't be renewed by the listing contract, and TON DNS lets anyone start an auction for a domain whose yearly renewal is overdue. A domain left unsold in a listing for a year could be taken from its seller. Buyers were already protected (buying stops 60 days before the renewal) and the listing screen mentioned it once | Fixed: My trades reminds the seller from 90 days before ("Renew soon", then "Renew now", "Renewal overdue", "In an auction") with the Cancel listing button; the listing screen says a listing can't renew it. Tests: `tests/TonDomains.spec.ts` |
| W-2 | Low | The free .ton check had no limit of its own: anyone could send endless made-up names, each costing up to 5 blockchain requests with the website's key, and so slow the check and anything sharing that key | Fixed: at most 40 fresh lookups a minute and 5,000 a day for the whole site; cached answers unlimited; a plain "try again in a few minutes" page (not cached, not counted); counters hold no names. The chat server's daily clean-up deletes old day counters. Tests: `tests/SiteCheck.spec.ts`, `tests/SiteVisits.spec.ts` |
| W-3 | Low | GitHub jobs that hold a wallet's secret words (helper bot, daily key check, testnet deploy) ran libraries' own install scripts in the same job | Fixed: `npm ci --ignore-scripts` (checked: the contract build, ts-node and tsx all work without them). A test checks every such job, that no workflow runs fork code with secrets, and that every action is pinned to a commit. Test: `tests/WorkflowSafety.spec.ts` |
| W-4 | Info | The public trade counter counts any completed trade, so someone could raise it by trading with themselves (it costs network fees) | Accepted: the website already says "A start, not proof" and that the count includes our own test trades |
| W-5 | Info | The website's visitor and check counters share the chat server's database | Fixed 19 Dec 2026: the website has its own database (`twinseal-site`); the chat server only reads it for the owner's numbers |
| W-6 | High | Offers trusted the collection an item reports about itself (or the one a listing names): a copy claiming a vetted collection showed as "Twinseal-verified" on the offer confirm screen | Fixed: `confirmedCollection` asks the collection (`get_nft_address_by_index`); only a confirmed item is labelled verified, the offer uses the item's real collection, anything else gets the unverified tick box. Same for the deposit confirm screen. Test: `tests/OfferVerify.spec.ts` |
| W-7 | Medium | Sell step 4 could pick an older, unfinished listing of the same item (maybe at another price) and lock the item into it; the lock screen did not show the price | Fixed: only the listing with this flow's price, created after signature 1; "Listing price" line on every lock screen. Test: `tests/OfferVerify.spec.ts` |
| W-8 | Medium | Chat "Start escrow" used the newest proposal, which could change just before a tap, and also used proposals flagged as from a removed device or out of order (whose warnings were not shown on proposal cards) | Fixed: flagged proposals are never used and show their warning; the button waits 3 s after the price changes; buyers are warned when the price is above the listing. Test: `tests/OfferVerify.spec.ts` |
| W-9 | Medium | The .ton check trusted the indexer's collection and code fields, so a copy deployed with the DNS item code could be shown as "Official" | Fixed: the TON DNS collection must name the same item for its index, or the page shows an error, never "official". Test: `tests/SiteCheck.spec.ts` |
| W-10 | Medium | Over the lookup limit, the website still wrote two counter rows per request, so a flood could use up the shared database's daily write allowance | Fixed: once a limit is hit, that worker stops writing until the minute or day is over. Test: `tests/SiteCheck.spec.ts` |
| W-11 | Medium | The helper bot trusted its saved state file (restored from the GitHub cache) for which contracts to close; a poisoned cache could make it send close messages to other contracts or stop finding new offers | Fixed: it closes only a contract whose address it rebuilds from our registry and the terms the contract reports, and starts over if the saved position is ahead of the chain. Test: `tests/WorkflowSafety.spec.ts` |
| W-12 | Low | The Telegram hosting token was visible to the whole testnet deploy job, including the install and build; the scan jobs ran install scripts | Fixed: the token is given only to the two steps that use it; scans use `npm ci --ignore-scripts`. Test: `tests/WorkflowSafety.spec.ts` |
| W-13 | Low | `/health` on the chat server (no sign-in) counted old messages over the whole table on every call once the switch date is set | Fixed: kept for 5 minutes. Test: `tests/E2eeSession.spec.ts` |
| W-14 | Medium | Old-message move (switch-on day of locked chat): a message the server could not decrypt became "[could not be read]" and the original was then wiped; a message saved while the move ran could be wiped without a copy; one failing chat stopped the rest | Fixed: a chat with any unreadable message is left untouched, only the rows copied are wiped, each chat is tried on its own. Test: `tests/E2eeSession.spec.ts` (found by ChatGPT, DeepSeek, Perplexity, Gemini) |
| W-15 | Low | Chat server read a request body sent without a size in full before checking the 16 KB limit | Fixed: reading stops at the limit. Test: `tests/ChatServer.spec.ts` (found by ChatGPT, Gemini, DeepSeek, Perplexity) |
| W-16 | Low | Bot /stop and the Stop alerts button did nothing once a person hit the bot's hourly reply limit; /stop said "All Twinseal alerts are off" though chat message alerts continue | Fixed: stopping always happens, only the reply is limited; clearer wording. Test: `tests/ListingAlerts.spec.ts` (found by ChatGPT, Perplexity, DeepSeek) |
| W-17 | Medium | Locked chat (only on for test accounts): the "locked" mark and the per-device message counter were saved in a second step after the message, so two requests at the same moment could store a plain message after the first locked one, or the same locked message twice | Fixed: both rules are part of the same database statement as the message itself. Test: `tests/E2eeSession.spec.ts` (found by ChatGPT, Gemini, Perplexity) |
| W-18 | Low | A report on a locked chat ran its signature checks before the 20-a-day limit and could read a very long stretch of the chat | Fixed: limit first, and at most 201 rows are read. (found by Perplexity, ChatGPT) |
| W-19 | Low | New-listing alerts accepted item kinds like "toString" and then silently sent nothing | Fixed: only the four real kinds are accepted. Test: `tests/ListingAlerts.spec.ts` (found by Perplexity) |
| W-20 | Low | New-listing alerts: one listing row the checker could not handle stopped every later check in each run, so alerts could stall | Fixed: that one listing is dropped and the rest continue. Test: `tests/ListingAlerts.spec.ts` (found by Gemini, Perplexity) |
| W-21 | Low | New-listing alerts and the sales recap read only the newest 50 registry transactions per run, so on a busy stretch the listings and trades in between were skipped for good | Fixed: up to 4 older pages are read in the same run. Test: `tests/ListingAlerts.spec.ts` (found by ChatGPT, Gemini, Perplexity, DeepSeek) |
| W-22 | Low | The public trade counter and the daily sales recap stopped their whole run on any unexpected error from one trade, and that trade came first again on every later run, so both could stall for good | Fixed: such a trade counts as a failed try (counter) or is looked at again later (recap), and the rest go on. Test: `tests/ListingAlerts.spec.ts` (found by Meta AI) |
| W-23 | Low | A person who had already reported a chat that day could send the same report again and again, and each repeat still did the full report work before quietly not storing it | Fixed: a repeat that shares no messages is accepted straight away. A repeat that shares messages is still checked, because it may be new evidence. Test: `tests/E2eeSession.spec.ts` (found by Perplexity) |
| W-24 | Low | The free .ton check showed the domain name the lookup service gave for a pasted address without checking that the name belongs to that item | Fixed: the name must hash to the item's own index, which the official collection confirms; otherwise nothing is shown as official. Test: `tests/SiteCheck.spec.ts` (found by Gemini, Meta AI) |
| W-25 | Low | The website's daily write caps (visitor count and .ton checks) were remembered only inside each copy of the server code, so every new copy still wrote once after the cap | Fixed: the counters are read first, and nothing is written once a cap is reached, in any copy. Test: `tests/SiteVisits.spec.ts`, `tests/SiteCheck.spec.ts` (found by ChatGPT, DeepSeek, Perplexity, Mistral, Gemini, Meta AI) |
| W-26 | Low | When the chat server was down or slow, every home-page view waited up to 2 seconds for the trade count | Fixed: a failed answer is remembered for a minute. Test: `tests/SiteCounter.spec.ts` (found by Perplexity, Meta AI) |
| W-27 | Low | The free .ton check said a listed domain "was put there by" the wallet a sale contract names, but any contract can name anyone | Fixed: the line now says the contract claims it, and to trade only through a marketplace you know (found by Perplexity) |
| W-28 | Low | The free .ton check counter had the same gap as W-25 (each copy of the server code could write once after the daily cap), and its cap of 20,000 checks a day (2 writes each) left too little of the free plan's daily writes for deal chat, which shares the database | Fixed: read before writing, and the cap is now 5,000 checks a day. Test: `tests/SiteCheck.spec.ts` (found by ChatGPT, DeepSeek, Mistral, Perplexity) |
| W-29 | Low | The free .ton check still said "In a TON DNS auction" after the auction's end time had passed | Fixed: it now says the auction ended and is waiting to be closed. Test: `tests/SiteCheck.spec.ts` (found by Perplexity) |
| W-30 | Low | An impossible transfer date from the lookup service could make the whole check page fail | Fixed: such a transfer is left out. Test: `tests/SiteCheck.spec.ts` (found by DeepSeek, Perplexity) |
| W-31 | Low | Free .ton check answer pages could be picked up by search engines, so someone could get a page with a name of their choosing listed on this site | Fixed: answer pages now tell search engines not to index them; the empty form can still be found. Test: `tests/SiteCheck.spec.ts` (found by Meta AI) |
| W-32 | Low | The free .ton check said "We don't log what you check" without saying that the blockchain service it asks sees the name | Fixed: the line now says the name or address is looked up through toncenter.com, which sees it (found by Meta AI, DeepSeek, Perplexity, Mistral) |
| W-33 | Low | If the website's database could not be reached, the .ton check's fair-use cap let every lookup through | Fixed: each copy of the server code then keeps the same per-minute and per-day caps on its own (raised by ChatGPT, DeepSeek, Perplexity in the debate) |
| W-34 | Low-Medium | A name was looked up through the indexer, where an item copy that claims the TON DNS collection could take the real item's place (the check then only said it couldn't reach the service); a confirmed copy found by address was also shown as a connection problem | Fixed: the check asks the collection first which item holds the name and reads only that item; a copy the collection does not recognise is labelled "This is a copy, not the real domain" (Mistral, Perplexity) |
| W-35 | Low | An official answer whose renewal date could not be read said "try again" but was cached for 5 minutes | Fixed: such answers are no longer cached (Perplexity) |
| W-36 | Low | Raw "0:..." addresses were shortened to 6 + 6 characters, which a look-alike address can match | Fixed: raw addresses keep 8 + 8 characters (Perplexity) |
| W-37 | Info | A 48-letter name in capitals was not also tried as a name (reverted in W-38); the address reader did not check that its root cell exists (it already failed safely); the privacy line did not mention browser history | Fixed (Gemini, DeepSeek, Mistral) |
| W-38 | Low-Medium | Each lookup spaced its own toncenter requests, so many fresh lookups at the same moment went out together and could hit the service's speed limit; W-37's "48 capitals as a name" also let a real mixed-case address fall back to a .ton name lookup | Fixed: one shared spacing per worker copy (queued, "try again" if the wait would pass 8 s); only all-lowercase 48-letter input is tried as a name, and the page then says "No NFT has the address you typed, so this is the .ton name spelled the same way" (ChatGPT, DeepSeek, debate round 2). Also: an owner field the check can't read is now an error instead of "Nobody holds it", and a copied item's collection line says "claims to be in" (Perplexity). A refused call no longer pushes the queue back for others (Perplexity, round 3) |
| W-39 | Low-Medium | A wallet error caused by a lost connection or a timeout was matched by its words, so text like "cancel" or "invalid" in it could show "Nothing was sent" even though the wallet may already have signed (a user could then pay twice) | Fixed: the app now judges a wallet error only by its type, never by the words in it. Only a refusal the wallet itself reports (declined, bad request, not connected) says "Nothing was sent"; anything else, including a lost connection or timeout, and any other wallet error answer (even "not enough GRAM") says "We couldn't confirm whether this was sent. Check My trades before trying again". The owner page no longer shows "Not sent" for every error (ChatGPT, DeepSeek, Perplexity, Mistral, Meta AI; tightened after ChatGPT's debate round) |
| W-40 | Low-Medium | The market read at most 500 registry transactions, and a long gap since the last visit was then skipped for good, so older trades could quietly disappear from the market and My trades (the contracts and funds were never affected) | Fixed: each scan reads what is new first, then carries on with any older stretch it could not finish, remembered on the device, so a long history is read over a few refreshes and nothing is skipped. The app says when it is still reading older trades. A short answer from a node without full history no longer counts as "read everything" (all eight AIs; resumable after ChatGPT's debate round) |
| W-41 | Low | The app read an NFT's owner without checking that the item was set up | Fixed: an item that isn't set up yet is treated as unreadable (ChatGPT, Gemini, Perplexity). Also: if the app's one-time check of the genuine contract codes ever failed, it stayed failed until a reload; it now tries again (Meta AI) |
| W-42 | Low | Item names from metadata kept invisible and text-direction characters, which can visually reorder a name | Fixed: those characters are removed before a name is shown (Gemini, Perplexity) |
| W-43 | Medium | Every pushed branch gets a Cloudflare preview of the mainnet app (used as the locked-chat test copy), so an unreviewed branch could have shown real users a trade to sign | Fixed in the code: preview builds are a "test copy" with trades switched off (a banner says so, and every trade button stops before the wallet opens). Locked chat's own device-removal payment still works there (ChatGPT, Perplexity, Mistral, Meta AI) |
| W-44 | Medium | An NFT from any collection could show a Telegram-looking name such as "@durov", taken from its own metadata link or name, on market cards, the item page and the offer button (buying stayed off and the offer sheet said "Unverified collection") | Fixed: "@name" and "+888" labels come from the metadata link only for Telegram's own username, number and gift collections; a name that starts with "@" or "+" anywhere else is shown with "(not a Telegram username)" or "(not a Telegram number)" (Claude, Meta AI) |
| W-45 | Low-Medium | After a send, the app took the newest message from your wallet to the same contract as the result, so a quick retry or another message could be reported as this one ("Done" or "The contract refused this") | Fixed: the app checks that the message that arrived carries exactly the body you signed, reads up to 40 recent transactions, and also requires the action phase to succeed (all seven AIs; DeepSeek on the action phase) |
| W-46 | Low | The 1 GRAM top-up for Telegram usernames and numbers trusted the collection an item claims, or, if the item was unreadable, its own name getter, so a look-alike item could collect up to 1 GRAM from a seller who deposited it | Fixed: the top-up is added only when the Telegram collection itself confirms the item; an unreadable item gets no top-up (a real one just bounces back and can be listed again) (Claude, ChatGPT, Grok, Mistral, Meta AI) |
| W-47 | Low | The Sell screen marked an item from the wallet list "Twinseal-verified" by the collection it claims; names from the indexer were cached for addresses the app never asked about; saved names were not cleaned | Fixed: Sell asks the collection to confirm the picked item first ("Checking the collection…"), the wallet list says "Known collection", unknown collection names are marked "(unverified)", only asked-for names are cached, and saved names are cleaned like fresh ones (Claude, Meta AI, Gemini, DeepSeek, Perplexity) |
| W-48 | Medium | An item could still show a Telegram or .ton name by only CLAIMING a known collection (through its metadata, its own name getter or get_domain), because the app trusted the collection the item names | Fixed: such names show "(unverified)" until the collection itself confirms the item (get_nft_address_by_index), up to 20 checks per screen and 40 for your own wallet list (a network error leaves an item undecided and asked again, never refused, and each retry moves further down the list); refused items leave the known group in the picker; the saved market copy keeps only confirmed names and older copies are dropped (DeepSeek, Mistral, Perplexity, Gemini; part 13 debate) |
| W-49 | Low | The .ton renewal check let a buyer pay if a time it was given was not a number (NaN), and accepted a renewal date in the future | Fixed: any unreadable or future date fails closed (ChatGPT, DeepSeek, Perplexity; part 14) |
| W-50 | Low | The market copy kept on the device kept its scan point even when trades were left out (more than 3,000, or an entry that couldn't be read back), so those trades could stay missing; its label lists, scan point and scan gaps were not size- or order-checked | Fixed: the scan point is dropped whenever a saved trade is left out, so the next visit reads the whole history; duplicates are dropped, a saved name or picture is kept only for an item of a trade that came back, label lists and numbers are capped, a gap must end below where it starts, and a future save time is ignored (Mistral, Perplexity, DeepSeek, ChatGPT, Gemini, Meta AI; part 14 and its debate) |
| W-51 | Low | Item names and wallet notes kept some invisible characters (Hangul fillers, combining grapheme joiner, braille blank, invisible operators, tag characters), and long names could be cut in the middle of an emoji | Fixed: one shared list removes them everywhere, and names are cut by whole characters (Mistral, Perplexity; part 14) |
| W-52 | Low | The owner page used the owner and fee wallet it read from the chain without comparing them with the ones the app was built for | Fixed: it warns, before any order is prepared, if either differs (Perplexity; part 14) |
| W-53 | Low | In "Make an offer", a slow lookup answer could replace a newer one, so the form could show a different item than the one searched for, and a failed lookup was reported as "not a Telegram collectible" | Fixed: only the newest lookup fills the form, editing clears the old item, Enter waits, and failed lookups say "couldn't check" (Mistral, Perplexity, ChatGPT; part 15) |
| W-54 | Low | One trade the registry announced but whose setup failed on-chain would stop the market from ever saving its scan point, so every refresh read the same history again | Fixed: a trade the chain says does not exist on 3 refreshes in a row, at least 2 minutes after the registry announced it, no longer holds the scan point back; read errors never count (Perplexity; part 15) |
| W-55 | Low | An item page kept showing a listing's last state as current after its trade dropped out of the live list, and a new-listing link said "no longer for sale" while older history was still being read | Fixed: such a page is marked as old data with no checks (Buy stays off), and the link is tried again until the history is fully read (ChatGPT, Gemini, Perplexity; part 15) |
| W-57 | Low | The sign sheet decided "Twinseal-verified" from the collection's text (anything not containing "unverified" or "unknown"); every screen passed the right text, but a future screen could get it wrong | Fixed: each screen now passes an explicit verified flag from its own collection check, and the sheet needs that flag (the text check stays as a second guard) (DeepSeek, Meta AI, Mistral, Perplexity, Gemini; part 16) |
| W-58 | Low | Short sign sheets (change price, cancel, withdraw, commit, deliver) did not show the address the wallet sends to | Fixed: every sheet shows the full address; a move without an item card shows where the item moves to (Meta AI, ChatGPT, DeepSeek, Mistral; part 16) |
| W-59 | Low | A quick double tap could open two wallet requests; an older send's status checks could overwrite a newer one's; checks stopped after about 96 s although the wallet may still send the message for 5 minutes; a failed name load was never retried | Fixed: one request at a time, a new request ends the old checks, checks continue quietly until the wallet's deadline, and name loads retry (Gemini, ChatGPT, DeepSeek, Mistral, Perplexity; part 16) |
| W-60 | Low | A listing check that failed because the network was busy kept Buy off for the whole visit; a failed domain or collection lookup gave no message | Fixed: such checks run again on the next market refresh, up to 3 times, one at a time per listing; the lookups now show "couldn't check" messages (Claude, ChatGPT, Gemini, DeepSeek, Mistral, Perplexity, Meta AI; part 16) |
| W-61 | Low | Sell step 4 could accept a listing with no known creation time (only the seller's own listing of the same item at the same price, so nothing could be lost), and a phone clock more than 5 minutes fast left the screen waiting | Fixed: listings of the item that existed at signature 1 are excluded, a known creation time is required, the newest match wins, 30 minutes of clock slack, and a "Didn't sign it? Go back" button (Claude, ChatGPT, Gemini, Grok, DeepSeek, Mistral, Perplexity, Meta AI; part 17) |
| W-62 | Low | "Continue: signature 2" did nothing if reading the item failed on a busy network | Fixed: the error is shown with "Nothing was sent" (Claude, Gemini, Mistral; part 17) |
| W-63 | Low-Medium | The Sell review step let a .ton domain be listed when its renewal and auction state couldn't be read, showed an unreadable Telegram top-up as 0, and could take a late answer for another item | Fixed: unreadable domain state blocks Start with "Try again", an unknown top-up is said (the signature 2 sheet shows the exact amount), late answers are dropped, and an item with no collection explains why Start is off (ChatGPT, Gemini, DeepSeek, Mistral, Perplexity, Meta AI; part 17) |
| W-64 | Low | The gift "public page names people" note could be skipped while it was still loading | Fixed: Continue and Review wait for the lookup; if the lookup fails for a Telegram gift, the seller must still tick a "couldn't check this gift's public page" warning (Gemini, DeepSeek, Perplexity, Meta AI; part 17) |
| W-65 | Low | My trades background checks had no guard after a wallet switch, no error handling, and did not re-run when a trade changed state; one unreadable domain hid all renewal notes | Fixed: late answers dropped, every lookup caught, state changes re-run the checks, a wallet switch clears old answers, domains checked one by one (Claude, ChatGPT, Gemini, DeepSeek, Mistral, Perplexity, Meta AI; part 17) |
| W-66 | Low | The on-chain record's "Recent sales" counted a sale as delivered when the item couldn't be read | Fixed: an unreadable item is "couldn't re-check the delivery just now", never delivered (Claude, ChatGPT, Gemini, Grok, DeepSeek, Mistral, Perplexity, Meta AI; part 18) |
| W-67 | Low | A private deal opened from a link by a wallet that is neither side showed as "Buying" and, once closed, as "You paid" in that wallet's history and totals | Fixed: a view-only "Not your deal" row, no totals; the expired close button says deposits go back to both sides (DeepSeek, Mistral, Perplexity, Meta AI; part 18) |
| W-68 | Low | Finish, Accept offer, Lock in a deal and the .ton re-check before paying did nothing if a network read failed; a deal's item check had no stale guard | Fixed: "Nothing was sent" message on the row or deal, late answers dropped, a failed item check keeps paying off (Claude, Gemini, DeepSeek, Perplexity; part 18) |
| W-69 | Low | The alerts button said "On" when only the daily recap was on; the bot name from the server went into a t.me link unchecked; the alerts sheet could open with settings from an earlier opening | Fixed: "Recap" label, bot name checked against Telegram's username rules, the sheet reloads on every opening and drops late answers (Gemini, DeepSeek, Mistral, Perplexity, Meta AI; part 18) |
| W-70 | Low | Terms' short version and privacy section said the deal chat was the only thing stored, though new-listing alerts and the sales recap also keep a Telegram ID; "blocking the bot deletes it" happens only the next time the bot tries to send a list; the market copy on the device was not listed | Fixed: wording names alerts and recap, says when a block deletes them, lists the market copy; chat visibility and the trade-count line worded precisely (Claude, ChatGPT, Grok, DeepSeek, Perplexity, Meta AI; part 19) |
| W-71 | Low | In chat, the "Gifted by" line of the previous item could show for one moment for a new item, and a failed lookup was not caught | Fixed: the line is bound to its item, errors are caught and a failed lookup is retried up to 3 times (Claude, ChatGPT, Gemini, DeepSeek, Mistral, Perplexity; part 19) |
| W-72 | Low | In Sell, a gift's warning check did not run again if the item's collection arrived after the item, so a failed lookup could skip the tick | Fixed: the check reruns when the collection arrives and is bound to item + collection (DeepSeek, Perplexity, Meta AI; part 19) |
| W-73 | Low | The wallet privacy note could show the previous wallet's findings, or stay closed, after a wallet switch | Fixed: the note is bound to its wallet, resets on a switch, and a wallet is checked again after 10 minutes (Claude, ChatGPT, Gemini; part 19) |
| W-74 | Low | Deal chat sign-in could stop with an error when a saved wallet address was not readable; the wallet window listener stayed attached after sign-in and device approval; a disconnected trading wallet was not mentioned | Fixed: address check can't throw, listener removed in every case, the server's answer must name the wallet that signed, the message says the wallet was disconnected (Claude, ChatGPT, Gemini, Grok, DeepSeek, Mistral, Perplexity, Meta AI; part 20) |
| W-75 | Low | A "Proposal: 0 GRAM" line counted as a price, and expired offer/deal cards said only "Expired" while funds were still held | Fixed: only prices above 0 count; cards say "Expired, GRAM not yet returned" / "Expired, deposits not yet returned" (DeepSeek, Perplexity; part 20) |
| W-76 | Medium | A chat item or address the app could not read stopped the chat screen with an error | Fixed: addresses are read safely; an unreadable item shows a warning and turns Start escrow off (Claude, ChatGPT, Gemini, DeepSeek, Mistral; part 21) |
| W-77 | Low | After you sent a message, a message the other person sent at the same moment could be skipped until the chat was reopened | Fixed: your own send no longer moves the "read up to" point; the next check fetches everything (Perplexity; part 21) |
| W-78 | Low | Start escrow used the proposal as it was when the screen last changed (it could have expired), and a new price or person could be tappable for one frame | Fixed: the proposal and who holds the item are checked again at the tap; a buyer is told when the seller's listing holds the item; the 3-second wait covers chat, item, person, role and price and is compared in the same render (Claude, ChatGPT, Grok, Meta AI; part 21) |
| W-79 | Low | Report could be sent twice and its error was hidden behind the sheet; a failed proposal's error was hidden; a slow check could undo Block; double taps could send twice; the chat list could show an older load; the ownership stop card showed before sign-in; "Nothing was taken" was too broad; the "listed" chip was rounded | Fixed: one-at-a-time locks, errors inside each sheet, out-of-date answers dropped, exact price, precise wording (several AIs; part 21) |
| W-80 | Low | Device approval did not check the network or disconnect a wrong wallet, and the chat screen's wallet sender was not limited to device removal | Fixed: network checked, wrong wallet disconnected, only the device-removal payment (exact amount, removal address and the "twinseal-revoke v1" comment, nothing else) can be sent from the chat screen; a cancelled approval says the trading wallet was disconnected (Claude, ChatGPT, Mistral; part 21) |
| W-81 | Low | Locked chat: messages that failed to open during a short outage stayed on "Opening…" after the safety stop cleared, and overlapping start-up checks could overwrite each other | Fixed: a failed batch is tried again; each start-up check has a number and only the newest may change the panel; nothing can be sent unless the panel is ready (Claude, Grok, ChatGPT, DeepSeek, Mistral, Perplexity, Meta AI; part 22) |
| W-82 | Low | Locked chat: the other person's device name went into a system line as typed, so a changed app could make it read like an instruction | Fixed: only the app's own device names are shown in that line; hidden and direction-flipping characters are removed from device names (Claude, Mistral, Gemini; part 22) |
| W-83 | Medium | Removing a lost device: if the second (free) wallet approval was cancelled after the 0.01 GRAM went out, the app said "Nothing changed" and a retry paid again | Fixed: the message says the payment went out, and a retry only asks for the free approval, also after a reload (the phone remembers the payment for 7 days) (DeepSeek, ChatGPT; part 22) |
| W-84 | Low | Locked chat: restore/reset buttons and the "approve from my other device" wait could fail without a message; a damaged locked row stayed on "Opening…"; small wording (join time, role) | Fixed: errors shown, damaged rows labelled, wording corrected (several AIs; part 22) |
| W-56 | Low | Refreshes asked for while one was running (for example right after a trade) were dropped; coming back to the app refreshed even while selling; "Finish (step 2)" failed silently on a network error; the owner and deploy pages could be opened from a link with no warning | Fixed: one queued refresh runs after, the return refresh respects selling, step 2 shows an error, and both pages say they are team-only (Gemini, Perplexity, Grok, DeepSeek, Mistral, Meta; part 15) |
| W-85 | Low | Helper bot: one unreadable offer or deal stopped the whole refund sweep, and a damaged saved-progress file could make it skip contracts | Fixed: each contract is handled on its own with retries; bad saved progress means a fresh start, and every week starts fresh anyway; closed marks are re-checked; the bot waits for each transaction. Tests: `tests/Review24.spec.ts` |
| W-86 | Low | GitHub jobs: checkouts left a git token on disk; some jobs with secrets could run on other branches or run install scripts; the app's hosting key sat in the same job as the build; scanners were not pinned, and a crashed scanner passed quietly | Fixed: no stored token; secret and publish jobs only on main, without install scripts; build and publish split, the key only in a fresh publish job that checks the built files; scanners pinned and checked against SHA-256 values in the repo; a crashed or report-less scan turns the run red. Test: `tests/WorkflowSafety.spec.ts` |
| W-87 | Low | Helper bot was built from the repo's contract source, so a source change that differed from the live contracts would go unnoticed | Fixed: the bot stops red unless the built Offer and Deal code match the pinned live code. Test: `tests/WholePicture.spec.ts` |
| W-88 | Low | Accept offer: the app could send the item to an offer that had just been withdrawn or ran out (the contract sends it back), and said "Sold" too early; an unreadable sent message could match the delivery check | Fixed: the offer is read again before signing, the wording waits for the payment, and the delivery check never matches a message it can't read. Tests: `tests/AppReview18.spec.ts`, `tests/AppReview12.spec.ts` |
| W-89 | Medium | Locked chat (testers only): the removal and daily key checks read every transaction of a wallet, so anyone could send thousands of tiny transfers to stop someone's locked chats or delay a removal | Fixed: only the wallet's own sends to the removal address (or the publisher's posts to itself) are read, from both providers, and the server does the same. Checked live against both providers on 16 Dec. Tests: `tests/E2eeRevoke.spec.ts`, `tests/ChatServerRevocations.spec.ts` |
| W-90 | Low | Locked chat (testers only): the live app could switch locked chat on with a safety address left empty, and the daily key job didn't compare its network, wallet and the last posted list | Fixed: locked chat stays off and the live build fails if either address is missing; the job checks network, wallet, balance and the last post, and confirms its own post landed. Test: `tests/WholePicture.spec.ts` |

Some findings are about account settings rather than code. They are with the owner and will be listed here once done.

