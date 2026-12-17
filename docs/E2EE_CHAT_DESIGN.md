# End-to-end encrypted deal chat: design (v5)

Agreed 12 Dec 2026 (SGT) by six AIs (Claude, ChatGPT, Gemini, Grok, DeepSeek, Perplexity) after 5 rounds; final
scores 9 to 9.8 out of 10. Owner chose "build in phases now" (12 Dec). Plain-English version with diagram and
decisions: https://claude.ai/artifact/2dYEtX9GnA6oqC5MxCKUmM. Build items: 56-67 in `claude-tasks.json`.

**Status (17 Dec 2026): ON for everyone** (PR 113; app at https://app.twinseal.app; switch files
`chat-server/wrangler.toml` `E2EE` and `config/locked-chat.json`). Older messages are moved on 4 Jan 2027
(`LEGACY_CONVERT_AFTER`). Not independently audited yet.

**Switch rule (history):** everything ships behind a switch that is OFF for everyone (chat server var `E2EE`, app build var
`VITE_E2EE`) until the owner's real-phone test (item 66) passes. Existing chats keep working unchanged while it is
off. Nothing public says "end-to-end encrypted" until then (item 67).

Defaults chosen while owner decisions are open (change only if the owner decides otherwise):
desktop/web = full chat only after the self-test, else "use your phone" (decision 2); old messages = convert and
label (decision 3); backup code = optional, off by default (decision 4); device removal fee paid by the user
(decision 5); public claim = "Not independently audited yet" (decision 6).

## 1. Threat model
Protects against: the operator or an insider reading chats; a leaked D1 database or Cloudflare account; a server
that tries to swap or hide keys; a reporter who forges or edits the other side's words; a wallet proof phished on a
look-alike site.
Does not protect against (stated publicly): malicious app code served by Twinseal or a hijacked Cloudflare/GitHub
account (the web-app limit; this also covers the addresses pinned in the app); a compromised phone; metadata; the
other person screenshotting or reporting; censorship (refusing delivery: detectable, not preventable). No forward
secrecy and no post-compromise security.

## 2. Keys
- Device keys per phone/computer: Ed25519 (sign) + X25519 (receive), from a 32-byte random seed, each derived with
  keyed BLAKE2b over `version | network | app origin | purpose`.
- Phones: seed in Telegram SecureStorage (Bot API 9.0; Keychain/Keystore; 10 items per bot per user). Desktop/Web:
  only after a self-test proves non-extractable WebCrypto Ed25519 + X25519 keys work in IndexedDB; otherwise
  "Use Twinseal on your phone for chat". Nothing secret readable in DeviceStorage/localStorage. XSS is fatal on
  every client (keys are used in page memory).
- Account key per wallet (X25519), shared by that person's devices; messages are sealed to the two account keys.
  Rotated every 7 days and on device change ("periodic key rotation", not post-compromise security); older
  generations kept encrypted under the newest so history survives.

## 3. Tying keys to the wallet
- Key log per wallet: linear chain, sequence numbers, each entry signs the previous hash; entries: add device,
  account-key generation, renew device, remove device. Raw addresses `0:hex`.
- Add a device: signature of an existing device (same 6-digit code on both screens; normal path; since the item 67
  review the code is commit-then-reveal: the new device commits to a secret half, the old device adds its own random
  half, then the new device reveals, so a dishonest server gets one guess in a million), or the wallet: TON
  Connect signData text ("Add Twinseal chat device 'iPhone', code 4F2A-91C3, for wallet 0:…") when the wallet
  lists SignData at runtime, else ton_proof with payload = 96 hex chars (single-use server nonce + device-card
  hash), and the app says which method it uses. Wallet-only adds wait 24 h unless an existing device approves;
  Telegram account and devices are alerted at once.
- The other side verifies: address = hash(stateInit) for known wallet code (v3r2, v4r2, v5r1, test vectors), key
  from stateInit, signature, app domain, payload. Wallets whose key can change (Telegram Wallet): get_public_key
  read by the app straight from public TON RPC (toncenter + second provider), never via Twinseal's server.
  Unknown code rejected.
- Keys can't be derived from wallet signatures: signData and ton_proof sign a wallet-chosen timestamp.
- Device certificates expire after 7 days; any active device renews them, building on the latest head (a renewal
  can't skip a removal). Time = on-chain root/block time ±5 min, never the phone clock; no chain time = warn,
  don't extend trust.
- Removing a device is always on-chain: a small transaction from the person's own wallet to Twinseal's revocation
  address, comment = device id + new head hash (network fee ~0.01 GRAM). Overrides every certificate of that
  device forever. Peers scan every transaction from that wallet to the revocation address back to the last daily
  root, complete pagination, two providers must agree, else fail visibly.
- Fork (two entries, same sequence) freezes that wallet's devices; a wallet-signed state wins.

## 4. Daily key check on TON
Daily sparse Merkle tree (wallet → latest head; inclusion and non-inclusion proofs), root + sequence + time posted
in a TON transaction from a dedicated pinned wallet (~0.01 GRAM/day, owner-funded). Each app checks its own entry
(alarm if not its true head) and the peer's head against the newest root, keeps the highest root number, warns
after 48 h without a fresh root, stops sending after 72 h. Full map published daily as a public file with an
open-source checker.

## 5. Messages (envelope v1)
- Inside (signed first): type (text | proposal), text or price + hours, chat id, message id, from, to, per-sender
  counter, hashes of last messages seen (a graph; concurrent devices OK), both key-log heads as seen, client time;
  inner Ed25519 signature.
- Lock: pad to 256 / 1,024 / 4,096 bytes; XChaCha20-Poly1305 with a fresh key; that key sealed to both account keys
  (crypto_box_seal).
- Outer Ed25519 signature over the whole envelope; checked by the server before storing and by the receiver.
- Fetch the peer's head before every send; failure or rollback = stop with a visible warning.
- Read ticks = signed acks with last-seen hashes (dropped newest message detected).
- Server assigns order and time; app warns if signed time differs by >10 min.
- Versioned so the message layer can later move to MLS (RFC 9420); MLS check after the first independent review.

## 6. Features that used server-readable text
Previews decrypted on the phone; link/address warnings moved to the receiving phone; "Suggest a price" = typed
proposal inside the lock; on-chain cards and bot alerts unchanged (alerts never carry text); old hash-chain check
replaced by signatures; rate limits unchanged.

## 7. Verifiable scam reports (no master key)
Reporter confirms "this will be shown to Twinseal"; app sends a contiguous range (default whole chat, max 200) as
text + inner signatures + acks + key-log heads. Server checks each signature against the sender's key log at send
time, each message id exists in this chat from that sender, and the range is closed (all seen-links and per-sender
counters inside it present). Proves authenticity of the shown messages, not completeness. Kept max 180 days.
Messages are not deniable; the first-open note says so.

## 8. New phone, lost phone, backup
New phone + old one works: approve from the old one, full history. Old phone lost: remove it on-chain, add the new
one with the wallet (24 h); without backup a new account key starts (old history gone for that person; the other
side keeps it). Optional backup code: account key encrypted with Argon2id from a code shown once
(`TS-XXXX-XXXX-XXXX-XXXX-XXXX`, ~100 bits) in Telegram CloudStorage (≤4,096 chars per value), labelled "NOT your
wallet recovery phrase. Twinseal will never ask for it."

## 9. First contact
If the seller has no keys, the buyer's message is locked + signed to the buyer's own key and stored as "waiting";
seller gets the normal bot alert; when the seller's first device appears the buyer's devices are alerted, the app
re-checks the seller's head and adds the seller's seal; signatures unchanged. Buyer sees "Waiting for the seller to
open Twinseal to receive this."

## 10. Old messages and MSG_KEY
Separate labelled section "Older messages, from before end-to-end encryption. Twinseal's server could read these."
(never mixed in, never shown as verified). After notice + export: server seals them to both people's keys,
deletes readable copies, removes the old send path; owner destroys MSG_KEY; publish the date the last backup
holding them expires (destroy date + D1 Time Travel: 7 days Free / 30 days Paid).

## 11. Web code, metadata, libraries
Strict CSP ('wasm-unsafe-eval' only, never 'unsafe-eval'), no third-party scripts, plain-text rendering,
reproducible build, published hashes, public hourly live-app check (untargeted swaps only), hardware-key 2FA.
Server still sees: wallets per chat and item, Telegram account per wallet, times, size bucket, acks, blocks,
reports, key logs; Cloudflare sees IPs and timing. Crypto: libsodium.js only (not hpke-js: CVE-2025-64767). Server
verifies Ed25519 with Workers WebCrypto, tested against libsodium vectors. Chat data gets its own D1 database
(Free plan: 500 MB per database).

## 12. Test matrix before any public claim (item 66)
SecureStorage on iOS and Android; desktop self-test on Telegram Desktop and Web; storage wipe; signData/ton_proof
on Telegram Wallet, Tonkeeper, MyTonWallet, Tonhub and one wallet without signData; on-chain removal; busy-wallet
revocation scan; both RPC providers down (chat stops, never goes unsafe); full deal chat between two accounts.
