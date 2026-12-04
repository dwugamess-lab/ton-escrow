import "../../contracts/common";

// Test-only switch to make the NFT refuse transfers (simulates an NFT
// contract that rejects a delivery, e.g. a restricted Telegram item).
message(0x7a3e9001) SetLocked { locked: Bool; }
message(0x7a3e9002) LockAfterNextTransfer { }

// Minimal TEP-62-style NFT item used only in tests.
contract TestNft {
    owner: Address;
    index: Int as uint64;
    locked: Bool = false;
    lockNext: Bool = false;

    init(owner: Address, index: Int) {
        self.owner = owner;
        self.index = index;
    }

    receive() {}  // deploy / top-up

    receive(msg: SetLocked) {
        self.locked = msg.locked;
    }

    receive(msg: LockAfterNextTransfer) {
        self.lockNext = true;
    }

    receive(msg: NftTransfer) {
        let ctx: Context = context();
        require(ctx.sender == self.owner, "Not owner");
        require(!self.locked, "Locked");
        require(ctx.value > msg.forwardAmount + ton("0.01"), "Not enough gas");
        let prev: Address = self.owner;
        self.owner = msg.newOwner;
        if (self.lockNext) {
            self.locked = true;
            self.lockNext = false;
        }
        if (msg.forwardAmount > 0) {
            send(SendParameters{
                to: msg.newOwner, value: msg.forwardAmount, mode: SendPayGasSeparately, bounce: false,
                body: OwnershipAssigned{ queryId: msg.queryId, prevOwner: prev, forwardPayload: msg.forwardPayload }.toCell()
            });
        }
        let rest: Int = ctx.value - msg.forwardAmount - ton("0.01");
        if (rest > 0) {
            send(SendParameters{ to: msg.responseDestination, value: rest, mode: SendPayGasSeparately, bounce: false, body: Excesses{ queryId: msg.queryId }.toCell() });
        }
    }

    get fun owner(): Address {
        return self.owner;
    }
}
