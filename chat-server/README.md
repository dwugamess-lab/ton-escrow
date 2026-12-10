# Twinseal deal chat server

A small server that lets the **buyer and seller of one item** talk inside the Twinseal app.
It runs on **Cloudflare Workers (free plan)**, the owner's choice on 10 Dec 2026.

**It cannot move money or items.** It has no wallet, no keys, and it never sends anything to the
blockchain. It only reads the blockchain to check who is who.

## What it does

| Part | What it does |
|---|---|
| Telegram login | Every request carries Telegram's signed login data. The server checks the signature with the bot token. |
| Wallet sign-in | The user's wallet signs a one-time code (TON Connect "ton_proof"). The wallet's key comes from the blockchain, never from the user. No money moves. |
| One chat per item, seller and buyer | The buyer opens a chat about an item. **The seller is worked out from the blockchain**: the item's owner, or the seller written in a genuine Twinseal listing. Nobody can choose who they chat with. |
| Only Telegram usernames and numbers | The item must be in an allowed collection, and the collection must confirm the item. |
| Privacy | Only the two people in a chat can open it. Anyone else gets "Chat not found". |
| Storage | Messages are encrypted with a server key before they are saved. **This is not end-to-end encryption**: whoever runs the server can technically read them. The app must say so. |
| Tamper evidence | Each message is linked to the one before it (a hash chain). Changing or deleting a message shows up in the "verify" check. |
| Safety | Block, unblock, report; limits (20 new chats a day, 15 messages a minute, 500 a day); links in messages are flagged so the app can warn. |
| Kill switch | Set `CHAT_PAUSED` to `1` in the Cloudflare dashboard: nobody can start chats or send messages. Reading still works. Trades are not affected. |

## Not done yet (later items in claude-tasks.json)

- The app screens (items 21 to 23). Nothing in the app uses this server yet.
- "New message" alerts through @TwinsealBot, deleting old chats (90 days after a deal; the owner is
  still deciding for chats with no deal), and the Terms & Privacy text (item 24).
- Putting it online (item 20, the owner does this with Claude's step-by-step help).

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

## How it is deployed

Cloudflare builds it from GitHub, like the app (Workers & Pages → twinseal-chat):
- Root directory: empty (repo root). Build command: `npm ci && npm run build && cd chat-server && npm ci`.
- Deploy command: `cd chat-server && npm run deploy:ci` (tables, upload, first-time message key).

## API (for the app)

All calls send the header `X-Init-Data` (Telegram's `initData`).

| Call | What |
|---|---|
| `GET /health` | Is the server up, is chat paused |
| `GET /api/me` | Linked wallet, if any |
| `GET /api/proof/payload` | One-time code for the wallet to sign (valid 15 min) |
| `POST /api/wallet/link` `{address, proof, network}` | Link the wallet after it signed |
| `POST /api/chats` `{item}` | Open (or reopen) the chat about an item, as the buyer |
| `GET /api/chats` | My chats, with unread counts |
| `GET /api/chats/:id?after=N` | Messages after number N |
| `POST /api/chats/:id/messages` `{text}` | Send a message (max 2000 characters) |
| `POST /api/chats/:id/block`, `/unblock`, `/report` `{reason}` | Safety |
| `GET /api/chats/:id/verify` | Check the hash chain |

## Building

`npm ci && npm run build` in the repo root first (the server reads the compiled contract wrappers),
then `npm ci && npm run check` here bundles it without uploading anything.
