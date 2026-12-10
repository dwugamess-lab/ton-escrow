-- Twinseal deal chat database (Cloudflare D1 / SQLite).
-- Stores as little as possible: wallets, Telegram user ids, encrypted message text.
-- It never stores keys, and nothing here can move GRAM or items.

CREATE TABLE IF NOT EXISTS users (
  tg_id      INTEGER PRIMARY KEY,
  wallet     TEXT UNIQUE,            -- raw form "0:abcd..."; one wallet per Telegram account
  linked_at  INTEGER,
  created_at INTEGER NOT NULL
);

-- One-time codes that a wallet signs to prove it belongs to this Telegram user (TON Connect ton_proof).
CREATE TABLE IF NOT EXISTS proof_payloads (
  payload    TEXT PRIMARY KEY,
  tg_id      INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- One chat per item + seller + buyer. The seller always comes from the blockchain, never from the user.
CREATE TABLE IF NOT EXISTS chats (
  id         TEXT PRIMARY KEY,
  nft        TEXT NOT NULL,
  collection TEXT NOT NULL,
  seller     TEXT NOT NULL,
  buyer      TEXT NOT NULL,
  listing    TEXT,                   -- Twinseal sale contract, if the item was listed when the chat opened
  created_at INTEGER NOT NULL,
  last_at    INTEGER NOT NULL,
  UNIQUE (nft, seller, buyer)
);
CREATE INDEX IF NOT EXISTS idx_chats_seller ON chats(seller, last_at);
CREATE INDEX IF NOT EXISTS idx_chats_buyer ON chats(buyer, last_at);

CREATE TABLE IF NOT EXISTS messages (
  id          TEXT PRIMARY KEY,
  chat_id     TEXT NOT NULL REFERENCES chats(id),
  seq         INTEGER NOT NULL,      -- 1, 2, 3... per chat
  from_wallet TEXT NOT NULL,
  ciphertext  TEXT NOT NULL,         -- AES-GCM with the server key (not end-to-end)
  iv          TEXT NOT NULL,
  body_hash   TEXT NOT NULL,
  prev_hash   TEXT NOT NULL,         -- hash chain: a tamper hint, not proof (see README)
  hash        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  UNIQUE (chat_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(from_wallet, created_at);

CREATE TABLE IF NOT EXISTS reads (
  chat_id  TEXT NOT NULL,
  wallet   TEXT NOT NULL,
  last_seq INTEGER NOT NULL,
  PRIMARY KEY (chat_id, wallet)
);

CREATE TABLE IF NOT EXISTS blocks (
  blocker    TEXT NOT NULL,
  blocked    TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker, blocked)
);

CREATE TABLE IF NOT EXISTS reports (
  id         TEXT PRIMARY KEY,
  chat_id    TEXT NOT NULL,
  reporter   TEXT NOT NULL,
  reason     TEXT,
  created_at INTEGER NOT NULL
);

-- Item 24: "new message" alerts from the bot. One row per Telegram user who changed the setting.
CREATE TABLE IF NOT EXISTS settings (
  tg_id  INTEGER PRIMARY KEY,
  alerts INTEGER NOT NULL DEFAULT 1   -- 1 = send "new message" alerts, 0 = don't
);
-- When each person was last alerted about each chat (so a busy chat sends one alert, not fifty).
CREATE TABLE IF NOT EXISTS alerts (
  chat_id TEXT NOT NULL,
  wallet  TEXT NOT NULL,
  last_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, wallet)
);

-- Security review, 11 Dec 2026.
-- Small rate-limit counters (sign-in codes, chat opens, block/unblock, wallet changes, blockchain reads,
-- decrypting). Cleared after 2 days.
CREATE TABLE IF NOT EXISTS limits (
  key TEXT PRIMARY KEY,               -- e.g. "pay:<telegram id>", "blk:<telegram id>", "chain" (everyone together)
  win INTEGER NOT NULL,               -- which time window the count is for
  n   INTEGER NOT NULL,
  at  INTEGER NOT NULL
);
-- A block also covers the Telegram account behind the blocked wallet, so a blocked person can't come
-- back by confirming another wallet. Only the server sees this; nobody is shown anyone's Telegram account.
CREATE TABLE IF NOT EXISTS tg_blocks (
  blocker    TEXT NOT NULL,           -- wallet that blocked
  blocked_tg INTEGER NOT NULL,        -- the Telegram account behind the blocked wallet when it was blocked
  wallet     TEXT NOT NULL,           -- the blocked wallet (unblocking it lifts this block too)
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker, blocked_tg)
);

-- Security review, 11 Dec 2026: "does the seller of this chat still hold the item?" answers, reused for a
-- few minutes so a busy chat costs few blockchain reads. Rows older than a day are deleted.
CREATE TABLE IF NOT EXISTS holds (
  chat_id TEXT PRIMARY KEY,
  ok      INTEGER NOT NULL,           -- 1 = still holds (wallet, own open listing, open deal with this buyer), 0 = not
  at      INTEGER NOT NULL
);

-- Security review, 11 Dec 2026: a wallet already used by one Telegram account moves to another one only
-- after a wait (WALLET_MOVE_HOURS); the first account is told and can stop it by confirming the wallet again.
CREATE TABLE IF NOT EXISTS pending_links (
  wallet TEXT PRIMARY KEY,            -- raw form
  tg_id  INTEGER NOT NULL,            -- the Telegram account that asked to take it
  at     INTEGER NOT NULL
);
