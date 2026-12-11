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
];
