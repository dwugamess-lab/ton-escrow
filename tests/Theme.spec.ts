import { pickTheme, applyTheme } from '../app/src/theme';

describe('app colour theme', () => {
    it("follows Telegram's theme over the device setting", () => {
        expect(pickTheme('dark', true)).toBe('dark');
        expect(pickTheme('light', false)).toBe('light');
    });
    it('falls back to the device setting outside Telegram', () => {
        expect(pickTheme(undefined, true)).toBe('light');
        expect(pickTheme(undefined, false)).toBe('dark');
        expect(pickTheme('weird', true)).toBe('light');
    });
    it('sets data-theme and updates when Telegram switches theme', () => {
        const doc = { documentElement: { dataset: {} as Record<string, string | undefined> } };
        let handler: (() => void) | undefined;
        const tg = { colorScheme: 'dark', onEvent: (n: string, f: () => void) => { if (n === 'themeChanged') handler = f; } };
        applyTheme(doc, { Telegram: { WebApp: tg }, matchMedia: () => ({ matches: true, addEventListener() {} }) });
        expect(doc.documentElement.dataset.theme).toBe('dark');
        tg.colorScheme = 'light';
        handler!();
        expect(doc.documentElement.dataset.theme).toBe('light');
    });
});
