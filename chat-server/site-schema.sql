-- The website's own database (owner setting 3, 16 Dec 2026): bound as VISITS on the Cloudflare Pages
-- project twinseal-home and as SITE_DB on the chat worker (for the owner's /visits numbers only).
-- Same tables as in schema.sql; CREATE ... IF NOT EXISTS only, so running it again never touches data.
CREATE TABLE IF NOT EXISTS visit_days (
  day      TEXT PRIMARY KEY,
  views    INTEGER NOT NULL DEFAULT 0,
  bots     INTEGER NOT NULL DEFAULT 0,
  visitors INTEGER
);
CREATE TABLE IF NOT EXISTS visit_salt (
  day  TEXT PRIMARY KEY,
  salt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS visit_seen (
  day TEXT NOT NULL,
  h   TEXT NOT NULL,
  PRIMARY KEY (day, h)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
