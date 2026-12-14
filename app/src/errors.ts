// Plain-language results for wallet requests. Agreed by the five reviewers: the app
// only claims what it knows. "Nothing was sent" is said only when the wallet told us
// the request was refused before signing; anything else that fails is "not sure".

export type SendOutcome =
    | { state: 'not_sent'; title: string; text: string }
    | { state: 'unknown'; title: string; text: string };

export function classifySendError(e: unknown): SendOutcome {
    // Decided by the error's TYPE only, never by words in its message: a wallet or bridge can put
    // any text in a message, and a lost connection may come after the wallet signed. The TON Connect
    // SDK sets these names itself (errorName), so they survive minifying (8-AI review, part 12).
    const name = String((e as any)?.name ?? '');
    const msg = String((e as any)?.message ?? '');
    if (name === 'UserRejectsError') {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'You declined in your wallet. No GRAM or NFT moved. You can safely try again.' };
    }
    if (name === 'BadRequestError' || name === 'WrongAddressError' || name === 'ParseHexError' || name === 'MethodNotSupportedError') {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'Your wallet refused the request before signing. No GRAM or NFT moved. Try again; if it repeats, update your wallet app or try another wallet.' };
    }
    if (name === 'WalletNotConnectedError') {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'Your wallet is not connected. Connect it and try again.' };
    }
    // UnknownError is the wallet's own error answer, but the SDK does not promise that nothing was
    // broadcast, so it stays "not sure" like every other error. If the wallet's words point at a low
    // balance, we add that hint, but still ask the user to check first (8-AI review, part 12 round 2).
    if (name === 'UnknownError' && /insufficient|not enough/i.test(msg)) {
        return { state: 'unknown', title: "We couldn't confirm whether this was sent", text: "Your wallet may not have enough GRAM for this. Check My trades first, then top up and try again." };
    }
    // Timeouts, lost connections, closed windows, unknown wallet errors: the request may have been signed.
    return { state: 'unknown', title: "We couldn't confirm whether this was sent", text: "Check My trades before trying again, so you don't pay twice." };
}

/** Friendly text for problems loading data (never shows raw SDK or HTTP errors). */
export function loadErrorText(e: unknown): string {
    const msg = String((e as any)?.message ?? e ?? '');
    if (/429|rate/i.test(msg)) return 'The network is busy. Wait a few seconds and tap Refresh.';
    if (/fetch|network|Failed/i.test(msg)) return "Couldn't reach the TON network. Check your connection and tap Refresh.";
    return "Couldn't load the market right now. Tap Refresh to try again.";
}
