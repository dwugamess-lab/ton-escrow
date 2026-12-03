// Writes the persistent data (c4) of a realistic live Marketplace, Sale, Offer
// and Deal, so TSA can analyze incoming messages against real state instead
// of arbitrary storage. Usage: npx ts-node scripts/tsaData.ts <outDir>
import { writeFileSync } from 'fs';
import { Blockchain } from '@ton/sandbox';
import { toNano, Address } from '@ton/core';
import { Marketplace } from '../build/Marketplace/Marketplace_Marketplace';
import { TestNft } from '../build/TestNft/TestNft_TestNft';

async function main() {
    const out = process.argv[2] ?? '.';
    const chain = await Blockchain.create();
    const [owner, fw, seller, buyer] = await Promise.all(['owner', 'fee', 'seller', 'buyer'].map((n) => chain.treasury(n)));
    const market = chain.openContract(await Marketplace.fromInit(owner.address, fw.address));
    await market.send(owner.getSender(), { value: toNano('1') }, null);
    const nft = chain.openContract(await TestNft.fromInit(seller.address, 0n));
    await nft.send(seller.getSender(), { value: toNano('0.05') }, null);
    const child = async (r: any) => {
        for (const t of r.transactions) {
            const i = t.inMessage?.info;
            if (i?.type === 'internal' && i.src.equals(market.address) && t.inMessage?.init) return i.dest as Address;
        }
        throw new Error('no child');
    };
    const sale = await child(await market.send(seller.getSender(), { value: toNano('0.1') }, { $$type: 'CreateSale', queryId: 0n, nft: nft.address, collection: fw.address, price: toNano('10') }));
    await nft.send(seller.getSender(), { value: toNano('0.15') }, { $$type: 'NftTransfer', queryId: 0n, newOwner: sale, responseDestination: seller.address, customPayload: null, forwardAmount: toNano('0.05'), forwardPayload: (await import('@ton/core')).beginCell().storeUint(0, 1).endCell().asSlice() });
    const offer = await child(await market.send(buyer.getSender(), { value: toNano('5.2') }, { $$type: 'CreateOffer', queryId: 0n, nft: nft.address, collection: fw.address, price: toNano('5'), durationHours: 24n }));
    const deal = await child(await market.send(seller.getSender(), { value: toNano('0.2') }, { $$type: 'CreateDeal', queryId: 0n, buyer: buyer.address, nft: nft.address, collection: fw.address, price: toNano('10'), durationHours: 24n }));
    for (const [name, addr] of [['Marketplace', market.address], ['Sale', sale], ['Offer', offer], ['Deal', deal]] as const) {
        const c = await chain.getContract(addr);
        if (c.accountState?.type !== 'active') throw new Error(name + ' not active');
        const data = c.accountState.state.data!;
        writeFileSync(`${out}/${name}.data.hex`, data.toBoc().toString('hex'));
        writeFileSync(`${out}/${name}.data.b64`, data.toBoc().toString('base64'));
    }
    console.log('wrote state for Marketplace, Sale, Offer, Deal');
}
main();
