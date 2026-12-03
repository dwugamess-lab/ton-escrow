import "./common";

// Offer on a specific NFT. Holds the buyer's TON. The owner accepts by sending
// that exact NFT here before expiry; the swap and payouts happen atomically.

message(0x7a3e0201) CloseOffer {
    queryId: Int as uint64;
}

struct OfferState {
    registry: Address;
    id: Int as uint64;
    cfg: OfferConfig;
    deployed: Bool;
    closed: Bool;
    nftOwedTo: Address?;
    strayReturnTo: Address?;
}

contract Offer {
    registry: Address;
    id: Int as uint64;
    cfg: OfferConfig;
    deployed: Bool = false;
    closed: Bool = false;
    nftOwedTo: Address? = null;      // the buyer, once the offer was accepted
    strayReturnTo: Address? = null;  // last sender of cfg.nft that we tried to give back

    init(registry: Address, id: Int, cfg: OfferConfig) {
        self.registry = registry;
        self.id = id;
        self.cfg = cfg;
    }

    receive(msg: DeployChild) {
        require(sender() == self.registry, "Only registry");
        require(!self.deployed, "Already deployed");
        self.deployed = true;
    }

    // Accepting the offer = sending the NFT here.
    receive(msg: OwnershipAssigned) {
        let ctx: Context = context();
        if (ctx.sender == self.cfg.nft && self.deployed && !self.closed && now() < self.cfg.expiry) {
            self.closed = true;
            self.nftOwedTo = self.cfg.buyer;
            self.strayReturnTo = null;
            let price: Int = self.cfg.price;
            let fee: Int = bpsOf(price, self.cfg.feeBps);
            let royalty: Int = bpsOf(price, self.cfg.royaltyBps);
            let sellerAmount: Int = price - fee - royalty;

            sendNft(self.cfg.nft, msg.queryId, self.cfg.buyer, NFT_TRANSFER_VALUE, SendPayGasSeparately);
            payTo(self.cfg.feeWallet, fee, "Marketplace fee");
            payTo(self.cfg.royaltyAddr, royalty, "Royalty");
            payTo(msg.prevOwner, sellerAmount + ctx.value, "Offer accepted");
            refundRest(self.cfg.buyer, "Offer change");
            return;
        }
        if (ctx.sender == self.cfg.nft) {
            self.strayReturnTo = msg.prevOwner;  // so RescueNft can retry if this return fails
        }
        returnNft(ctx.sender, msg.queryId, msg.prevOwner);
    }

    // Buyer can withdraw any time before acceptance; anyone can trigger the
    // refund after expiry (funds only ever go back to the buyer).
    receive(msg: CloseOffer) {
        require(self.deployed, "Not deployed");
        require(!self.closed, "Closed");
        require(sender() == self.cfg.buyer || now() >= self.cfg.expiry, "Only buyer before expiry");
        self.closed = true;
        refundRest(self.cfg.buyer, "Offer refunded");
    }

    // Retry delivery of an NFT still held here: one we tried to give back,
    // or the bought NFT if the transfer to the buyer bounced. An NFT that
    // arrived without any notification has no known owner and cannot be sent.
    receive(msg: RescueNft) {
        require(self.closed, "Offer not closed");
        if (self.strayReturnTo != null) {
            rescueSend(self.cfg.nft, msg.queryId, self.strayReturnTo!!);
            return;
        }
        require(self.nftOwedTo != null, "Nothing to rescue");
        rescueSend(self.cfg.nft, msg.queryId, self.nftOwedTo!!);
    }

    // NFT transfers can bounce (e.g. an NFT that refuses the transfer). Pass
    // the gas money on; the NFT, if still here, can be delivered with RescueNft.
    bounced(msg: Slice) {
        if (self.closed) {
            refundRest(self.cfg.buyer, "Returned gas");
        }
    }

    get fun state(): OfferState {
        return OfferState{ registry: self.registry, id: self.id, cfg: self.cfg, deployed: self.deployed, closed: self.closed, nftOwedTo: self.nftOwedTo, strayReturnTo: self.strayReturnTo };
    }
}
