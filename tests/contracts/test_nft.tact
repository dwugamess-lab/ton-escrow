import "../../contracts/common";

// Test-only switch: make transfers fail unless at least `minValue` is attached
// (simulates a heavy or uncooperative NFT whose transfer bounces).
message(0x7e570001) SetRefuseBelow { minValue: Int as coins; }

// Minimal TEP-62-style NFT item used only in tests.
contract TestNft {
    owner: Address;
    index: Int as uint64;
    refuseBelow: Int as coins = 0;

    init(owner: Address, index: Int) {
        self.owner = owner;
        self.index = index;
    }

    receive() {}  // deploy / top-up

    receive(msg: SetRefuseBelow) { self.refuseBelow = msg.minValue; }

    receive(msg: NftTransfer) {
        let ctx: Context = context();
        require(ctx.sender == self.owner, "Not owner");
        require(ctx.value >= self.refuseBelow, "Refused");
        require(ctx.value > msg.forwardAmount + ton("0.01"), "Not enough gas");
        let prev: Address = self.owner;
        self.owner = msg.newOwner;
        if (msg.forwardAmount > 0) {
            send(SendParameters{
                to: msg.newOwner, value: msg.forwardAmount, mode: SendPayGasSeparately, bounce: false,
                body: OwnershipAssigned{ queryId: msg.queryId, prevOwner: prev, forwardPayload: msg.forwardPayload }.toCell()
            });
        }
        let rest: Int = ctx.value - msg.forwardAmount - ton("0.01");
        if (rest > 0) {
            send(SendParameters{ to: msg.responseDestination, value: rest, mode: SendPayGasSeparately, bounce: false, body: emptyCell() });
        }
    }

    get fun owner(): Address {
        return self.owner;
    }
}
