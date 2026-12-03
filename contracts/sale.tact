import "./common";

// Fixed-price listing. Holds one NFT until it is bought or the seller cancels.
// All payouts are sent in the same transaction as the buyer's payment. If the
// NFT transfer to the buyer ever fails (bounces), the NFT stays here and
// RescueNft delivers it to the buyer later.

message(0x7a3e0101) Buy {
    queryId: Int as uint64;
    expectedPrice: Int as coins;   // protects the buyer from a last-second price change
}

message(0x7a3e0102) CancelSale {
    queryId: Int as uint64;
}

message(0x7a3e0103) ChangePrice {
    queryId: Int as uint64;
    newPrice: Int as coins;
}

struct SaleState {
    registry: Address;
    id: Int as uint64;
    cfg: SaleConfig;
    price: Int as coins;
    deployed: Bool;
    active: Bool;
    closed: Bool;
    nftOwedTo: Address?;
    strayReturnTo: Address?;
}

contract Sale {
    registry: Address;
    id: Int as uint64;
    cfg: SaleConfig;         // terms at creation; immutable, so the app can recompute this address
    price: Int as coins;     // current price (the seller may change it)
    deployed: Bool = false;  // set only by the registry: proves the contract is genuine
    active: Bool = false;    // the NFT has arrived and the listing is live
    closed: Bool = false;    // sold or cancelled; final
    nftOwedTo: Address? = null;     // who gets the NFT once the listing closed
    strayReturnTo: Address? = null; // last sender of cfg.nft that we tried to give back

    init(registry: Address, id: Int, cfg: SaleConfig) {
        self.registry = registry;
        self.id = id;
        self.cfg = cfg;
        self.price = cfg.price;
    }

    receive(msg: DeployChild) {
        require(sender() == self.registry, "Only registry");
        require(!self.deployed, "Already deployed");
        self.deployed = true;
    }

    receive(msg: OwnershipAssigned) {
        let ctx: Context = context();
        if (ctx.sender == self.cfg.nft && self.deployed && !self.active && !self.closed && msg.prevOwner == self.cfg.seller) {
            self.active = true;
            self.strayReturnTo = null;
            return;
        }
        // Anything else (wrong NFT, wrong sender, closed listing): give it back.
        if (ctx.sender == self.cfg.nft) {
            self.strayReturnTo = msg.prevOwner;  // so RescueNft can retry if this return fails
        }
        returnNft(ctx.sender, msg.queryId, msg.prevOwner);
    }

    receive(msg: Buy) {
        let ctx: Context = context();
        require(self.deployed && self.active && !self.closed, "Not for sale");
        require(msg.expectedPrice == self.price, "Price changed");
        require(ctx.value >= self.price + TRADE_GAS, "Not enough TON");

        self.closed = true;
        self.active = false;
        self.nftOwedTo = ctx.sender;
        self.strayReturnTo = null;

        let price: Int = self.price;
        let fee: Int = bpsOf(price, self.cfg.feeBps);
        let royalty: Int = bpsOf(price, self.cfg.royaltyBps);
        let sellerAmount: Int = price - fee - royalty;

        sendNft(self.cfg.nft, msg.queryId, ctx.sender, NFT_TRANSFER_VALUE, SendPayGasSeparately);
        payTo(self.cfg.feeWallet, fee, "Marketplace fee");
        payTo(self.cfg.royaltyAddr, royalty, "Royalty");
        payTo(self.cfg.seller, sellerAmount, "Sale proceeds");
        refundRest(ctx.sender, "Purchase change");
    }

    // Also the recovery path for an NFT that arrived without a notification:
    // the transfer is sent even if the listing never became active (if we do
    // not hold the NFT it simply bounces and the gas goes back to the seller).
    receive(msg: CancelSale) {
        let ctx: Context = context();
        require(ctx.sender == self.cfg.seller, "Only seller");
        require(self.deployed, "Not deployed");
        require(!self.closed, "Closed");
        require(myBalance() >= NFT_TRANSFER_VALUE + MIN_RESERVE + ton("0.02"), "Attach more TON");

        let to: Address = self.cfg.seller;
        if (self.active) {
            self.strayReturnTo = null;
        } else if (self.strayReturnTo != null) {
            to = self.strayReturnTo!!;   // an NFT we hold but never accepted belongs to its sender
        }
        self.closed = true;
        self.active = false;
        self.nftOwedTo = to;
        sendNft(self.cfg.nft, msg.queryId, to, NFT_TRANSFER_VALUE, SendPayGasSeparately);
        refundRest(self.cfg.seller, "Listing cancelled");
    }

    receive(msg: ChangePrice) {
        let ctx: Context = context();
        require(ctx.sender == self.cfg.seller, "Only seller");
        require(self.deployed && !self.closed, "Closed");
        require(msg.newPrice >= MIN_PRICE, "Price too low");
        require(self.cfg.maxPrice == 0 || msg.newPrice <= self.cfg.maxPrice, "Price above cap");
        self.price = msg.newPrice;
        send(SendParameters{ to: ctx.sender, value: 0, mode: SendRemainingValue | SendIgnoreErrors, bounce: false, body: "Price updated".asComment() });
    }

    // Retry delivery of an NFT still held here, once the listing is closed.
    // Never before: a rescue racing the seller's deposit notification could
    // empty a listing that then looks active. (Before closing, CancelSale is
    // the recovery path, and it closes the listing.)
    receive(msg: RescueNft) {
        require(self.closed, "Listing not closed");
        let to: Address = self.cfg.seller;
        if (self.strayReturnTo != null) {
            to = self.strayReturnTo!!;
        } else if (self.nftOwedTo != null) {
            to = self.nftOwedTo!!;
        }
        rescueSend(self.cfg.nft, msg.queryId, to);
    }

    // NFT transfers can bounce (e.g. cancelling a listing whose NFT never
    // arrived, or an NFT that refuses the transfer). Pass the gas money on;
    // the NFT, if still here, can be delivered with RescueNft.
    bounced(msg: Slice) {
        if (self.closed) {
            refundRest(self.cfg.seller, "Returned gas");
        }
    }

    get fun state(): SaleState {
        return SaleState{
            registry: self.registry, id: self.id, cfg: self.cfg, price: self.price,
            deployed: self.deployed, active: self.active, closed: self.closed,
            nftOwedTo: self.nftOwedTo, strayReturnTo: self.strayReturnTo
        };
    }
}
