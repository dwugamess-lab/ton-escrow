import { ChatError, signInErrorText } from '../app/src/chatCore';

// First public chat test, 11 Dec 2026: "Confirm wallet" always said "Your wallet closed before signing",
// whatever really went wrong. Each cause must now get its own words.
const tcError = (name: string, message = '') => { const e = new Error(`[TON_CONNECT_SDK_ERROR] ${name}\n${message}`); Object.defineProperty(e, 'name', { value: name }); return e; };

describe('chat sign-in error text', () => {
    it('chat unreachable is not blamed on the wallet', () => {
        const t = signInErrorText(new ChatError(0, 'unreachable'));
        expect(t).toMatch(/Chat is unreachable/);
        expect(t).not.toMatch(/wallet closed/);
    });
    it('server answers are shown as the server wrote them', () => {
        expect(signInErrorText(new ChatError(400, 'This wallet is not active yet. Send any transaction from it once, then try again.'))).toMatch(/not active yet/);
        expect(signInErrorText(new ChatError(500, 'x'))).toMatch(/problem on our side/);
    });
    it('cancel in the wallet', () => {
        expect(signInErrorText(tcError('UserRejectsError'))).toMatch(/cancelled in your wallet/);
    });
    it('wrong network and old wallet app', () => {
        expect(signInErrorText(tcError('WalletWrongNetworkError'))).toMatch(/mainnet/);
        expect(signInErrorText(tcError('WalletMissingRequiredFeaturesError'))).toMatch(/cannot sign/);
    });
    it('wallet list closed and no proof keep their words', () => {
        expect(signInErrorText(new Error('closed'))).toMatch(/wallet list was closed/);
        expect(signInErrorText(new Error('noproof'))).toMatch(/did not sign the chat code/);
    });
    it('anything else keeps a short readable code, never the raw SDK text', () => {
        const t = signInErrorText(tcError('WalletTransportError', 'bridge <script>'));
        expect(t).toMatch(/\(Code: WalletTransportError\)$/);
        expect(t).not.toMatch(/TON_CONNECT_SDK_ERROR|<script>/);
        expect(signInErrorText(new TypeError('Failed to fetch'))).toMatch(/Code: TypeError/);
        expect(signInErrorText(undefined)).toBe('Your wallet could not finish signing. Try again, or try another wallet app.');
    });
});
