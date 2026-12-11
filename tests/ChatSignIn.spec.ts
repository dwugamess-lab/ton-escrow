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

describe('chat sign-in after coming back from the wallet', () => {
    const { retryUnreachable, whenVisible } = require('../app/src/chatCore');
    const noSleep = async () => {};
    it('retries a request that never reached the server, then succeeds', async () => {
        let n = 0;
        const r = await retryUnreachable(async () => { n++; if (n < 3) throw new ChatError(0, 'unreachable'); return 'ok'; }, [1, 1, 1], noSleep);
        expect(r).toBe('ok');
        expect(n).toBe(3);
    });
    it('never retries a server answer (e.g. code expired, wallet moving)', async () => {
        let n = 0;
        await expect(retryUnreachable(async () => { n++; throw new ChatError(400, 'Sign-in request expired, try again'); }, [1, 1], noSleep)).rejects.toThrow('expired');
        expect(n).toBe(1);
    });
    it('gives up after the last wait and reports unreachable', async () => {
        let n = 0;
        const p = retryUnreachable(async () => { n++; throw new ChatError(0, 'unreachable'); }, [1, 1, 1], noSleep);
        await expect(p).rejects.toBeInstanceOf(ChatError);
        expect(n).toBe(4);
    });
    it('waits for the page to be visible again, or at most the limit', async () => {
        await whenVisible(undefined);
        await whenVisible({ visibilityState: 'visible' });
        const listeners: Record<string, Function> = {};
        const doc: any = { visibilityState: 'hidden', addEventListener: (k: string, f: Function) => { listeners[k] = f; }, removeEventListener: jest.fn() };
        let done = false;
        const p = whenVisible(doc, 10000).then(() => { done = true; });
        await Promise.resolve();
        expect(done).toBe(false);
        doc.visibilityState = 'visible'; listeners.visibilitychange();
        await p;
        expect(done).toBe(true);
        expect(doc.removeEventListener).toHaveBeenCalled();
        await whenVisible({ ...doc, visibilityState: 'hidden' }, 5); // limit reached
    });
});
