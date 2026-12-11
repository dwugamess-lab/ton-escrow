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

## Batch 2 (checked 11 Dec 2026, toncenter v3)
The next collections on Getgems' 30-day volume list (ranks 27 to 66). Skipped: Intelligence
Cups (floor 1,200 GRAM, above the cap) and NOT Wise: Items (not a Telegram gift).
**Held back: Mirage Lamps** (`EQA9OncWIb9gRgD7LDl_Jc5E34Rx4DeGUyQD-LR4TNKESjG1`). Its very first
transaction (12 Oct 2026) came from another wallet (`EQBYTuYb...GEMS`), which only sent GRAM to the
address before Telegram's deployer set it up on 20 Oct 2026. Everything else passed, but rule 1
says "first transaction", so it waits for a person to decide.

For all 36 below: deployed by the gift deployer (point 1), no owner (2), no royalty (3), and 2
sample items each (items 8 and 9 of the collection) had Fragment gift metadata, no editor and a
known code (4, 5). Floors are Getgems' on 11 Dec 2026, all under 500 GRAM (6). Same collection
code as batch 1 (hash starting `iEEMIg+C`).

| Collection | Address | Getgems 30-day rank | Floor (GRAM) | Deployed (UTC) | Item code | Collection metadata |
|---|---|---|---|---|---|---|
| Durov's Glasses | `EQDsNmzs1xb4df4U439Oo91bp-s2UDP_DxfL-E0Yhf4UULLu` | 27 | 230.9 | 2026-08-14 | v2 | `durovsglasses.json` |
| Nail Bracelets | `EQAZjuUJmbP-V4Ryowjexh7bIcdNrrojr0WKSpdggB0zbst5` | 28 | 165 | 2025-06-06 | v2 | `nailbracelet.json` |
| Signet Rings | `EQCrGA9slCoksgD-NyRDjtHySKN0Ts8k6hdueJkUkZZdD4_K` | 30 | 45.2 | 2025-01-23 | v1 | `signetring.json` |
| UFC Strikes | `EQDaj18cd61VLZHCHsM7sKbfxBudD3gaSfcN02olVnQ3BCIB` | 31 | 26.9 | 2025-12-23 | v2 | `ufcstrike.json` |
| Victory Medals | `EQC-ZdsouFU-xMa509yP8kzKceZnGV7lSQskxima1Mr3iDYB` | 32 | 7 | 2026-02-11 | v2 | `victorymedal.json` |
| Sky Stilettos | `EQAkqbUwkuFy5sgkgXEGSr9WSxnbslVCc25Ri9BfAEIzXFU-` | 33 | 32.3 | 2025-09-23 | v2 | `skystilettos.json` |
| Input Keys | `EQBSIId7sMmlqN8oBGaMNtUeuaLeSQPUR1ByMwpnfWL3hhZq` | 34 | 8.9 | 2025-09-18 | v2 | `inputkey.json` |
| Lol Pops | `EQC6zjid8vJNEWqcXk10XjsdDLRKbcPZzbHusuEW6FokOWIm` | 35 | 6.8 | 2025-02-17 | v2 | `lolpop.json` |
| Eternal Roses | `EQDumy3bnZYzV4bSWMSSZkmXqx50XuH5d9RlX_yEi2FNlivk` | 37 | 42.9 | 2025-01-23 | v1 | `eternalrose.json` |
| Ice Creams | `EQBUvskEvmWdp_V6HX-2Tyfp4mFSzMzdg9TaUz6zKVz6Ov3f` | 38 | 6.8 | 2025-10-28 | v2 | `icecream.json` |
| Swag Bags | `EQCgaTxb2wA_3Bi8Ec4FFNu8CauoHo0VPpnwxdrhAgOrOXvA` | 39 | 8.6 | 2025-07-25 | v2 | `swagbag.json` |
| Spring Baskets | `EQCZ4-h65iTiWDPRPcLlS63gbcS40YBadEFLA4W-iIWUZld0` | 40 | 8.7 | 2025-10-28 | v2 | `springbasket.json` |
| Mood Packs | `EQBV5XozKA0e06Z5y6eL7pWrUUpEolbPhNdcNS0K4ZDk1jCs` | 41 | 7.1 | 2026-04-06 | v2 | `moodpack.json` |
| Stellar Rockets | `EQDIruSTyxvq60gUH8j2kkj3qzoBrBaJy9WkKbeNNRasWe4j` | 42 | 7.9 | 2025-08-29 | v2 | `stellarrocket.json` |
| Easter Eggs | `EQAwnP7dGfE_WO0xiCiulkAXUG1K1bWH1vE1k64T4G-7gruO` | 43 | 6.9 | 2025-05-07 | v2 | `easteregg.json` |
| Santa Hats | `EQAaTIR7oJyowDiumYLVN0oe61kGE3I6EPEn7WgHPGuWAeCy` | 44 | 10.7 | 2025-01-23 | v1 | `santahat.json` |
| Sharp Tongues | `EQBw2tO5UaJ4c_YXt3I8y5KD0k37staZxedV2O5HmryiK0dN` | 45 | 62.7 | 2025-01-23 | v1 | `sharptongue.json` |
| Trapped Hearts | `EQCyAMkb6bNyNlKPH0tJbubk1VVjASqyq9sZwkJ8AbxMkxxU` | 47 | 25.9 | 2025-01-23 | v1 | `trappedheart.json` |
| Cupid Charms | `EQA0JBiVCjdgqkiHiYmIgTUBbZI6mNbnSymqf0HFC7FhxpuT` | 48 | 32.7 | 2025-07-24 | v2 | `cupidcharm.json` |
| Light Swords | `EQDRrfw5pgIC4e6NafUAx52Z9Ym6q1k26xxaXR_qx0LKJJ7D` | 49 | 9.2 | 2025-06-06 | v2 | `lightsword.json` |
| Clover Pins | `EQAXHW9KVYYgDmLaUNcgzNPZ4WKGek97-ldsd0fPUHg4K7SU` | 50 | 7.9 | 2025-09-23 | v2 | `cloverpin.json` |
| Lucky Lockets | `EQArKKrJoXA8ZF4wBoP88HfW1bB6WsD2fyZSoTThDNEZRcoo` | 51 | 17.7 | 2026-10-28 | v2 | `luckylocket.json` |
| Instant Ramens | `EQBIj0uF-qIASqv6qIvcTif2wKSdt4WQc4mcoBywNp5GntuG` | 52 | 6.8 | 2025-10-28 | v2 | `instantramen.json` |
| Jolly Chimps | `EQCeTSJOPXP_SSvOjILY-kui4bGHUmsa-U7TXP4DjUANTl4s` | 53 | 11.2 | 2025-08-29 | v2 | `jollychimp.json` |
| Perfume Bottles | `EQDJsN9OJBhKGZoWZWtkEpzkCfIu16Z9UzTWbYjeLpuHdT5f` | 54 | 98.9 | 2025-01-23 | v1 | `perfumebottle.json` |
| Khabib's Papakhas | `EQDsiZuliQn_FTUeyCVaVhojljY7LmimdUtJK1SntGTzff5z` | 55 | 40 | 2025-12-10 | v2 | `khabibspapakha.json` |
| Neko Helmets | `EQBayCY2wZwrVBExNfLL8v9K0mHNmrQTntZldgpYiRwB_QKK` | 56 | 52.7 | 2025-03-26 | v2 | `nekohelmet.json` |
| Rare Birds | `EQAIwEMO6wB8Iby8Va0EQGPkDWcVc6uUmMOfXmEyqZmM93sl` | 57 | 38.6 | 2026-02-23 | v2 | `rarebird.json` |
| Evil Eyes | `EQDQ6DjRabTYSAxf2xrZsnsXtqcIm1bj9dF5x_h8lNjWPmH4` | 58 | 12.7 | 2025-01-23 | v1 | `evileye.json` |
| Lush Bouquets | `EQA2lHcvZWW_bN_2NMKrkEUv9xz6fx8wTE5upa8u1neZb6hJ` | 60 | 10.6 | 2025-06-27 | v2 | `lushbouquet.json` |
| Bonded Rings | `EQCMBgeRNOjZo6A_GpF4G66VTA8V4vpSitIZzJP3Qz4ZO5YM` | 61 | 58.6 | 2025-05-23 | v2 | `bondedring.json` |
| Faith Amulets | `EQD9z87hRZAV7C2MV1gk39-bSg5Yfs2EdMr9HfK81IuB2Rlc` | 62 | 8.6 | 2025-10-28 | v2 | `faithamulet.json` |
| Pool Floats | `EQD1YFp12AGEgX6C3uiWh751EcRxPZo6GtBmHziY29jcbQzS` | 63 | 6.8 | 2026-04-06 | v2 | `poolfloat.json` |
| Ion Gems | `EQDL7HMbca0FufrjHFcRoiLkEiOXkXoO_vH2gVUN8JNp4khK` | 64 | 101 | 2025-02-17 | v2 | `iongem.json` |
| Mighty Arms | `EQDeX0F1GDugNjtxkFRihu9ZyFFumBv2jYF5Al1thx2ADDQs` | 65 | 157.8 | 2025-09-19 | v2 | `mightyarm.json` |
| Timeless Books | `EQC212djrq0gglQXi8MSFX1bcw4LHw3Es62lKvt1lZzzsYuF` | 66 | 7.3 | 2026-04-11 | v2 | `timelessbook.json` |

## Later batches
Add the next collections by 30-day volume in the same way: check all 6 points, add a row
here, add the address to `app/src/giftCollections.ts` and `chat-server/wrangler.toml`, run
`npm test`, and open a pull request for the owner.
