# Tutorial video script: list, buy, cancel and refund

For a screen recording of the Twinseal Mini App on a phone, about 3 to 4 minutes. Each step says what to tap,
what the screen shows (words copied from the app, in **bold quotes**), and a line of voice-over.

Checked against the app code on 8 Dec 2026 (`app/src/App.tsx`, `app/src/ui/*.tsx`). If the app wording
changes, update this script before recording.

**Before recording**

- Two wallets in Tonkeeper (or another TON Connect wallet): a **seller** that holds a cheap Telegram username
  or +888 number, and a **buyer** with a few GRAM. Use the smallest prices (0.1 to 1 GRAM).
- In this script the item is called `@yourname` and the price is `1 GRAM`. Replace them with the real ones.
- Hide anything private: wallet balances you don't want shown, other chats, notifications.
- Never show a recovery phrase or a wallet password, even by accident.

---

## Scene 1: Open Twinseal (about 20 s)

| # | Tap | Screen shows | Voice-over |
|---|---|---|---|
| 1.1 | In Telegram, open **@TwinsealBot** and tap the **"Open Twinseal"** button | The app opens. A sheet: **"Twinseal is in beta"**, **"Not yet professionally audited. Use small amounts."**, a table with **"Most per trade" 500 GRAM**, **"Twinseal fee" 0%**, **"Who holds your item" "Its own escrow contract, never Twinseal"** | "Twinseal is a safe way to buy and sell Telegram usernames and numbers. Your item is never held by us: each trade gets its own escrow contract." |
| 1.2 | Tap **"Got it"** | The Market: search bar **"Search @name, +888 or address"**, tabs at the bottom **Market · Sell · My trades** | "It's in beta, so there's a 500 GRAM limit per trade, and no fee." |
| 1.3 | Tap **"Connect Wallet"** (top right), pick the wallet, approve in the wallet | The button now shows the wallet address | "Connect your wallet. Twinseal never asks for your recovery words." |

## Scene 2: List an item for sale (seller wallet, about 60 s)

| # | Tap | Screen shows | Voice-over |
|---|---|---|---|
| 2.1 | Tap **Sell** at the bottom | **"Sell · Step 1 of 4"**, **"What do you want to sell?"**, your items grouped by collection with **"✓ Twinseal-verified"** | "Tap Sell and pick what you want to sell." |
| 2.2 | Tap `@yourname`, then **"Continue with @yourname"** | **"Sell · Step 2 of 4"**, **"Set your price"**, a big price field with **GRAM** | |
| 2.3 | Type `1` | A table: **"Buyer pays" 1 GRAM**, **"Twinseal fee (beta)" 0%**, **"You receive" 1 GRAM**. Under the field: **"Minimum 0.1 · maximum 500 GRAM during beta."** | "Set your price. During the beta you keep all of it." |
| 2.4 | Tap **"Review costs"** | **"Sell · Step 3 of 4"**, **"List @yourname for 1 GRAM"**, **"Listing takes two signatures in your wallet. Here is what each one costs."** Card **"Signature 1 · Create the listing"** (Listing setup 0.1 GRAM) and **"Signature 2 · Lock @yourname"** (gas 0.15). Green box **"You send in total ≈ 0.25 GRAM"** and **"≈ 0.1 comes back right after signature 2."** | "Listing takes two signatures. Most of the gas comes back." |
| 2.5 | (Only if shown) | A line **"Telegram top-up (stays inside @yourname and goes to the buyer)"** with **"Telegram requires every username and number to hold 1 GRAM. This one holds less."** The total goes up by that amount | "If Telegram's 1 GRAM rule applies, the app adds the top-up for you." |
| 2.6 | Tap **"Start: signature 1 of 2"** | Sheet **"Check before you sign"**: the item card, a table ending **"You send now"**, and the full address under **"Goes to: the Twinseal registry"** | "Before every signature, Twinseal shows exactly what you send and where. Check the full address in your wallet matches." |
| 2.7 | Tap **"Yes, create the listing for @yourname"**, approve in the wallet | Back in the app: **"Sell · Step 4 of 4"**, **"Two signatures"**, then a blue card **"Sent. Waiting for the network to confirm…"** and a green one **"Listing created (signature 1 of 2). Now lock the item to go live."** | "Signature one creates your own listing contract." |
| 2.8 | Tap **"Continue: signature 2 of 2"** | Sheet **"Check before you sign"** with **"Your wallet sends this to: @yourname itself"** and **"Moves to: your @yourname listing"** | "Signature two moves the item into that contract. Only you can cancel it." |
| 2.9 | Tap **"Yes, lock @yourname"**, approve in the wallet | **"@yourname is live"**, both steps ticked, **"Locked. Buyers can see it now."**, green card **"@yourname is live. Buyers can see it now."** | |
| 2.10 | Tap **"Done"** | The Market shows `@yourname` with **"✓ Twinseal-verified"** and **1 GRAM** | "That's it: your item is on the Market." |

Tip for the video: between 2.7 and 2.8 you can mention **"Need a break? You can leave now. Your listing waits under My trades with a Finish button…"**

## Scene 3: Buy it (buyer wallet, about 40 s)

Switch wallets: tap the wallet button at the top, disconnect, connect the buyer wallet.

| # | Tap | Screen shows | Voice-over |
|---|---|---|---|
| 3.1 | On **Market**, tap `@yourname` | The item page: name, **"✓ Twinseal-verified · Telegram Usernames"**, **1 GRAM**, **"Twinseal fee 0%"**, seller, **"How it works" "The item sits in an escrow contract. You pay, it is sent to you in the same step."**, **"Item address (full)"**, **"View on Tonviewer"** | "On the buyer's side, open the item. Twinseal checked it's a real Telegram username." |
| 3.2 | Tap **"Buy for 1 GRAM"** | Sheet **"Check before you sign"**: **"Price" 1 GRAM**, **"Gas (unused part refunded)" 0.15 GRAM**, **"You send now" 1.15 GRAM**, the full address under **"Your 1.15 GRAM goes to: the @yourname listing"** and **"You receive: @yourname"** | "You pay the price plus a little gas. Unused gas comes back." |
| 3.3 | Tap **"Yes, buy @yourname"**, approve in the wallet | **"Sent. Waiting for the network to confirm…"** **"Usually 5 to 15 seconds. You can leave this screen."**, then **"@yourname is yours. It is on its way to your wallet."** | "One step: the GRAM goes to the seller and the username comes to you at the same moment." |
| 3.4 | Tap **My trades**, then **History** | A card `@yourname` with the badge **"Bought"** and **"You paid 1 GRAM"** | "Every trade is in My trades, and on the public blockchain." |

## Scene 4: Cancel a listing (seller wallet, about 30 s)

Use a second item, or list `@yourname` again from the buyer wallet.

| # | Tap | Screen shows | Voice-over |
|---|---|---|---|
| 4.1 | **My trades** → **Listings** | Your listing with the green badge **"Live"** and a **"Cancel listing"** button | "Changed your mind? You can cancel any time before someone buys." |
| 4.2 | Tap **"Cancel listing"** | Sheet **"Confirm"** | |
| 4.3 | Tap **"Yes, cancel the @yourname listing"**, approve in the wallet | **"Listing cancelled. Anything it held is on its way back to you."** | "The item goes straight back to your wallet, with the unused setup GRAM." |
| 4.4 | **History** | Badge **"Cancelled"**, **"Listing cancelled, item returned to you"** | |

## Scene 5: Get your GRAM back from an offer (buyer wallet, about 40 s)

| # | Tap | Screen shows | Voice-over |
|---|---|---|---|
| 5.1 | On the item page of any listed item, tap **"Make an offer"** (or on **Market** search a name that isn't listed and tap **"Make an offer on @name"**) | A card **"Make an offer for @name"**, a field **"Your offer in GRAM"** and a choice of **24 hours / 3 days / 7 days** | "You can also make an offer, on any username, even one that isn't for sale." |
| 5.2 | Type `0.1`, tap **"Review offer"** | **"Check before you sign"**: **"Offer (held in escrow until accepted or withdrawn)"**, **"Gas (unused part refunded)" 0.2 GRAM**, **"Your GRAM goes to: the Twinseal registry"** | "Your GRAM waits in its own escrow contract, not with us." |
| 5.3 | Tap **"Yes, offer 0.1 GRAM for @name"**, approve | **"Offer placed. You'll find it under My trades › Offers."** | |
| 5.4 | **My trades** → **Offers** | **"Your offer on @name"**, badge **"Waiting"**, **"0.1 GRAM held in escrow · expires …"**, button **"Withdraw offer"** | |
| 5.5 | Tap **"Withdraw offer"**, then **"Yes, withdraw my offer"**, approve | **"Offer withdrawn. Your GRAM is on its way back."** | "Withdraw any time before the owner accepts, and your GRAM comes back." |
| 5.6 | (Say only) | If an offer expires, it shows **"Expired"** with **"Get my GRAM back"** | "If it expires, tap Get my GRAM back." |

## Closing (about 10 s)

Show the Market. Voice-over: "Twinseal: every trade is its own escrow contract, and you see every address before you
sign. Only use @TwinsealBot. Terms, privacy and the security summary are linked at the bottom of the app."

---

## Wording check

Every **bold quoted** phrase above was compared with the app code. Fixed text comes straight from these places:

| Screen | File |
|---|---|
| Beta sheet, footer, wallet button | `app/src/App.tsx` |
| Sell steps 1 to 4, cancel listing | `app/src/ui/Sell.tsx` |
| Market, item page, offer form | `app/src/ui/Market.tsx` |
| "Check before you sign" sheet, status cards | `app/src/ui/common.tsx` |
| My trades tabs, badges, Withdraw / Get my GRAM back | `app/src/ui/MyTrades.tsx` |
| Item picker | `app/src/ui/Picker.tsx` |

Amounts shown (0.1 setup, 0.15 lock gas, 0.15 buy gas, 0.2 offer gas) come from `GAS` in `app/src/config.ts`.
"Connect Wallet" is the TON Connect button's own label and may differ by language.
