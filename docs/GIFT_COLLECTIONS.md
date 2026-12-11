# Telegram gift collections in Twinseal

Twinseal only lets people buy or pay for items from collections on its vetted list. This
file records **why each Telegram gift collection is on it**. The list itself is
`app/src/giftCollections.ts`. The chat server's `COLLECTIONS` in `chat-server/wrangler.toml`
must hold the same addresses; a test (`tests/GiftCollections.spec.ts`) checks that.

## The rules for adding a gift collection
Every point must hold, checked on the blockchain (not on a website):

1. **Made by Telegram.** The collection's first transaction (its deployment) came from
   Telegram's gift deployer `EQAVgTYjmtsV3VnfkMZB-e_TEs_rhmTyGPTD5fzp2V5sBwm6`.
2. **Nobody owns it.** The collection has no owner address, so nobody can change it.
3. **No royalty.** `royalty_params` does not exist on the collection.
4. **Items can't be edited.** Sample items have no `get_editor` and their metadata is a
   Fragment gift link (`nft.fragment.com/gift/<name>-<number>.json`).
5. **Known item code.** Sample items run one of Telegram's 2 known gift codes. The code is a
   library reference, so it is fixed by its hash and can't be swapped later:
   - v1 `MNzX1bb89ZaMJ5Hh4xrXMvJnLymG4daXDrA8yiLSMlE=` (library `91d9e2ac...`)
   - v2 `i3EeaAlnLAM13GHR2h3MQFnJcySK9we9WGJFCF6nCzI=` (library `2498bd63...`)
6. **Fits the beta cap.** Floor price under 500 GRAM, so ordinary items can be traded.

Never add a collection because of its name or picture: anyone can copy those. A collection with
a new code version or another deployer is **not** added until someone checks why.

Why gifts need no "1 GRAM top-up" (unlike usernames and numbers): on mainnet, gift items that
hold about 0.03 GRAM accepted ordinary transfers with 0.0025 to 0.2 GRAM attached (checked 11 Dec
2026). See `app/src/telegramItems.ts`.

## Batch 1 (checked 11 Dec 2026, toncenter v3)
Picked from Getgems' top collections by 30-day volume. Skipped because the floor is above the
500 GRAM beta cap: Plush Pepes (8,000), Resistance Dogs (537), Heart Lockets (1,600). Usernames,
numbers and .ton domains are not gifts.

For all 20: deployed by the gift deployer (point 1), no owner (2), no royalty (3), and 2 sample
items each (items 7 and 8 of the collection) had gift metadata, no editor and a known code (4, 5).

| Collection | Address | 30-day volume (GRAM) | Floor (GRAM) | Deployed (UTC) | Item code | Collection metadata |
|---|---|---|---|---|---|---|
| Scared Cats | `EQATuUGdvrjLvTWE5ppVFOVCqU2dlCLUnKTsu0n1JYm9la10` | 299.6K | 306 | 2025-01-23 | v1 | `scaredcat.json` |
| Swiss Watches | `EQBI07PXew94YQz7GwN72nPNGF6htSTOJkuU4Kx_bjTZv32U` | 104.3K | 79.3 | 2025-02-17 | v2 | `swisswatch.json` |
| Durov's Caps | `EQD9ikZq6xPgKjzmdBG0G0S80RvUJjbwgHrPZXDKc_wsE84w` | 86.5K | 469.2 | 2025-01-23 | v1 | `durovscap.json` |
| Hoarse Horses | `EQCg0hbGPZjRBdcrE4yyPfMkdpZsYlVzlWQffqgT0r-r_4ya` | 78.7K | 141.2 | 2026-11-27 | v2 | `hoarsehorse.json` |
| Toy Bears | `EQC1gud6QO8NdJjVrqr7qFBMO0oQsktkvzhmIRoMKo8vxiyL` | 75.6K | 44 | 2025-03-05 | v2 | `toybear.json` |
| Liberty Figures | `EQBEngWldzev9oqzctu59Go9afX8HF8HksZ9pJ7x1bRJXsc7` | 47.9K | 8.9 | 2026-07-23 | v2 | `libertyfigure.json` |
| Myth Masks | `EQAl7z15dToc3k4Znk77i9laWPU3HvNXkwhn76fgHcUi9YSa` | 46K | 11.9 | 2026-11-19 | v2 | `mythmask.json` |
| Voodoo Dolls | `EQCNsmpHqRSY_Dxnyh6P0MMO7zcABf8sVvG0wr245pBzO3B3` | 44K | 59.5 | 2025-02-17 | v2 | `voodoodoll.json` |
| Snoop Doggs | `EQAoJw7BpOcBD3y9voMuEQ-qhS3K4gtM-6EePLxkzk8iSifX` | 39.6K | 8.6 | 2025-07-25 | v2 | `snoopdogg.json` |
| Vintage Cigars | `EQACcQpR2fmdeENWdE2YGQWHVxSTyA8Zq4_k7rk_IaxCRXNe` | 39.6K | 59.9 | 2025-01-23 | v1 | `vintagecigar.json` |
| Low Riders | `EQDCPq7QSUvCmq7kBhmDulxVdeFHKFc1wT9MQxnesanl1Hql` | 35.5K | 106.5 | 2025-07-25 | v2 | `lowrider.json` |
| Loot Bags | `EQCE80Aln8YfldnQLwWMvOfloLGgmPY0eGDJz9ufG3gRui3D` | 34.8K | 169.3 | 2025-03-05 | v2 | `lootbag.json` |
| Snoop Cigars | `EQA72Uevr_MHvzYwSCHJUK-uC6kd-w8kbxzhJ49WIiG-o6CD` | 32.8K | 22.5 | 2025-07-25 | v2 | `snoopcigar.json` |
| Chill Flames | `EQBlBJ4n01pmYez5VPd8Wo598s8agbQCyVOjucXKxLDAi9r7` | 30.2K | 6.8 | 2026-04-11 | v2 | `chillflame.json` |
| Precious Peaches | `EQA4i58iuS9DUYRtUZ97sZo5mnkbiYUBpWXQOe3dEUCcP1W8` | 29.1K | 318 | 2025-01-23 | v1 | `preciouspeach.json` |
| Kissed Frogs | `EQDTro-ogJbS7o-OBD6bt2NysPt7SnGm5zfuRXGB1nE_rbGa` | 28.2K | 89 | 2025-01-23 | v1 | `kissedfrog.json` |
| Vice Creams | `EQDc08YxzZWtlKAohSybNc3kXAkAPPtHch-jY_E6KMQ3b1mn` | 25.7K | 6.8 | 2026-04-16 | v2 | `vicecream.json` |
| Diamond Rings | `EQCWh1lPltyTwCWxCXm4umL5tPZoXR8kTIcT-pd0JqoadLHo` | 24.1K | 51.4 | 2025-03-05 | v2 | `diamondring.json` |
| Westside Signs | `EQDvZ_9Z3tJ9k6eELLtTeuQAz4yOOWyYFZfzqNv2dGJiHvrF` | 22.6K | 163 | 2025-07-25 | v2 | `westsidesign.json` |
| Astral Shards | `EQDIReleOkTxCD4g_XEm8xj0LYNg6-zMsTGAAwCA-vEbkGBu` | 22.6K | 156.9 | 2025-02-17 | v2 | `astralshard.json` |

All 20 collections share the same collection code (hash starting `iEEMIg+C`).

## Later batches
Add the next collections by 30-day volume in the same way: check all 6 points, add a row
here, add the address to `app/src/giftCollections.ts` and `chat-server/wrangler.toml`, run
`npm test`, and open a pull request for the owner.
