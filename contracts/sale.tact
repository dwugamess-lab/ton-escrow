import "./common";

// Fixed-price listing. Holds one NFT until it is bought or the seller cancels.
// Settlement is atomic: the NFT goes to the buyer and all payouts happen in
// the same transaction as the buyer's payment.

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
    deployed: Bool;
    active: Bool;
    closed: Bool;
    nftTo: Address?;
    price: Int as coins;
}

contract Sale {
    registry: Address;
    id: Int as uint64;
    cfg: SaleConfig;
    deployed: Bool = false;  // set only by the registry: proves the contract is genuine
    active: Bool = false;    // the NFT has arrived and the listing is live
    closed: Bool = false;    // sold or cancelled; final
    nftTo: Address? = null;  // who the NFT was sent to on closing (buyer or seller)
    strayFrom: Address? = null;      // sender of cfg.nft whose return may have failed (never the active deposit)
    returningTo: Address? = null;    // sender of cfg.nft whose return is in flight (recorded only if it bounces)
    returnSeq: Int as uint32 = 0;      // sequence number of the latest marked return
    // Current price. cfg (including cfg.price, the price at creation) never
    // changes, so the app can recompute this contract's address from
    // (registry, id, cfg) and reject look-alike copies.
    price: Int as coins;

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
        // The real NFT contract only sends this after an actual transfer, so it
        // is safe to let our own balance pay for processing it: otherwise a
        // tiny forward amount (e.g. 0.001 TON) runs out of gas and leaves the
        // NFT here with nothing recorded.
        if (ctx.sender == self.cfg.nft) {
            setGasLimit(NOTICE_GAS_LIMIT);
        }
        if (ctx.sender == self.cfg.nft && self.deployed && !self.active && !self.closed && msg.prevOwner == self.cfg.seller) {
            self.active = true;
            self.strayFrom = null;
            self.returningTo = null;
            return;
        }
        // Anything else: give it back. Our own NFT (cfg.nft) sent with too
        // little value to pay for the return is KEPT instead, and its sender
        // recorded, so the record always means "we hold this sender's NFT" and
        // RetryDelivery can only ever return it to them.
        if (ctx.sender == self.cfg.nft && ctx.value < RETURN_MIN) {
            self.keepStray(msg.prevOwner);
            return;
        }
        if (ctx.sender == self.cfg.nft) {
            // Remember who sent it: if the NFT refuses this return and it bounces,
            // the bounce handler records them, so RetryDelivery returns it to them.
            self.returningTo = msg.prevOwner;
            self.returnSeq = (self.returnSeq + 1) % 4294967296;
            sendMarkedReturn(ctx.sender, msg.prevOwner, self.returnSeq);
            return;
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
        self.nftTo = ctx.sender;

        let price: Int = self.price;
        let fee: Int = bpsOf(price, self.cfg.feeBps);
        let royalty: Int = bpsOf(price, self.cfg.royaltyBps);
        let sellerAmount: Int = price - fee - royalty;

        self.returningTo = null;   // cfg.nft is leaving by another route
        sendNft(self.cfg.nft, msg.queryId, ctx.sender, NFT_TRANSFER_VALUE, SendPayFwdFeesSeparately);
        payTo(self.cfg.feeWallet, fee, "Marketplace fee");
        payTo(self.cfg.royaltyAddr, royalty, "Royalty");
        payTo(self.cfg.seller, sellerAmount, "Sale proceeds");
        refundRest(ctx.sender, "Purchase change");
    }

    receive(msg: CancelSale) {
        let ctx: Context = context();
        require(ctx.sender == self.cfg.seller, "Only seller");
        require(self.deployed, "Not deployed");
        require(!self.closed, "Closed");
        require(myBalance() >= NFT_TRANSFER_VALUE + MIN_RESERVE + ton("0.03"), "Attach more TON");

        if (self.returnPending()) {
            // A return of an unexpected NFT is unresolved: close the listing and refund
            // the seller, but do not touch the NFT (never active, so it is not the
            // seller's). If that return bounces, its sender is recorded as nftTo.
            self.closed = true;
            refundRest(self.cfg.seller, "Listing cancelled");
            return;
        }
        // An NFT we hold without a live listing belongs to whoever sent it.
        let to: Address = self.cfg.seller;
        if (!self.active && self.strayFrom != null) {
            to = self.strayFrom!!;
        }
        self.closed = true;
        self.active = false;
        self.nftTo = to;
        sendNft(self.cfg.nft, msg.queryId, to, NFT_TRANSFER_VALUE, SendPayFwdFeesSeparately);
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

    // A marked return of an unexpected cfg.nft is unresolved until its Excesses
    // receipt (delivered) or its bounce (refused, sender recorded) arrives. Until
    // then nobody may move cfg.nft, so it can only ever go back to its sender
    // (ChatGPT, round 7). No record is guessed (audit round 4); no timeout.
    fun returnPending(): Bool {
        return self.returningTo != null;
    }

    // A closed contract cannot already hold cfg.nft for someone else when it
    // receives it (nobody can send an NFT the contract owns), so the sender is
    // the rightful recipient. Before closing, it is kept apart in strayFrom.
    fun keepStray(sender: Address) {
        if (self.closed) {
            self.nftTo = sender;
        } else {
            self.strayFrom = sender;
        }
    }

    // The NFT confirms our marked return was delivered: the return is over, and the
    // leftover gas belongs to whoever sent the NFT. Only the real NFT can send this,
    // and only for a transfer that succeeded, so clearing on it is always correct.
    receive(msg: Excesses) {
        if (sender() == self.cfg.nft && msg.queryId == markedQueryId(self.returnSeq) && self.returningTo != null) {
            // Only the real NFT can confirm our own transfer: our balance may pay
            // for clearing the lock even if the receipt carries almost no value.
            setGasLimit(NOTICE_GAS_LIMIT);
            let to: Address = self.returningTo!!;
            self.returningTo = null;
            send(SendParameters{ to: to, value: 0, mode: SendRemainingValue | SendIgnoreErrors, bounce: false, body: "Returned NFT: gas change".asComment() });
        }
    }

    receive(msg: RetryDelivery) {
        require(context().value >= RETRY_GAS, "Not enough TON");
        require(!self.returnPending(), "Return in progress, try again shortly");
        if (!self.closed && self.strayFrom != null) {
            // A stray we hold while the trade is open: return it now. Safe while
            // open because no deposit of cfg.nft can arrive while we hold it.
            let to: Address = self.strayFrom!!;
            self.strayFrom = null;
            sendNftWithValue(self.cfg.nft, msg.queryId, to);
            return;
        }
        require(self.closed && self.nftTo != null, "Nothing to deliver");
        sendNftWithValue(self.cfg.nft, msg.queryId, self.nftTo!!);
    }

    receive(msg: RescueStray) {
        require(sender() == self.registry, "Only registry");
        require(self.closed && msg.nft != self.cfg.nft, "Not a stray");
        sendNftWithValue(msg.nft, msg.queryId, msg.to);
    }

    // Only NFT transfers can bounce: a cancel whose NFT never arrived, a failed
    // delivery, or a retry when the NFT was already delivered. The NFT (if
    // still here) stays claimable through RetryDelivery; pass the gas on.
    bounced(msg: Slice) {
        // Our return of an unexpected cfg.nft was refused: we still hold it, so
        // record its sender (the only one RetryDelivery may then send it to).
        if (sender() == self.cfg.nft && self.returningTo != null && isMarkedReturn(msg, self.returnSeq)) {
            // Only the real NFT can bounce our own transfer, so our balance may pay
            // for recording it even if the bounce carries almost no value (DeepSeek B1).
            setGasLimit(NOTICE_GAS_LIMIT);
            self.keepStray(self.returningTo!!);
            self.returningTo = null;
            return;
        }
        if (self.closed && self.nftTo != null) {
            refundRest(self.nftTo!!, "Returned gas");
        }
    }

    get fun state(): SaleState {
        return SaleState{ registry: self.registry, id: self.id, cfg: self.cfg, deployed: self.deployed, active: self.active, closed: self.closed, nftTo: self.nftTo, price: self.price };
    }
}
