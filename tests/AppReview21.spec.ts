// AI security review, part 21 (app/src/ui/Chat.tsx 191-777): fixes pinned by tests and source checks.
import path from 'path';
import { readFileSync } from 'fs';
import { gramText } from '../app/src/chatCore';

const chat = readFileSync(path.join(__dirname, '..', 'app/src/ui/Chat.tsx'), 'utf8');
const screen = chat.slice(chat.indexOf('export function ChatScreen'));

describe('part 21: a bad address from the server never crashes the chat', () => {
    it('every chat-screen address goes through addrOf (no bare Address.parse outside try)', () => {
        expect(chat).toMatch(/function addrOf\(s: string \| null \| undefined\): Address \| null \{\s*if \(!s\) return null;\s*try \{ return Address\.parse\(s\); \} catch \{ return null; \}/);
        const bare = screen.split('\n').filter((l) => l.includes('Address.parse(') && !/try|catch/.test(l));
        // the trade pair is built inside one try/catch block; nothing else parses an address bare
        expect(bare.length).toBe(3);
        expect(bare.every((l) => /const (mine|other) = Address\.parse|return \{ nft: Address\.parse/.test(l))).toBe(true);
        expect(chat).toMatch(/This chat's item address can't be read\. Start escrow is off\./);
        expect(chat).toMatch(/'Unreadable item'/);
    });
    it('the on-chain card link shows only for a readable address', () => {
        expect(chat).toMatch(/\{addr && <a /);
    });
});

describe('part 21: messages and actions', () => {
    it("own send never moves lastSeq, so the other person's message is still fetched", () => {
        expect(chat).not.toMatch(/lastSeq\.current = Math\.max\(lastSeq\.current, (m|r)\.seq\)/);
    });
    it('one send at a time', () => {
        expect(chat).toMatch(/if \(!t \|\| !id \|\| sending \|\| sendLock\.current\) return false;/);
        expect(chat).toMatch(/finally \{ sendLock\.current = false; setSending\(false\); \}/);
    });
    it('a failed proposal shows its error inside the price sheet', () => {
        expect(chat).toMatch(/if \(proposal\) setPErr\(msg\);/);
    });
    it('a poll that started before Block/Unblock is dropped', () => {
        expect(chat).toMatch(/if \(gen !== pollGen\.current\) return;/);
        expect((chat.match(/pollGen\.current\+\+;/g) || []).length).toBe(2);
    });
    it('the chat list ignores an older load that finishes late', () => {
        expect(chat).toMatch(/const no = \+\+loadNo\.current/);
    });
    it('report: busy lock, error inside the sheet, tick cleared on close', () => {
        expect(chat).toMatch(/if \(!id \|\| reportBusy\) return;/);
        expect(chat).toMatch(/setReportErr\(`Report not sent\. \$\{chatErrorText\(e\)\}`\)/);
        expect(chat).toMatch(/const closeReport = \(\) => \{ setReporting\(false\); setShowMsgs\(false\); setReportErr\(''\); \};/);
    });
});

describe('part 21: Start escrow', () => {
    it('the arm key covers chat, item, other person, role and price, compared in the same render', () => {
        expect(chat).toMatch(/const armKey = offerNow && chat \? `\$\{chat\.id\}\|\$\{chat\.item\}\|\$\{chat\.other\}\|\$\{role\}\|\$\{offerNow\.seq\}:\$\{offerNow\.gram\}` : '';/);
        expect(chat).toMatch(/const escrowReady = !!armKey && \(armedFor === armKey \|\| armKey === firstKey\.current\);/);
    });
    it('the proposal is checked again at the moment of the tap', () => {
        expect(chat).toMatch(/const now = latestProposal\(usable\(shown\)\);/);
        expect(chat).toMatch(/That proposal has expired or changed\. Nothing was opened\./);
        expect(chat).toMatch(/onStartEscrow\(\{ role, nft: itemAddr, other, gram: now\.gram \}\);/);
    });
    it('the "listed" chip is the exact listed price', () => {
        expect(chat).toMatch(/addChip\(gramText\(listing\.priceNano\), 'listed'\)/);
        expect(gramText(123_456_789_123n)).toBe('123.456789123');
    });
    it('the stop card shows only when signed in with the right wallet, and does not overclaim', () => {
        expect(chat).toMatch(/\{ready && chat && hold\.state === 'stopped' && \(/);
        expect(chat).not.toMatch(/Nothing was taken from you\./);
        expect(chat).toMatch(/This check sent nothing from your wallet\./);
    });
    it('coming back to the app re-checks who holds the item', () => {
        expect(chat).toMatch(/document\.addEventListener\('visibilitychange', onShow\)/);
    });
    it("the banner says chat messages can't move money", () => {
        expect(chat).not.toMatch(/GRAM\. Chat can't move money\./);
        expect((chat.match(/Chat messages can't move money\./g) || []).length).toBe(2);
    });
});

describe('part 21: wallet approvals stay narrow', () => {
    it('walletApproval checks the chain and disconnects a wrong wallet', () => {
        expect(chat).toMatch(/CHAIN_ID/);
        expect(chat).toMatch(/tc\.disconnect\(\)\.catch\(\(\) => \{\}\)/);
    });
    it('walletSend only sends a device removal', () => {
        expect(chat).toMatch(/!dest\.equals\(revoke\) \|\| gram !== REVOKE_GRAM \|\| /);
        expect(chat).toMatch(/This transaction is not a device removal, so it was not sent\./);
    });
});

describe('part 21 debate: follow-ups', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { isRevokePayload, revokePayloadBoc } = require('../app/src/e2ee/revoke');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { beginCell } = require('@ton/core');
    const pk = 'A'.repeat(43);
    it('walletSend accepts only the exact device-removal comment', () => {
        expect(isRevokePayload(revokePayloadBoc(pk))).toBe(true);
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('hello').endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload(beginCell().storeUint(0x0f8a7ea5, 32).storeUint(0, 64).endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('twinseal-revoke v1 ' + pk).storeRef(beginCell().endCell()).endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload('not a boc')).toBe(false);
        // Perplexity round 2: no trailing bits, exact key length and alphabet
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('twinseal-revoke v1 ' + pk).storeBit(1).endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('twinseal-revoke v1 ' + 'A'.repeat(42)).endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('twinseal-revoke v1 ' + 'A'.repeat(42) + '+').endCell().toBoc().toString('base64'))).toBe(false);
        expect(isRevokePayload(beginCell().storeUint(0, 32).storeStringTail('twinseal-revoke v1 ' + pk + ' ').endCell().toBoc().toString('base64'))).toBe(false);
        expect(chat).toMatch(/gram !== REVOKE_GRAM \|\| !isRevokePayload\(payload\)\) throw/);
    });
    it('only the newest ownership read updates the screen', () => {
        expect(chat).toMatch(/const no = \+\+readNo;/);
        expect(chat).toMatch(/if \(live && no === readNo\) setOwner\(/);
    });
    it('a cancelled device approval says the trading wallet was disconnected', () => {
        expect(chat).toMatch(/if \(wasConnected && !tc\.connected && e instanceof Error\)/);
        const locked = readFileSync(path.join(__dirname, '..', 'app/src/ui/Locked.tsx'), 'utf8');
        expect(locked).toMatch(/Your trading wallet was disconnected for this step: connect it again to trade\./);
        expect(locked).toMatch(/if \(\/wrong network\/i\.test\(m\)\)/);
    });
});

describe('part 21 debate: DeepSeek S and T', () => {
    it('Start escrow reads who holds the item again at the tap', () => {
        expect(chat).toMatch(/const info = await nftData\(itemAddr\)\.catch\(\(\) => null\);\n\s*if \(gone\.current\) return;\n\s*const raw = info \? info\.owner\.toRawString\(\) : null;/);
        expect(chat).toMatch(/if \(holding\(raw, pair, itemTrades\)\.state !== 'ok'\)/);
        expect(chat).toMatch(/The item just moved\. Nothing was opened\./);
    });
    it("a buyer is told when the seller's listing holds the item", () => {
        expect(chat).toMatch(/role === 'buyer' && hold\.state === 'ok' && hold\.where === 'listing'/);
        expect(chat).toMatch(/You can withdraw your offer any time in My trades/);
    });
});
