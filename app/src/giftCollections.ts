// Telegram gift collections Twinseal accepts, mainnet. Item 31, 11 Dec 2026.
// No Vite or React here, so the tests can read this list directly.
//
// Each address was checked on-chain (toncenter) before it was added; the evidence is in
// docs/GIFT_COLLECTIONS.md. All of these must hold for every entry:
//   1. the collection's first transaction came from Telegram's gift deployer (GIFT_DEPLOYER);
//   2. the collection has no owner (nobody can change it);
//   3. no royalty_params (no royalty);
//   4. sample items: Fragment gift metadata, no get_editor (content can't be edited), and
//      item code = one of the 2 known library references (GIFT_ITEM_CODE_HASHES), which
//      fixes the code by its hash.
// Never add a collection by its name, picture or code alone: anyone can copy those.
// Changes only through a reviewed pull request that the owner merges.

export const GIFT_DEPLOYER = 'EQAVgTYjmtsV3VnfkMZB-e_TEs_rhmTyGPTD5fzp2V5sBwm6';
export const GIFT_ITEM_CODE_HASHES = [
    'MNzX1bb89ZaMJ5Hh4xrXMvJnLymG4daXDrA8yiLSMlE=', // v1 (older gifts), library 91d9e2ac...
    'i3EeaAlnLAM13GHR2h3MQFnJcySK9we9WGJFCF6nCzI=', // v2, library 2498bd63...
];

export const GIFT_COLLECTIONS_MAINNET: { address: string; name: string }[] = [
    // Scared Cats: Getgems 30-day volume 299.6K GRAM, floor 306 GRAM (11 Dec 2026)
    { address: 'EQATuUGdvrjLvTWE5ppVFOVCqU2dlCLUnKTsu0n1JYm9la10', name: 'Scared Cats' },
    // Swiss Watches: Getgems 30-day volume 104.3K GRAM, floor 79.3 GRAM (11 Dec 2026)
    { address: 'EQBI07PXew94YQz7GwN72nPNGF6htSTOJkuU4Kx_bjTZv32U', name: 'Swiss Watches' },
    // Durov's Caps: Getgems 30-day volume 86.5K GRAM, floor 469.2 GRAM (11 Dec 2026)
    { address: 'EQD9ikZq6xPgKjzmdBG0G0S80RvUJjbwgHrPZXDKc_wsE84w', name: "Durov's Caps" },
    // Hoarse Horses: Getgems 30-day volume 78.7K GRAM, floor 141.2 GRAM (11 Dec 2026)
    { address: 'EQCg0hbGPZjRBdcrE4yyPfMkdpZsYlVzlWQffqgT0r-r_4ya', name: 'Hoarse Horses' },
    // Toy Bears: Getgems 30-day volume 75.6K GRAM, floor 44 GRAM (11 Dec 2026)
    { address: 'EQC1gud6QO8NdJjVrqr7qFBMO0oQsktkvzhmIRoMKo8vxiyL', name: 'Toy Bears' },
    // Liberty Figures: Getgems 30-day volume 47.9K GRAM, floor 8.9 GRAM (11 Dec 2026)
    { address: 'EQBEngWldzev9oqzctu59Go9afX8HF8HksZ9pJ7x1bRJXsc7', name: 'Liberty Figures' },
    // Myth Masks: Getgems 30-day volume 46K GRAM, floor 11.9 GRAM (11 Dec 2026)
    { address: 'EQAl7z15dToc3k4Znk77i9laWPU3HvNXkwhn76fgHcUi9YSa', name: 'Myth Masks' },
    // Voodoo Dolls: Getgems 30-day volume 44K GRAM, floor 59.5 GRAM (11 Dec 2026)
    { address: 'EQCNsmpHqRSY_Dxnyh6P0MMO7zcABf8sVvG0wr245pBzO3B3', name: 'Voodoo Dolls' },
    // Snoop Doggs: Getgems 30-day volume 39.6K GRAM, floor 8.6 GRAM (11 Dec 2026)
    { address: 'EQAoJw7BpOcBD3y9voMuEQ-qhS3K4gtM-6EePLxkzk8iSifX', name: 'Snoop Doggs' },
    // Vintage Cigars: Getgems 30-day volume 39.6K GRAM, floor 59.9 GRAM (11 Dec 2026)
    { address: 'EQACcQpR2fmdeENWdE2YGQWHVxSTyA8Zq4_k7rk_IaxCRXNe', name: 'Vintage Cigars' },
    // Low Riders: Getgems 30-day volume 35.5K GRAM, floor 106.5 GRAM (11 Dec 2026)
    { address: 'EQDCPq7QSUvCmq7kBhmDulxVdeFHKFc1wT9MQxnesanl1Hql', name: 'Low Riders' },
    // Loot Bags: Getgems 30-day volume 34.8K GRAM, floor 169.3 GRAM (11 Dec 2026)
    { address: 'EQCE80Aln8YfldnQLwWMvOfloLGgmPY0eGDJz9ufG3gRui3D', name: 'Loot Bags' },
    // Snoop Cigars: Getgems 30-day volume 32.8K GRAM, floor 22.5 GRAM (11 Dec 2026)
    { address: 'EQA72Uevr_MHvzYwSCHJUK-uC6kd-w8kbxzhJ49WIiG-o6CD', name: 'Snoop Cigars' },
    // Chill Flames: Getgems 30-day volume 30.2K GRAM, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQBlBJ4n01pmYez5VPd8Wo598s8agbQCyVOjucXKxLDAi9r7', name: 'Chill Flames' },
    // Precious Peaches: Getgems 30-day volume 29.1K GRAM, floor 318 GRAM (11 Dec 2026)
    { address: 'EQA4i58iuS9DUYRtUZ97sZo5mnkbiYUBpWXQOe3dEUCcP1W8', name: 'Precious Peaches' },
    // Kissed Frogs: Getgems 30-day volume 28.2K GRAM, floor 89 GRAM (11 Dec 2026)
    { address: 'EQDTro-ogJbS7o-OBD6bt2NysPt7SnGm5zfuRXGB1nE_rbGa', name: 'Kissed Frogs' },
    // Vice Creams: Getgems 30-day volume 25.7K GRAM, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQDc08YxzZWtlKAohSybNc3kXAkAPPtHch-jY_E6KMQ3b1mn', name: 'Vice Creams' },
    // Diamond Rings: Getgems 30-day volume 24.1K GRAM, floor 51.4 GRAM (11 Dec 2026)
    { address: 'EQCWh1lPltyTwCWxCXm4umL5tPZoXR8kTIcT-pd0JqoadLHo', name: 'Diamond Rings' },
    // Westside Signs: Getgems 30-day volume 22.6K GRAM, floor 163 GRAM (11 Dec 2026)
    { address: 'EQDvZ_9Z3tJ9k6eELLtTeuQAz4yOOWyYFZfzqNv2dGJiHvrF', name: 'Westside Signs' },
    // Astral Shards: Getgems 30-day volume 22.6K GRAM, floor 156.9 GRAM (11 Dec 2026)
    { address: 'EQDIReleOkTxCD4g_XEm8xj0LYNg6-zMsTGAAwCA-vEbkGBu', name: 'Astral Shards' },
    // Batch 2 (item 37, 11 Dec 2026): Getgems 30-day ranks 27-66, floor under 500 GRAM.
    // Durov's Glasses: Getgems 30-day rank 27, volume 21.7K GRAM, floor 230.9 GRAM (11 Dec 2026)
    { address: 'EQDsNmzs1xb4df4U439Oo91bp-s2UDP_DxfL-E0Yhf4UULLu', name: "Durov's Glasses" },
    // Nail Bracelets: Getgems 30-day rank 28, volume 21.6K GRAM, floor 165 GRAM (11 Dec 2026)
    { address: 'EQAZjuUJmbP-V4Ryowjexh7bIcdNrrojr0WKSpdggB0zbst5', name: "Nail Bracelets" },
    // Signet Rings: Getgems 30-day rank 30, volume 20.7K GRAM, floor 45.2 GRAM (11 Dec 2026)
    { address: 'EQCrGA9slCoksgD-NyRDjtHySKN0Ts8k6hdueJkUkZZdD4_K', name: "Signet Rings" },
    // UFC Strikes: Getgems 30-day rank 31, volume 20.6K GRAM, floor 26.9 GRAM (11 Dec 2026)
    { address: 'EQDaj18cd61VLZHCHsM7sKbfxBudD3gaSfcN02olVnQ3BCIB', name: "UFC Strikes" },
    // Victory Medals: Getgems 30-day rank 32, volume 20.4K GRAM, floor 7 GRAM (11 Dec 2026)
    { address: 'EQC-ZdsouFU-xMa509yP8kzKceZnGV7lSQskxima1Mr3iDYB', name: "Victory Medals" },
    // Sky Stilettos: Getgems 30-day rank 33, volume 20.3K GRAM, floor 32.3 GRAM (11 Dec 2026)
    { address: 'EQAkqbUwkuFy5sgkgXEGSr9WSxnbslVCc25Ri9BfAEIzXFU-', name: "Sky Stilettos" },
    // Input Keys: Getgems 30-day rank 34, volume 19.7K GRAM, floor 8.9 GRAM (11 Dec 2026)
    { address: 'EQBSIId7sMmlqN8oBGaMNtUeuaLeSQPUR1ByMwpnfWL3hhZq', name: "Input Keys" },
    // Lol Pops: Getgems 30-day rank 35, volume 19.1K GRAM, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQC6zjid8vJNEWqcXk10XjsdDLRKbcPZzbHusuEW6FokOWIm', name: "Lol Pops" },
    // Eternal Roses: Getgems 30-day rank 37, volume 17.4K GRAM, floor 42.9 GRAM (11 Dec 2026)
    { address: 'EQDumy3bnZYzV4bSWMSSZkmXqx50XuH5d9RlX_yEi2FNlivk', name: "Eternal Roses" },
    // Ice Creams: Getgems 30-day rank 38, volume 17.3K GRAM, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQBUvskEvmWdp_V6HX-2Tyfp4mFSzMzdg9TaUz6zKVz6Ov3f', name: "Ice Creams" },
    // Swag Bags: Getgems 30-day rank 39, volume 17.2K GRAM, floor 8.6 GRAM (11 Dec 2026)
    { address: 'EQCgaTxb2wA_3Bi8Ec4FFNu8CauoHo0VPpnwxdrhAgOrOXvA', name: "Swag Bags" },
    // Spring Baskets: Getgems 30-day rank 40, volume 16.7K GRAM, floor 8.7 GRAM (11 Dec 2026)
    { address: 'EQCZ4-h65iTiWDPRPcLlS63gbcS40YBadEFLA4W-iIWUZld0', name: "Spring Baskets" },
    // Mood Packs: Getgems 30-day rank 41, volume 16.1K GRAM, floor 7.1 GRAM (11 Dec 2026)
    { address: 'EQBV5XozKA0e06Z5y6eL7pWrUUpEolbPhNdcNS0K4ZDk1jCs', name: "Mood Packs" },
    // Stellar Rockets: Getgems 30-day rank 42, volume 16K GRAM, floor 7.9 GRAM (11 Dec 2026)
    { address: 'EQDIruSTyxvq60gUH8j2kkj3qzoBrBaJy9WkKbeNNRasWe4j', name: "Stellar Rockets" },
    // Easter Eggs: Getgems 30-day rank 43, volume 15.8K GRAM, floor 6.9 GRAM (11 Dec 2026)
    { address: 'EQAwnP7dGfE_WO0xiCiulkAXUG1K1bWH1vE1k64T4G-7gruO', name: "Easter Eggs" },
    // Santa Hats: Getgems 30-day rank 44, volume 15.3K GRAM, floor 10.7 GRAM (11 Dec 2026)
    { address: 'EQAaTIR7oJyowDiumYLVN0oe61kGE3I6EPEn7WgHPGuWAeCy', name: "Santa Hats" },
    // Sharp Tongues: Getgems 30-day rank 45, volume 14.9K GRAM, floor 62.7 GRAM (11 Dec 2026)
    { address: 'EQBw2tO5UaJ4c_YXt3I8y5KD0k37staZxedV2O5HmryiK0dN', name: "Sharp Tongues" },
    // Trapped Hearts: Getgems 30-day rank 47, floor 25.9 GRAM (11 Dec 2026)
    { address: 'EQCyAMkb6bNyNlKPH0tJbubk1VVjASqyq9sZwkJ8AbxMkxxU', name: "Trapped Hearts" },
    // Cupid Charms: Getgems 30-day rank 48, floor 32.7 GRAM (11 Dec 2026)
    { address: 'EQA0JBiVCjdgqkiHiYmIgTUBbZI6mNbnSymqf0HFC7FhxpuT', name: "Cupid Charms" },
    // Light Swords: Getgems 30-day rank 49, floor 9.2 GRAM (11 Dec 2026)
    { address: 'EQDRrfw5pgIC4e6NafUAx52Z9Ym6q1k26xxaXR_qx0LKJJ7D', name: "Light Swords" },
    // Clover Pins: Getgems 30-day rank 50, floor 7.9 GRAM (11 Dec 2026)
    { address: 'EQAXHW9KVYYgDmLaUNcgzNPZ4WKGek97-ldsd0fPUHg4K7SU', name: "Clover Pins" },
    // Lucky Lockets: Getgems 30-day rank 51, floor 17.7 GRAM (11 Dec 2026)
    { address: 'EQArKKrJoXA8ZF4wBoP88HfW1bB6WsD2fyZSoTThDNEZRcoo', name: "Lucky Lockets" },
    // Instant Ramens: Getgems 30-day rank 52, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQBIj0uF-qIASqv6qIvcTif2wKSdt4WQc4mcoBywNp5GntuG', name: "Instant Ramens" },
    // Jolly Chimps: Getgems 30-day rank 53, floor 11.2 GRAM (11 Dec 2026)
    { address: 'EQCeTSJOPXP_SSvOjILY-kui4bGHUmsa-U7TXP4DjUANTl4s', name: "Jolly Chimps" },
    // Perfume Bottles: Getgems 30-day rank 54, floor 98.9 GRAM (11 Dec 2026)
    { address: 'EQDJsN9OJBhKGZoWZWtkEpzkCfIu16Z9UzTWbYjeLpuHdT5f', name: "Perfume Bottles" },
    // Khabib's Papakhas: Getgems 30-day rank 55, floor 40 GRAM (11 Dec 2026)
    { address: 'EQDsiZuliQn_FTUeyCVaVhojljY7LmimdUtJK1SntGTzff5z', name: "Khabib's Papakhas" },
    // Neko Helmets: Getgems 30-day rank 56, floor 52.7 GRAM (11 Dec 2026)
    { address: 'EQBayCY2wZwrVBExNfLL8v9K0mHNmrQTntZldgpYiRwB_QKK', name: "Neko Helmets" },
    // Rare Birds: Getgems 30-day rank 57, floor 38.6 GRAM (11 Dec 2026)
    { address: 'EQAIwEMO6wB8Iby8Va0EQGPkDWcVc6uUmMOfXmEyqZmM93sl', name: "Rare Birds" },
    // Evil Eyes: Getgems 30-day rank 58, floor 12.7 GRAM (11 Dec 2026)
    { address: 'EQDQ6DjRabTYSAxf2xrZsnsXtqcIm1bj9dF5x_h8lNjWPmH4', name: "Evil Eyes" },
    // Lush Bouquets: Getgems 30-day rank 60, floor 10.6 GRAM (11 Dec 2026)
    { address: 'EQA2lHcvZWW_bN_2NMKrkEUv9xz6fx8wTE5upa8u1neZb6hJ', name: "Lush Bouquets" },
    // Bonded Rings: Getgems 30-day rank 61, floor 58.6 GRAM (11 Dec 2026)
    { address: 'EQCMBgeRNOjZo6A_GpF4G66VTA8V4vpSitIZzJP3Qz4ZO5YM', name: "Bonded Rings" },
    // Faith Amulets: Getgems 30-day rank 62, floor 8.6 GRAM (11 Dec 2026)
    { address: 'EQD9z87hRZAV7C2MV1gk39-bSg5Yfs2EdMr9HfK81IuB2Rlc', name: "Faith Amulets" },
    // Pool Floats: Getgems 30-day rank 63, floor 6.8 GRAM (11 Dec 2026)
    { address: 'EQD1YFp12AGEgX6C3uiWh751EcRxPZo6GtBmHziY29jcbQzS', name: "Pool Floats" },
    // Ion Gems: Getgems 30-day rank 64, floor 101 GRAM (11 Dec 2026)
    { address: 'EQDL7HMbca0FufrjHFcRoiLkEiOXkXoO_vH2gVUN8JNp4khK', name: "Ion Gems" },
    // Mighty Arms: Getgems 30-day rank 65, floor 157.8 GRAM (11 Dec 2026)
    { address: 'EQDeX0F1GDugNjtxkFRihu9ZyFFumBv2jYF5Al1thx2ADDQs', name: "Mighty Arms" },
    // Timeless Books: Getgems 30-day rank 66, floor 7.3 GRAM (11 Dec 2026)
    { address: 'EQC212djrq0gglQXi8MSFX1bcw4LHw3Es62lKvt1lZzzsYuF', name: "Timeless Books" },
    // Heroic Helmets: Getgems 30-day rank 67, floor 223.3 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAlROpjm1k1mW30r61qRx3lYHsZkTKXVSiaHEIhOlnYA4oy', name: "Heroic Helmets" },
    // Ginger Cookies: Getgems 30-day rank 68, floor 8 GRAM (11 Dec 2026, batch 3)
    { address: 'EQBCe75G0AhjqC64B7H_BHP0wgfONX_x98rszmsEwndDVAjG', name: "Ginger Cookies" },
    // Crystal Balls: Getgems 30-day rank 69, floor 22 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAtgbhSHOqTxjuRLLOAab6T66FPcQWTNd_DT3VgCG1-tHJw', name: "Crystal Balls" },
    // Happy Brownies: Getgems 30-day rank 70, floor 7.2 GRAM (11 Dec 2026, batch 3)
    { address: 'EQB1ATaKGNYk6T5R2cA18BOF-KB_idaKKigwYI2jtjWuLg8n', name: "Happy Brownies" },
    // Xmas Stockings: Getgems 30-day rank 71, floor 6.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDz_VecErEBTLOTiR1tq0VS3lZuHHqhYmhZbthcrbFk7ztK', name: "Xmas Stockings" },
    // Fine Pens: Getgems 30-day rank 72, floor 12.4 GRAM (11 Dec 2026, batch 3)
    { address: 'EQBCwFnalN0aGzoJgVihtMLTeXuKO_tHIxq7bddNlnH2JoVB', name: "Fine Pens" },
    // Desk Calendars: Getgems 30-day rank 73, floor 7.6 GRAM (11 Dec 2026, batch 3)
    { address: 'EQBMcfMAZlMUr1W3X8kdEw3fJMUAaWH4-XcmE5R5RfFIY0E2', name: "Desk Calendars" },
    // Jelly Bunnies: Getgems 30-day rank 74, floor 14 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAwzubeoJwnqmmBuTPpnUSurRzWPB8ERzcfzx55Z2YjE0jx', name: "Jelly Bunnies" },
    // Whip Cupcakes: Getgems 30-day rank 75, floor 6.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAo_snApDDqF6GKV0xe_T5oe28r842gJtgmkgPMhX0-dRkh', name: "Whip Cupcakes" },
    // Electric Skulls: Getgems 30-day rank 76, floor 41.5 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAOYYJib8K6-91TjeOYRbWEtbtRJHXKoWltnULwdaqd7mR5', name: "Electric Skulls" },
    // Sakura Flowers: Getgems 30-day rank 77, floor 14.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCDBbQYbv3n91TwywBRD9YrJNuNVmbD3Sprpq6hWIDHVu4p', name: "Sakura Flowers" },
    // Moon Pendants: Getgems 30-day rank 78, floor 9.7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQC7oPa-gJDZ6JRwW0WW4WH_Vjn7ioKmfDdFItD7nYFGdbuU', name: "Moon Pendants" },
    // Love Potions: Getgems 30-day rank 79, floor 24.8 GRAM (11 Dec 2026, batch 3)
    { address: 'EQD7yDu2WCgd9Uzx1dF_DQkWK7IZJJ4Mp9M9g1rGUUiQE43m', name: "Love Potions" },
    // Restless Jars: Getgems 30-day rank 81, floor 7.7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDycOgkLwcfPDokh8q-2DIUzVhPetdFuZmwrFYFP6i1nZ_u', name: "Restless Jars" },
    // Artisan Bricks: Getgems 30-day rank 82, floor 95 GRAM (11 Dec 2026, batch 3)
    { address: 'EQA2RI7XvIs9wJQKrxkTb7YtpeUuaD-p0eT5uBe4bkcGT2bd', name: "Artisan Bricks" },
    // Bunny Muffins: Getgems 30-day rank 83, floor 13.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQA3-i1IUFjWyDhaIoCGdYUB4nt2IYaT3T-95CHPrSvV3AfX', name: "Bunny Muffins" },
    // Jester Hats: Getgems 30-day rank 84, floor 6.8 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCBK_JBASAA5XVz1D17Pn--kQaMWm0b9wReVtsEdRO4Tgy9', name: "Jester Hats" },
    // B-Day Candles: Getgems 30-day rank 85, floor 7.3 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCwEFfUbbR-22fn3VgxUpBil7bwBQqEHm7wgQYbWY9c08YJ', name: "B-Day Candles" },
    // Party Sparklers: Getgems 30-day rank 86, floor 7.6 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCa1I09fE9UoTV6awM6QC9-fkv51hoii24w1tJoFfigG_ax', name: "Party Sparklers" },
    // Gem Signets: Getgems 30-day rank 87, floor 83 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAqtF5tZIgNZal80ChzdPMvZCN8OEbJCVJPn_0xNPghQJPW', name: "Gem Signets" },
    // Hanging Stars: Getgems 30-day rank 88, floor 13 GRAM (11 Dec 2026, batch 3)
    { address: 'EQB8zLzEOFQK3qTyMYgPD8BuzmNwblnouqaB80PW-s2E7nct', name: "Hanging Stars" },
    // Lunar Snakes: Getgems 30-day rank 89, floor 7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQC2lsUy1SKxJEJBwj5ZCfVnLPvAqDqy5c26Xg8xS_pDTXGk', name: "Lunar Snakes" },
    // Candy Canes: Getgems 30-day rank 90, floor 7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDLM65t0shS7gZAg0lMltGHYhsU94PzsMJHhYibmRV7kdUs', name: "Candy Canes" },
    // Spy Agarics: Getgems 30-day rank 91, floor 9.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQD6mH9bwbn6S3M_tCRWOvqAIW8M34kRwbI01niGLRPeDPsl', name: "Spy Agarics" },
    // Berry Boxes: Getgems 30-day rank 92, floor 14.5 GRAM (11 Dec 2026, batch 3)
    { address: 'EQB4x3sT1DVdODzay3H-4VJIdOooS5-kTgyKcYMZWogPOsiq', name: "Berry Boxes" },
    // Mini Oscars: Getgems 30-day rank 93, floor 98.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCZxxFMS-y1hcGADL6EPB7usNstQqD9u-yBaYpXVVMr75NF', name: "Mini Oscars" },
    // Homemade Cakes: Getgems 30-day rank 94, floor 7.8 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCefrjhCD2_7HRIr2lmwt9ZaqeG_tdseBvADC66833kBS3y', name: "Homemade Cakes" },
    // Top Hats: Getgems 30-day rank 95, floor 14.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQADvJxMxCHA7fRlYjoceBORf7RwKs0rzjVaKepQACMnZzG7', name: "Top Hats" },
    // Winter Wreaths: Getgems 30-day rank 96, floor 8.3 GRAM (11 Dec 2026, batch 3)
    { address: 'EQC8WVW9DSN4PPfFlCW2AHJkXxBUHBFsvnhXiYqSTpD7tXsp', name: "Winter Wreaths" },
    // Fresh Socks: Getgems 30-day rank 97, floor 7.5 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAUffQWl09_yhXDTp8oN13Px8ygPm0xcyNGhHOiONV-x3om', name: "Fresh Socks" },
    // Tama Gadgets: Getgems 30-day rank 99, floor 7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQA_kx2WOydXWzYUYO1DP80aHl4yhlLGYhxjPAtRPNjMgfYM', name: "Tama Gadgets" },
    // Genie Lamps: Getgems 30-day rank 100, floor 49.9 GRAM (11 Dec 2026, batch 3)
    { address: 'EQCt2C3yCRNX267B3l6h1QsU6agm4ZgTAb7NpVGiFKlBXOAA', name: "Genie Lamps" },
    // Snow Globes: Getgems 30-day rank 101, floor 11 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAPNu648fe_uqUoeH6V_-fIDJYea_5Xu2rXn6iZFil49bMY', name: "Snow Globes" },
    // Bow Ties: Getgems 30-day rank 102, floor 8.4 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDpxJ6VAwUA-tX6w8ACnoAJLrP3hKWmieBl71uv1_qKRD3x', name: "Bow Ties" },
    // Surge Boards: Getgems 30-day rank 103, floor 10.3 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDLda715GocP1sYDkCecPhO7eFNsNvARD4pumbGSan96wvZ', name: "Surge Boards" },
    // Magic Potions: Getgems 30-day rank 104, floor 82.6 GRAM (11 Dec 2026, batch 3)
    { address: 'EQAtFU9GrGfix4UG9DOivN58QxvgBJUaAZ_pdZBZCmbhKo4P', name: "Magic Potions" },
    // Pet Snakes: Getgems 30-day rank 105, floor 7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQBBLRFtC_3PLxNpWX5nfchwapk7eWcG3dzKoxbV6cWzqROo', name: "Pet Snakes" },
    // Star Notepads: Getgems 30-day rank 106, floor 7.7 GRAM (11 Dec 2026, batch 3)
    { address: 'EQBAXR68f1UgRhToFR_bXY1zPJy5O6sm2St0CRTo92BTxGiH', name: "Star Notepads" },
    // Valentine Boxes: Getgems 30-day rank 107, floor 19.8 GRAM (11 Dec 2026, batch 3)
    { address: 'EQDjBdu3zS-JT94OwIup4KVNaQjxDzGcIPRJ24Ha0Y8jLw83', name: "Valentine Boxes" },
];
