// Shared messages, constants and helpers used by every contract.

// ---------------------------------------------------------------
// TEP-62 NFT standard messages (fixed opcodes from the standard)
// ---------------------------------------------------------------
message(0x5fcc3d14) NftTransfer {
    queryId: Int as uint64;
    newOwner: Address;
    responseDestination: Address;
    customPayload: Cell?;
    forwardAmount: Int as coins;
    forwardPayload: Slice as remaining;
}

message(0x05138d91) OwnershipAssigned {
    queryId: Int as uint64;
    prevOwner: Address;
    forwardPayload: Slice as remaining;
}

// Sent by the registry to a freshly deployed trade contract. Only a
// trade contract that received this from its registry is genuine.
message(0x7a3e0001) DeployChild {
    queryId: Int as uint64;
}

// Recovery: send this contract's NFT (cfg.nft) to whoever is entitled to it.
// Anyone may call it; the destination comes only from stored state, and the
// whole attached value is forwarded so a heavy NFT can be paid for.
message(0x7a3e0002) RescueNft {
    queryId: Int as uint64;
}

// ---------------------------------------------------------------
// Constants. Hard caps are compiled into the code: no admin action
// can raise them.
// ---------------------------------------------------------------
const BPS_DENOMINATOR: Int = 10000;
const MAX_FEE_BPS: Int = 300;            // platform fee hard cap: 3%
const MAX_ROYALTY_BPS: Int = 1000;       // royalty hard cap: 10%
const MAX_OTC_MIN_FEE: Int = ton("1");   // OTC minimum fee can never exceed 1 TON
const MIN_PRICE: Int = ton("0.1");
const MIN_RESERVE: Int = ton("0.01");    // kept so closed contracts can still return stray NFTs
const NFT_TRANSFER_VALUE: Int = ton("0.05");
const TRADE_GAS: Int = ton("0.1");       // gas a payer attaches on top of the price
const COMMITMENT: Int = ton("0.1");      // OTC commitment deposit per side
const CREATE_GAS: Int = ton("0.05");     // minimum to create a listing or offer
const DEAL_CREATE_GAS: Int = ton("0.1");  // minimum gas (on top of COMMITMENT) to create an OTC deal
const PAY_GAS_REFUND: Int = ton("0.08");  // unused part of the buyer's TRADE_GAS, returned when a deal closes

// ---------------------------------------------------------------
// Config snapshots. Every trade contract stores the terms it was
// created with; later fee changes never affect a live trade.
// ---------------------------------------------------------------
struct SaleConfig {
    seller: Address;
    nft: Address;
    collection: Address;      // stored so the app can check it against the NFT itself
    price: Int as coins;      // listing price at creation; never changes (see Sale.price)
    feeBps: Int as uint16;
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
    feeWallet: Address;
    maxPrice: Int as coins;   // 0 = no cap
}

struct OfferConfig {
    buyer: Address;
    nft: Address;
    collection: Address;
    price: Int as coins;
    feeBps: Int as uint16;
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
    feeWallet: Address;
    expiry: Int as uint32;
}

struct DealConfig {
    seller: Address;
    buyer: Address;
    nft: Address;
    collection: Address;
    price: Int as coins;
    fee: Int as coins;        // absolute fee, fixed at creation
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
    feeWallet: Address;
    expiry: Int as uint32;
}

// ---------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------
fun bpsOf(amount: Int, bps: Int): Int {
    return amount * bps / BPS_DENOMINATOR;  // rounds down
}

fun emptyForwardPayload(): Slice {
    return beginCell().storeUint(0, 1).asSlice();  // Either: inline, empty
}

fun sendNft(nft: Address, queryId: Int, newOwner: Address, value: Int, mode: Int) {
    send(SendParameters{
        to: nft,
        value: value,
        mode: mode,
        bounce: true,
        body: NftTransfer{
            queryId: queryId,
            newOwner: newOwner,
            responseDestination: newOwner,
            customPayload: null,
            forwardAmount: 0,
            forwardPayload: emptyForwardPayload()
        }.toCell()
    });
}

// Give back an NFT this contract did not expect, paid only from the
// value that came with it, so strangers cannot drain the balance.
fun returnNft(nft: Address, queryId: Int, to: Address) {
    sendNft(nft, queryId, to, 0, SendRemainingValue | SendIgnoreErrors);
}

// Payouts never bounce back: a bounce would strand funds in a closed contract.
fun payTo(to: Address, amount: Int, comment: String) {
    if (amount > 0) {
        send(SendParameters{
            to: to,
            value: amount,
            mode: SendPayGasSeparately,
            bounce: false,
            body: comment.asComment()
        });
    }
}

// Send everything left (minus a small storage reserve) to `to`.
fun refundRest(to: Address, comment: String) {
    nativeReserve(MIN_RESERVE, 2);  // reserve at most MIN_RESERVE
    send(SendParameters{
        to: to,
        value: 0,
        mode: SendRemainingBalance | SendIgnoreErrors,
        bounce: false,
        body: comment.asComment()
    });
}

// Send the NFT out with exactly the value that came in (used by RescueNft).
// The 0.02 TON margin covers our own fees, so the NFT always gets >= 0.05.
// No SendIgnoreErrors: if it still fails, the RescueNft message bounces back.
fun rescueSend(nft: Address, queryId: Int, to: Address) {
    require(context().value >= NFT_TRANSFER_VALUE + ton("0.02"), "Attach more TON");
    sendNft(nft, queryId, to, 0, SendRemainingValue);
}

// Every party, NFT and payout address must be on the basechain: masterchain
// forward fees are much higher and could make a settlement run out of gas.
fun requireBasechain(a: Address) {
    require(parseStdAddress(a.asSlice()).workchain == 0, "Basechain addresses only");
}
