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

export type Excesses = {
    $$type: 'Excesses';
    queryId: bigint;
}

export function storeExcesses(src: Excesses) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(3576854235, 32);
        b_0.storeUint(src.queryId, 64);
    };
}

export function loadExcesses(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 3576854235) { throw Error('Invalid prefix'); }
    const _queryId = sc_0.loadUintBig(64);
    return { $$type: 'Excesses' as const, queryId: _queryId };
}

export function loadTupleExcesses(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'Excesses' as const, queryId: _queryId };
}

export function loadGetterTupleExcesses(source: TupleReader) {
    const _queryId = source.readBigNumber();
    return { $$type: 'Excesses' as const, queryId: _queryId };
}

export function storeTupleExcesses(source: Excesses) {
    const builder = new TupleBuilder();
    builder.writeNumber(source.queryId);
    return builder.build();
}

export function dictValueParserExcesses(): DictionaryValue<Excesses> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeExcesses(src)).endCell());
        },
        parse: (src) => {
            return loadExcesses(src.loadRef().beginParse());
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
    collection: Address;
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
        b_0.storeAddress(src.collection);
        b_0.storeCoins(src.price);
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        const b_1 = new Builder();
        b_1.storeAddress(src.royaltyAddr);
        b_1.storeAddress(src.feeWallet);
        b_1.storeCoins(src.maxPrice);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadSaleConfig(slice: Slice) {
    const sc_0 = slice;
    const _seller = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _collection = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const sc_1 = sc_0.loadRef().beginParse();
    const _royaltyAddr = sc_1.loadAddress();
    const _feeWallet = sc_1.loadAddress();
    const _maxPrice = sc_1.loadCoins();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function loadTupleSaleConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function loadGetterTupleSaleConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _maxPrice = source.readBigNumber();
    return { $$type: 'SaleConfig' as const, seller: _seller, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, maxPrice: _maxPrice };
}

export function storeTupleSaleConfig(source: SaleConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.seller);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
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
    collection: Address;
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
        b_0.storeAddress(src.collection);
        b_0.storeCoins(src.price);
        b_0.storeUint(src.feeBps, 16);
        b_0.storeUint(src.royaltyBps, 16);
        const b_1 = new Builder();
        b_1.storeAddress(src.royaltyAddr);
        b_1.storeAddress(src.feeWallet);
        b_1.storeUint(src.expiry, 32);
        b_0.storeRef(b_1.endCell());
    };
}

export function loadOfferConfig(slice: Slice) {
    const sc_0 = slice;
    const _buyer = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _collection = sc_0.loadAddress();
    const _price = sc_0.loadCoins();
    const _feeBps = sc_0.loadUintBig(16);
    const _royaltyBps = sc_0.loadUintBig(16);
    const sc_1 = sc_0.loadRef().beginParse();
    const _royaltyAddr = sc_1.loadAddress();
    const _feeWallet = sc_1.loadAddress();
    const _expiry = sc_1.loadUintBig(32);
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadTupleOfferConfig(source: TupleReader) {
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadGetterTupleOfferConfig(source: TupleReader) {
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _feeBps = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'OfferConfig' as const, buyer: _buyer, nft: _nft, collection: _collection, price: _price, feeBps: _feeBps, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function storeTupleOfferConfig(source: OfferConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.buyer);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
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
    collection: Address;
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
        const b_1 = new Builder();
        b_1.storeAddress(src.collection);
        b_1.storeCoins(src.price);
        b_1.storeCoins(src.fee);
        b_1.storeUint(src.royaltyBps, 16);
        b_1.storeAddress(src.royaltyAddr);
        const b_2 = new Builder();
        b_2.storeAddress(src.feeWallet);
        b_2.storeUint(src.expiry, 32);
        b_1.storeRef(b_2.endCell());
        b_0.storeRef(b_1.endCell());
    };
}

export function loadDealConfig(slice: Slice) {
    const sc_0 = slice;
    const _seller = sc_0.loadAddress();
    const _buyer = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const sc_1 = sc_0.loadRef().beginParse();
    const _collection = sc_1.loadAddress();
    const _price = sc_1.loadCoins();
    const _fee = sc_1.loadCoins();
    const _royaltyBps = sc_1.loadUintBig(16);
    const _royaltyAddr = sc_1.loadAddress();
    const sc_2 = sc_1.loadRef().beginParse();
    const _feeWallet = sc_2.loadAddress();
    const _expiry = sc_2.loadUintBig(32);
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, collection: _collection, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadTupleDealConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _fee = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, collection: _collection, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function loadGetterTupleDealConfig(source: TupleReader) {
    const _seller = source.readAddress();
    const _buyer = source.readAddress();
    const _nft = source.readAddress();
    const _collection = source.readAddress();
    const _price = source.readBigNumber();
    const _fee = source.readBigNumber();
    const _royaltyBps = source.readBigNumber();
    const _royaltyAddr = source.readAddress();
    const _feeWallet = source.readAddress();
    const _expiry = source.readBigNumber();
    return { $$type: 'DealConfig' as const, seller: _seller, buyer: _buyer, nft: _nft, collection: _collection, price: _price, fee: _fee, royaltyBps: _royaltyBps, royaltyAddr: _royaltyAddr, feeWallet: _feeWallet, expiry: _expiry };
}

export function storeTupleDealConfig(source: DealConfig) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.seller);
    builder.writeAddress(source.buyer);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.collection);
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
    price: bigint;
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
        b_2.storeCoins(src.price);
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
    const _price = sc_2.loadCoins();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, price: _price };
}

export function loadTupleSaleState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _price = source.readBigNumber();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, price: _price };
}

export function loadGetterTupleSaleState(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _price = source.readBigNumber();
    return { $$type: 'SaleState' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, price: _price };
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
    builder.writeNumber(source.price);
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
    strayFrom: Address | null;
    returningTo: Address | null;
    returningUntil: bigint;
    returnSeq: bigint;
    price: bigint;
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
        b_2.storeAddress(src.strayFrom);
        b_2.storeAddress(src.returningTo);
        b_2.storeUint(src.returningUntil, 32);
        b_2.storeUint(src.returnSeq, 32);
        b_2.storeCoins(src.price);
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
    const _strayFrom = sc_2.loadMaybeAddress();
    const _returningTo = sc_2.loadMaybeAddress();
    const _returningUntil = sc_2.loadUintBig(32);
    const _returnSeq = sc_2.loadUintBig(32);
    const _price = sc_2.loadCoins();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, price: _price };
}

export function loadTupleSale$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    const _price = source.readBigNumber();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, price: _price };
}

export function loadGetterTupleSale$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleSaleConfig(source);
    const _deployed = source.readBoolean();
    const _active = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    const _price = source.readBigNumber();
    return { $$type: 'Sale$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, active: _active, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, price: _price };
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
    builder.writeAddress(source.strayFrom);
    builder.writeAddress(source.returningTo);
    builder.writeNumber(source.returningUntil);
    builder.writeNumber(source.returnSeq);
    builder.writeNumber(source.price);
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
    strayFrom: Address | null;
    returningTo: Address | null;
    returningUntil: bigint;
    returnSeq: bigint;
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
        b_2.storeAddress(src.strayFrom);
        b_2.storeAddress(src.returningTo);
        b_2.storeUint(src.returningUntil, 32);
        b_2.storeUint(src.returnSeq, 32);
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
    const _strayFrom = sc_2.loadMaybeAddress();
    const _returningTo = sc_2.loadMaybeAddress();
    const _returningUntil = sc_2.loadUintBig(32);
    const _returnSeq = sc_2.loadUintBig(32);
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq };
}

export function loadTupleOffer$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq };
}

export function loadGetterTupleOffer$Data(source: TupleReader) {
    const _registry = source.readAddress();
    const _id = source.readBigNumber();
    const _cfg = loadGetterTupleOfferConfig(source);
    const _deployed = source.readBoolean();
    const _closed = source.readBoolean();
    const _nftTo = source.readAddressOpt();
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    return { $$type: 'Offer$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq };
}

export function storeTupleOffer$Data(source: Offer$Data) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.registry);
    builder.writeNumber(source.id);
    builder.writeTuple(storeTupleOfferConfig(source.cfg));
    builder.writeBoolean(source.deployed);
    builder.writeBoolean(source.closed);
    builder.writeAddress(source.nftTo);
    builder.writeAddress(source.strayFrom);
    builder.writeAddress(source.returningTo);
    builder.writeNumber(source.returningUntil);
    builder.writeNumber(source.returnSeq);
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
    strayFrom: Address | null;
    returningTo: Address | null;
    returningUntil: bigint;
    returnSeq: bigint;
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
        b_2.storeAddress(src.strayFrom);
        b_2.storeAddress(src.returningTo);
        b_2.storeUint(src.returningUntil, 32);
        b_2.storeUint(src.returnSeq, 32);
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
    const _strayFrom = sc_2.loadMaybeAddress();
    const _returningTo = sc_2.loadMaybeAddress();
    const _returningUntil = sc_2.loadUintBig(32);
    const _returnSeq = sc_2.loadUintBig(32);
    const _buyerExtra = sc_2.loadCoins();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, buyerExtra: _buyerExtra };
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
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, buyerExtra: _buyerExtra };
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
    const _strayFrom = source.readAddressOpt();
    const _returningTo = source.readAddressOpt();
    const _returningUntil = source.readBigNumber();
    const _returnSeq = source.readBigNumber();
    const _buyerExtra = source.readBigNumber();
    return { $$type: 'Deal$Data' as const, registry: _registry, id: _id, cfg: _cfg, deployed: _deployed, sellerDeposited: _sellerDeposited, buyerCommitted: _buyerCommitted, buyerPaid: _buyerPaid, closed: _closed, nftTo: _nftTo, strayFrom: _strayFrom, returningTo: _returningTo, returningUntil: _returningUntil, returnSeq: _returnSeq, buyerExtra: _buyerExtra };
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
    builder.writeAddress(source.strayFrom);
    builder.writeAddress(source.returningTo);
    builder.writeNumber(source.returningUntil);
    builder.writeNumber(source.returnSeq);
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

export type RescueLogged = {
    $$type: 'RescueLogged';
    target: Address;
    nft: Address;
    to: Address;
}

export function storeRescueLogged(src: RescueLogged) {
    return (builder: Builder) => {
        const b_0 = builder;
        b_0.storeUint(2050887952, 32);
        b_0.storeAddress(src.target);
        b_0.storeAddress(src.nft);
        b_0.storeAddress(src.to);
    };
}

export function loadRescueLogged(slice: Slice) {
    const sc_0 = slice;
    if (sc_0.loadUint(32) !== 2050887952) { throw Error('Invalid prefix'); }
    const _target = sc_0.loadAddress();
    const _nft = sc_0.loadAddress();
    const _to = sc_0.loadAddress();
    return { $$type: 'RescueLogged' as const, target: _target, nft: _nft, to: _to };
}

export function loadTupleRescueLogged(source: TupleReader) {
    const _target = source.readAddress();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueLogged' as const, target: _target, nft: _nft, to: _to };
}

export function loadGetterTupleRescueLogged(source: TupleReader) {
    const _target = source.readAddress();
    const _nft = source.readAddress();
    const _to = source.readAddress();
    return { $$type: 'RescueLogged' as const, target: _target, nft: _nft, to: _to };
}

export function storeTupleRescueLogged(source: RescueLogged) {
    const builder = new TupleBuilder();
    builder.writeAddress(source.target);
    builder.writeAddress(source.nft);
    builder.writeAddress(source.to);
    return builder.build();
}

export function dictValueParserRescueLogged(): DictionaryValue<RescueLogged> {
    return {
        serialize: (src, builder) => {
            builder.storeRef(beginCell().store(storeRescueLogged(src)).endCell());
        },
        parse: (src) => {
            return loadRescueLogged(src.loadRef().beginParse());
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
    const __code = Cell.fromHex('b5ee9c724102a501002db6000228ff008e88f4a413f4bcf2c80bed5320e303ed43d9010f0202710207020120030501f3b8f9f6f29ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de209111309081112080711110706111006105f104e103d4cbadb3c6ca18040166f8285590db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d01301f3b97256f29ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de209111309081112080711110706111006105f104e103d4cbadb3c6ca18060166f8285590db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d035020120080a01bfb926ded44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de2db3c6ca980900125479875479875479870201480b0d01c3b042fb5134348000638bfe9035cb00645b64fe900078807e9034c3f4c3fe803500743e80348034cffd010c0412841244120411c41184115b06a387fe903e901640b4405b60402595048020840773594020861d1a94a2001c1c1b78954276cf1b28e00c0104db3c5101fbb2441bcabb5134348000638bfe9035cb00645b64fe900078807e9034c3f4c3fe803500743e80348034cffd010c0412841244120411c41184115b06a387fe903e901640b4405b60402595048020840773594020861d1a94a2001c1c1b7882444502420444c201c44481c1844441814444014413c40f9372d54276cf1b28600e0166f82855a0db3c705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d05301f63001d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e2ffa40d72c01916d93fa4001e201fa40d30fd30ffa00d401d0fa00d200d33ff40430104a104910481047104610456c1a8e1ffa40fa405902d1016d81009654120082101dcd65008218746a52880070706de20b925f0be0702ad7492010045ec21f95310ad31f0bde2182107a3e1001bae3022182107a3e1002bae3022182107a3e1003bae3022182107a3e1101ba11334d9704b65b09d33ffa40fa40fa0030f8416f2430328200e84127b3f2f4109d108c107b106a105d104c103b4aef547fcbdb3c2adb3c813bc80f820afaf080be1ff2f4550851dadb3c06111106105e104d031110032a5612f8280956100955614e4f51120290db3c08a4107c106b105a10491038102746144135db3cc87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed541395017088c87001ca0055a150abce18810101cf00c80910781067105610451034430a5089ce16ce14ce58fa02cb0fcb0f01c8ce12ce58fa02cdcdc914025aff008e88f4a413f4bcf2c80bed53208e983001d072d721d200d200fa4021103450666f04f86102f862e1ed43d9151803fda64bc57b513434800063a736cf15c504448444c44484444444844444440444444403c44403d543a3903e9020404075c03500743e903e903e903e8034c3f4c3f500743e903e903e800c040e440e040dc40d840d440d0e4426c4269541c2f455425c1c1c1b5b5b5c14c338b6cf15c415c415c415c415c415c415c415c415c420191617003e5613561356135613561356135613561356135613561356135613561356132f003057105710571057105710571057105710571057105710553b04fced44d0d200018e9cdb3c57141112111311121111111211111110111111100f11100f550e8e40fa40810101d700d401d0fa40fa40fa40fa00d30fd30fd401d0fa40fa40fa003010391038103710361035103439109b109a55070bd155097070706d6d6d70530ce21115e3021113d70d1ff2e0822182107a3e0001bae30221191b1d1e01f6fa40d33fd401d0fa40fa40fa40fa00d30fd30fd401d0fa40fa40fa003010391038103710361035103409d200d200d200d430d0d72c01916d93fa4001e201d72c01916d93fa4001e201d72c01916d93fa4001e201d31fd31ffa00301112111411121112111311121110111111100f11100f10ef10de10cd10bc10ab1a0004109a04da11138020d721f8425610c70593226eb39170e28e845613db3c923070e28f45820186a0f80121206ef2d0801112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035443012db3c6d34db3ce02493236eb39170e25c66311c02668e9623206ef2d0808bc52657475726e6564206761738db3cde1111111311111110111211100f11110f0e11100e10df551cdb3c8131017e5b8200ca24f8425613c705f2f4815e3b07b317f2f41110111211100f11110f0e11100e10df10ce10bd10ac109b108a107910687f081057104610354403db3c31044a821005138d91bae3022182107a3e0101bae3022182107a3e0102bae3022182107a3e0103ba1f23262904fe31d33ffa4030f8416f243032205613c70596820186a0f801de205613c705912a9170e29229b39170e29228b39170e295225614c7059170e28ea910465f06330e11100e10df10ce10bd10ac109b108a107910681057104610357f44356d036d4313db3ce0205613c70597018209c9c380b9923170e2e302205612c705e3025931202122027230311112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035443012db3cdb3c663102866c223220f823810e10a01114a4a9381f541322db3c1111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a107910681057104610354403db3c68310238db3c1111111311111110111211100f11110f0e11100e10df551cdb3c6a3104e6313233d33ffa0030f8416f2430328200d41029927039df089206b3923670e217f2f48200ba3b015614baf2f4813bc85613821005f5e100a016be15f2f47f70245614530ddb3c531ddb3c5121a122a16d820afaf0807156154d13544ce0db3c8bf4d61726b6574706c616365206665658544d3374748f24046cdb3c8b7526f79616c74798544d33db3c8bd53616c652070726f63656564738561259db3c8bf5075726368617365206368616e6765816808080250260db3c1111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a107910685067104510241023db3c813104e031d33f30f8416f245b8200e9db325612c705f2f48200db2628f2f481188626b3f2f48200b5d5f8276f108210055d4a80bef2f41113811d2a1115db3c363604b301111401f2f42e05b393216eb39170e2983420206ef2d08004de7f70546f700111150108820afaf08071db3c895610018a8f272800224c697374696e672063616e63656c6c6564025edb3c1111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a1079106810570645155034db3c8131043ce302218210d53276dbbae3022182107a3e0002bae3020182107a3e0003ba2a2d2e3002fe3157141113d33f31fa0030f8416f2410235f038200e9db215612c705f2f4811886289226b39170e2f2f4812cb722821005f5e100bef2f48200dc1829c000917f935329bbe2f2f4708042708810246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f4002b2c002200000000507269636520757064617465640166c901fb001111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035443012db3c3103fe31d33f30f8425610c7058e855613db3cba923070e293216eb39170e28ec601206ef2d0806d7080427088104510246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0001de1111111311111110111211100f11110f0e11100e10df551cdb3c86873104fe31d33f30813bc8f8416f24135f038210042c1d80bef2f41113811d2a1115db3cb301111601f2f425b393236eb39170e28f3d03206ef2d0806d56100201111501db3c1111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a1079106810571046400305db3ce0820082ab2693256eb39170e2f2f4248a8e312f024e206ef2d080561002111501db3c1111111311111110111211100f11110f0e11100e10df551cdb3c8e3102968f41d33ffa40fa40308200ca24f8425616c705f2f48200c3e22896225613c705b39170e2f2f412db3c1111111311111110111211100f11110f0e11100e10df551cdb3ce05f0f5f06f2c0828e310122c87f01ca001114111311121111111055e03200ec011113011114ce01111101cb3fc80908111008107f106e105d104c103b4a0011105089ce16ce14ce58fa02cb0fcb0f01c8ce12ce58fa02cd16ca0014ca0012ca00c858206e9430cf84809201cee258206e9430cf84809201cee258206e9430cf84809201cee213cb1f13cb1f5003fa0212cdcdc9ed5404fe5b09d33ffa40fa40fa00d30f30f8416f2430328200e84128b3f2f4109e108d107c106b105a104e103d102c11101f561053bfdb3c2ddb3c81461d2dc200952d8102d0bb9170e2f2f4813bc82e821005f5e100a0820afaf080a001111101be01111001f2f4550851eddb3cf8230f810e10a81fa00711120706111106051110054e4f513402b0104f4130542ea0f828095611095561db3c09a4106c105b104a1039102810671056044135db3cc87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed543595017088c87001ca0055a150abce18810101cf00c80910781067105610451034430a5089ce16ce14ce58fa02cb0fcb0f01c8ce12ce12cb1fcdcdc936022cff008e88f4a413f4bcf2c80bed53208e8130e1ed43d9373902a3a64bc57b5134348000638fbe9020404075c03500743e903e903e903e8034c3f4c3f500743e903e9034c7cc040e440e040dc40d840d440d0e4426c4269541c2f455425c1c1b5b5b5c0838c376cf1b3b9b13a03a3800385611561156115611561156115611561156115611561156115611561104ec01d072d721d200d200fa4021103450666f04f86102f862ed44d0d200018e3efa40810101d700d401d0fa40fa40fa40fa00d30fd30fd401d0fa40fa40d31f3010391038103710361035103439109b109a55070bd1550970706d6d6d7020e30d1113e3021111d70d1ff2e0822182107a3e0001bae302213a3c3e3f01fefa40d33fd401d0fa40fa40fa40fa00d30fd30fd401d0fa40fa40d31f3010391038103710361035103409d200d200d430d0d72c01916d93fa4001e201d72c01916d93fa4001e201d72c01916d93fa4001e201d31fd31f3011101112111011101111111010ef10de10cd10bc10ab109a1089107857121110111111100f11100f3b0004550e04ae11118020d721f8422ec70593216eb39170e28e845612db3c923070e28f37820186a0f80120206ef2d0801110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035443012db3c6d33e0235c444c3d02428e928bc52657475726e656420676173852e0db3cde0f11110f0e11100e10df551c814c01665b8200ca24f8425611c705f2f4815e3b05b315f2f40e11100e10df10ce10bd10ac109b108a10791068105710467f06103544034c044a821005138d91bae3022182107a3e0201bae302218210d53276dbbae3022182107a3e0002ba4046474804ec31d33ffa4030f8416f243032205611c70596820186a0f801de205611c70591289170e29227b39170e294f8232ab99170e2e302205611c70597018209c9c380b9923170e28f2b30311110111211100f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035443012db3ce0530fc70541444c450472303334347f547ebb2ddb3c531cdb3c5121a122a16d820afaf0807156144c13561650d2db3c8bf4d61726b6574706c616365206665658544c3374748f42046edb3c8b7526f79616c74798544c33db3c5003a08be4f6666657220616363657074656481025db3c8bc4f66666572206368616e6765852e0808080430244db3c0f11110f0e11100e10df10ce10bd10ac109b108a107910681057104645444313814c000c2691359134e204968f396c22571120f823810e10a01113a4a9381f011112015122db3c0f11110f0e11100e10df10ce10bd10ac109b108a107910681057104610354430e059db3c0f11110f0e11100e10df551c684c6a4c03c85b328200db2624f2f481188603b313f2f4811741f8422dc705917f94f82325bee2f2f47f22f8422ec705b38e84f842db3cde8be4f6666657220726566756e646564852e0db3c0f11110f0e11100e10df10ce10bd10ac109b108a107910681057045066057a814c03dc31d33f30f8422ec7058e855612db3cba923070e293206eb39170e28ec4206ef2d0806d7080427088104510246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00de0f11110f0e11100e10df551c86874c039ae3020182107a3e0003ba8f39d33ffa40fa40308200ca24f8425614c705f2f48200c3e2279c225611c705b3917f92266ee29170e2f2f412db3c0f11110f0e11100e10df551ce05f0f5f04f2c082498e4c04f831d33f30813bc8f8416f24135f038210042c1d80bef2f41111811d2a1113db3cb301111401f2f424b393226eb39170e28f3002206ef2d0806d2e0201111301db3c0f11110f0e11100e10df10ce10bd10ac109b108a10791068105710461035401403e0820082ab2593246eb39170e2f2f423206ef2d0802e021113014a8e4c4b0016226eb394f82322b99170e2021cdb3c0f11110f0e11100e10df551c8e4c00eac87f01ca0011121111111055e0011111011112ce1fcb3fc809108e107d106c105b104a4e1350dc5089ce16ce14ce58fa02cb0fcb0f01c8ce12ce12cb1fcd12ca00ca00c858206e9430cf84809201cee25003206e9430cf84809201cee25003206e9430cf84809201cee213cb1f13cb1fcdcdc9ed5404f25b09d33ffa40fa40fa40fa00d430d0d30f30f8416f2430328200e84129b3f2f4109f108e107d106c105b104a103f102e011110011111561153cbdb3c2cdb3c2fdb3c81461d2fc018917f932fc030e2917f932fc048e2f2f48175662d5613c705b3f2f4813bc8111182100bebc200be01111101f2f4550851ff4ea34f50030e02db3cdb3cdb3ca3a3a3003c812cb721821005f5e100bef2f48200dc1825c00092317f935115bbe2f2f40490db3c32561028db3c27b609820094be561223db3c5220a05613b9f2f4f8231111810e10a801111101a008111308107e106d0511120504111104031110035422a0f8280a56130a557151747452006481010b220259f40b6fa192306ddf206e92306d9dd0d30fd30ffa4055206c136f03e2206eb397206ef2d0806f23e030267029028adb3c0aa4105c104b103a10291058044135db3cc87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed545395018088c87001ca0055b150bcce19810101cf00c80a108910781067105610451034430b509ace17ce15ce03c8ce58fa0201fa0212cb0f12ce02c8ce13cb1fcdcdcdc954025aff008e88f4a413f4bcf2c80bed53208e983001d072d721d200d200fa4021103450666f04f86102f862e1ed43d9555802fba64bc57b513434800063abb6cf15c5c445444584454445044544450444c4450444c4448444c44484444444844444440444444403c44403d543a3907e9020404075c03500743e903e903e903500743e903e803e8034c3fe90350c343e9034c7cc041e841e441e0e842b042ad542033455429c1c1c1c1c1b5b5b5c14c038a059560180db3c571357135713571357135713571357135713571357135713571357135713571357135713571357135713571357130e11120e0d11110d0c11100c10bf553a57004c561656165616561656165616561656165616561656165616561656165616561656165616561203fced44d0d200018eaedb3c57171115111611151114111511141113111411131112111311121111111211111110111111100f11100f550e8e41fa40810101d700d401d0fa40fa40fa40d401d0fa40fa00fa00d30ffa40d430d0fa40d31f30107a107910783a10ac10ab55080cd1550a70707070706d6d6d705300e21118e302595b5e01ecfa40d33fd401d0fa40fa40fa40d401d0fa40fa00fa00d30ffa40d430d0fa40d31f30107a107910780ad200d200d200d200d200d430d0d72c01916d93fa4001e201d72c01916d93fa4001e201d72c01916d93fa4001e201d31fd31ffa00301115111711151115111611151113111411131112111311125a00301111111211111110111111100f11100f10ef10de10cd10bc04d011168020d721f8425612c70593226eb39170e28e845616db3c923070e2e3022493236eb39170e28e9623206ef2d0808bc52657475726e6564206761738db3cde1114111611141113111511131112111411121111111311111110111211100f11110f0e11100e551d5c5d818c014221d749c160925b70e001d31fd33f300182105fcc3d14ba8e8401db3cba925b70e28602e0820186a0f80121206ef2d0801115111711151114111611141113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a107910681057104610354430db3c6d34c87f01ca001117111611151114111311121111111055e0db3cc9ed54669302fe1116d70d1ff2e0822182107a3e0001ba8eeb5b8200ca24f8425616c705f2f4815e3b09b319f2f41113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a7f0a107910681057104610354430c87f01ca001117111611151114111311121111111055e0db3cc9ed54e021935f044a821005138d91bae3022182107a3e0301bae3022182107a3e0302bae3022182107a3e0303ba606b6d7704fe31d33ffa4030f8416f243032205615c70596820186a0f801de205615c7058e41111a01111901021118020311170302111602031115030211140203111303021112020311110302111002103f102e103d102c103b102a1039102810375e32102470e30d9656185615c7059170e29229b39170e29170e30de302561a5613c7056162636501d41116111811161115111711151114111811141113111711131112111811121111111711111110111811100f11170f0e11180e0d11170d0c11180c0b11170b0a11180a091117090811180807111707061118060511170504111804031117030211180201111901111adb3c6f00105619820afaf080be02fa3333375715571557157f6d6d248eea1113111711131112111611121111111511111110111411100f11130f0e11120e0d11110d0c11100c10bf10ae109d108c107b102a10591048103710365054db3c051116050111150111140311130305111205011111011110103f105e50dc103b105a5098103710564514925714e2736401a61112111611121111111511111110111411100f11130f0e11120e0d11110d0c11100c10bf10ae109d108c107b106a191048103710264514c87f01ca001117111611151114111311121111111055e0db3cc9ed549304fa9811198209c9c380b993571970e28f60571657181113111711131112111611121111111511111110111411100f11130f0e11120e0d11110d0c11100c10bf10ae109d108c107b106a10591048103746144005db3cc87f01ca001117111611151114111311121111111055e0db3cc9ed54e056195612c705e3020211190266936769000c2791369135e202ba57165b5614f823810e10a01115a4a9381f0111180111165616db3c1112111611121111111511111110111411100f11130f0e11120e0d11110d0c11100c553b4300c87f01ca001117111611151114111311121111111055e0db3cc9ed5468930214db3cf82812708042db3c86910294011116011117db3c1112111611121111111511111110111411100f11130f0e11120e0d11110d0c11100c553b4300c87f01ca001117111611151114111311121111111055e0db3cc9ed546a93010a708042db3c8f02fc5bf8416f243032813dcd015614c705f2f4111682009a121118db3c01111901f2f48200f6da08b318f2f4813bc85616821007270e00bef2f47f1116821005f5e100a18209312d00a11115111711151114111611141113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b6f6c025a108a10891068105710461035443012db3cc87f01ca001117111611151114111311121111111055e0db3cc9ed54719301fc31d33ffa0030f8416f243032813dcd015616c705f2f41115111711151114111611141113111711131112111611121111111711111110111611100f11170f0e11160e0d11170d0c11160c0b11170b0a11160a091117090811160807111707061116060511170504111604031117030211160201111701111882009a12111a6e02fedb3c01111b01f2f4812b1227b3f2f481250e11185610ba01111801f2f42e821005f5e100a02797821005f5e100a0df813bc8561922bef2f401111801a11114111711141113111611131112111511121111111411111110111311100f11120f0e11110e0d11100d10cf10be10ad109c108b107a1069105810471036454041306f70001e2a9226b39170e294f8232cb99170e203ca01111801db3c37377f7f29925717e30d1115111611151114111511141113111411131112111311121111111211111110111111100f11100f10ef10de10cd10bc10ab109a1089075505c87f01ca001117111611151114111311121111111055e0db3cc9ed54717293015220821005f5e100bc8e9c8d0513dd995c9c185e5b595b9d081c995d1d5c9b995920561559db3c91a0e28001e81116111711161115111611151114111511141113111411131112111311121111111211111110111111100f11100f10ef10de10cd10bc10ab09508a10671056104510344130db3c08111608081115080811140808111308081112080811110808111008108f108e108d108c108b108a10895550077304903435357f56125610530fdb3c015611a121a16d820afaf0807156174913561950a2db3c8bf4d61726b6574706c61636520666565852f0561301db3c8b7526f79616c7479856104033748f8075000ca8812710a90404a2db3c821005f5e100a08be4465616c20636f6d706c657465648561659db3c82100aba950026a08d04d0dbdb5b5a5d1b595b9d081c995d1d5c9b995920561559db3c8bb4465616c206368616e67658561501808080760108db3c50658104fe8ffb31d33f30f8416f24303282009a122c9228b39170e2f2f48200b5d5028209c9c380be12f2f4f8232cbe8ece1116111811161115111711151114111611141113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a1079106810571046103544007f01db3ce30ee02179788c8401c48200dad8215616c705917f95215615c705e2f2f41116111811161115111711151114111611141113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a1079106810571046103544007001db3c7903aa38387f215617c705b396215616c705b39170e28e8321db3cde56162cb393276eb39170e2923026de561756172e8e93386d820afaf0807156194d135444e0db3c1079913ae270535c9a5616a0821004c4b400a0de0c7a8f7c0178708042708810246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb007b003000000000436c6f73696e67206761732072657475726e656404ea8e535141c7058e292b9f0a821005f5e100a0821005f5e100a08e1533821005f5e1002c990a821005f5e100a00ade030ae28e2133821005f5e1002c8e142d973082100bebc200990a821005f5e100a00ae2de030ae2e30d8d04d119585b0818db1bdcd9590e881c99599d5b9920544b55db3c8949307d807e7f0078342db3912b9170e2980a821005f5e100a09a331029821005f5e10003e22c8e1b2bb3912d9170e29803821005f5e100a098821005f5e100a003e203de00264465616c20636c6f7365643a20726566756e640228db3c8bb4465616c206368616e6765818db3c10568081018c21c2008ebd717002db3c1210246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00925f03e2820192820898968072fb02708100827003db3c413010246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00820142c87001cb1f6f00016f8c6d6f8c01db3c6f2201c993216eb396016f2259ccc9e8318300b620d74a21d7499720c20022c200b18e48036f22807f22cf31ab02a105ab025155b60820c2009a20aa0215d71803ce4014de596f025341a1c20099c8016f025044a1aa028e123133c20099d430d020d74a21d749927020e2e2e85f0303488210d53276dbbae3022182107a3e0002bae3020182107a3e0003bae3025f0f5f09f2c08285898d03fa31d33f30f8425612c7058e855616db3cba923070e293216eb39170e28ec601206ef2d0806d7080427088104510246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0001de111411161114111311151113111211141112111111131111868788001482103932ba37aa2001b100380000000052657475726e6564204e46543a20676173206368616e676501581110111211100f11110f0e11100e551dc87f01ca001117111611151114111311121111111055e0db3cc9ed549304ec31d33f30813bc8f8416f24135f038210042c1d80bef2f41116811d2a1118db3cb301111901f2f425b393236eb39170e2e302820082ab2693256eb39170e2f2f424206ef2d080561202111801db3c1114111611141113111511131112111411121111111311111110111211100f11110f0e11100e551d8a8b8e8c0016236eb394f82323b99170e202d403206ef2d0806d56120201111801db3c1114111611141113111511131112111411121111111311111110111211100f11110f0e11100e10df10ce10bd10ac109b108a107910681057104640030504c87f01ca001117111611151114111311121111111055e0db3cc9ed548e930138c87f01ca001117111611151114111311121111111055e0db3cc9ed549302d6d33ffa40fa40308200ca24f8425619c705f2f48200c3e22896225615c705b39170e2f2f412db3c1114111611141113111511131112111411121111111311111110111211100f11110f0e11100e551dc87f01ca001117111611151114111311121111111055e0db3cc9ed548e93010a708040db3c8f012023ab1f82107265746eba927034dedb3c9001082259db3c9101b87f6d70db3c105810471036c8555082105fcc3d145007cb1f15cb3f13cecef40001fa02cec910246d50436d03c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb0092000ec87001cb00c9d001f6011116011117ce01111401cb3fc80a09111309081112080711110706111006105f104e103d4cb0509ace17ce15ce03c8ce58fa0201fa0212cb0f12ce02c8ce13cb1fcdcd19ca0017ca0015ca0013ca00ca00c858206e9430cf84809201cee258206e9430cf84809201cee258206e9430cf84809201cee213cb1f13940012cb1f5003fa0212cdcd01f65321705920f90022f9005ad76501d76582020134c8cb17cb0fcb0fcbffcbff71f90400c87401cb0212ca07cbffc9d07080407004c80182107a3e000158cb1fcb3fc910364540433010464515504403c8cf8580ca00cf8440ce01fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400960008c901fb0004d88fe15b09fa40d30fd30ffa4030109b5e37106a105b104a103b4acddb3c8200f49a2b81012cbbf2f48200f8922d8103e8bbf2f42ddb3c50ac81010b0ec855205023cb0fcb0fcec9103b4ca0206e953059f45930944133f413e210591048103746504330e02182107a3e1102baa2a3999804d48f555b09fa4030108910781067105610451034413adb3c81010b6dc8216e925b6d8e1401206ef2d0806f23550255205023cb0fcb0fcec9e241301c206e953059f45930944133f413e21089107810671056104510344130e02182107a3e1103bae3022182107a3e1104baa2999a9b0064c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed5401f85b09d30fd30ffa0030109a108a107a106a105a104a103a4abcdb3c3434348200f49a2881012cbb952981012cbb9170e2f2f48200ad2b2a82103b9aca00bbf2f410691058104710465520c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54a204cc8f515b09fa4030108910781067105610451034413adb3c3729db3c108910785505c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e02182107a3e1105bae3022182107a3e1106baa2a39c9d01aa5b09fa0030108910781067105610451034413adb3c3310891078106710561045103458c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54a204ea8ed65b09d20030108910781067105610451034413adb3c321089107810671056104510344300c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e02182107a3e1107bae3022182107a3e1108bae3022182107a3e1109baa29e9fa001985b09fa4030108910781067105610451034413adb3c3810895506c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54a200bc5b38388128a7266eb39af84227206ef2d080c7059170e2f2f405206ef2d080086d0810571046103540145033c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed540190e3023bc0000ac1211ab08e3610795516c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54e05f0af2c082a103fc5b09fa40d33ffa40fa4030109b5e37106a105b104a103b4acddb3c2ddb3c547bcdc8552082107a3e11105004cb1f12cececec9c88258c000000000000000000000000101cb67ccc970fb0070804050ce7f1110c8552082107a3e00035004cb1f12cb3fcecec9104c103b4de010246d50436d03c8cf8580ca00cf8440ce01a2a3a4001682008aabf8422bc705f2f400188200e15801fa4430c000f2f400c0fa028069cf40025c6e016eb0935bcf819d58cf8680cf8480f400f400cf81e2f400c901fb00105910481037464405c87f01ca005590509ace5007206e9430cf84809201cee215ce13cb0fcb0f01fa02c858fa0212ca0012cb3f12f400cdc9ed54eb6f81dd');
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
    7466: { message: "Return in progress, try again shortly" },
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
    56102: { message: "Not deployed" },
    56344: { message: "Price above cap" },
    57688: { message: "Basechain addresses only" },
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
    "Return in progress, try again shortly": 7466,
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
    "Not deployed": 56102,
    "Price above cap": 56344,
    "Basechain addresses only": 57688,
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
    {"name":"Excesses","header":3576854235,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"OwnershipAssigned","header":85167505,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"prevOwner","type":{"kind":"simple","type":"address","optional":false}},{"name":"forwardPayload","type":{"kind":"simple","type":"slice","optional":false,"format":"remainder"}}]},
    {"name":"DeployChild","header":2050883585,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"RetryDelivery","header":2050883586,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"RescueStray","header":2050883587,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"SaleConfig","header":null,"fields":[{"name":"seller","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"OfferConfig","header":null,"fields":[{"name":"buyer","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"feeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"expiry","type":{"kind":"simple","type":"uint","optional":false,"format":32}}]},
    {"name":"DealConfig","header":null,"fields":[{"name":"seller","type":{"kind":"simple","type":"address","optional":false}},{"name":"buyer","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"collection","type":{"kind":"simple","type":"address","optional":false}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"fee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"royaltyBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"royaltyAddr","type":{"kind":"simple","type":"address","optional":false}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"expiry","type":{"kind":"simple","type":"uint","optional":false,"format":32}}]},
    {"name":"Buy","header":2050883841,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"expectedPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"CancelSale","header":2050883842,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"ChangePrice","header":2050883843,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"newPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"SaleState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"SaleConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"active","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"Sale$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"SaleConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"active","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"strayFrom","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningUntil","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"returnSeq","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"price","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"CloseOffer","header":2050884097,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"OfferState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"OfferConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}}]},
    {"name":"Offer$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"OfferConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"strayFrom","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningUntil","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"returnSeq","type":{"kind":"simple","type":"uint","optional":false,"format":32}}]},
    {"name":"DealCommit","header":2050884353,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"DealPay","header":2050884354,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"expectedPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
    {"name":"DealClose","header":2050884355,"fields":[{"name":"queryId","type":{"kind":"simple","type":"uint","optional":false,"format":64}}]},
    {"name":"DealState","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"DealConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sellerDeposited","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerCommitted","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerPaid","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"buyerExtra","type":{"kind":"simple","type":"int","optional":false,"format":257}}]},
    {"name":"Deal$Data","header":null,"fields":[{"name":"registry","type":{"kind":"simple","type":"address","optional":false}},{"name":"id","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"cfg","type":{"kind":"simple","type":"DealConfig","optional":false}},{"name":"deployed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"sellerDeposited","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerCommitted","type":{"kind":"simple","type":"bool","optional":false}},{"name":"buyerPaid","type":{"kind":"simple","type":"bool","optional":false}},{"name":"closed","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nftTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"strayFrom","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningTo","type":{"kind":"simple","type":"address","optional":true}},{"name":"returningUntil","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"returnSeq","type":{"kind":"simple","type":"uint","optional":false,"format":32}},{"name":"buyerExtra","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}}]},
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
    {"name":"RescueLogged","header":2050887952,"fields":[{"name":"target","type":{"kind":"simple","type":"address","optional":false}},{"name":"nft","type":{"kind":"simple","type":"address","optional":false}},{"name":"to","type":{"kind":"simple","type":"address","optional":false}}]},
    {"name":"Marketplace$Data","header":null,"fields":[{"name":"owner","type":{"kind":"simple","type":"address","optional":false}},{"name":"pendingOwner","type":{"kind":"simple","type":"address","optional":true}},{"name":"feeWallet","type":{"kind":"simple","type":"address","optional":false}},{"name":"defaultFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcFeeBps","type":{"kind":"simple","type":"uint","optional":false,"format":16}},{"name":"otcMinFee","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"maxPrice","type":{"kind":"simple","type":"uint","optional":false,"format":"coins"}},{"name":"paused","type":{"kind":"simple","type":"bool","optional":false}},{"name":"nextId","type":{"kind":"simple","type":"uint","optional":false,"format":64}},{"name":"collections","type":{"kind":"dict","key":"address","value":"CollectionCfg","valueFormat":"ref"}}]},
]

const Marketplace_opcodes = {
    "NftTransfer": 1607220500,
    "Excesses": 3576854235,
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
    "RescueLogged": 2050887952,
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
export const RETURN_MIN = 30000000n;
export const EXTRA_REFUND_NOW = 100000000n;
export const NOTICE_GAS_LIMIT = 100000n;
export const RETURN_TAG = 1919251566n;
export const RETURN_WINDOW = 3600n;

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