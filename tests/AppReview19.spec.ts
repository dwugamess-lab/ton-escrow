// AI security review, part 19 (ListingAlerts.tsx 172-195, Terms.tsx, Privacy.tsx): fixes pinned by source checks.
import path from 'path';
import { readFileSync } from 'fs';

const src = (f: string) => readFileSync(path.join(__dirname, '..', 'app/src', f), 'utf8');
const terms = src('ui/Terms.tsx');
const privacy = src('ui/Privacy.tsx');
const alerts = src('ui/ListingAlerts.tsx');

describe('part 19: Terms say everything the server and the device keep', () => {
    it('the short version names alerts and the recap, not only the chat', () => {
        expect(terms).not.toMatch(/The only thing we store is the optional deal chat/);
        expect(terms).toMatch(/new-listing alerts and the daily sales recap \(your Telegram ID and your choices\)/);
        expect(terms).toMatch(/Apart from the deal chat and the alerts below/);
        expect(terms).toMatch(/Apart from the deal chat and the alerts \(see above\), the app does not send your Telegram name or ID/);
    });
    it('blocking the bot is described as a later delete, not an instant one', () => {
        expect(terms).not.toMatch(/or by blocking the bot\) deletes all of it/);
        expect(terms).toMatch(/If you block the bot instead, it is deleted the next time the bot tries to send you a list/);
    });
    it('chat visibility and the trade line are worded precisely', () => {
        expect(terms).toMatch(/In the app, only you and the other party can see a chat<\/b> \(our server can technically read it, see below\)/);
        expect(terms).not.toMatch(/never says who traded/);
        expect(terms).toMatch(/It holds no wallet address and no Telegram ID/);
    });
    it('device storage lists the market copy, and the date moved', () => {
        expect(terms).toMatch(/a copy of the public market list so it opens faster/);
        expect(terms).toMatch(/'15 December 2026'/);
    });
    it('the alerts sheet says the recap is deleted too', () => {
        expect(alerts).toMatch(/delete them when you turn alerts or the recap off/);
    });
});

describe('part 19: privacy notes never show for the wrong item or wallet', () => {
    it('useGiftOrigin is bound to its item and catches errors', () => {
        const f = privacy.slice(privacy.indexOf('export function useGiftOrigin('), privacy.indexOf('export const GIFT_ORIGIN_UNREAD'));
        expect(f).toMatch(/\.catch\(\(\) => \{ if \(live && \+\+tries <= 3\) timer = setTimeout\(look, GIFT_RETRY_MS\); \}\)/);
        expect(f).toMatch(/return state\.key === key \? state\.line : null;/);
    });
    it('useGiftOriginCheck runs again when the collection arrives', () => {
        expect(privacy).toMatch(/const sk = key \+ '\|' \+ ckey;/);
        expect(privacy).toMatch(/\}, \[key, ckey\]\);/);
        expect(privacy).toMatch(/return state\.key === sk \?/);
    });
    it('WalletPrivacyNote keeps its answer with the wallet it belongs to', () => {
        expect(privacy).toMatch(/const found = state\.wallet === wallet \? state\.found : undefined;/);
        expect(privacy).toMatch(/setHidden\(false\);/);
    });
});

describe('part 19 debate: deletion wording, retries and re-checks', () => {
    it('blocking the bot is described as "the next time the bot tries to send"', () => {
        expect(terms).not.toMatch(/at most a day later/);
        expect(terms).toMatch(/it is deleted the next time the bot tries to send you a list/);
        expect(terms).toMatch(/they are deleted the next time it tries to send you a recap/);
        expect(terms).toMatch(/const UPDATED = '15 December 2026';/);
    });
    it('a failed gift line lookup in chat is retried', () => {
        expect(privacy).toMatch(/export const GIFT_RETRY_MS = 20_000;/);
        expect(privacy).toMatch(/if \(l === undefined && \+\+tries <= 3\) \{ timer = setTimeout\(look, GIFT_RETRY_MS\); return; \}/);
        expect(privacy).toMatch(/return \(\) => \{ live = false; if \(timer\) clearTimeout\(timer\); \};/);
    });
    it('a wallet exposure answer expires after 10 minutes', () => {
        expect(privacy).toMatch(/export const EXPOSURE_RECHECK_MS = 10 \* 60_000;/);
        expect(privacy).toMatch(/Date\.now\(\) - c\.at < EXPOSURE_RECHECK_MS/);
    });
});
