// Which colour set the app uses. Inside Telegram we follow Telegram's own theme
// (WebApp.colorScheme), because the device setting can differ: dark Telegram on a
// light-mode phone or PC made grey hint text almost invisible (11 Dec 2026).
// Outside Telegram we follow the device setting.

type Doc = { documentElement: { dataset: Record<string, string | undefined> } };

export function pickTheme(tgScheme: unknown, deviceLight: boolean): 'light' | 'dark' {
    if (tgScheme === 'light' || tgScheme === 'dark') return tgScheme;
    return deviceLight ? 'light' : 'dark';
}

export function applyTheme(doc: Doc = document as unknown as Doc, w: any = window): void {
    const tg = w?.Telegram?.WebApp;
    const mq = typeof w?.matchMedia === 'function' ? w.matchMedia('(prefers-color-scheme: light)') : null;
    const set = () => { doc.documentElement.dataset.theme = pickTheme(tg?.colorScheme, !!mq?.matches); };
    set();
    tg?.onEvent?.('themeChanged', set);
    mq?.addEventListener?.('change', set);
}
