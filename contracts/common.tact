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

// TEP-62: the NFT item sends this to the transfer's response destination when a
// transfer succeeds. Our marked returns name this contract as that destination, so
// this confirms the return was delivered (round 7).
message(0xd53276db) Excesses {
    queryId: Int as uint64;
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

// Anyone may ask a closed trade contract to (re)send its NFT to the
// recorded recipient (buyer after a swap, seller after a cancel/close).
// Covers an NFT transfer that failed, and an NFT that arrived without a
// notification. The caller pays the gas; the NFT can only go to `nftTo`.
message(0x7a3e0002) RetryDelivery {
    queryId: Int as uint64;
}

// Registry -> closed trade contract: return a stray NFT (one the contract was
// never meant to hold, e.g. sent without a notification) to its rightful
// owner, which the admin establishes off-chain from the NFT's history.
// Never applies to an NFT the contract owes to a buyer or seller.
message(0x7a3e0003) RescueStray {
    queryId: Int as uint64;
    nft: Address;
    to: Address;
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
const RETRY_GAS: Int = ton("0.07");       // minimum a caller attaches to RetryDelivery / RescueStray
const COMMIT_GAS: Int = ton("0.02");      // gas kept from a DealCommit
const RETURN_MIN: Int = ton("0.03");      // below this, a stray cfg.nft is kept and recorded instead of returned
const EXTRA_REFUND_NOW: Int = ton("0.1");  // a Deal overpayment above this is returned at once
const NOTICE_GAS_LIMIT: Int = 100000;     // gas units our balance may pay for one NFT notification (about 0.04 TON at testnet prices)
// queryId that marks our own return of an unexpected cfg.nft, so its bounce or its
// Excesses receipt can be recognised (round 7, ChatGPT H-01): the high 32 bits are
// RETURN_TAG, the low 32 bits the return's sequence number, so a late receipt of an
// earlier return can never be taken for the current one. No other NFT transfer uses
// the tag: sendNft() remaps a user-chosen queryId carrying it.
const RETURN_TAG: Int = 0x7265746e;
// While a marked return is unresolved (neither its Excesses receipt nor its bounce
// has arrived), nothing may move cfg.nft. There is no timeout: TON gives no upper
// bound on message delivery, so elapsed time is never taken as proof (round 7).

// ---------------------------------------------------------------
// Config snapshots. Every trade contract stores the terms it was
// created with; later fee changes never affect a live trade.
// ---------------------------------------------------------------
struct SaleConfig {
    seller: Address;
    nft: Address;
    collection: Address;      // stored so the app can check it against the NFT itself
    price: Int as coins;
    feeBps: Int as uint16;
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
    feeWallet: Address;
    maxPrice: Int as coins;   // 0 = no cap
}

struct OfferConfig {
    buyer: Address;
    nft: Address;
    collection: Address;      // stored so the app can check it against the NFT itself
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
    collection: Address;      // stored so the app can check it against the NFT itself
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
    let q: Int = queryId;
    if ((q >> 32) == RETURN_TAG) {
        q = 0;   // reserved for sendMarkedReturn()
    }
    sendNftRaw(nft, q, newOwner, value, mode);
}

// Our return number `seq` of an unexpected cfg.nft, tagged with markedQueryId(seq).
// The response (Excesses) comes back to us, so a successful return is confirmed at once.
fun sendMarkedReturn(nft: Address, to: Address, seq: Int) {
    sendNftTo(nft, markedQueryId(seq), to, myAddress(), 0, SendRemainingValue | SendIgnoreErrors);
}

fun markedQueryId(seq: Int): Int {
    return (RETURN_TAG << 32) | seq;
}

fun sendNftRaw(nft: Address, queryId: Int, newOwner: Address, value: Int, mode: Int) {
    sendNftTo(nft, queryId, newOwner, newOwner, value, mode);
}

fun sendNftTo(nft: Address, queryId: Int, newOwner: Address, response: Address, value: Int, mode: Int) {
    send(SendParameters{
        to: nft,
        value: value,
        mode: mode,
        bounce: true,
        body: NftTransfer{
            queryId: queryId,
            newOwner: newOwner,
            responseDestination: response,
            customPayload: null,
            forwardAmount: 0,
            forwardPayload: emptyForwardPayload()
        }.toCell()
    });
}

// Give a third party (e.g. the keeper bot) back the TON it attached to close an
// expired trade, minus this transaction's compute fee. Without this, the
// closer's gas went to the trade's owner, so anyone could create cheap
// short-lived offers and profit from the keeper closing them. Must be the
// first action, so it carries exactly the incoming value.
fun returnCallerGas(to: Address) {
    send(SendParameters{
        to: to,
        value: 0,
        mode: SendRemainingValue | SendIgnoreErrors,
        bounce: false,
        body: "Closing gas returned".asComment()
    });
}

// Send an NFT using only the value of the incoming message (RetryDelivery / RescueStray).
fun sendNftWithValue(nft: Address, queryId: Int, to: Address) {
    sendNft(nft, queryId, to, 0, SendRemainingValue);
}

// Give back an NFT this contract did not expect, paid only from the
// value that came with it, so strangers cannot drain the balance.
fun returnNft(nft: Address, queryId: Int, to: Address) {
    sendNft(nft, queryId, to, 0, SendRemainingValue | SendIgnoreErrors);
}

// True if a bounced body is our marked return number `seq` (NftTransfer + marked queryId).
fun isMarkedReturn(body: Slice, seq: Int): Bool {
    if (body.bits() < 96) {
        return false;
    }
    let op: Int = body.loadUint(32);
    let q: Int = body.loadUint(64);
    return op == 0x5fcc3d14 && q == markedQueryId(seq);
}

// Payouts never bounce back: a bounce would strand funds in a closed contract.
fun payTo(to: Address, amount: Int, comment: String) {
    if (amount > 0) {
        send(SendParameters{
            to: to,
            value: amount,
            mode: SendPayFwdFeesSeparately,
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

// Every party, NFT and payout address must be on the basechain: masterchain
// forward fees are much higher and could make a settlement run out of gas.
fun requireBasechain(a: Address) {
    require(parseStdAddress(a.asSlice()).workchain == 0, "Basechain addresses only");
}
