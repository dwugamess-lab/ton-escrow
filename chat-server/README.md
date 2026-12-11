# Twinseal deal chat server

A small server that lets the **buyer and seller of one item** talk inside the Twinseal app.
It runs on **Cloudflare Workers (free plan)**, the owner's choice on 10 Dec 2026.

**It cannot move money or items.** It has no wallet, no keys, and it never sends anything to the
blockchain. It only reads the blockchain to check who is who.

## What it does

| Part | What it does |
|---|---|
| Telegram login | Every request carries Telegram's signed login data in the `Authorization: tma …` header. The server checks the signature with the bot token. It is valid for `INIT_DATA_MAX_AGE` seconds (default 24 h). Nothing about a person is saved until they confirm a wallet. |
| Wallet sign-in | The user's wallet signs a one-time code (TON Connect "ton_proof"). The code is tied to the Telegram account that asked for it, works once and expires after 15 minutes. The wallet's key comes from the blockchain, never from the user. No money moves. If a different Telegram account later confirms the same wallet, the bot warns the current account at once and the wallet moves only if the new account confirms again after `WALLET_MOVE_HOURS` (24); the current account cancels the move by confirming again ("Confirm again" in Chats). One Telegram account can confirm at most `MAX_WALLET_LINKS_PER_DAY` (3) different wallets a day. |
| One chat per item, seller and buyer | The buyer opens a chat about an item. **The seller is worked out from the blockchain**: the item's owner, or the seller written in a genuine Twinseal listing. Nobody can choose who they chat with. New chats start only from an open Twinseal listing (as in the app), so nobody can message every owner of a username through the API; `CHAT_ANY_ITEM = "1"` allows any item. If the blockchain can't be reached, the answer is "try again" (503) and nothing is created. Before each message from the seller, the server checks the item is still theirs (in their wallet, their own genuine listing, a genuine Twinseal deal or offer with this buyer, or already with the buyer; answer reused 2 minutes). |
| Only Telegram usernames and numbers | The item must be in an allowed collection, and the collection must confirm the item. |
| Privacy | Only the two people in a chat can open it. Anyone else gets "Chat not found". |
| Storage | Messages are encrypted with a server key before they are saved. **This is not end-to-end encryption**: whoever runs the server can technically read them. The app must say so. |
| Tamper hint (not proof) | Each message is linked to the one before it (a hash chain). The "verify" check notices a message that was edited, taken out of the middle or moved by someone who did not also rebuild the chain. It can **not** notice that the newest messages were deleted, and anyone with write access to the database could rebuild the whole chain. So it is a hint, not proof. |
| Safety | Block, unblock, report. A block covers the other person's wallet **and** their Telegram account, so a second wallet does not get around it. Limits: 20 new chats a day (per wallet and per Telegram account), 30 chat-open requests an hour, 15 messages a minute, 500 a day, 10 sign-in codes per 15 minutes, 20 reports a day, 30 block changes a day, `MAX_DECRYPTS_PER_HOUR` (5000) messages and previews decrypted an hour (the usual refresh of 0 to 2 new messages is free), and for everyone together at most `MAX_CHAIN_READS_PER_MINUTE` (120) toncenter requests a minute, retries included, of which one Telegram account may use `MAX_CHAIN_READS_PER_ACCOUNT_MINUTE` (30). A check books the reads it may make and gives back what it did not use. Over the shared limit: "Chat is busy, try again in a minute". Limits are checked inside the database write itself, so many requests at once can't get past them. Control characters and text-direction tricks are removed from messages. Links and wallet addresses (also `.ton` names) are flagged, and under an address from the other person the app shows: "Never send GRAM straight to an address from chat. Only Start escrow protects your money." |
| Reports | Saved in the `reports` table. If the **secret** `REPORTS_TO` holds the owner's Telegram user id, the bot tells the owner that a chat was reported (never the chat text). The same id gets the private website visit numbers. |
| Logs | Cloudflare's automatic request logs are **off** (`invocation_logs = false`), because they record request headers, and the Telegram login data in them would let someone act as that person for up to a day. Error logs never contain the bot token. |
| Kill switch | Set `CHAT_PAUSED` to `1` in the Cloudflare dashboard: nobody can start chats or send messages, and no alerts go out. Reading still works. Trades are not affected. |
| Testers only (testing phase) | Add a **secret** `TESTERS` in the Cloudflare dashboard (Settings → Variables and Secrets) with a comma list of Telegram user ids. Then only those people can use chat; everyone else is turned away before anything about them is saved, and the app shows them no chat buttons at all. Delete the secret to open chat to everyone. It is a secret, not a `wrangler.toml` value, so a new build does not wipe it and the ids stay out of the public repo. |
| Message alerts | When someone writes, @TwinsealBot (`BOT_USERNAME`) sends the other person a short note with an "Open chat" button. It never contains the message text. At most one per chat per person every `ALERT_GAP_MINUTES` (10). Each person can turn alerts off in the app (Chats); `ALERTS = "0"` turns them off for everyone. Telegram only delivers to people who have started the bot. |
| New-listing alerts (item 39) | Opt-in: a person turns them on in the app (Market → Alerts) and chooses every 4, 8, 12 or 24 hours, usernames / numbers / gifts, and an optional max price. Every 15 minutes (cron) the server notes new listings from the registry's own deploy messages, checks each one on the blockchain (genuine, active, allowed and confirmed item, on-chain name) and sends due people a short summary from @TwinsealBot. No message when nothing new matches. Every message has item buttons, "Open Market" and a one-tap "Stop alerts" (also `/stop`). Turning on sends a confirmation first; if the bot can't message the person, nothing is saved. At most 45 outside requests per run (free plan: 50) and `MAX_LISTING_ALERT_USERS` (2000) people. The server points the bot's webhook at `PUBLIC_URL/tg/webhook` itself (only if the bot has no webhook yet); Telegram's calls must carry a secret made from the bot token. Details: `docs/SECURITY_REVIEW.md`. |
| Daily sales recap (item 42) | Opt-in, in the same Alerts sheet. The server notes every Twinseal trade the registry deploys (and looks back once through older history), re-reads open ones about once an hour, and counts a sale when it saw the trade open and then closed with the item sent to the buyer (allowed, confirmed item). Once a day @TwinsealBot sends the items sold in the last 24 hours with prices and a total; never a wallet or a person; nothing on days with no sales. "Stop daily recap" button; `/stop` turns off all alerts. |
| Website visits (item 50) | Private, for the owner only. The website (`site/_worker.js`, which has this database bound as `VISITS`) adds each home-page view to `visit_days` (Singapore days; bots and link previews counted apart) and a one-day code per visitor to `visit_seen`: part of a SHA-256 of a daily random salt (`visit_salt`) + IP + browser name. The IP and browser name are never stored. No script, no cookie. Caps: visitors stop being counted after 10,000 views a day and all writes stop after 30,000, so the free plan's D1 writes are safe. The daily clean-up sums up finished days, deletes the codes and salts, and sends the owner (`REPORTS_TO`) one line from @TwinsealBot. `/visits` gives the owner today's numbers; anyone else gets no numbers. |
| Archive, then delete | A chat with no new message for `ARCHIVE_DAYS` (30) moves to "Archived" in the app: still readable, nothing deleted, and a new message brings it back. Every day at 03:17 UTC (cron trigger) a chat and all its messages are deleted `RETENTION_DAYS` (365) after its last message. Chats someone reported are kept until the owner handles the report (delete the report row in the D1 console), at most `REPORT_HOLD_DAYS` (180) after the report. Keep the app's Terms text in step if you change the number. |

## Not done yet (later items in claude-tasks.json)

- Item 20 is online since 10 Dec 2026: https://twinseal-chat.dwu-gamess.workers.dev (Workers Builds from `main`).

## Files

- `src/server.ts`: the API. `src/chain.ts`: the blockchain checks. `src/lib.ts`: login, proof, encryption, hash chain.
- `src/index.ts`: the Cloudflare entry point (blockchain reads through toncenter).
- `schema.sql`: the database tables. `wrangler.toml`: settings (nothing secret).
- Tests: `../tests/ChatServer.spec.ts`, run by `npm test` in the repo root (fake keys only).

## Secrets

- `BOT_TOKEN`: @TwinsealBot's token. **The owner pastes it into the Cloudflare dashboard** (never into chat or files).
- `MSG_KEY`: made automatically by `scripts/deploy.mjs` on the first deploy (32 random bytes), stored only as a
  Cloudflare secret, never shown, never in the database. It is never replaced once set. There is no copy:
  if it is deleted, old messages become unreadable (they show "[could not decrypt]"); new ones work with a new key.
- `TONCENTER_API_KEY` (optional): a separate key, not the app's.
- `REPORTS_TO` (optional): the owner's Telegram user id. Gets report notices and the private website visit numbers (daily line, `/visits`). Sending `/visits` to @TwinsealBot while it is unset shows the sender's own id.
- `TEST_WALLETS` (optional, not set: the owner decided on 11 Dec 2026 to count every completed trade): comma list of wallets whose trades are left out of `GET /api/stats`. Only a hash of the list is stored; changing it redoes the count from the registry's history.

## How it is deployed

Cloudflare builds it from GitHub, like the app (Workers & Pages → twinseal-chat):
- Root directory: empty (repo root). Build command: `npm ci && npm run build && cd chat-server && npm ci`.
- Deploy command: `cd chat-server && npm run deploy:ci` (tables, upload, first-time message key).

## API (for the app)

All calls send the header `Authorization: tma <initData>` (Telegram's `initData`). The older `X-Init-Data` header still works.

| Call | What |
|---|---|
| `GET /health` | Is the server up, is chat paused |
| `GET /api/me` | Linked wallet, if any, and whether message alerts are on |
| `POST /api/settings` `{alerts}` | Turn my message alerts on (`true`) or off (`false`) |
| `GET /api/proof/payload` | One-time code for the wallet to sign (valid 15 min) |
| `POST /api/wallet/link` `{address, proof, network}` | Link the wallet after it signed |
| `POST /api/chats` `{item}` | Open (or reopen) the chat about an item, as the buyer |
| `GET /api/chats?since=T` / `?before=P` | My chats, 60 a page, newest first, with unread counts. `more` and `next` say whether there is an older page and how to ask for it (`before=next`). With `since`, previews of chats unchanged since T come back empty (the app keeps its copy) |
| `GET /api/chats/:id?after=N` | Messages after number N |
| `POST /api/chats/:id/messages` `{text}` | Send a message (max 2000 characters) |
| `POST /api/chats/:id/block`, `/unblock`, `/report` `{reason}` | Safety |
| `GET /api/listing-alerts` | My new-listing alert choices (`on`, `every`, `kinds`, `maxPrice`) and whether alerts are available |
| `POST /api/listing-alerts` `{on, every, kinds, maxPrice}` | Turn them on (sends a confirmation), change them, or turn them off (`{on: false}` deletes the row). No wallet needed |
| `POST /api/sales-recap` `{on}` | Daily sales recap on (sends a confirmation) or off |
| `GET /api/stats` | Public, no sign-in: `{completed, gram, updated}` for the website's trade counter. Lifetime count of completed Twinseal trades checked on-chain, the owner's test trades (`TEST_WALLETS`) left out. `updated` is null until the first full count is done. Cached 10 minutes |
| `POST /tg/webhook` | Telegram only (secret header): "Stop alerts" and "Stop daily recap" taps, `/start`, `/stop`, `/visits` (website visit numbers, owner only) |
| `GET /api/chats/:id/verify?after=N&head=H` | Check the hash chain, 500 messages per call (continue with `count` and `head` from the last answer while `more` is true). 10 an hour. |

## Building

`npm ci && npm run build` in the repo root first (the server reads the compiled contract wrappers),
then `npm ci && npm run check` here bundles it without uploading anything.
