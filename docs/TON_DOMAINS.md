# .ton domains in Twinseal

Item 48 (owner approved 11 Dec 2026 after a 6-AI spar). The code is `app/src/tonDomains.ts`; the
chat server's copy of the name rule is in `chat-server/src/items.ts`; tests are in
`tests/TonDomains.spec.ts`.

## The collection
Only the official TON DNS collection is accepted:
`EQC3dNlesgVD8YbAazcauIrXBPfiVhMMr5YYk2in0Mtsz0Bz` (raw `0:b774d95e...cb6ccf`).

Checked on mainnet with toncenter v3 on 11 Dec 2026:
- **No owner** (`owner_address` is empty), so nobody can change the collection.
- **No royalty.** Twinseal's registry uses its default terms (0% in beta), so no multisig order is needed.
- Collection metadata `https://dns.ton.org/collection.json`; Getgems lists it as "TON DNS Domains"
  (about 94,600 owners, 206,700 items, 30-day volume 111.6K GRAM).
- Item code hash on every item checked: `i1/8nr/TkGTY1fVuRlnIJrt1k5I/XKSHKL5NYK9vUfk=`.
- Twinseal only needs the collection to confirm the item (`get_nft_address_by_index`), the same
  check as every other collection.

## How a domain behaves (official contract, checked on chain)
Source: `github.com/ton-blockchain/dns-contract`, `func/nft-item.fc` and `func/dns-utils.fc`.
Compiling that source with today's FunC gives a different code hash than the deployed one
(`gSr9LJpb...` vs `i1/8nr...`), most likely a compiler version difference, so every rule below
that matters for escrow was also **checked on mainnet**:

1. **Yearly renewal.** A domain must be renewed within `one_year` = 31,622,400 seconds (366 days)
   of its `last_fill_up_time` (`get_last_fill_up_time`). After that, anyone can start an auction
   for it and the owner loses it.
2. **Every transfer renews it.** A transfer stores `now()` as the new `last_fill_up_time`. Checked on
   3 domains transferred on 11 Dec 2026: their `get_last_fill_up_time` equalled the transfer's time
   (1797001521). So locking a domain in a Twinseal listing or deal renews it for a year, and so does
   delivering it to the buyer.
3. **The editor is the owner.** `get_editor` returns the owner (checked on the same 3 domains:
   editor = owner = the new owner). "Who can change where the domain points" moves with the domain.
   While it is in escrow, the escrow contract is the owner, so nobody can edit it.
4. **What is traded can't change.** The domain name is fixed when the item is made. The owner can
   only edit its DNS records (where it points); the buyer sets those after buying.
5. **No top-up needed.** The item keeps 1 GRAM for itself and returns the rest of a transfer's value
   to the response address. Items checked held about 0.9994 GRAM. A deposit (0.15 GRAM attached) and
   Twinseal's delivery (0.05 GRAM attached, no forward amount) both leave enough after that rule.

## Twinseal's rules for domains
- **60-day rule (buyer safety).** Buying or paying is refused when the yearly renewal is less than 60
  days away (counted from the deal deadline for private deals), when the domain is in an auction, or
  when the renewal date can't be read. It is checked when the item page opens and **again right
  before the wallet opens**. In practice this only stops listings left unsold for about 10 months;
  the seller can cancel and list again, which renews the domain.
- **Listing.** The Sell screen shows the renewal date and explains that locking renews it. A domain in
  an auction can't be listed.
- **Names** come from the item itself (`content.domain` from the indexer, or `get_domain`), shown as
  `name.ton` only if they are plain domain names.
- **Alerts.** New-listing alerts have a ".ton domains" choice; names come from `get_domain`.

## Not done (owner step)
- Item 49: one real mainnet trade of a cheap domain between the owner's 2 wallets, checking that the
  domain, its editor and the payment all moved.
