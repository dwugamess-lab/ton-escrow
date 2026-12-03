import {
    Cell,
    Slice,
    Address,
    Builder,
    beginCell,
    ComputeError,
    TupleItem,
    TupleReader,
    Dictionary,
    contractAddress,
    address,
    ContractProvider,
    Sender,
    Contract,
    ContractABI,
    ABIType,
    ABIGetter,
    ABIReceiver,
    TupleBuilder,
    DictionaryValue
} from '@ton/core';

export type DataSize = {
    $$type: 'DataSize';
    cells: bigint;
    bits: bigint;
    refs: bigint;
}

export function storeDataSize(src: DataSize) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.cells, 257);
        b_0.storeInt(src.bits, 257);
        b_0.storeInt(src.refs, 257);
    };
}

export function loadDataSize(slice: Slice) {
    const sc_0 = slice;
    const _cells = sc_0.loadIntBig(257);
    const _bits = sc_0.loadIntBig(257);
    const _refs = sc_0.loadIntBig(257);
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
}

export function loadTupleDataSize(source: TupleReader) {
    const _cells = source.readBigNumber();
    const _bits = source.readBigNumber();
    const _refs = source.readBigNumber();
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
}

export function loadGetterTupleDataSize(source: TupleReader) {
    const _cells = source.readBigNumber();
    const _bits = source.readBigNumber();
    const _refs = source.readBigNumber();
    return { $$type: 'DataSize' as const, cells: _cells, bits: _bits, refs: _refs };
}

export function storeTupleDataSize(source: DataSize) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.cells);
    builder.writeNumber(source.bits);
    builder.writeNumber(source.refs);
    return builder.build();
}

export function dictValueParserDataSize(): DictionaryValue<DataSize> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDataSize(src)).endCell());
        },
        parse: (src) => {
            return loadDataSize(src.loadRef().beginParse());
        }
    }
}

export type SignedBundle = {
    $$type: 'SignedBundle';
    signature: Buffer;
    signedData: Slice;
}

export function storeSignedBundle(src: SignedBundle) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeBuffer(src.signature);
        b_0.storeBuilder(src.signedData.asBuilder());
    };
}

export function loadSignedBundle(slice: Slice) {
    const sc_0 = slice;
    const _signature = sc_0.loadBuffer(64);
    const _signedData = sc_0;
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
}

export function loadTupleSignedBundle(source: TupleReader) {
    const _signature = source.readBuffer();
    const _signedData = source.readCell().asSlice();
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
}

export function loadGetterTupleSignedBundle(source: TupleReader) {
    const _signature = source.readBuffer();
    const _signedData = source.readCell().asSlice();
    return { $$type: 'SignedBundle' as const, signature: _signature, signedData: _signedData };
}

export function storeTupleSignedBundle(source: SignedBundle) {
    const builder = new TupleBuilder();
    builder.writeBuffer(source.signature);
    builder.writeSlice(source.signedData.asCell());
    return builder.build();
}

export function dictValueParserSignedBundle(): DictionaryValue<SignedBundle> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSignedBundle(src)).endCell());
        },
        parse: (src) => {
            return loadSignedBundle(src.loadRef().beginParse());
        }
    }
}

export type StateInit = {
    $$type: 'StateInit';
    code: Cell;
    data: Cell;
}

export function storeStateInit(src: StateInit) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeRef(src.code);
        b_0.storeRef(src.data);
    };
}

export function loadStateInit(slice: Slice) {
    const sc_0 = slice;
    const _code = sc_0.loadRef();
    const _data = sc_0.loadRef();
    return { $$type: 'StateInit' as const, code: _code, data: _data };
}

export function loadTupleStateInit(source: TupleReader) {
    const _code = source.readCell();
    const _data = source.readCell();
    return { $$type: 'StateInit' as const, code: _code, data: _data };
}

export function loadGetterTupleStateInit(source: TupleReader) {
    const _code = source.readCell();
    const _data = source.readCell();
    return { $$type: 'StateInit' as const, code: _code, data: _data };
}

export function storeTupleStateInit(source: StateInit) {
    const builder = new TupleBuilder();
    builder.writeCell(source.code);
    builder.writeCell(source.data);
    return builder.build();
}

export function dictValueParserStateInit(): DictionaryValue<StateInit> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeStateInit(src)).endCell());
        },
        parse: (src) => {
            return loadStateInit(src.loadRef().beginParse());
        }
    }
}

export type Context = {
    $$type: 'Context';
    bounceable: boolean;
    sender: Address;
    value: bigint;
    raw: Slice;
}

export function storeContext(src: Context) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeBit(src.bounceable);
        b_0.storeAddress(src.sender);
        b_0.storeInt(src.value, 257);
        b_0.storeRef(src.raw.asCell());
    };
}

export function loadContext(slice: Slice) {
    const sc_0 = slice;
    const _bounceable = sc_0.loadBit();
    const _sender = sc_0.loadAddress();
    const _value = sc_0.loadIntBig(257);
    const _raw = sc_0.loadRef().asSlice();
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
}

export function loadTupleContext(source: TupleReader) {
    const _bounceable = source.readBoolean();
    const _sender = source.readAddress();
    const _value = source.readBigNumber();
    const _raw = source.readCell().asSlice();
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
}

export function loadGetterTupleContext(source: TupleReader) {
    const _bounceable = source.readBoolean();
    const _sender = source.readAddress();
    const _value = source.readBigNumber();
    const _raw = source.readCell().asSlice();
    return { $$type: 'Context' as const, bounceable: _bounceable, sender: _sender, value: _value, raw: _raw };
}

export function storeTupleContext(source: Context) {
    const builder = new TupleBuilder();
    builder.writeBoolean(source.bounceable);
    builder.writeAddress(source.sender);
    builder.writeNumber(source.value);
    builder.writeSlice(source.raw.asCell());
    return builder.build();
}

export function dictValueParserContext(): DictionaryValue<Context> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeContext(src)).endCell());
        },
        parse: (src) => {
            return loadContext(src.loadRef().beginParse());
        }
    }
}

export type SendParameters = {
    $$type: 'SendParameters';
    mode: bigint;
    body: Cell | null;
    code: Cell | null;
    data: Cell | null;
    value: bigint;
    to: Address;
    bounce: boolean;
}

export function storeSendParameters(src: SendParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
        if (src.code !== null && src.code !== undefined) { b_0.storeBit(true).storeRef(src.code); } else { b_0.storeBit(false); }
        if (src.data !== null && src.data !== undefined) { b_0.storeBit(true).storeRef(src.data); } else { b_0.storeBit(false); }
        b_0.storeInt(src.value, 257);
        b_0.storeAddress(src.to);
        b_0.storeBit(src.bounce);
    };
}

export function loadSendParameters(slice: Slice) {
    const sc_0 = slice;
    const _mode = sc_0.loadIntBig(257);
    const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _code = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _data = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _value = sc_0.loadIntBig(257);
    const _to = sc_0.loadAddress();
    const _bounce = sc_0.loadBit();
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
}

export function loadTupleSendParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _code = source.readCellOpt();
    const _data = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
}

export function loadGetterTupleSendParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _code = source.readCellOpt();
    const _data = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'SendParameters' as const, mode: _mode, body: _body, code: _code, data: _data, value: _value, to: _to, bounce: _bounce };
}

export function storeTupleSendParameters(source: SendParameters) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.mode);
    builder.writeCell(source.body);
    builder.writeCell(source.code);
    builder.writeCell(source.data);
    builder.writeNumber(source.value);
    builder.writeAddress(source.to);
    builder.writeBoolean(source.bounce);
    return builder.build();
}

export function dictValueParserSendParameters(): DictionaryValue<SendParameters> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSendParameters(src)).endCell());
        },
        parse: (src) => {
            return loadSendParameters(src.loadRef().beginParse());
        }
    }
}

export type MessageParameters = {
    $$type: 'MessageParameters';
    mode: bigint;
    body: Cell | null;
    value: bigint;
    to: Address;
    bounce: boolean;
}

export function storeMessageParameters(src: MessageParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
        b_0.storeInt(src.value, 257);
        b_0.storeAddress(src.to);
        b_0.storeBit(src.bounce);
    };
}

export function loadMessageParameters(slice: Slice) {
    const sc_0 = slice;
    const _mode = sc_0.loadIntBig(257);
    const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _value = sc_0.loadIntBig(257);
    const _to = sc_0.loadAddress();
    const _bounce = sc_0.loadBit();
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
}

export function loadTupleMessageParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
}

export function loadGetterTupleMessageParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _to = source.readAddress();
    const _bounce = source.readBoolean();
    return { $$type: 'MessageParameters' as const, mode: _mode, body: _body, value: _value, to: _to, bounce: _bounce };
}

export function storeTupleMessageParameters(source: MessageParameters) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.mode);
    builder.writeCell(source.body);
    builder.writeNumber(source.value);
    builder.writeAddress(source.to);
    builder.writeBoolean(source.bounce);
    return builder.build();
}

export function dictValueParserMessageParameters(): DictionaryValue<MessageParameters> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeMessageParameters(src)).endCell());
        },
        parse: (src) => {
            return loadMessageParameters(src.loadRef().beginParse());
        }
    }
}

export type DeployParameters = {
    $$type: 'DeployParameters';
    mode: bigint;
    body: Cell | null;
    value: bigint;
    bounce: boolean;
    init: StateInit;
}

export function storeDeployParameters(src: DeployParameters) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.mode, 257);
        if (src.body !== null && src.body !== undefined) { b_0.storeBit(true).storeRef(src.body); } else { b_0.storeBit(false); }
        b_0.storeInt(src.value, 257);
        b_0.storeBit(src.bounce);
        b_0.store(storeStateInit(src.init));
    };
}

export function loadDeployParameters(slice: Slice) {
    const sc_0 = slice;
    const _mode = sc_0.loadIntBig(257);
    const _body = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _value = sc_0.loadIntBig(257);
    const _bounce = sc_0.loadBit();
    const _init = loadStateInit(sc_0);
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
}

export function loadTupleDeployParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _bounce = source.readBoolean();
    const _init = loadTupleStateInit(source);
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
}

export function loadGetterTupleDeployParameters(source: TupleReader) {
    const _mode = source.readBigNumber();
    const _body = source.readCellOpt();
    const _value = source.readBigNumber();
    const _bounce = source.readBoolean();
    const _init = loadGetterTupleStateInit(source);
    return { $$type: 'DeployParameters' as const, mode: _mode, body: _body, value: _value, bounce: _bounce, init: _init };
}

export function storeTupleDeployParameters(source: DeployParameters) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.mode);
    builder.writeCell(source.body);
    builder.writeNumber(source.value);
    builder.writeBoolean(source.bounce);
    builder.writeTuple(storeTupleStateInit(source.init));
    return builder.build();
}

export function dictValueParserDeployParameters(): DictionaryValue<DeployParameters> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDeployParameters(src)).endCell());
        },
        parse: (src) => {
            return loadDeployParameters(src.loadRef().beginParse());
        }
    }
}

export type StdAddress = {
    $$type: 'StdAddress';
    workchain: bigint;
    address: bigint;
}

export function storeStdAddress(src: StdAddress) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.workchain, 8);
        b_0.storeUint(src.address, 256);
    };
}

export function loadStdAddress(slice: Slice) {
    const sc_0 = slice;
    const _workchain = sc_0.loadIntBig(8);
    const _address = sc_0.loadUintBig(256);
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
}

export function loadTupleStdAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readBigNumber();
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
}

export function loadGetterTupleStdAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readBigNumber();
    return { $$type: 'StdAddress' as const, workchain: _workchain, address: _address };
}

export function storeTupleStdAddress(source: StdAddress) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.workchain);
    builder.writeNumber(source.address);
    return builder.build();
}

export function dictValueParserStdAddress(): DictionaryValue<StdAddress> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeStdAddress(src)).endCell());
        },
        parse: (src) => {
            return loadStdAddress(src.loadRef().beginParse());
        }
    }
}

export type VarAddress = {
    $$type: 'VarAddress';
    workchain: bigint;
    address: Slice;
}

export function storeVarAddress(src: VarAddress) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeInt(src.workchain, 32);
        b_0.storeRef(src.address.asCell());
    };
}

export function loadVarAddress(slice: Slice) {
    const sc_0 = slice;
    const _workchain = sc_0.loadIntBig(32);
    const _address = sc_0.loadRef().asSlice();
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
}

export function loadTupleVarAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readCell().asSlice();
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
}

export function loadGetterTupleVarAddress(source: TupleReader) {
    const _workchain = source.readBigNumber();
    const _address = source.readCell().asSlice();
    return { $$type: 'VarAddress' as const, workchain: _workchain, address: _address };
}

export function storeTupleVarAddress(source: VarAddress) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.workchain);
    builder.writeSlice(source.address.asCell());
    return builder.build();
}

export function dictValueParserVarAddress(): DictionaryValue<VarAddress> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeVarAddress(src)).endCell());
        },
        parse: (src) => {
            return loadVarAddress(src.loadRef().beginParse());
        }
    }
}

export type BasechainAddress = {
    $$type: 'BasechainAddress';
    hash: bigint | null;
}

export function storeBasechainAddress(src: BasechainAddress) {
    return (builder: Builder) => {
        const b_0 = builder;
        if (src.hash !== null && src.hash !== undefined) { b_0.storeBit(true).storeInt(src.hash, 257); } else { b_0.storeBit(false); }
    };
}

export function loadBasechainAddress(slice: Slice) {
    const sc_0 = slice;
    const _hash = sc_0.loadBit() ? sc_0.loadIntBig(257) : null;
    return { $$type: 'BasechainAddress' as const, hash: _hash };
}

export function loadTupleBasechainAddress(source: TupleReader) {
    const _hash = source.readBigNumberOpt();
    return { $$type: 'BasechainAddress' as const, hash: _hash };
}

export function loadGetterTupleBasechainAddress(source: TupleReader) {
    const _hash = source.readBigNumberOpt();
    return { $$type: 'BasechainAddress' as const, hash: _hash };
}

export function storeTupleBasechainAddress(source: BasechainAddress) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.hash);
    return builder.build();
}

export function dictValueParserBasechainAddress(): DictionaryValue<BasechainAddress> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeBasechainAddress(src)).endCell());
        },
        parse: (src) => {
            return loadBasechainAddress(src.loadRef().beginParse());
        }
    }
}

export type NftTransfer = {
    $$type: 'NftTransfer';
    queryId: bigint;
    newOwner: Address;
    responseDestination: Address;
    customPayload: Cell | null;
    forwardAmount: bigint;
    forwardPayload: Slice;
}

export function storeNftTransfer(src: NftTransfer) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(1607220500, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.newOwner);
        b_0.storeAddress(src.responseDestination);
        if (src.customPayload !== null && src.customPayload !== undefined) { b_0.storeBit(true).storeRef(src.customPayload); } else { b_0.storeBit(false); }
        b_0.storeCoins(src.forwardAmount);
        b_0.storeBuilder(src.forwardPayload.asBuilder());
    };
}

export function loadNftTransfer(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 1607220500) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _newOwner = sc_0.loadAddress();
    const _responseDestination = sc_0.loadAddress();
    const _customPayload = sc_0.loadBit() ? sc_0.loadRef() : null;
    const _forwardAmount = sc_0.loadCoins();
    const _forwardPayload = sc_0;
    return { $$type: 'NftTransfer' as const, queryId: _queryId, newOwner: _newOwner, responseDestination: _responseDestination, customPayload: _customPayload, forwardAmount: _forwardAmount, forwardPayload: _forwardPayload };
}

export function loadTupleNftTransfer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _newOwner = source.readAddress();
    const _responseDestination = source.readAddress();
    const _customPayload = source.readCellOpt();
    const _forwardAmount = source.readBigNumber();
    const _forwardPayload = source.readCell().asSlice();
    return { $$type: 'NftTransfer' as const, queryId: _queryId, newOwner: _newOwner, responseDestination: _responseDestination, customPayload: _customPayload, forwardAmount: _forwardAmount, forwardPayload: _forwardPayload };
}

export function loadGetterTupleNftTransfer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _newOwner = source.readAddress();
    const _responseDestination = source.readAddress();
    const _customPayload = source.readCellOpt();
    const _forwardAmount = source.readBigNumber();
    const _forwardPayload = source.readCell().asSlice();
    return { $$type: 'NftTransfer' as const, queryId: _queryId, newOwner: _newOwner, responseDestination: _responseDestination, customPayload: _customPayload, forwardAmount: _forwardAmount, forwardPayload: _forwardPayload };
}

export function storeTupleNftTransfer(source: NftTransfer) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.newOwner);
    builder.writeAddress(source.responseDestination);
    builder.writeCell(source.customPayload);
    builder.writeNumber(source.forwardAmount);
    builder.writeSlice(source.forwardPayload.asCell());
    return builder.build();
}

export function dictValueParserNftTransfer(): DictionaryValue<NftTransfer> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeNftTransfer(src)).endCell());
        },
        parse: (src) => {
            return loadNftTransfer(src.loadRef().beginParse());
        }
    }
}

export type OwnershipAssigned = {
    $$type: 'OwnershipAssigned';
    queryId: bigint;
    prevOwner: Address;
    forwardPayload: Slice;
}

export function storeOwnershipAssigned(src: OwnershipAssigned) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(85167505, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.prevOwner);
        b_0.storeBuilder(src.forwardPayload.asBuilder());
    };
}

export function loadOwnershipAssigned(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 85167505) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _prevOwner = sc_0.loadAddress();
    const _forwardPayload = sc_0;
    return { $$type: 'OwnershipAssigned' as const, queryId: _queryId, prevOwner: _prevOwner, forwardPayload: _forwardPayload };
}

export function loadTupleOwnershipAssigned(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _prevOwner = source.readAddress();
    const _forwardPayload = source.readCell().asSlice();
    return { $$type: 'OwnershipAssigned' as const, queryId: _queryId, prevOwner: _prevOwner, forwardPayload: _forwardPayload };
}

export function loadGetterTupleOwnershipAssigned(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _prevOwner = source.readAddress();
    const _forwardPayload = source.readCell().asSlice();
    return { $$type: 'OwnershipAssigned' as const, queryId: _queryId, prevOwner: _prevOwner, forwardPayload: _forwardPayload };
}

export function storeTupleOwnershipAssigned(source: OwnershipAssigned) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.prevOwner);
    builder.writeSlice(source.forwardPayload.asCell());
    return builder.build();
}

export function dictValueParserOwnershipAssigned(): DictionaryValue<OwnershipAssigned> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeOwnershipAssigned(src)).endCell());
        },
        parse: (src) => {
            return loadOwnershipAssigned(src.loadRef().beginParse());
        }
    }
}

export type DeployChild = {
    $$type: 'DeployChild';
    queryId: bigint;
}

export function storeDeployChild(src: DeployChild) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883585, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadDeployChild(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883585) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'DeployChild' as const, queryId: _queryId };
}

export function loadTupleDeployChild(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DeployChild' as const, queryId: _queryId };
}

export function loadGetterTupleDeployChild(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DeployChild' as const, queryId: _queryId };
}

export function storeTupleDeployChild(source: DeployChild) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserDeployChild(): DictionaryValue<DeployChild> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDeployChild(src)).endCell());
        },
        parse: (src) => {
            return loadDeployChild(src.loadRef().beginParse());
        }
    }
}

export type RetryDelivery = {
    $$type: 'RetryDelivery';
    queryId: bigint;
}

export function storeRetryDelivery(src: RetryDelivery) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883586, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadRetryDelivery(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883586) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'RetryDelivery' as const, queryId: _queryId };
}

export function loadTupleRetryDelivery(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'RetryDelivery' as const, queryId: _queryId };
}

export function loadGetterTupleRetryDelivery(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'RetryDelivery' as const, queryId: _queryId };
}

export function storeTupleRetryDelivery(source: RetryDelivery) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserRetryDelivery(): DictionaryValue<RetryDelivery> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeRetryDelivery(src)).endCell());
        },
        parse: (src) => {
            return loadRetryDelivery(src.loadRef().beginParse());
        }
    }
}

export type RescueStray = {
    $$type: 'RescueStray';
    queryId: bigint;
    nft: Address;
    to: Address;
}

export function storeRescueStray(src: RescueStray) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883587, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.to);
    };
}

export function loadRescueStray(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883587) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _nft = sc_0.loadAddress();
    const _to = sc_0.loadAddress();
    return { $$type: 'RescueStray' as const, queryId: _queryId, nft: _nft, to: _to };
}

export function loadTupleRescueStray(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueStray' as const, queryId: _queryId, nft: _nft, to: _to };
}

export function loadGetterTupleRescueStray(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueStray' as const, queryId: _queryId, nft: _nft, to: _to };
}

export function storeTupleRescueStray(source: RescueStray) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.to);
    return builder.build();
}

export function dictValueParserRescueStray(): DictionaryValue<RescueStray> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeRescueStray(src)).endCell());
        },
        parse: (src) => {
            return loadRescueStray(src.loadRef().beginParse());
        }
    }
}

export type SaleConfig = {
    $$type: 'SaleConfig';
    seller: Address;
    nft: Address;
    price: bigint;
    feeBps: bigint;
    royaltyBps: bigint;
    royaltyAddr: Address;
    feeWallet: Address;
    maxPrice: bigint;
}

export function storeSaleConfig(src: SaleConfig) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.seller);
        b_0.storeAddress(src.nft);
        b_0.storeCoins(src.price);
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        b_0.storeAddress(src.royaltyAddr);
        const b_1 = new Builder();
        b_1.storeAddress(src.feeWallet);
        b_1.storeCoins(src.maxPrice);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadSaleConfig(slice: Slice) {
    const sc_0 = slice;
    const _seller = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const _royaltyAddr = sc_0.loadAddress();
    const sc_1 = sc_0.loadRef().beginParse();
    const _feeWallet = sc_1.loadAddress();
    const _maxPrice = sc_1.loadCoins();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function loadTupleSaleConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function loadGetterTupleSaleConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function storeTupleSaleConfig(source: SaleConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.seller);
    builder.writeAddress(source.nft);
    builder.writeNumber(source.price);
    builder.writeNumber(source.feeBps);
    builder.writeNumber(source.royaltyBps);
    builder.writeAddress(source.royaltyAddr);
    builder.writeAddress(source.feeWallet);
    builder.writeNumber(source.maxPrice);
    return builder.build();
}

export function dictValueParserSaleConfig(): DictionaryValue<SaleConfig> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSaleConfig(src)).endCell());
        },
        parse: (src) => {
            return loadSaleConfig(src.loadRef().beginParse());
        }
    }
}

export type OfferConfig = {
    $$type: 'OfferConfig';
    buyer: Address;
    nft: Address;
    price: bigint;
    feeBps: bigint;
    royaltyBps: bigint;
    royaltyAddr: Address;
    feeWallet: Address;
    expiry: bigint;
}

export function storeOfferConfig(src: OfferConfig) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.buyer);
        b_0.storeAddress(src.nft);
        b_0.storeCoins(src.price);
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        b_0.storeAddress(src.royaltyAddr);
        const b_1 = new Builder();
        b_1.storeAddress(src.feeWallet);
        b_1.storeUint(src.expiry, 32);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadOfferConfig(slice: Slice) {
    const sc_0 = slice;
    const _buyer = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const _royaltyAddr = sc_0.loadAddress();
    const sc_1 = sc_0.loadRef().beginParse();
    const _feeWallet = sc_1.loadAddress();
    const _expiry = sc_1.loadUintBig(32);
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadTupleOfferConfig(source: TupleReader) {
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadGetterTupleOfferConfig(source: TupleReader) {
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function storeTupleOfferConfig(source: OfferConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.buyer);
    builder.writeAddress(source.nft);
    builder.writeNumber(source.price);
    builder.writeNumber(source.feeBps);
    builder.writeNumber(source.royaltyBps);
    builder.writeAddress(source.royaltyAddr);
    builder.writeAddress(source.feeWallet);
    builder.writeNumber(source.expiry);
    return builder.build();
}

export function dictValueParserOfferConfig(): DictionaryValue<OfferConfig> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeOfferConfig(src)).endCell());
        },
        parse: (src) => {
            return loadOfferConfig(src.loadRef().beginParse());
        }
    }
}

export type DealConfig = {
    $$type: 'DealConfig';
    seller: Address;
    buyer: Address;
    nft: Address;
    price: bigint;
    fee: bigint;
    royaltyBps: bigint;
    royaltyAddr: Address;
    feeWallet: Address;
    expiry: bigint;
}

export function storeDealConfig(src: DealConfig) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.seller);
        b_0.storeAddress(src.buyer);
        b_0.storeAddress(src.nft);
        b_0.storeCoins(src.price);
        const b_1 = new Builder();
        b_1.storeCoins(src.fee);
        b_1.storeUint(src.royaltyBps, 16);
        b_1.storeAddress(src.royaltyAddr);
        b_1.storeAddress(src.feeWallet);
        b_1.storeUint(src.expiry, 32);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadDealConfig(slice: Slice) {
    const sc_0 = slice;
    const _seller = sc_0.loadAddress();
    const _buyer = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const sc_1 = sc_0.loadRef().beginParse();
    const _fee = sc_1.loadCoins();
    const _royaltyBps = sc_1.loadUintBig(16);
    const _royaltyAddr = sc_1.loadAddress();
    const _feeWallet = sc_1.loadAddress();
    const _expiry = sc_1.loadUintBig(32);
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadTupleDealConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _fee = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadGetterTupleDealConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _price = source.readBigNumber();
    const _fee = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function storeTupleDealConfig(source: DealConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.seller);
    builder.writeAddress(source.buyer);
    builder.writeAddress(source.nft);
    builder.writeNumber(source.price);
    builder.writeNumber(source.fee);
    builder.writeNumber(source.royaltyBps);
    builder.writeAddress(source.royaltyAddr);
    builder.writeAddress(source.feeWallet);
    builder.writeNumber(source.expiry);
    return builder.build();
}

export function dictValueParserDealConfig(): DictionaryValue<DealConfig> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDealConfig(src)).endCell());
        },
        parse: (src) => {
            return loadDealConfig(src.loadRef().beginParse());
        }
    }
}

export type Buy = {
    $$type: 'Buy';
    queryId: bigint;
    expectedPrice: bigint;
}

export function storeBuy(src: Buy) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883841, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeCoins(src.expectedPrice);
    };
}

export function loadBuy(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883841) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _expectedPrice = sc_0.loadCoins();
    return { $$type: 'Buy' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function loadTupleBuy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _expectedPrice = source.readBigNumber();
    return { $$type: 'Buy' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function loadGetterTupleBuy(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _expectedPrice = source.readBigNumber();
    return { $$type: 'Buy' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function storeTupleBuy(source: Buy) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeNumber(source.expectedPrice);
    return builder.build();
}

export function dictValueParserBuy(): DictionaryValue<Buy> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeBuy(src)).endCell());
        },
        parse: (src) => {
            return loadBuy(src.loadRef().beginParse());
        }
    }
}

export type CancelSale = {
    $$type: 'CancelSale';
    queryId: bigint;
}

export function storeCancelSale(src: CancelSale) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883842, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadCancelSale(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883842) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'CancelSale' as const, queryId: _queryId };
}

export function loadTupleCancelSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'CancelSale' as const, queryId: _queryId };
}

export function loadGetterTupleCancelSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'CancelSale' as const, queryId: _queryId };
}

export function storeTupleCancelSale(source: CancelSale) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserCancelSale(): DictionaryValue<CancelSale> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCancelSale(src)).endCell());
        },
        parse: (src) => {
            return loadCancelSale(src.loadRef().beginParse());
        }
    }
}

export type ChangePrice = {
    $$type: 'ChangePrice';
    queryId: bigint;
    newPrice: bigint;
}

export function storeChangePrice(src: ChangePrice) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050883843, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeCoins(src.newPrice);
    };
}

export function loadChangePrice(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050883843) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _newPrice = sc_0.loadCoins();
    return { $$type: 'ChangePrice' as const, queryId: _queryId, newPrice: _newPrice };
}

export function loadTupleChangePrice(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _newPrice = source.readBigNumber();
    return { $$type: 'ChangePrice' as const, queryId: _queryId, newPrice: _newPrice };
}

export function loadGetterTupleChangePrice(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _newPrice = source.readBigNumber();
    return { $$type: 'ChangePrice' as const, queryId: _queryId, newPrice: _newPrice };
}

export function storeTupleChangePrice(source: ChangePrice) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeNumber(source.newPrice);
    return builder.build();
}

export function dictValueParserChangePrice(): DictionaryValue<ChangePrice> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeChangePrice(src)).endCell());
        },
        parse: (src) => {
            return loadChangePrice(src.loadRef().beginParse());
        }
    }
}

export type SaleState = {
    $$type: 'SaleState';
    registry: Address;
    id: bigint;
    cfg: SaleConfig;
    deployed: boolean;
    active: boolean;
    closed: boolean;
    nftTo: Address | null;
}

export function storeSaleState(src: SaleState) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeSaleConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.active);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadSaleState(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadSaleConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _active = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function loadTupleSaleState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function loadGetterTupleSaleState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function storeTupleSaleState(source: SaleState) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleSaleConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.active);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    return builder.build();
}

export function dictValueParserSaleState(): DictionaryValue<SaleState> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSaleState(src)).endCell());
        },
        parse: (src) => {
            return loadSaleState(src.loadRef().beginParse());
        }
    }
}

export type Sale$Data = {
    $$type: 'Sale$Data';
    registry: Address;
    id: bigint;
    cfg: SaleConfig;
    deployed: boolean;
    active: boolean;
    closed: boolean;
    nftTo: Address | null;
}

export function storeSale$Data(src: Sale$Data) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeSaleConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.active);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadSale$Data(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadSaleConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _active = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function loadTupleSale$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function loadGetterTupleSale$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo };
}

export function storeTupleSale$Data(source: Sale$Data) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleSaleConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.active);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    return builder.build();
}

export function dictValueParserSale$Data(): DictionaryValue<Sale$Data> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSale$Data(src)).endCell());
        },
        parse: (src) => {
            return loadSale$Data(src.loadRef().beginParse());
        }
    }
}

export type CloseOffer = {
    $$type: 'CloseOffer';
    queryId: bigint;
}

export function storeCloseOffer(src: CloseOffer) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050884097, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadCloseOffer(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050884097) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'CloseOffer' as const, queryId: _queryId };
}

export function loadTupleCloseOffer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'CloseOffer' as const, queryId: _queryId };
}

export function loadGetterTupleCloseOffer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'CloseOffer' as const, queryId: _queryId };
}

export function storeTupleCloseOffer(source: CloseOffer) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserCloseOffer(): DictionaryValue<CloseOffer> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCloseOffer(src)).endCell());
        },
        parse: (src) => {
            return loadCloseOffer(src.loadRef().beginParse());
        }
    }
}

export type OfferState = {
    $$type: 'OfferState';
    registry: Address;
    id: bigint;
    cfg: OfferConfig;
    deployed: boolean;
    closed: boolean;
    nftTo: Address | null;
}

export function storeOfferState(src: OfferState) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeOfferConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadOfferState(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadOfferConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    return { $$type: 'OfferState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function loadTupleOfferState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'OfferState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function loadGetterTupleOfferState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'OfferState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function storeTupleOfferState(source: OfferState) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleOfferConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    return builder.build();
}

export function dictValueParserOfferState(): DictionaryValue<OfferState> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeOfferState(src)).endCell());
        },
        parse: (src) => {
            return loadOfferState(src.loadRef().beginParse());
        }
    }
}

export type Offer$Data = {
    $$type: 'Offer$Data';
    registry: Address;
    id: bigint;
    cfg: OfferConfig;
    deployed: boolean;
    closed: boolean;
    nftTo: Address | null;
}

export function storeOffer$Data(src: Offer$Data) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeOfferConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadOffer$Data(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadOfferConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function loadTupleOffer$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function loadGetterTupleOffer$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo };
}

export function storeTupleOffer$Data(source: Offer$Data) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleOfferConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    return builder.build();
}

export function dictValueParserOffer$Data(): DictionaryValue<Offer$Data> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeOffer$Data(src)).endCell());
        },
        parse: (src) => {
            return loadOffer$Data(src.loadRef().beginParse());
        }
    }
}

export type DealCommit = {
    $$type: 'DealCommit';
    queryId: bigint;
}

export function storeDealCommit(src: DealCommit) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050884353, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadDealCommit(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050884353) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'DealCommit' as const, queryId: _queryId };
}

export function loadTupleDealCommit(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DealCommit' as const, queryId: _queryId };
}

export function loadGetterTupleDealCommit(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DealCommit' as const, queryId: _queryId };
}

export function storeTupleDealCommit(source: DealCommit) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserDealCommit(): DictionaryValue<DealCommit> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDealCommit(src)).endCell());
        },
        parse: (src) => {
            return loadDealCommit(src.loadRef().beginParse());
        }
    }
}

export type DealPay = {
    $$type: 'DealPay';
    queryId: bigint;
    expectedPrice: bigint;
}

export function storeDealPay(src: DealPay) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050884354, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeCoins(src.expectedPrice);
    };
}

export function loadDealPay(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050884354) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _expectedPrice = sc_0.loadCoins();
    return { $$type: 'DealPay' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function loadTupleDealPay(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _expectedPrice = source.readBigNumber();
    return { $$type: 'DealPay' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function loadGetterTupleDealPay(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _expectedPrice = source.readBigNumber();
    return { $$type: 'DealPay' as const, queryId: _queryId, expectedPrice: _expectedPrice };
}

export function storeTupleDealPay(source: DealPay) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeNumber(source.expectedPrice);
    return builder.build();
}

export function dictValueParserDealPay(): DictionaryValue<DealPay> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDealPay(src)).endCell());
        },
        parse: (src) => {
            return loadDealPay(src.loadRef().beginParse());
        }
    }
}

export type DealClose = {
    $$type: 'DealClose';
    queryId: bigint;
}

export function storeDealClose(src: DealClose) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050884355, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadDealClose(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050884355) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'DealClose' as const, queryId: _queryId };
}

export function loadTupleDealClose(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DealClose' as const, queryId: _queryId };
}

export function loadGetterTupleDealClose(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'DealClose' as const, queryId: _queryId };
}

export function storeTupleDealClose(source: DealClose) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserDealClose(): DictionaryValue<DealClose> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDealClose(src)).endCell());
        },
        parse: (src) => {
            return loadDealClose(src.loadRef().beginParse());
        }
    }
}

export type DealState = {
    $$type: 'DealState';
    registry: Address;
    id: bigint;
    cfg: DealConfig;
    deployed: boolean;
    sellerDeposited: boolean;
    buyerCommitted: boolean;
    buyerPaid: boolean;
    closed: boolean;
    nftTo: Address | null;
    buyerExtra: bigint;
}

export function storeDealState(src: DealState) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeDealConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.sellerDeposited);
        b_1.storeBit(src.buyerCommitted);
        b_1.storeBit(src.buyerPaid);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_2.storeInt(src.buyerExtra, 257);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadDealState(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadDealConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _sellerDeposited = sc_1.loadBit();
    const _buyerCommitted = sc_1.loadBit();
    const _buyerPaid = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    const _buyerExtra = sc_2.loadIntBig(257);
    return { $$type: 'DealState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function loadTupleDealState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleDealConfig(source);
    const _deployed = source.readBoolean();
    const _sellerDeposited = source.readBoolean();
    const _buyerCommitted = source.readBoolean();
    const _buyerPaid = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'DealState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function loadGetterTupleDealState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleDealConfig(source);
    const _deployed = source.readBoolean();
    const _sellerDeposited = source.readBoolean();
    const _buyerCommitted = source.readBoolean();
    const _buyerPaid = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'DealState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function storeTupleDealState(source: DealState) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleDealConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.sellerDeposited);
    builder.writeBoolean(source.buyerCommitted);
    builder.writeBoolean(source.buyerPaid);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    builder.writeNumber(source.buyerExtra);
    return builder.build();
}

export function dictValueParserDealState(): DictionaryValue<DealState> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDealState(src)).endCell());
        },
        parse: (src) => {
            return loadDealState(src.loadRef().beginParse());
        }
    }
}

export type Deal$Data = {
    $$type: 'Deal$Data';
    registry: Address;
    id: bigint;
    cfg: DealConfig;
    deployed: boolean;
    sellerDeposited: boolean;
    buyerCommitted: boolean;
    buyerPaid: boolean;
    closed: boolean;
    nftTo: Address | null;
    buyerExtra: bigint;
}

export function storeDeal$Data(src: Deal$Data) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.registry);
        b_0.storeUint(src.id, 64);
        const b_1 = new Builder();
        b_1.store(storeDealConfig(src.cfg));
        b_1.storeBit(src.deployed);
        b_1.storeBit(src.sellerDeposited);
        b_1.storeBit(src.buyerCommitted);
        b_1.storeBit(src.buyerPaid);
        b_1.storeBit(src.closed);
        const b_2 = new Builder();
        b_2.storeAddress(src.nftTo);
        b_2.storeCoins(src.buyerExtra);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadDeal$Data(slice: Slice) {
    const sc_0 = slice;
    const _registry = sc_0.loadAddress();
    const _id = sc_0.loadUintBig(64);
    const sc_1 = sc_0.loadRef().beginParse();
    const _cfg = loadDealConfig(sc_1);
    const _deployed = sc_1.loadBit();
    const _sellerDeposited = sc_1.loadBit();
    const _buyerCommitted = sc_1.loadBit();
    const _buyerPaid = sc_1.loadBit();
    const _closed = sc_1.loadBit();
    const sc_2 = sc_1.loadRef().beginParse();
    const _nftTo = sc_2.loadMaybeAddress();
    const _buyerExtra = sc_2.loadCoins();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function loadTupleDeal$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleDealConfig(source);
    const _deployed = source.readBoolean();
    const _sellerDeposited = source.readBoolean();
    const _buyerCommitted = source.readBoolean();
    const _buyerPaid = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function loadGetterTupleDeal$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleDealConfig(source);
    const _deployed = source.readBoolean();
    const _sellerDeposited = source.readBoolean();
    const _buyerCommitted = source.readBoolean();
    const _buyerPaid = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, buyerExtra: _buyerExtra };
}

export function storeTupleDeal$Data(source: Deal$Data) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleDealConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.sellerDeposited);
    builder.writeBoolean(source.buyerCommitted);
    builder.writeBoolean(source.buyerPaid);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    builder.writeNumber(source.buyerExtra);
    return builder.build();
}

export function dictValueParserDeal$Data(): DictionaryValue<Deal$Data> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeDeal$Data(src)).endCell());
        },
        parse: (src) => {
            return loadDeal$Data(src.loadRef().beginParse());
        }
    }
}

export type CollectionCfg = {
    $$type: 'CollectionCfg';
    feeBps: bigint;
    royaltyBps: bigint;
    royaltyAddr: Address;
}

export function storeCollectionCfg(src: CollectionCfg) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        b_0.storeAddress(src.royaltyAddr);
    };
}

export function loadCollectionCfg(slice: Slice) {
    const sc_0 = slice;
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const _royaltyAddr = sc_0.loadAddress();
    return { $$type: 'CollectionCfg' as const, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function loadTupleCollectionCfg(source: TupleReader) {
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    return { $$type: 'CollectionCfg' as const, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function loadGetterTupleCollectionCfg(source: TupleReader) {
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    return { $$type: 'CollectionCfg' as const, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function storeTupleCollectionCfg(source: CollectionCfg) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.feeBps);
    builder.writeNumber(source.royaltyBps);
    builder.writeAddress(source.royaltyAddr);
    return builder.build();
}

export function dictValueParserCollectionCfg(): DictionaryValue<CollectionCfg> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCollectionCfg(src)).endCell());
        },
        parse: (src) => {
            return loadCollectionCfg(src.loadRef().beginParse());
        }
    }
}

export type MarketConfig = {
    $$type: 'MarketConfig';
    owner: Address;
    pendingOwner: Address | null;
    feeWallet: Address;
    defaultFeeBps: bigint;
    otcFeeBps: bigint;
    otcMinFee: bigint;
    maxPrice: bigint;
    paused: boolean;
    nextId: bigint;
}

export function storeMarketConfig(src: MarketConfig) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.owner);
        b_0.storeAddress(src.pendingOwner);
        b_0.storeAddress(src.feeWallet);
        b_0.storeUint(src.defaultFeeBps, 16);
        b_0.storeUint(src.otcFeeBps, 16);
        b_0.storeCoins(src.otcMinFee);
        const b_1 = new Builder();
        b_1.storeCoins(src.maxPrice);
        b_1.storeBit(src.paused);
        b_1.storeUint(src.nextId, 64);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadMarketConfig(slice: Slice) {
    const sc_0 = slice;
    const _owner = sc_0.loadAddress();
    const _pendingOwner = sc_0.loadMaybeAddress();
    const _feeWallet = sc_0.loadAddress();
    const _defaultFeeBps = sc_0.loadUintBig(16);
    const _otcFeeBps = sc_0.loadUintBig(16);
    const _otcMinFee = sc_0.loadCoins();
    const sc_1 = sc_0.loadRef().beginParse();
    const _maxPrice = sc_1.loadCoins();
    const _paused = sc_1.loadBit();
    const _nextId = sc_1.loadUintBig(64);
    return { $$type: 'MarketConfig' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId };
}

export function loadTupleMarketConfig(source: TupleReader) {
    const _owner = source.readAddress();
    const _pendingOwner = source.readAddressOpt();
    const _feeWallet = source.readAddress();
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    const _maxPrice = source.readBigNumber();
    const _paused = source.readBoolean();
    const _nextId = source.readBigNumber();
    return { $$type: 'MarketConfig' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId };
}

export function loadGetterTupleMarketConfig(source: TupleReader) {
    const _owner = source.readAddress();
    const _pendingOwner = source.readAddressOpt();
    const _feeWallet = source.readAddress();
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    const _maxPrice = source.readBigNumber();
    const _paused = source.readBoolean();
    const _nextId = source.readBigNumber();
    return { $$type: 'MarketConfig' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId };
}

export function storeTupleMarketConfig(source: MarketConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.owner);
    builder.writeAddress(source.pendingOwner);
    builder.writeAddress(source.feeWallet);
    builder.writeNumber(source.defaultFeeBps);
    builder.writeNumber(source.otcFeeBps);
    builder.writeNumber(source.otcMinFee);
    builder.writeNumber(source.maxPrice);
    builder.writeBoolean(source.paused);
    builder.writeNumber(source.nextId);
    return builder.build();
}

export function dictValueParserMarketConfig(): DictionaryValue<MarketConfig> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeMarketConfig(src)).endCell());
        },
        parse: (src) => {
            return loadMarketConfig(src.loadRef().beginParse());
        }
    }
}

export type CreateSale = {
    $$type: 'CreateSale';
    queryId: bigint;
    nft: Address;
    collection: Address;
    price: bigint;
}

export function storeCreateSale(src: CreateSale) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887681, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.collection);
        b_0.storeCoins(src.price);
    };
}

export function loadCreateSale(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887681) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _nft = sc_0.loadAddress();
    const _collection = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    return { $$type: 'CreateSale' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price };
}

export function loadTupleCreateSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    return { $$type: 'CreateSale' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price };
}

export function loadGetterTupleCreateSale(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    return { $$type: 'CreateSale' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price };
}

export function storeTupleCreateSale(source: CreateSale) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
    builder.writeNumber(source.price);
    return builder.build();
}

export function dictValueParserCreateSale(): DictionaryValue<CreateSale> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCreateSale(src)).endCell());
        },
        parse: (src) => {
            return loadCreateSale(src.loadRef().beginParse());
        }
    }
}

export type CreateOffer = {
    $$type: 'CreateOffer';
    queryId: bigint;
    nft: Address;
    collection: Address;
    price: bigint;
    durationHours: bigint;
}

export function storeCreateOffer(src: CreateOffer) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887682, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.collection);
        b_0.storeCoins(src.price);
        b_0.storeUint(src.durationHours, 16);
    };
}

export function loadCreateOffer(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887682) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _nft = sc_0.loadAddress();
    const _collection = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const _durationHours = sc_0.loadUintBig(16);
    return { $$type: 'CreateOffer' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function loadTupleCreateOffer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _durationHours = source.readBigNumber();
    return { $$type: 'CreateOffer' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function loadGetterTupleCreateOffer(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _durationHours = source.readBigNumber();
    return { $$type: 'CreateOffer' as const, queryId: _queryId, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function storeTupleCreateOffer(source: CreateOffer) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
    builder.writeNumber(source.price);
    builder.writeNumber(source.durationHours);
    return builder.build();
}

export function dictValueParserCreateOffer(): DictionaryValue<CreateOffer> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCreateOffer(src)).endCell());
        },
        parse: (src) => {
            return loadCreateOffer(src.loadRef().beginParse());
        }
    }
}

export type CreateDeal = {
    $$type: 'CreateDeal';
    queryId: bigint;
    buyer: Address;
    nft: Address;
    collection: Address;
    price: bigint;
    durationHours: bigint;
}

export function storeCreateDeal(src: CreateDeal) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887683, 32);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.buyer);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.collection);
        b_0.storeCoins(src.price);
        const b_1 = new Builder();
        b_1.storeUint(src.durationHours, 16);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadCreateDeal(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887683) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    const _buyer = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _collection = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const sc_1 = sc_0.loadRef().beginParse();
    const _durationHours = sc_1.loadUintBig(16);
    return { $$type: 'CreateDeal' as const, queryId: _queryId, buyer: _buyer, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function loadTupleCreateDeal(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _durationHours = source.readBigNumber();
    return { $$type: 'CreateDeal' as const, queryId: _queryId, buyer: _buyer, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function loadGetterTupleCreateDeal(source: TupleReader) {
    const _queryId = source.readBigNumber();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _durationHours = source.readBigNumber();
    return { $$type: 'CreateDeal' as const, queryId: _queryId, buyer: _buyer, nft: _nft, collection: _collection, price: _price, durationHours: _durationHours };
}

export function storeTupleCreateDeal(source: CreateDeal) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.buyer);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
    builder.writeNumber(source.price);
    builder.writeNumber(source.durationHours);
    return builder.build();
}

export function dictValueParserCreateDeal(): DictionaryValue<CreateDeal> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeCreateDeal(src)).endCell());
        },
        parse: (src) => {
            return loadCreateDeal(src.loadRef().beginParse());
        }
    }
}

export type SetCollection = {
    $$type: 'SetCollection';
    collection: Address;
    feeBps: bigint;
    royaltyBps: bigint;
    royaltyAddr: Address;
}

export function storeSetCollection(src: SetCollection) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887937, 32);
        b_0.storeAddress(src.collection);
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        b_0.storeAddress(src.royaltyAddr);
    };
}

export function loadSetCollection(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887937) { throw Error('Invalid prefix'); }
    const _collection = sc_0.loadAddress();
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const _royaltyAddr = sc_0.loadAddress();
    return { $$type: 'SetCollection' as const, collection: _collection, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function loadTupleSetCollection(source: TupleReader) {
    const _collection = source.readAddress();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    return { $$type: 'SetCollection' as const, collection: _collection, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function loadGetterTupleSetCollection(source: TupleReader) {
    const _collection = source.readAddress();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    return { $$type: 'SetCollection' as const, collection: _collection, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr };
}

export function storeTupleSetCollection(source: SetCollection) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.collection);
    builder.writeNumber(source.feeBps);
    builder.writeNumber(source.royaltyBps);
    builder.writeAddress(source.royaltyAddr);
    return builder.build();
}

export function dictValueParserSetCollection(): DictionaryValue<SetCollection> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSetCollection(src)).endCell());
        },
        parse: (src) => {
            return loadSetCollection(src.loadRef().beginParse());
        }
    }
}

export type RemoveCollection = {
    $$type: 'RemoveCollection';
    collection: Address;
}

export function storeRemoveCollection(src: RemoveCollection) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887938, 32);
        b_0.storeAddress(src.collection);
    };
}

export function loadRemoveCollection(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887938) { throw Error('Invalid prefix'); }
    const _collection = sc_0.loadAddress();
    return { $$type: 'RemoveCollection' as const, collection: _collection };
}

export function loadTupleRemoveCollection(source: TupleReader) {
    const _collection = source.readAddress();
    return { $$type: 'RemoveCollection' as const, collection: _collection };
}

export function loadGetterTupleRemoveCollection(source: TupleReader) {
    const _collection = source.readAddress();
    return { $$type: 'RemoveCollection' as const, collection: _collection };
}

export function storeTupleRemoveCollection(source: RemoveCollection) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.collection);
    return builder.build();
}

export function dictValueParserRemoveCollection(): DictionaryValue<RemoveCollection> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeRemoveCollection(src)).endCell());
        },
        parse: (src) => {
            return loadRemoveCollection(src.loadRef().beginParse());
        }
    }
}

export type SetFees = {
    $$type: 'SetFees';
    defaultFeeBps: bigint;
    otcFeeBps: bigint;
    otcMinFee: bigint;
}

export function storeSetFees(src: SetFees) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887939, 32);
        b_0.storeUint(src.defaultFeeBps, 16);
        b_0.storeUint(src.otcFeeBps, 16);
        b_0.storeCoins(src.otcMinFee);
    };
}

export function loadSetFees(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887939) { throw Error('Invalid prefix'); }
    const _defaultFeeBps = sc_0.loadUintBig(16);
    const _otcFeeBps = sc_0.loadUintBig(16);
    const _otcMinFee = sc_0.loadCoins();
    return { $$type: 'SetFees' as const, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee };
}

export function loadTupleSetFees(source: TupleReader) {
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    return { $$type: 'SetFees' as const, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee };
}

export function loadGetterTupleSetFees(source: TupleReader) {
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    return { $$type: 'SetFees' as const, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee };
}

export function storeTupleSetFees(source: SetFees) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.defaultFeeBps);
    builder.writeNumber(source.otcFeeBps);
    builder.writeNumber(source.otcMinFee);
    return builder.build();
}

export function dictValueParserSetFees(): DictionaryValue<SetFees> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSetFees(src)).endCell());
        },
        parse: (src) => {
            return loadSetFees(src.loadRef().beginParse());
        }
    }
}

export type SetFeeWallet = {
    $$type: 'SetFeeWallet';
    feeWallet: Address;
}

export function storeSetFeeWallet(src: SetFeeWallet) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887940, 32);
        b_0.storeAddress(src.feeWallet);
    };
}

export function loadSetFeeWallet(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887940) { throw Error('Invalid prefix'); }
    const _feeWallet = sc_0.loadAddress();
    return { $$type: 'SetFeeWallet' as const, feeWallet: _feeWallet };
}

export function loadTupleSetFeeWallet(source: TupleReader) {
    const _feeWallet = source.readAddress();
    return { $$type: 'SetFeeWallet' as const, feeWallet: _feeWallet };
}

export function loadGetterTupleSetFeeWallet(source: TupleReader) {
    const _feeWallet = source.readAddress();
    return { $$type: 'SetFeeWallet' as const, feeWallet: _feeWallet };
}

export function storeTupleSetFeeWallet(source: SetFeeWallet) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.feeWallet);
    return builder.build();
}

export function dictValueParserSetFeeWallet(): DictionaryValue<SetFeeWallet> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSetFeeWallet(src)).endCell());
        },
        parse: (src) => {
            return loadSetFeeWallet(src.loadRef().beginParse());
        }
    }
}

export type SetMaxPrice = {
    $$type: 'SetMaxPrice';
    maxPrice: bigint;
}

export function storeSetMaxPrice(src: SetMaxPrice) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887941, 32);
        b_0.storeCoins(src.maxPrice);
    };
}

export function loadSetMaxPrice(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887941) { throw Error('Invalid prefix'); }
    const _maxPrice = sc_0.loadCoins();
    return { $$type: 'SetMaxPrice' as const, maxPrice: _maxPrice };
}

export function loadTupleSetMaxPrice(source: TupleReader) {
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SetMaxPrice' as const, maxPrice: _maxPrice };
}

export function loadGetterTupleSetMaxPrice(source: TupleReader) {
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SetMaxPrice' as const, maxPrice: _maxPrice };
}

export function storeTupleSetMaxPrice(source: SetMaxPrice) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.maxPrice);
    return builder.build();
}

export function dictValueParserSetMaxPrice(): DictionaryValue<SetMaxPrice> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSetMaxPrice(src)).endCell());
        },
        parse: (src) => {
            return loadSetMaxPrice(src.loadRef().beginParse());
        }
    }
}

export type SetPaused = {
    $$type: 'SetPaused';
    paused: boolean;
}

export function storeSetPaused(src: SetPaused) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887942, 32);
        b_0.storeBit(src.paused);
    };
}

export function loadSetPaused(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887942) { throw Error('Invalid prefix'); }
    const _paused = sc_0.loadBit();
    return { $$type: 'SetPaused' as const, paused: _paused };
}

export function loadTupleSetPaused(source: TupleReader) {
    const _paused = source.readBoolean();
    return { $$type: 'SetPaused' as const, paused: _paused };
}

export function loadGetterTupleSetPaused(source: TupleReader) {
    const _paused = source.readBoolean();
    return { $$type: 'SetPaused' as const, paused: _paused };
}

export function storeTupleSetPaused(source: SetPaused) {
    const builder = new TupleBuilder();
    builder.writeBoolean(source.paused);
    return builder.build();
}

export function dictValueParserSetPaused(): DictionaryValue<SetPaused> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeSetPaused(src)).endCell());
        },
        parse: (src) => {
            return loadSetPaused(src.loadRef().beginParse());
        }
    }
}

export type ProposeOwner = {
    $$type: 'ProposeOwner';
    newOwner: Address;
}

export function storeProposeOwner(src: ProposeOwner) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887943, 32);
        b_0.storeAddress(src.newOwner);
    };
}

export function loadProposeOwner(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887943) { throw Error('Invalid prefix'); }
    const _newOwner = sc_0.loadAddress();
    return { $$type: 'ProposeOwner' as const, newOwner: _newOwner };
}

export function loadTupleProposeOwner(source: TupleReader) {
    const _newOwner = source.readAddress();
    return { $$type: 'ProposeOwner' as const, newOwner: _newOwner };
}

export function loadGetterTupleProposeOwner(source: TupleReader) {
    const _newOwner = source.readAddress();
    return { $$type: 'ProposeOwner' as const, newOwner: _newOwner };
}

export function storeTupleProposeOwner(source: ProposeOwner) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.newOwner);
    return builder.build();
}

export function dictValueParserProposeOwner(): DictionaryValue<ProposeOwner> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeProposeOwner(src)).endCell());
        },
        parse: (src) => {
            return loadProposeOwner(src.loadRef().beginParse());
        }
    }
}

export type AcceptOwner = {
    $$type: 'AcceptOwner';
}

export function storeAcceptOwner(src: AcceptOwner) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887944, 32);
    };
}

export function loadAcceptOwner(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887944) { throw Error('Invalid prefix'); }
    return { $$type: 'AcceptOwner' as const };
}

export function loadTupleAcceptOwner(source: TupleReader) {
    return { $$type: 'AcceptOwner' as const };
}

export function loadGetterTupleAcceptOwner(source: TupleReader) {
    return { $$type: 'AcceptOwner' as const };
}

export function storeTupleAcceptOwner(source: AcceptOwner) {
    const builder = new TupleBuilder();
    return builder.build();
}

export function dictValueParserAcceptOwner(): DictionaryValue<AcceptOwner> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeAcceptOwner(src)).endCell());
        },
        parse: (src) => {
            return loadAcceptOwner(src.loadRef().beginParse());
        }
    }
}

export type RescueStrayVia = {
    $$type: 'RescueStrayVia';
    target: Address;
    queryId: bigint;
    nft: Address;
    to: Address;
}

export function storeRescueStrayVia(src: RescueStrayVia) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887945, 32);
        b_0.storeAddress(src.target);
        b_0.storeUint(src.queryId, 64);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.to);
    };
}

export function loadRescueStrayVia(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887945) { throw Error('Invalid prefix'); }
    const _target = sc_0.loadAddress();
    const _queryId = sc_0.loadUintBig(64);
    const _nft = sc_0.loadAddress();
    const _to = sc_0.loadAddress();
    return { $$type: 'RescueStrayVia' as const, target: _target, queryId: _queryId, nft: _nft, to: _to };
}

export function loadTupleRescueStrayVia(source: TupleReader) {
    const _target = source.readAddress();
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueStrayVia' as const, target: _target, queryId: _queryId, nft: _nft, to: _to };
}

export function loadGetterTupleRescueStrayVia(source: TupleReader) {
    const _target = source.readAddress();
    const _queryId = source.readBigNumber();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueStrayVia' as const, target: _target, queryId: _queryId, nft: _nft, to: _to };
}

export function storeTupleRescueStrayVia(source: RescueStrayVia) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.target);
    builder.writeNumber(source.queryId);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.to);
    return builder.build();
}

export function dictValueParserRescueStrayVia(): DictionaryValue<RescueStrayVia> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeRescueStrayVia(src)).endCell());
        },
        parse: (src) => {
            return loadRescueStrayVia(src.loadRef().beginParse());
        }
    }
}

export type Marketplace$Data = {
    $$type: 'Marketplace$Data';
    owner: Address;
    pendingOwner: Address | null;
    feeWallet: Address;
    defaultFeeBps: bigint;
    otcFeeBps: bigint;
    otcMinFee: bigint;
    maxPrice: bigint;
    paused: boolean;
    nextId: bigint;
    collections: Dictionary<Address, CollectionCfg>;
}

export function storeMarketplace$Data(src: Marketplace$Data) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.owner);
        b_0.storeAddress(src.pendingOwner);
        b_0.storeAddress(src.feeWallet);
        b_0.storeUint(src.defaultFeeBps, 16);
        b_0.storeUint(src.otcFeeBps, 16);
        b_0.storeCoins(src.otcMinFee);
        const b_1 = new Builder();
        b_1.storeCoins(src.maxPrice);
        b_1.storeBit(src.paused);
        b_1.storeUint(src.nextId, 64);
        b_1.storeDict(src.collections, Dictionary.Keys.Address(), dictValueParserCollectionCfg());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadMarketplace$Data(slice: Slice) {
    const sc_0 = slice;
    const _owner = sc_0.loadAddress();
    const _pendingOwner = sc_0.loadMaybeAddress();
    const _feeWallet = sc_0.loadAddress();
    const _defaultFeeBps = sc_0.loadUintBig(16);
    const _otcFeeBps = sc_0.loadUintBig(16);
    const _otcMinFee = sc_0.loadCoins();
    const sc_1 = sc_0.loadRef().beginParse();
    const _maxPrice = sc_1.loadCoins();
    const _paused = sc_1.loadBit();
    const _nextId = sc_1.loadUintBig(64);
    const _collections = Dictionary.load(Dictionary.Keys.Address(), dictValueParserCollectionCfg(), sc_1);
    return { $$type: 'Marketplace$Data' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId, collections: _collections };
}

export function loadTupleMarketplace$Data(source: TupleReader) {
    const _owner = source.readAddress();
    const _pendingOwner = source.readAddressOpt();
    const _feeWallet = source.readAddress();
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    const _maxPrice = source.readBigNumber();
    const _paused = source.readBoolean();
    const _nextId = source.readBigNumber();
    const _collections = Dictionary.loadDirect(Dictionary.Keys.Address(), dictValueParserCollectionCfg(), source.readCellOpt());
    return { $$type: 'Marketplace$Data' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId, collections: _collections };
}

export function loadGetterTupleMarketplace$Data(source: TupleReader) {
    const _owner = source.readAddress();
    const _pendingOwner = source.readAddressOpt();
    const _feeWallet = source.readAddress();
    const _defaultFeeBps = source.readBigNumber();
    const _otcFeeBps = source.readBigNumber();
    const _otcMinFee = source.readBigNumber();
    const _maxPrice = source.readBigNumber();
    const _paused = source.readBoolean();
    const _nextId = source.readBigNumber();
    const _collections = Dictionary.loadDirect(Dictionary.Keys.Address(), dictValueParserCollectionCfg(), source.readCellOpt());
    return { $$type: 'Marketplace$Data' as const, owner: _owner, pendingOwner: _pendingOwner, feeWallet: _feeWallet, defaultFeeBps: _defaultFeeBps, otcFeeBps: _otcFeeBps, otcMinFee: _otcMinFee, maxPrice: _maxPrice, paused: _paused, nextId: _nextId, collections: _collections };
}

export function storeTupleMarketplace$Data(source: Marketplace$Data) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.owner);
    builder.writeAddress(source.pendingOwner);
    builder.writeAddress(source.feeWallet);
    builder.writeNumber(source.defaultFeeBps);
    builder.writeNumber(source.otcFeeBps);
    builder.writeNumber(source.otcMinFee);
    builder.writeNumber(source.maxPrice);
    builder.writeBoolean(source.paused);
    builder.writeNumber(source.nextId);
    builder.writeCell(source.collections.size > 0 ? beginCell().storeDictDirect(source.collections, Dictionary.Keys.Address(), dictValueParserCollectionCfg()).endCell() : null);
    return builder.build();
}

export function dictValueParserMarketplace$Data(): DictionaryValue<Marketplace$Data> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeMarketplace$Data(src)).endCell());
        },
        parse: (src) => {
            return loadMarketplace$Data(src.loadRef().beginParse());
        }
    }
}

 type Marketplace_init_args = {
    $$type: 'Marketplace_init_args';
    owner: Address;
    feeWallet: Address;
}

function initMarketplace_init_args(src: Marketplace_init_args) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeAddress(src.owner);
        b_0.storeAddress(src.feeWallet);
    };
}

async function Marketplace_init(owner: Address, feeWallet: Address) {
    const __code = Cell.fromHex('b5ee9c7241027301002200000228ff008e88f4a413f4bcf2c80bed5320e303ed43d9010f0202710207020120030501f5b8f9f6f28ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de2091112090811110807111007106f105e104d103c4b1955700adb3c6ca18040166f8285580db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d01201f5b97256f28ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de2091112090811110807111007106f105e104d103c4b1955700adb3c6ca18060166f8285580db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d02a020120080a01bfb926ded44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de2db3c6ca980900125479875479875479870201480b0d01c3b042fb5134348000638bfe9035cb00645b64fe900078807e9034c3f4c3fe803500743e80348034cffd010c0412841244120411c41184115b06a387fe903e901640b4405b60402595048020840773594020861d1a94a2001c1c1b78954276cf1b28e00c0104db3c3c01f3b2441bca7b5134348000638bfe9035cb00645b64fe900078807e9034c3f4c3fe803500743e80348034cffd010c0412841244120411c41184115b06a387fe903e901640b4405b60402595048020840773594020861d1a94a2001c1c1b78824444c24204448201c44441c18444018417c413840f532eb6cf1b28600e0166f8285590db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d03e01f63001d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de20b925f0be0702ad7492010045ec21f95310ad31f0bde2182107a3e1001bae3022182107a3e1002bae3022182107a3e1003bae3022182107a3e1101ba11283a6704cc5b09d33ffa40fa40fa0030f8416f2430328200e84127b3f2f4109d108c107b106a105d104c103b4aef2adb3c813bc80f820afaf080be1ff2f4108a55171ddb3c05111005104d103f53a6f828085610085551db3c09a4108c107b106a105910481037461441553b3c1264016888c87001ca005591509ace17810101cf00c808106710561045103443095078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdcdc913022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d914160295a64bc57b5134348000638e7e9020404075c03500743e903e903e8034c3f4c3fe903500743e903e800c040a0409c409840944090408ce04228422554182b455421c1c1c1b78c376cf1b3ba01715001c547dcb547dcb547dcb547dcb53dc04ec01d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e39fa40810101d700d401d0fa40fa40fa00d30fd30ffa40d401d0fa40fa003010281027102610251024102338108a108955060ad155087070706de30d0fe3020dd70d1ff2e0822182107a3e0001bae30221821005138d91ba1718191a00a0fa40d33fd401d0fa40fa40fa00d30fd30ffa40d401d0fa40fa003010281027102610251024102308d200d200d200d430d0d72c01916d93fa4001e23110ce10cd10ab109a108910781067105610456c1e01d43d2c8e962d206ef2d0808bc52657475726e6564206761738db3cde10bd551ac87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed545b00e85b8200ca24f8422dc705f2f4815e3b02b312f2f410ac109b108a1079106810571046103544307f5023c87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed54043ce3022182107a3e0101bae3022182107a3e0102bae3022182107a3e0103ba1b1d202202fe31d33ffa4030f8416f2410235f03530bc70591249170e29223b39170e2922fb39170e294531cc7059170e2e30259db3c10bd551ac87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed541c4a00a65f0410ac55197f59c87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed5404f2313e0dd33ffa0030f8416f2430328200d4102593705712df1111920fb3923f70e201111001f2f48200ba3b5119baf2f4813bc828821005f5e100a01fbe1ef2f47f70547d882adb3c5319db3c5121a122a1820afaf080712f030211150256140201111601db3c8bf4d61726b6574706c61636520666565828595050611e046edb3c8b7526f79616c747982859db3c8bd53616c652070726f636565647382c02111101db3c8bf5075726368617365206368616e676581e5a5a5a1f01c2db3c10bd10ac109b108a107910681057104610354403c87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed545b03e23f5b0cd33f30f8416f245b8200e9db322ac705f2f48118860cb31cf2f48200b5d5f8276f10821004c4b400bef2f47f7029820afaf080712b03021110022d0201111101db3c8d04531a5cdd1a5b99c818d85b98d95b1b19592052a0db3c10bd10ac109b108a107910681057104610354014615b210096c87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed540336e3022182107a3e0002bae3020182107a3e0003bae3025f0ff2c08223262702fc313807d33f31fa0030f8416f2410235f038200e9db531bc705f2f481188623922eb39170e2f2f4812cb722821005f5e100bef2f48200dc1824c000917f935324bbe2f2f4708042708810246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c90124250022000000005072696365207570646174656400c2fb0010bd10ac109b108a091068105710461035443012c87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed5401fc31d33f30820082ab2e932f6eb39170e2f2f4813bc8f8416f24135f038210042c1d80bef2f42e206ef2d0802a59db3c10bd551ac87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed546001ecd33ffa40fa40308200ca24f8425610c705f2f48200c3e2561095532cc705b39170e2f2f412db3c10bd551ac87f01ca0055d050dece1bcb3fc808107a106905104a103940a95078ce15ce5003fa02cb0fcb0fce01c8ce58fa02cdca0012ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed546003fe5b09d33ffa40fa40fa00d30f30f8416f2430328200e84128b3f2f4109e108d107c106b105a104e103d102c1110541f0ddb3c81461d2dc200952d8102d0bb9170e2f2f4813bc82e821005f5e100a0820afaf080a001111101be01111001f2f4108a107910681057104610354014503d1edb3cf8230e810e10a81ea0061111063b3c2902b805111005104e4130542da0f828085610085551db3c09a4107c106b105a1049103810271026454402db3cc87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed542a65016888c87001ca005591509ace17810101cf00c808106710561045103443095078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcdcdc92b022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d92c2e0293a64bc57b5134348000638e3e9020404075c03500743e903e903e8034c3f4c3fe903500743e9034c7cc040a0409c409840944090408ce04228422554182b455421c1c1b78c376cf1b37602f2d001a547cba547cba547cba547cba2c04ea01d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e38fa40810101d700d401d0fa40fa40fa00d30fd30ffa40d401d0fa40d31f3010281027102610251024102338108a108955060ad1550870706de30d0ee3020cd70d1ff2e0822182107a3e0001bae30221821005138d91ba2f303132009cfa40d33fd401d0fa40fa40fa00d30fd30ffa40d401d0fa40d31f3010281027102610251024102308d200d200d430d0d72c01916d93fa4001e23110bd10bc109a1089107810671056104510346c1d01b43c2b8e928bc52657475726e65642067617385290db3cde10ac5519c87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed545b00ac5b8200ca24f8422cc705f2f4815e3b01b3f2f455197f02c87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed5404f48f6c31d33ffa4030f8416f243032530bc70591249170e2922fb39170e294f82326b99170e2e3023159db3c10ac5519c87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed54e02182107a3e0201bae30221334a3638046a303e3e7f547a882adb3c5319db3c5121a122a1820afaf080712f481356115092db3c8bf4d61726b6574706c616365206665658285950506134046cdb3c8b7526f79616c747982859db3c502ea08be4f666665722061636365707465648102fdb3c8bc4f66666572206368616e6765852905a5a5a350186db3c551ac87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed545b02865b8118860cb31cf2f4811741f84229c705917f94f82322bee2f2f47f8be4f6666657220726566756e64656485290db3c10ac109b108a107910681057104610354403025b37007ec87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed5402fa82107a3e0002ba8ef231d33f30820082ab2d932e6eb39170e2f2f4813bc8f8416f24135f038210042c1d80bef2f42d206ef2d0802959db3c10ac5519c87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed54e001603901fc82107a3e0003ba8eefd33ffa40fa40308200ca24f8422fc705f2f48200c3e22f9c532bc705b3917f9356106ee29170e2f2f412db3c10ac5519c87f01ca0055c050cdce1acb3fc855715078ce15ce5003fa02cb0fcb0fce01c8ce12cb1fcd12ca0012ca00c85003206e9430cf84809201cee212cdcdc9ed54e05f0ef2c0826003fe5b09d33ffa40fa40fa40fa00d430d0d30f30f8416f2430328200e84129b3f2f4109f108e107d106c105b104a103f102e0111100111112fdb3c81461d2fc018917f932fc030e2917f932fc048e2f2f48175662d5613c705b3f2f4813bc8111182100bebc200be01111101f2f4108a10791068105710461035401450ff03db3c3b3c3d003c812cb721821005f5e100bef2f48200dc1825c00092317f935115bbe2f2f4006481010b220259f40b6fa192306ddf206e92306d9dd0d30fd30ffa4055206c136f03e2206eb397206ef2d0806f23e03026702904a63253f7db3c27b609820094be561123db3c5220a05612b9f2f4f8231110810e10a801111001a007111207106d0511110504111004103f5422a0f828095612095561db3c0aa4106c105b104a103910281067414450503e64017488c87001ca0055a150abce18810101cf00c80910781067105610451034430a5089ce16ce14ce58fa02c858fa0212cb0f12ce12ce12cb1fcdcdc93f022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d9404202dba64bc57b5134348000638ebe9020404075c03500743e903e903e903e803500743e8034c3fe903e9034c7cc041644160415c4158e4426c4269541c2f455425c1c1c1c1c1b5c38c376cf15c495c495c495c495c495c495c495c495c495c495c495c495c495c495c495c495c495c4a04341004856115611561156115611561156115611561156115611561156115611561156115611561104f201d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e3afa40810101d700d401d0fa40fa40fa40fa00d401d0fa00d30ffa40fa40d31f30105910581057105639109b109a55070bd1550970707070706d70e30d1113e3021111d70d1ff2e0822182107a3e0001bae30221821005138d91ba4344454600d6fa40d33fd401d0fa40fa40fa40fa00d401d0fa00d30ffa40fa40d31f30105910581057105609d200d200d200d200d200d430d0d72c01916d93fa4001e201fa003011101112111011101111111010ef10de10cd10bc10ab109a1089107857121110111111100f11100f550e02525711208e975610206ef2d0808bc52657475726e6564206761738db3cde0f11110f0e11100e10df551c5b6301665b8200ca24f8425611c705f2f4815e3b05b315f2f40e11100e10df10ce10bd10ac109b108a10791068105710467f06103544036304fee3022182107a3e0301ba8f6b5bf8416f243032813dcd511fc705f2f4111182009a121113db3c01111401f2f48200f6da04b314f2f4813bc85611821007270e00bef2f47f1111821005f5e100a18209312d00a101111201a00f11110f0e11100e10df10ce10bd10ac109b108a1079106810571046134550e02182107a3e0302474d634b04f231d33ffa4030f8416f243032530fc7058e2d11150111140103111303021112020311110302111002103f102e103d102c103b102a1039102810375e32102470e30d9656125610c7059170e29225b39170e2981114820afaf080be93571470e2e30202111402011112011111db3c0d11110d0c11100c553b433048494a6301881111111311115e3f0e11120e0d11130d0c11120c0b11130b0a11120a0911130908111208071113070611120605111305041112040311130302111202011114011115db3c4d02ce34571057127f56128ebc0e11120e0d11110d0c11100c10bf10ae109d108c107b106a105910481037065054db3c031111031110105f102e103d0c105b102a10390810575e3204925710e20d11110d0c11100c10bf10ae109d108c107b106a1059104810375e32044f63010a708042db3c61043ebae3022182107a3e0303bae3022182107a3e0002bae3020182107a3e0003ba4c545e5f02fe31d33ffa0030f8416f243032813dcd015611c705f2f41110111211105e3e0d11110d0c11120c0b11110b0a11120a091111090811120807111107061112060511110504111204031111030211120201111101111382009a121115db3c01111601f2f4812b1203b313f2f481250e11112bba01111101f2f429821005f5e100a04d4e001e269222b39170e294f82328b99170e202fc029901821005f5e100a001df813bc8561223bef2f4111101a101111101a07f7f56128ebe0e11120e0d11110d0c11100c10bf10ae109d108c107b106a105910481037455504db3c0511110501111001104f102e105d1c104b102a1059181047460403925710e20d11110d0c11100c10bf10ae109d108c107b106a105910484f53047e6c227f547ecc2ddb3c511ea121a1820afaf080715612471356145082db3c8bf4d61726b6574706c616365206665658546bf0db3c8b7526f79616c747982c5950615a51000ca8812710a90404a4db3c02821005f5e100a08be4465616c20636f6d706c657465648561159db3c82100aba950023a08d04d0dbdb5b5a5d1b595b9d081c995d1d5c9b995920561059db3c8bb4465616c206368616e676585610015a5a5a520106db3c025b00d4103746135044c87f01ca0011121111111055e0011111011112ce1fcb3fc809108e107d106c105b104a4e1350dc5089ce16ce14ce58fa02c858fa0212cb0f12ce12ce12cb1fcd12ca00ca00ca0012ca0012ca00c85003206e9430cf84809201cee25003fa02cdcdc9ed5403cc31d33f30f8416f2410235f0382009a12279223b39170e2f2f4f82328be8ec58200dad8215611c705917f94531fc705e2f2f41111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035102443007001db3ce30d56556301641111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035102443007f01db3c5604de34347f5611561256122a8e8f820afaf08071561449135444a0db3c9136e27053589a5612a0821004c4b400a0de088e395141c7058e1d289f06821005f5e100a0821005f5e100a09a331025821005f5e10003e28e1333821005f5e10028973082100bebc200de0306e2e30d895447556157585900783429b391279170e29806821005f5e100a09a331025821005f5e10003e2288e1b27b391299170e29803821005f5e100a098821005f5e100a003e203de00264465616c20636c6f7365643a20726566756e64035adb3c8d04d119585b0818db1bdcd9590e881c99599d5b99204530db3c8bb4465616c206368616e6765814db3c125a5a5b018c21c2008ebd717002db3c1210246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00925f03e25c0192820898968072fb02708100827003db3c413010246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb005c0142c87001cb1f6f00016f8c6d6f8c01db3c6f2201c993216eb396016f2259ccc9e8315d00b620d74a21d7499720c20022c200b18e48036f22807f22cf31ab02a105ab025155b60820c2009a20aa0215d71803ce4014de596f025341a1c20099c8016f025044a1aa028e123133c20099d430d020d74a21d749927020e2e2e85f03027a31d33f30820082ab229456126eb39170e2f2f4813bc8f8416f24135f038210042c1d80bef2f45611206ef2d0802d59db3c0f11110f0e11100e10df551c606302788f32d33ffa40fa40308200ca24f8425614c705f2f48200c3e22495532fc705b39170e2f2f412db3c0f11110f0e11100e10df551ce05f0f5f04f2c0826063010a708040db3c6101be7f6d70db3c26105804075520c8555082105fcc3d145007cb1f15cb3f13cecef40001fa02cec9433010246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0062000ec87001cb00c9d000c8c87f01ca0011121111111055e0011111011112ce1fcb3fc809108e107d106c105b104a4e1350dc5089ce16ce14ce58fa02c858fa0212cb0f12ce12ce12cb1fcd12ca00ca00ca0012ca0012ca00c85003206e9430cf84809201cee25003fa02cdcdc9ed540168db3cc87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed546501f65321705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d07080407004c80182107a3e000158cb1fcb3fc910364540433010464515504403c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400660008c901fb0004e68f5e5b09fa40d30fd30ffa4030109b5e37106a105b104a103b4acddb3c8200f49a2b81012cbbf2f48200f8922d8103e8bbf2f450ac81010b0ec855205023cb0fcb0fcec9103b4ca0206e953059f45930944133f413e210591048103746504330e02182107a3e1102bae3022182107a3e1103ba7071686902aa5b09fa4030108910781067105610451034413adb3c81010b6dc8216e925b6d8e1401206ef2d0806f23550255205023cb0fcb0fcec9e241301c206e953059f45930944133f413e21089107810671056104510344130707102fe8efc5b09d30fd30ffa0030109a108a107a106a105a104a103a4abcdb3c3434348200f49a2881012cbb952981012cbb9170e2f2f48200ad2b2a82103b9aca00bbf2f410691058104710465520c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e0706a04ea2182107a3e1104ba8ece5b09fa4030108910781067105610451034413adb3c37108910785505c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e02182107a3e1105bae3022182107a3e1106bae3022182107a3e1107ba706b6c6d01aa5b09fa0030108910781067105610451034413adb3c3310891078106710561045103458c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed547001ac5b09d20030108910781067105610451034413adb3c321089107810671056104510344300c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed547004d68ecc5b09fa4030108910781067105610451034413adb3c3810895506c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e02182107a3e1108bae3022182107a3e1109bae3023bc0000ac1211ab0706e6f7200bc5b38388128a7266eb39af84227206ef2d080c7059170e2f2f405206ef2d080086d0810571046103540145033c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed5402f85b09fa40d33ffa40fa4030109b5e37106a105b104a103b4acddb3c70804050ce7f1110c8552082107a3e00035004cb1f12cb3fcecec9104c103b4de010246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb001059104810374644057071001682008aabf8422bc705f2f40064c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54007c8e3610795516c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e05f0af2c082a3bb993a');
    const builder = beginCell();
    builder.storeUint(0, 1);
    initMarketplace_init_args({ $$type: 'Marketplace_init_args', owner, feeWallet })(builder);
    const __data = builder.endCell();
    return { code: __code, data: __data };
}

export const Marketplace_errors = {
    2: { message: "Stack underflow" },
    3: { message: "Stack overflow" },
    4: { message: "Integer overflow" },
    5: { message: "Integer out of expected range" },
    6: { message: "Invalid opcode" },
    7: { message: "Type check error" },
    8: { message: "Cell overflow" },
    9: { message: "Cell underflow" },
    10: { message: "Dictionary error" },
    11: { message: "'Unknown' error" },
    12: { message: "Fatal error" },
    13: { message: "Out of gas error" },
    14: { message: "Virtualization error" },
    32: { message: "Action list is invalid" },
    33: { message: "Action list is too long" },
    34: { message: "Action is invalid or not supported" },
    35: { message: "Invalid source address in outbound message" },
    36: { message: "Invalid destination address in outbound message" },
    37: { message: "Not enough Toncoin" },
    38: { message: "Not enough extra currencies" },
    39: { message: "Outbound message does not fit into a cell after rewriting" },
    40: { message: "Cannot process a message" },
    41: { message: "Library reference is null" },
    42: { message: "Library change action error" },
    43: { message: "Exceeded maximum number of cells in the library or the maximum depth of the Merkle tree" },
    50: { message: "Account state size exceeded limits" },
    128: { message: "Null reference exception" },
    129: { message: "Invalid serialization prefix" },
    130: { message: "Invalid incoming message" },
    131: { message: "Constraints error" },
    132: { message: "Access denied" },
    133: { message: "Contract stopped" },
    134: { message: "Invalid argument" },
    135: { message: "Code of a contract was not found" },
    136: { message: "Invalid standard address" },
    138: { message: "Not a basechain address" },
    5953: { message: "Only buyer before expiry" },
    6278: { message: "Closed" },
    9486: { message: "Price mismatch" },
    10407: { message: "Not pending owner" },
    11026: { message: "Already paid" },
    11447: { message: "Price too low" },
    15304: { message: "Not enough TON" },
    15821: { message: "Only buyer" },
    17949: { message: "Bad duration" },
    24123: { message: "Already deployed" },
    30054: { message: "Buyer is seller" },
    33451: { message: "Nothing to deliver" },
    35499: { message: "Only owner" },
    38078: { message: "Price too low for fees" },
    39442: { message: "Deal not open" },
    44331: { message: "Min fee above hard cap" },
    46549: { message: "Attach more TON" },
    47675: { message: "Price changed" },
    50146: { message: "Not a stray" },
    51748: { message: "Only registry" },
    54288: { message: "Not for sale" },
    56024: { message: "Only the parties can cancel" },
    56344: { message: "Price above cap" },
    59457: { message: "Paused" },
    59867: { message: "Only seller" },
    62618: { message: "Fee above hard cap" },
    63194: { message: "Already committed" },
    63634: { message: "Royalty above hard cap" },
} as const

export const Marketplace_errors_backward = {
    "Stack underflow": 2,
    "Stack overflow": 3,
    "Integer overflow": 4,
    "Integer out of expected range": 5,
    "Invalid opcode": 6,
    "Type check error": 7,
    "Cell overflow": 8,
    "Cell underflow": 9,
    "Dictionary error": 10,
    "'Unknown' error": 11,
    "Fatal error": 12,
    "Out of gas error": 13,
    "Virtualization error": 14,
    "Action list is invalid": 32,
    "Action list is too long": 33,
    "Action is invalid or not supported": 34,
    "Invalid source address in outbound message": 35,
    "Invalid destination address in outbound message": 36,
    "Not enough Toncoin": 37,
    "Not enough extra currencies": 38,
    "Outbound message does not fit into a cell after rewriting": 39,
    "Cannot process a message": 40,
    "Library reference is null": 41,
    "Library change action error": 42,
    "Exceeded maximum number of cells in the library or the maximum depth of the Merkle tree": 43,
    "Account state size exceeded limits": 50,
    "Null reference exception": 128,
    "Invalid serialization prefix": 129,
    "Invalid incoming message": 130,
    "Constraints error": 131,
    "Access denied": 132,
    "Contract stopped": 133,
    "Invalid argument": 134,
    "Code of a contract was not found": 135,
    "Invalid standard address": 136,
    "Not a basechain address": 138,
    "Only buyer before expiry": 5953,
    "Closed": 6278,
    "Price mismatch": 9486,
    "Not pending owner": 10407,
    "Already paid": 11026,
    "Price too low": 11447,
    "Not enough TON": 15304,
    "Only buyer": 15821,
    "Bad duration": 17949,
    "Already deployed": 24123,
    "Buyer is seller": 30054,
    "Nothing to deliver": 33451,
    "Only owner": 35499,
    "Price too low for fees": 38078,
    "Deal not open": 39442,
    "Min fee above hard cap": 44331,
    "Attach more TON": 46549,
    "Price changed": 47675,
    "Not a stray": 50146,
    "Only registry": 51748,
    "Not for sale": 54288,
    "Only the parties can cancel": 56024,
    "Price above cap": 56344,
    "Paused": 59457,
    "Only seller": 59867,
    "Fee above hard cap": 62618,
    "Already committed": 63194,
    "Royalty above hard cap": 63634,
} as const

const Marketplace_types: ABIType[] = [
    {"name":"DataSize","header":null,"fields":[{"name":"cells","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"bits","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"refs","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"SignedBundle","header":null,"fields":[{"name":"signature","type":{"kind":"simple","type":"fixed-bytes","optional":false,"format":64}},{"name":"signedData","type":{"kind":"simple","type":"slice","optional":false,"format":"remainder"}}]},
    {"name":"StateInit","header":null,"fields":[{"name":"code","type":{"kind":"simple","type":"cell","optional":false}},{"name":"data","type":{"kind":"simple","type":"cell","optional":false}}]},
    {"name":"Context","header":null,"fields":[{"name":"bounceable","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sender","type":{"kind":"simple","type":"address","optional":false}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"raw","type":{"kind":"simple","type":"slice","optional":false}}]},
    {"name":"SendParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"code","type":{"kind":"simple","type":"cell","optional":true}},{"name":"data","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"MessageParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"DeployParameters","header":null,"fields":[{"name":"mode","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"body","type":{"kind":"simple","type":"cell","optional":true}},{"name":"value","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"bounce","type":{"kind":"simple","type":"bool","optional":false}},{"name":"init","type":{"kind":"simple","type":"StateInit","optional":false}}]},
    {"name":"StdAddress","header":null,"fields":[{"name":"workchain","type":{"kind":"simple","type":"int","optional":false,"format":8}},{"name":"address","type":{"kind":"simple","type":"uint","optional":false,"format":256}}]},
    {"name":"VarAddress","header":null,"fields":[{"name":"workchain","type":{"kind":"simple","type":"int","optional":false,"format":32}},{"name":"address","type":{"kind":"simple","type":"slice","optional":false}}]},
    {"name":"BasechainAddress","header":null,"fields":[{"name":"hash","type":{"kind":"simple","type":"int","optional":true,"format":257}}]},
    {"name":"NftTransfer","header":1607220500,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"newOwner","type":{"kind":"simple","type":"address","optional":false}},{"name":"responseDestination","type":{"kind":"simple","type":"address","optional":false}},{"name":"customPayload","type":{"kind":"simple","type":"cell","optional":true}},{"name":"forwardAmount","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"forwardPayload","type":{"kind":"simple","type":"slice","optional":false,"format":"remainder"}}]},
    {"name":"OwnershipAssigned","header":85167505,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"prevOwner","type":{"kind":"simple","type":"address","optional":false}},{"name":"forwardPayload","type":{"kind":"simple","type":"slice","optional":false,"format":"remainder"}}]},
    {"name":"DeployChild","header":2050883585,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"RetryDelivery","header":2050883586,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"RescueStray","header":2050883587,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"SaleConfig","header":null,"fields":[{"name":"seller","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"OfferConfig","header":null,"fields":[{"name":"buyer","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"expiry","type":{"kind":"simple","type":"uint","optional":false,"format":32}}]},
    {"name":"DealConfig","header":null,"fields":[{"name":"seller","type":{"kind":"simple","type":"address","optional":false}},{"name":"buyer","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"fee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"expiry","type":{"kind":"simple","type":"uint","optional":false,"format":32}}]},
    {"name":"Buy","header":2050883841,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"expectedPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"CancelSale","header":2050883842,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"ChangePrice","header":2050883843,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"newPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"SaleState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"SaleConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"active","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}}]},
    {"name":"Sale$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"SaleConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"active","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}}]},
    {"name":"CloseOffer","header":2050884097,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"OfferState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"OfferConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}}]},
    {"name":"Offer$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"OfferConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}}]},
    {"name":"DealCommit","header":2050884353,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"DealPay","header":2050884354,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"expectedPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"DealClose","header":2050884355,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"DealState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"DealConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sellerDeposited","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerCommitted","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerPaid","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"buyerExtra","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"Deal$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"DealConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sellerDeposited","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerCommitted","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerPaid","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"buyerExtra","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"CollectionCfg","header":null,"fields":[{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"MarketConfig","header":null,"fields":[{"name":"owner","type":{"kind":"simple","type":"address","optional":false}},{"name":"pendingOwner","type":{"kind":"simple","type":"address","optional":true}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"defaultFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcMinFee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"paused","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nextId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"CreateSale","header":2050887681,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"CreateOffer","header":2050887682,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"durationHours","type":{"kind":"simple","type":"uint","optional":false,"format":16}}]},
    {"name":"CreateDeal","header":2050887683,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"buyer","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"durationHours","type":{"kind":"simple","type":"uint","optional":false,"format":16}}]},
    {"name":"SetCollection","header":2050887937,"fields":[{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"RemoveCollection","header":2050887938,"fields":[{"name":"collection","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"SetFees","header":2050887939,"fields":[{"name":"defaultFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcMinFee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"SetFeeWallet","header":2050887940,"fields":[{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"SetMaxPrice","header":2050887941,"fields":[{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"SetPaused","header":2050887942,"fields":[{"name":"paused","type":{"kind":"simple","type":"bool","optional":false}}]},
    {"name":"ProposeOwner","header":2050887943,"fields":[{"name":"newOwner","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"AcceptOwner","header":2050887944,"fields":[]},
    {"name":"RescueStrayVia","header":2050887945,"fields":[{"name":"target","type":{"kind":"simple","type":"address","optional":false}},{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"Marketplace$Data","header":null,"fields":[{"name":"owner","type":{"kind":"simple","type":"address","optional":false}},{"name":"pendingOwner","type":{"kind":"simple","type":"address","optional":true}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"defaultFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcMinFee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"paused","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nextId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"collections","type":{"kind":"dict","key":"address","value":"CollectionCfg","valueFormat":"ref"}}]},
]

const Marketplace_opcodes = {
    "NftTransfer": 1607220500,
    "OwnershipAssigned": 85167505,
    "DeployChild": 2050883585,
    "RetryDelivery": 2050883586,
    "RescueStray": 2050883587,
    "Buy": 2050883841,
    "CancelSale": 2050883842,
    "ChangePrice": 2050883843,
    "CloseOffer": 2050884097,
    "DealCommit": 2050884353,
    "DealPay": 2050884354,
    "DealClose": 2050884355,
    "CreateSale": 2050887681,
    "CreateOffer": 2050887682,
    "CreateDeal": 2050887683,
    "SetCollection": 2050887937,
    "RemoveCollection": 2050887938,
    "SetFees": 2050887939,
    "SetFeeWallet": 2050887940,
    "SetMaxPrice": 2050887941,
    "SetPaused": 2050887942,
    "ProposeOwner": 2050887943,
    "AcceptOwner": 2050887944,
    "RescueStrayVia": 2050887945,
}

const Marketplace_getters: ABIGetter[] = [
    {"name":"config","methodId":103021,"arguments":[],"returnType":{"kind":"simple","type":"MarketConfig","optional":false}},
    {"name":"collectionTerms","methodId":114955,"arguments":[{"name":"collection","type":{"kind":"simple","type":"address","optional":false}}],"returnType":{"kind":"simple","type":"CollectionCfg","optional":false}},
    {"name":"saleAddress","methodId":69535,"arguments":[{"name":"id","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"cfg","type":{"kind":"simple","type":"SaleConfig","optional":false}}],"returnType":{"kind":"simple","type":"address","optional":false}},
    {"name":"offerAddress","methodId":87845,"arguments":[{"name":"id","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"cfg","type":{"kind":"simple","type":"OfferConfig","optional":false}}],"returnType":{"kind":"simple","type":"address","optional":false}},
    {"name":"dealAddress","methodId":121104,"arguments":[{"name":"id","type":{"kind":"simple","type":"int","optional":false,"format":257}},{"name":"cfg","type":{"kind":"simple","type":"DealConfig","optional":false}}],"returnType":{"kind":"simple","type":"address","optional":false}},
]

export const Marketplace_getterMapping: { [key: string]: string } = {
    'config': 'getConfig',
    'collectionTerms': 'getCollectionTerms',
    'saleAddress': 'getSaleAddress',
    'offerAddress': 'getOfferAddress',
    'dealAddress': 'getDealAddress',
}

const Marketplace_receivers: ABIReceiver[] = [
    {"receiver":"internal","message":{"kind":"empty"}},
    {"receiver":"internal","message":{"kind":"typed","type":"CreateSale"}},
    {"receiver":"internal","message":{"kind":"typed","type":"CreateOffer"}},
    {"receiver":"internal","message":{"kind":"typed","type":"CreateDeal"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetCollection"}},
    {"receiver":"internal","message":{"kind":"typed","type":"RemoveCollection"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetFees"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetFeeWallet"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetMaxPrice"}},
    {"receiver":"internal","message":{"kind":"typed","type":"SetPaused"}},
    {"receiver":"internal","message":{"kind":"typed","type":"ProposeOwner"}},
    {"receiver":"internal","message":{"kind":"typed","type":"AcceptOwner"}},
    {"receiver":"internal","message":{"kind":"typed","type":"RescueStrayVia"}},
]

export const BPS_DENOMINATOR = 10000n;
export const MAX_FEE_BPS = 300n;
export const MAX_ROYALTY_BPS = 1000n;
export const MAX_OTC_MIN_FEE = 1000000000n;
export const MIN_PRICE = 100000000n;
export const MIN_RESERVE = 10000000n;
export const NFT_TRANSFER_VALUE = 50000000n;
export const TRADE_GAS = 100000000n;
export const COMMITMENT = 100000000n;
export const CREATE_GAS = 50000000n;
export const DEAL_CREATE_GAS = 100000000n;
export const PAY_GAS_REFUND = 80000000n;
export const RETRY_GAS = 70000000n;
export const COMMIT_GAS = 20000000n;

export class Marketplace implements Contract {
    
    public static readonly storageReserve = 0n;
    public static readonly errors = Marketplace_errors_backward;
    public static readonly opcodes = Marketplace_opcodes;
    
    static async init(owner: Address, feeWallet: Address) {
        return await Marketplace_init(owner, feeWallet);
    }
    
    static async fromInit(owner: Address, feeWallet: Address) {
        const __gen_init = await Marketplace_init(owner, feeWallet);
        const address = contractAddress(0, __gen_init);
        return new Marketplace(address, __gen_init);
    }
    
    static fromAddress(address: Address) {
        return new Marketplace(address);
    }
    
    readonly address: Address; 
    readonly init?: { code: Cell, data: Cell };
    readonly abi: ContractABI = {
        types:  Marketplace_types,
        getters: Marketplace_getters,
        receivers: Marketplace_receivers,
        errors: Marketplace_errors,
    };
    
    constructor(address: Address, init?: { code: Cell, data: Cell }) {
        this.address = address;
        this.init = init;
    }
    
    async send(provider: ContractProvider, via: Sender, args: { value: bigint, bounce?: boolean| null | undefined }, message: null | CreateSale | CreateOffer | CreateDeal | SetCollection | RemoveCollection | SetFees | SetFeeWallet | SetMaxPrice | SetPaused | ProposeOwner | AcceptOwner | RescueStrayVia) {
        
        let body: Cell | null = null;
        if (message === null) {
            body = new Cell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'CreateSale') {
            body = beginCell().store(storeCreateSale(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'CreateOffer') {
            body = beginCell().store(storeCreateOffer(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'CreateDeal') {
            body = beginCell().store(storeCreateDeal(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetCollection') {
            body = beginCell().store(storeSetCollection(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'RemoveCollection') {
            body = beginCell().store(storeRemoveCollection(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetFees') {
            body = beginCell().store(storeSetFees(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetFeeWallet') {
            body = beginCell().store(storeSetFeeWallet(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetMaxPrice') {
            body = beginCell().store(storeSetMaxPrice(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'SetPaused') {
            body = beginCell().store(storeSetPaused(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'ProposeOwner') {
            body = beginCell().store(storeProposeOwner(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'AcceptOwner') {
            body = beginCell().store(storeAcceptOwner(message)).endCell();
        }
        if (message && typeof message === 'object' && !(message instanceof Slice) && message.$$type === 'RescueStrayVia') {
            body = beginCell().store(storeRescueStrayVia(message)).endCell();
        }
        if (body === null) { throw new Error('Invalid message type'); }
        
        await provider.internal(via, { ...args, body: body });
        
    }
    
    async getConfig(provider: ContractProvider) {
        const builder = new TupleBuilder();
        const source = (await provider.get('config', builder.build())).stack;
        const result = loadGetterTupleMarketConfig(source);
        return result;
    }
    
    async getCollectionTerms(provider: ContractProvider, collection: Address) {
        const builder = new TupleBuilder();
        builder.writeAddress(collection);
        const source = (await provider.get('collectionTerms', builder.build())).stack;
        const result = loadGetterTupleCollectionCfg(source);
        return result;
    }
    
    async getSaleAddress(provider: ContractProvider, id: bigint, cfg: SaleConfig) {
        const builder = new TupleBuilder();
        builder.writeNumber(id);
        builder.writeTuple(storeTupleSaleConfig(cfg));
        const source = (await provider.get('saleAddress', builder.build())).stack;
        const result = source.readAddress();
        return result;
    }
    
    async getOfferAddress(provider: ContractProvider, id: bigint, cfg: OfferConfig) {
        const builder = new TupleBuilder();
        builder.writeNumber(id);
        builder.writeTuple(storeTupleOfferConfig(cfg));
        const source = (await provider.get('offerAddress', builder.build())).stack;
        const result = source.readAddress();
        return result;
    }
    
    async getDealAddress(provider: ContractProvider, id: bigint, cfg: DealConfig) {
        const builder = new TupleBuilder();
        builder.writeNumber(id);
        builder.writeTuple(storeTupleDealConfig(cfg));
        const source = (await provider.get('dealAddress', builder.build())).stack;
        const result = source.readAddress();
        return result;
    }
    
}