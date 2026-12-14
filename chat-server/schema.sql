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

-- Item 39 (11 Dec 2026): new-listing alerts.
-- New Twinseal listings noticed from the registry's own deploy messages. Only rows with state 'ok' were
-- checked on the blockchain (genuine, active, allowed and confirmed item). Deleted after 7 days.
CREATE TABLE IF NOT EXISTS listings (
  address    TEXT PRIMARY KEY,       -- the Sale contract, raw form
  seen_at    INTEGER NOT NULL,       -- when the registry deployed it
  state      TEXT NOT NULL,          -- 'wait' (not checked yet, or the item has not arrived), 'ok', 'no'
  checks     INTEGER NOT NULL DEFAULT 0,
  next_check INTEGER NOT NULL,
  nft        TEXT,
  kind       INTEGER,                -- 1 username, 2 number, 4 gift
  label      TEXT,                   -- from the item's own on-chain name, e.g. "@durov"
  price      INTEGER,                -- nanoGRAM, when checked
  ready_at   INTEGER                 -- when it was confirmed as listed
);
CREATE INDEX IF NOT EXISTS idx_listings_state ON listings(state, next_check);
CREATE INDEX IF NOT EXISTS idx_listings_ready ON listings(state, ready_at);

-- People who turned new-listing alerts on (off = no row). Only their Telegram user id and their choices.
CREATE TABLE IF NOT EXISTS listing_alerts (
  tg_id      INTEGER PRIMARY KEY,
  every_h    INTEGER NOT NULL,       -- 4, 8, 12 or 24
  kinds      INTEGER NOT NULL,       -- 1 usernames | 2 numbers | 4 gifts
  max_price  INTEGER,                -- nanoGRAM, or NULL for any price
  since      INTEGER NOT NULL,       -- listings confirmed after this time are new for this person
  next_at    INTEGER NOT NULL,       -- next summary due
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_listing_alerts_next ON listing_alerts(next_at);

-- Small server notes: where the registry scan stopped ('scan_lt'), webhook fingerprint ('webhook').
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Item 42 (11 Dec 2026): daily sales recap.
-- Twinseal trades (listings, offers, private deals) noticed from the registry. 'sold' = seen open, then
-- closed with the item sent to the buyer, item allowed and confirmed. Closed rows are deleted after 7 days.
CREATE TABLE IF NOT EXISTS trades (
  address    TEXT PRIMARY KEY,       -- the trade contract, raw form
  kind       TEXT NOT NULL,          -- 'sale', 'offer' or 'deal'
  seen_at    INTEGER NOT NULL,       -- when the registry deployed it
  state      TEXT NOT NULL,          -- 'open', 'sold', 'gone' (cancelled, refunded, not counted)
  seen_open  INTEGER NOT NULL DEFAULT 0,
  fresh      INTEGER NOT NULL DEFAULT 0, -- noticed right after it was deployed (not by the look back)
  next_check INTEGER NOT NULL,
  sold_at    INTEGER,
  label      TEXT,                   -- the item's on-chain name, e.g. "@durov"
  item_kind  INTEGER,                -- 1 username, 2 number, 4 gift
  price      INTEGER                 -- nanoGRAM
);
CREATE INDEX IF NOT EXISTS idx_trades_check ON trades(state, next_check);
CREATE INDEX IF NOT EXISTS idx_trades_sold ON trades(state, sold_at);

-- People who turned the daily sales recap on (off = no row). Only their Telegram user id and two times.
CREATE TABLE IF NOT EXISTS sales_recap (
  tg_id      INTEGER PRIMARY KEY,
  since      INTEGER NOT NULL,       -- sales after this time are new for this person
  next_at    INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sales_recap_next ON sales_recap(next_at);

-- Public trade counter (item 44): one row per completed Twinseal trade, kept for good (public blockchain
-- data: the trade contract, its kind and price; no people, no wallets). The owner's own test trades
-- (secret TEST_WALLETS) are left out. stats_queue holds trades from the registry's history still to be read.
CREATE TABLE IF NOT EXISTS trade_stats (
  address    TEXT PRIMARY KEY,       -- the trade contract, raw form
  kind       TEXT NOT NULL,          -- 'sale', 'offer' or 'deal'
  price      INTEGER NOT NULL,       -- nanoGRAM
  counted_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS stats_queue (
  address TEXT PRIMARY KEY,
  kind    TEXT NOT NULL,
  tries   INTEGER NOT NULL DEFAULT 0
);

-- Item 50 (11 Dec 2026): private website visitor count. Written by the website (site/_worker.js, which has
-- this database bound as VISITS), read by the daily clean-up and /visits for the owner only. No IP address,
-- no browser name, no cookie is ever stored. Days are Singapore days ('YYYY-MM-DD').
CREATE TABLE IF NOT EXISTS visit_days (
  day      TEXT PRIMARY KEY,
  views    INTEGER NOT NULL DEFAULT 0,  -- home-page views by people (bots left out)
  bots     INTEGER NOT NULL DEFAULT 0,  -- views by bots and link previews
  visitors INTEGER                      -- different visitors that day, filled in once the day is over
);
-- One random salt per day. Deleted once the day is summed up, so a day's codes can't be linked to another day's.
CREATE TABLE IF NOT EXISTS visit_salt (
  day  TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
-- One-day codes (part of a SHA-256 of salt + IP + browser name) to count different visitors. Deleted
-- when the day is summed up (the next daily clean-up).
CREATE TABLE IF NOT EXISTS visit_seen (
  day TEXT NOT NULL,
  h   TEXT NOT NULL,
  PRIMARY KEY (day, h)
) WITHOUT ROWID;

-- Locked (end-to-end encrypted) chat, item 58: each wallet's key log, a straight chain of device-key
-- steps (docs/E2EE_CHAT_DESIGN.md part 3). Only PUBLIC keys and signatures are stored here; no secret
-- key ever reaches the server. Used only when the server variable E2EE is "1". Owner step before
-- switching on: move these two tables to their own D1 database bound as KEYS_DB (D1 Free = 500 MB each).
CREATE TABLE IF NOT EXISTS key_log (
  wallet TEXT NOT NULL,     -- raw address
  seq    INTEGER NOT NULL,  -- 1, 2, 3, ...: (wallet, seq) is unique, so the log can't fork
  hash   TEXT NOT NULL,     -- SHA-256 of entry
  entry  TEXT NOT NULL,     -- canonical JSON, see app/src/e2ee/keylog.ts
  auth   TEXT NOT NULL,     -- who approved it: a device signature or the wallet's ton_proof
  at     INTEGER NOT NULL,  -- server time it arrived
  PRIMARY KEY (wallet, seq)
) WITHOUT ROWID;
-- A new device approved by the wallet alone waits 24 hours here, so the person's other devices can stop it.
CREATE TABLE IF NOT EXISTS key_pending (
  wallet   TEXT PRIMARY KEY,
  seq      INTEGER NOT NULL,
  hash     TEXT NOT NULL,
  entry    TEXT NOT NULL,
  auth     TEXT NOT NULL,
  at       INTEGER NOT NULL,
  tg_id    INTEGER NOT NULL,
  ready_at INTEGER NOT NULL
);
-- Locked chat (item 60). A locked message is stored in messages with iv = 'e2ee' and the whole signed
-- envelope (base64url) in ciphertext: the server can't read it. A chat with one locked message takes
-- only locked messages from then on.
CREATE TABLE IF NOT EXISTS locked_chats (
  chat_id TEXT PRIMARY KEY,
  since   INTEGER NOT NULL
);
-- Highest counter seen per sending device in a chat, so a message can't be sent twice.
CREATE TABLE IF NOT EXISTS locked_counters (
  chat_id TEXT NOT NULL,
  device  TEXT NOT NULL,
  counter INTEGER NOT NULL,
  PRIMARY KEY (chat_id, device)
) WITHOUT ROWID;
-- Newest signed read receipt per device (the other side checks the signature itself).
CREATE TABLE IF NOT EXISTS locked_acks (
  chat_id TEXT NOT NULL,
  device  TEXT NOT NULL,
  wallet  TEXT NOT NULL,
  ack     TEXT NOT NULL,
  sig     TEXT NOT NULL,
  at      INTEGER NOT NULL,
  PRIMARY KEY (chat_id, device)
) WITHOUT ROWID;
-- Someone wants to send a locked message but the other person has no locked-chat keys yet.
CREATE TABLE IF NOT EXISTS locked_waiting (
  chat_id TEXT NOT NULL,
  wallet  TEXT NOT NULL,   -- who is waiting
  at      INTEGER NOT NULL,
  PRIMARY KEY (chat_id, wallet)
) WITHOUT ROWID;
-- Item 61 + item 67 review (H3): a new device asks to join (public keys + a commitment to a secret n1);
-- one of the person's existing devices answers with its own random n2; then the new device reveals n1 and
-- both screens show the same 6-digit code made from both halves. Kept 10 minutes. (Replaces key_requests.)
CREATE TABLE IF NOT EXISTS pair_requests (
  wallet   TEXT NOT NULL,
  device   TEXT NOT NULL,   -- the new device's signing public key
  rid      TEXT NOT NULL UNIQUE,  -- single-use request id
  card     TEXT NOT NULL,   -- JSON: signPk, boxPk, kind, name
  commit_h TEXT NOT NULL,   -- sha256 commitment to n1 and the card
  sig      TEXT NOT NULL,   -- the new device's signature over rid, time, commitment, card
  time     INTEGER NOT NULL,
  at       INTEGER NOT NULL,
  n2       TEXT,            -- the answering device's random half
  approver TEXT,            -- which device answered
  n1       TEXT,            -- revealed by the new device after n2
  PRIMARY KEY (wallet, device)
) WITHOUT ROWID;

-- Item 62: the daily key check. Once a day the newest step of every key log goes into a sparse Merkle
-- tree; its root is posted on TON by a separate publisher wallet. The map (sha256 of wallet -> seq:head)
-- is public at /keyroot/latest.json so anyone can rebuild the root. Last 30 days kept.
CREATE TABLE IF NOT EXISTS key_roots (
  n      INTEGER PRIMARY KEY,
  time   INTEGER NOT NULL,
  root   TEXT NOT NULL,
  count  INTEGER NOT NULL,
  map    TEXT NOT NULL
);

-- Item 63: what a reporter showed from a LOCKED chat, after every message was checked against its
-- sender's own signature (JSON). Deleted with its report (at most REPORT_HOLD_DAYS).
CREATE TABLE IF NOT EXISTS report_messages (
  report_id  TEXT PRIMARY KEY,
  chat_id    TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Item 64: each person's locked copy of a chat's OLD (server-readable) messages, sealed to their own
-- account key when the old messages were moved. Twinseal can't open it. Deleted with the chat.
CREATE TABLE IF NOT EXISTS legacy_sections (
  chat_id    TEXT NOT NULL,
  wallet     TEXT NOT NULL,
  account_pk TEXT NOT NULL,
  blob       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (chat_id, wallet)
);

-- Item 67 review (C3/E3): the newest backup generation per Telegram account. Telegram's cloud storage has no
-- compare-and-set, so a device claims generation g+1 here before it writes a new backup; a stale or competing
-- device is refused and told a newer code is current. Holds a number only, never a key or a code.
CREATE TABLE IF NOT EXISTS backup_gens (
  tg_id      INTEGER PRIMARY KEY,
  gen        INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
