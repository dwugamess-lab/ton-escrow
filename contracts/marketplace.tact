import "./common";
import "./sale";
import "./offer";
import "./deal";

// Registry. Holds no user assets. It stores the fee table and deploys one
// trade contract per listing, offer or OTC deal, snapshotting the terms.
// Admin powers are limited to fees (under hard caps), the fee wallet, the
// price cap and pausing NEW trades. The admin has no path to locked assets.

struct CollectionCfg {
    feeBps: Int as uint16;
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
}

struct MarketConfig {
    owner: Address;
    pendingOwner: Address?;
    feeWallet: Address;
    defaultFeeBps: Int as uint16;
    otcFeeBps: Int as uint16;
    otcMinFee: Int as coins;
    maxPrice: Int as coins;
    paused: Bool;
    nextId: Int as uint64;
}

message(0x7a3e1001) CreateSale {
    queryId: Int as uint64;
    nft: Address;
    collection: Address;
    price: Int as coins;
}

message(0x7a3e1002) CreateOffer {
    queryId: Int as uint64;
    nft: Address;
    collection: Address;
    price: Int as coins;
    durationHours: Int as uint16;
}

message(0x7a3e1003) CreateDeal {
    queryId: Int as uint64;
    buyer: Address;
    nft: Address;
    collection: Address;
    price: Int as coins;
    durationHours: Int as uint16;
}

message(0x7a3e1101) SetCollection {
    collection: Address;
    feeBps: Int as uint16;
    royaltyBps: Int as uint16;
    royaltyAddr: Address;
}
message(0x7a3e1102) RemoveCollection { collection: Address; }
message(0x7a3e1103) SetFees { defaultFeeBps: Int as uint16; otcFeeBps: Int as uint16; otcMinFee: Int as coins; }
message(0x7a3e1104) SetFeeWallet { feeWallet: Address; }
message(0x7a3e1105) SetMaxPrice { maxPrice: Int as coins; }
message(0x7a3e1106) SetPaused { paused: Bool; }
message(0x7a3e1107) ProposeOwner { newOwner: Address; }
message(0x7a3e1108) AcceptOwner { }
// Admin asks a closed trade contract to return a stray NFT (see RescueStray).
message(0x7a3e1109) RescueStrayVia { target: Address; queryId: Int as uint64; nft: Address; to: Address; }
// Public log (external out message) of every admin rescue, for monitoring.
message(0x7a3e1110) RescueLogged { target: Address; nft: Address; to: Address; }

contract Marketplace {
    owner: Address;
    pendingOwner: Address? = null;
    feeWallet: Address;
    defaultFeeBps: Int as uint16 = 150;      // 1.5% for unlisted collections
    otcFeeBps: Int as uint16 = 150;          // 1.5% OTC
    otcMinFee: Int as coins = ton("0.5");
    maxPrice: Int as coins = ton("500");     // per-trade cap until audited; 0 = none
    paused: Bool = false;
    nextId: Int as uint64 = 0;
    collections: map<Address, CollectionCfg>;

    init(owner: Address, feeWallet: Address) {
        self.owner = owner;
        self.feeWallet = feeWallet;
    }

    receive() {}  // top-ups

    // ---------------- trading entry points ----------------

    receive(msg: CreateSale) {
        let ctx: Context = context();
        require(!self.paused, "Paused");
        self.checkAddresses(ctx.sender, msg.nft, msg.collection);
        self.checkPrice(msg.price);
        require(ctx.value >= CREATE_GAS, "Not enough TON");
        let c: CollectionCfg = self.terms(msg.collection);
        let cfg: SaleConfig = SaleConfig{
            seller: ctx.sender, nft: msg.nft, collection: msg.collection, price: msg.price,
            feeBps: c.feeBps, royaltyBps: c.royaltyBps, royaltyAddr: c.royaltyAddr,
            feeWallet: self.feeWallet, maxPrice: self.maxPrice
        };
        let init: StateInit = initOf Sale(myAddress(), self.nextId, cfg);
        self.nextId = self.nextId + 1;
        self.deployChild(init, msg.queryId);
    }

    receive(msg: CreateOffer) {
        let ctx: Context = context();
        require(!self.paused, "Paused");
        self.checkAddresses(ctx.sender, msg.nft, msg.collection);
        self.checkPrice(msg.price);
        require(msg.durationHours >= 1 && msg.durationHours <= 720, "Bad duration");
        require(ctx.value >= msg.price + TRADE_GAS + CREATE_GAS, "Not enough TON");
        let c: CollectionCfg = self.terms(msg.collection);
        let cfg: OfferConfig = OfferConfig{
            buyer: ctx.sender, nft: msg.nft, collection: msg.collection, price: msg.price,
            feeBps: c.feeBps, royaltyBps: c.royaltyBps, royaltyAddr: c.royaltyAddr,
            feeWallet: self.feeWallet, expiry: now() + msg.durationHours * 3600
        };
        let init: StateInit = initOf Offer(myAddress(), self.nextId, cfg);
        self.nextId = self.nextId + 1;
        self.deployChild(init, msg.queryId);
    }

    receive(msg: CreateDeal) {
        let ctx: Context = context();
        require(!self.paused, "Paused");
        self.checkAddresses(ctx.sender, msg.nft, msg.collection);
        requireBasechain(msg.buyer);
        self.checkPrice(msg.price);
        require(msg.durationHours == 24 || msg.durationHours == 48 || msg.durationHours == 72, "Bad duration");
        require(msg.buyer != ctx.sender, "Buyer is seller");
        require(ctx.value >= COMMITMENT + DEAL_CREATE_GAS, "Not enough TON");
        let c: CollectionCfg = self.terms(msg.collection);
        let fee: Int = max(bpsOf(msg.price, self.otcFeeBps), self.otcMinFee);
        require(fee + bpsOf(msg.price, c.royaltyBps) < msg.price, "Price too low for fees");
        let cfg: DealConfig = DealConfig{
            seller: ctx.sender, buyer: msg.buyer, nft: msg.nft, collection: msg.collection, price: msg.price, fee: fee,
            royaltyBps: c.royaltyBps, royaltyAddr: c.royaltyAddr,
            feeWallet: self.feeWallet, expiry: now() + msg.durationHours * 3600
        };
        let init: StateInit = initOf Deal(myAddress(), self.nextId, cfg);
        self.nextId = self.nextId + 1;
        self.deployChild(init, msg.queryId);
    }

    fun deployChild(init: StateInit, queryId: Int) {
        send(SendParameters{
            to: contractAddress(init),
            value: 0,
            mode: SendRemainingValue,
            bounce: false,
            code: init.code,
            data: init.data,
            body: DeployChild{ queryId: queryId }.toCell()
        });
    }

    fun checkAddresses(party: Address, nft: Address, collection: Address) {
        requireBasechain(party);
        requireBasechain(nft);
        requireBasechain(collection);
    }

    fun checkPrice(price: Int) {
        require(price >= MIN_PRICE, "Price too low");
        require(self.maxPrice == 0 || price <= self.maxPrice, "Price above cap");
    }

    fun terms(collection: Address): CollectionCfg {
        let c: CollectionCfg? = self.collections.get(collection);
        if (c != null) {
            return c!!;
        }
        return CollectionCfg{ feeBps: self.defaultFeeBps, royaltyBps: 0, royaltyAddr: self.feeWallet };
    }

    // ---------------- admin (owner = multisig) ----------------

    fun requireOwner() {
        require(sender() == self.owner, "Only owner");
    }

    receive(msg: SetCollection) {
        self.requireOwner();
        require(msg.feeBps <= MAX_FEE_BPS, "Fee above hard cap");
        require(msg.royaltyBps <= MAX_ROYALTY_BPS, "Royalty above hard cap");
        requireBasechain(msg.royaltyAddr);
        self.collections.set(msg.collection, CollectionCfg{ feeBps: msg.feeBps, royaltyBps: msg.royaltyBps, royaltyAddr: msg.royaltyAddr });
    }

    receive(msg: RemoveCollection) {
        self.requireOwner();
        self.collections.set(msg.collection, null);
    }

    receive(msg: SetFees) {
        self.requireOwner();
        require(msg.defaultFeeBps <= MAX_FEE_BPS && msg.otcFeeBps <= MAX_FEE_BPS, "Fee above hard cap");
        require(msg.otcMinFee <= MAX_OTC_MIN_FEE, "Min fee above hard cap");
        self.defaultFeeBps = msg.defaultFeeBps;
        self.otcFeeBps = msg.otcFeeBps;
        self.otcMinFee = msg.otcMinFee;
    }

    receive(msg: SetFeeWallet) {
        self.requireOwner();
        requireBasechain(msg.feeWallet);
        self.feeWallet = msg.feeWallet;
    }

    receive(msg: SetMaxPrice) {
        self.requireOwner();
        self.maxPrice = msg.maxPrice;
    }

    receive(msg: SetPaused) {
        self.requireOwner();
        self.paused = msg.paused;
    }

    receive(msg: ProposeOwner) {
        self.requireOwner();
        self.pendingOwner = msg.newOwner;
    }

    receive(msg: AcceptOwner) {
        require(self.pendingOwner != null && sender() == self.pendingOwner!!, "Not pending owner");
        self.owner = self.pendingOwner!!;
        self.pendingOwner = null;
    }

    // The trade contract itself refuses unless it is closed and the NFT is not
    // one it owes to a buyer or seller. The admin's TON pays the gas.
    receive(msg: RescueStrayVia) {
        self.requireOwner();
        requireBasechain(msg.to);
        emit(RescueLogged{ target: msg.target, nft: msg.nft, to: msg.to }.toCell());
        send(SendParameters{
            to: msg.target,
            value: 0,
            mode: SendRemainingValue,
            bounce: true,
            body: RescueStray{ queryId: msg.queryId, nft: msg.nft, to: msg.to }.toCell()
        });
    }

    // ---------------- getters ----------------

    get fun config(): MarketConfig {
        return MarketConfig{
            owner: self.owner, pendingOwner: self.pendingOwner, feeWallet: self.feeWallet,
            defaultFeeBps: self.defaultFeeBps, otcFeeBps: self.otcFeeBps, otcMinFee: self.otcMinFee,
            maxPrice: self.maxPrice, paused: self.paused, nextId: self.nextId
        };
    }

    get fun collectionTerms(collection: Address): CollectionCfg {
        return self.terms(collection);
    }

    get fun saleAddress(id: Int, cfg: SaleConfig): Address {
        return contractAddress(initOf Sale(myAddress(), id, cfg));
    }

    get fun offerAddress(id: Int, cfg: OfferConfig): Address {
        return contractAddress(initOf Offer(myAddress(), id, cfg));
    }

    get fun dealAddress(id: Int, cfg: DealConfig): Address {
        return contractAddress(initOf Deal(myAddress(), id, cfg));
    }
}
