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
    nftTo: Address?;
}

contract Offer {
    registry: Address;
    id: Int as uint64;
    cfg: OfferConfig;
    deployed: Bool = false;
    closed: Bool = false;
    nftTo: Address? = null;  // the buyer, once the offer is accepted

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
            self.nftTo = self.cfg.buyer;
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

    receive(msg: RetryDelivery) {
        require(self.closed && self.nftTo != null, "Nothing to deliver");
        require(context().value >= RETRY_GAS, "Not enough TON");
        sendNftWithValue(self.cfg.nft, msg.queryId, self.nftTo!!);
    }

    // After a refund (offer never accepted), even cfg.nft is a stray: it can
    // only be here if its owner sent it without a notification.
    receive(msg: RescueStray) {
        require(sender() == self.registry, "Only registry");
        require(self.closed && (msg.nft != self.cfg.nft || self.nftTo == null), "Not a stray");
        sendNftWithValue(msg.nft, msg.queryId, msg.to);
    }

    // Only NFT transfers can bounce (failed delivery, retries, rescues).
    bounced(msg: Slice) {
        if (self.closed) {
            refundRest(self.cfg.buyer, "Returned gas");
        }
    }

    get fun state(): OfferState {
        return OfferState{ registry: self.registry, id: self.id, cfg: self.cfg, deployed: self.deployed, closed: self.closed, nftTo: self.nftTo };
    }
}
