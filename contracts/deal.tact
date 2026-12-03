import "./common";

// Private OTC escrow between two named wallets, with a deadline.
//
// - The seller is committed from creation (COMMITMENT is sent with the create).
// - The seller deposits the NFT; the buyer pays the price (+ commitment).
//   Deposits can arrive in either order; the second one settles the deal.
// - The buyer may commit first (DealCommit) to signal intent and lock in
//   the seller, then pay later before the deadline.
// - Cancel before the deadline: everything is returned. The canceller forfeits
//   its commitment to the other side only if the OTHER side has deposited
//   (seller forfeits if the buyer paid; a committed buyer forfeits if the
//   seller deposited the NFT). If neither deposited, nobody forfeits.
// - Any TON the buyer sends above what is needed is refunded at once.
// - After the deadline anyone may close the deal: deposits go back to their
//   owners; a committed side that never deposited, while the other side did,
//   loses its commitment to the other side.
// - No platform fee unless the swap completes.

message(0x7a3e0301) DealCommit {
    queryId: Int as uint64;
}

message(0x7a3e0302) DealPay {
    queryId: Int as uint64;
    expectedPrice: Int as coins;
}

message(0x7a3e0303) DealClose {
    queryId: Int as uint64;
}

struct DealState {
    registry: Address;
    id: Int as uint64;
    cfg: DealConfig;
    deployed: Bool;
    sellerDeposited: Bool;
    buyerCommitted: Bool;
    buyerPaid: Bool;
    closed: Bool;
    nftOwedTo: Address?;
    strayReturnTo: Address?;
}

contract Deal {
    registry: Address;
    id: Int as uint64;
    cfg: DealConfig;
    deployed: Bool = false;
    sellerDeposited: Bool = false;
    buyerCommitted: Bool = false;
    buyerPaid: Bool = false;
    closed: Bool = false;
    nftOwedTo: Address? = null;      // who gets the deposited NFT once the deal closed
    strayReturnTo: Address? = null;  // last sender of cfg.nft that we tried to give back

    init(registry: Address, id: Int, cfg: DealConfig) {
        self.registry = registry;
        self.id = id;
        self.cfg = cfg;
    }

    receive(msg: DeployChild) {
        require(sender() == self.registry, "Only registry");
        require(!self.deployed, "Already deployed");
        self.deployed = true;
    }

    fun isOpen(): Bool {
        return self.deployed && !self.closed && now() < self.cfg.expiry;
    }

    // Seller deposits the NFT (forward amount must cover the later NFT transfer).
    receive(msg: OwnershipAssigned) {
        let ctx: Context = context();
        if (ctx.sender == self.cfg.nft && self.isOpen() && msg.prevOwner == self.cfg.seller
            && !self.sellerDeposited && ctx.value >= NFT_TRANSFER_VALUE) {
            self.sellerDeposited = true;
            self.strayReturnTo = null;
            if (self.buyerPaid) {
                self.settle(msg.queryId, 0);
            }
            return;
        }
        if (ctx.sender == self.cfg.nft) {
            self.strayReturnTo = msg.prevOwner;  // so RescueNft can retry if this return fails
        }
        returnNft(ctx.sender, msg.queryId, msg.prevOwner);
    }

    receive(msg: DealCommit) {
        let ctx: Context = context();
        require(ctx.sender == self.cfg.buyer, "Only buyer");
        require(self.isOpen(), "Deal not open");
        require(!self.buyerCommitted, "Already committed");
        let need: Int = COMMITMENT + ton("0.02");
        require(ctx.value >= need, "Not enough TON");
        self.buyerCommitted = true;
        self.refundExcess(ctx.value - need);
    }

    // Overpayment never stays in the deal (it would end up with the seller).
    fun refundExcess(excess: Int) {
        if (excess > ton("0.01")) {
            payTo(self.cfg.buyer, excess, "Excess refunded");
        }
    }

    receive(msg: DealPay) {
        let ctx: Context = context();
        require(ctx.sender == self.cfg.buyer, "Only buyer");
        require(self.isOpen(), "Deal not open");
        require(!self.buyerPaid, "Already paid");
        require(msg.expectedPrice == self.cfg.price, "Price mismatch");
        let need: Int = self.cfg.price + TRADE_GAS;
        if (!self.buyerCommitted) {
            need = need + COMMITMENT;
        }
        require(ctx.value >= need, "Not enough TON");
        self.buyerPaid = true;
        self.buyerCommitted = true;
        if (self.sellerDeposited) {
            let excess: Int = ctx.value - need;
            if (excess <= ton("0.01")) {
                excess = 0;
            }
            self.settle(msg.queryId, excess);   // excess goes out with the buyer's payout
        } else {
            self.refundExcess(ctx.value - need);
        }
    }

    receive(msg: DealClose) {
        let ctx: Context = context();
        require(self.deployed && !self.closed, "Deal not open");
        require(ctx.value >= ton("0.03"), "Attach more TON");
        if (now() >= self.cfg.expiry) {
            self.closeOut(ctx.sender, true, msg.queryId);
        } else {
            require(ctx.sender == self.cfg.seller || ctx.sender == self.cfg.buyer, "Only the parties can cancel");
            self.closeOut(ctx.sender, false, msg.queryId);
        }
    }

    fun settle(queryId: Int, buyerExtra: Int) {
        self.closed = true;
        self.nftOwedTo = self.cfg.buyer;
        self.strayReturnTo = null;
        let price: Int = self.cfg.price;
        let royalty: Int = bpsOf(price, self.cfg.royaltyBps);
        let sellerAmount: Int = price - self.cfg.fee - royalty;

        sendNft(self.cfg.nft, queryId, self.cfg.buyer, NFT_TRANSFER_VALUE, SendPayGasSeparately);
        payTo(self.cfg.feeWallet, self.cfg.fee, "Marketplace fee");
        payTo(self.cfg.royaltyAddr, royalty, "Royalty");
        payTo(self.cfg.seller, sellerAmount + COMMITMENT, "Deal completed");
        payTo(self.cfg.buyer, COMMITMENT + PAY_GAS_REFUND + buyerExtra, "Commitment returned");
        refundRest(self.cfg.seller, "Deal change");
    }

    fun closeOut(caller: Address, expired: Bool, queryId: Int) {
        self.closed = true;
        let seller: Address = self.cfg.seller;
        let buyer: Address = self.cfg.buyer;

        // 1. Deposits always go back to whoever put them in.
        if (self.sellerDeposited) {
            self.nftOwedTo = seller;
            self.strayReturnTo = null;
            sendNft(self.cfg.nft, queryId, seller, NFT_TRANSFER_VALUE, SendPayGasSeparately);
        }
        let toSeller: Int = 0;
        let toBuyer: Int = 0;
        if (self.buyerPaid) {
            toBuyer = toBuyer + self.cfg.price + PAY_GAS_REFUND;
        }

        // 2. Commitments. The seller is always committed (paid at creation).
        if (expired) {
            // A committed side that did not deposit, while the other side did, forfeits.
            if (!self.sellerDeposited && self.buyerPaid) {
                toBuyer = toBuyer + COMMITMENT;
            } else {
                toSeller = toSeller + COMMITMENT;
            }
            if (self.buyerCommitted) {
                if (!self.buyerPaid && self.sellerDeposited) {
                    toSeller = toSeller + COMMITMENT;
                } else {
                    toBuyer = toBuyer + COMMITMENT;
                }
            }
        } else if (caller == seller) {
            // Seller backs out: forfeits its commitment only if the buyer paid.
            if (self.buyerPaid) {
                toBuyer = toBuyer + COMMITMENT + COMMITMENT;
            } else {
                toSeller = toSeller + COMMITMENT;
                if (self.buyerCommitted) {
                    toBuyer = toBuyer + COMMITMENT;
                }
            }
        } else {
            // Buyer backs out: a committed buyer forfeits only if the seller
            // deposited the NFT. (The seller is always committed.)
            toSeller = toSeller + COMMITMENT;
            if (self.buyerCommitted) {
                if (self.sellerDeposited) {
                    toSeller = toSeller + COMMITMENT;
                } else {
                    toBuyer = toBuyer + COMMITMENT;
                }
            }
        }

        payTo(seller, toSeller, "Deal closed: refund");
        payTo(buyer, toBuyer, "Deal closed: refund");

        // Remaining gas money came mostly from the seller (creation + NFT forward).
        refundRest(seller, "Deal change");
    }

    // Retry delivery of an NFT still held here, once the deal is closed (an
    // NFT that arrived without a notification is recovered by cancelling, or
    // by closing after the deadline, then rescuing). Never before closing: a
    // rescue racing the deposit notification could empty a "deposited" deal.
    // The destination comes only from stored state.
    receive(msg: RescueNft) {
        require(self.closed, "Deal not closed");
        let to: Address = self.cfg.seller;
        if (self.strayReturnTo != null) {
            to = self.strayReturnTo!!;
        } else if (self.nftOwedTo != null) {
            to = self.nftOwedTo!!;
        }
        rescueSend(self.cfg.nft, msg.queryId, to);
    }

    // NFT transfers can bounce (e.g. an NFT that refuses the transfer). Pass
    // the gas money on; the NFT, if still here, can be delivered with RescueNft.
    bounced(msg: Slice) {
        if (self.closed) {
            refundRest(self.cfg.seller, "Returned gas");
        }
    }

    get fun state(): DealState {
        return DealState{
            registry: self.registry, id: self.id, cfg: self.cfg, deployed: self.deployed,
            sellerDeposited: self.sellerDeposited, buyerCommitted: self.buyerCommitted,
            buyerPaid: self.buyerPaid, closed: self.closed,
            nftOwedTo: self.nftOwedTo, strayReturnTo: self.strayReturnTo
        };
    }
}
