// Plain-language results for wallet requests. Agreed by the five reviewers: the app
// only claims what it knows. "Nothing was sent" is said only when the wallet told us
// the request was refused before signing; anything else that fails is "not sure".

export type SendOutcome =
    | { state: 'not_sent'; title: string; text: string }
    | { state: 'unknown'; title: string; text: string };

export function classifySendError(e: unknown): SendOutcome {
    const name = String((e as any)?.name ?? (e as any)?.constructor?.name ?? '');
    const msg = String((e as any)?.message ?? e ?? '');
    const all = name + ' ' + msg;
    if (/UserRejects|reject|declin|cancel/i.test(all)) {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'You declined in your wallet. No GRAM or NFT moved. You can safely try again.' };
    }
    if (/BadRequest|contains errors|Wrong|invalid/i.test(all)) {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'Your wallet refused the request before signing. No GRAM or NFT moved. Try again; if it repeats, update your wallet app or try another wallet.' };
    }
    if (/WalletNotConnected|not connected|connect wallet/i.test(all)) {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'Your wallet is not connected. Connect it and try again.' };
    }
    if (/insufficient|not enough/i.test(all)) {
        return { state: 'not_sent', title: 'Nothing was sent', text: 'Your wallet does not have enough GRAM for this. Top it up and try again.' };
    }
    // Timeouts, lost connections, unknown wallet errors: the request may have been signed.
    return { state: 'unknown', title: "We couldn't confirm whether this was sent", text: "Check My trades before trying again, so you don't pay twice." };
}

/** Friendly text for problems loading data (never shows raw SDK or HTTP errors). */
export function loadErrorText(e: unknown): string {
    const msg = String((e as any)?.message ?? e ?? '');
    if (/429|rate/i.test(msg)) return 'The network is busy. Wait a few seconds and tap Refresh.';
    if (/fetch|network|Failed/i.test(msg)) return "Couldn't reach the TON network. Check your connection and tap Refresh.";
    return "Couldn't load the market right now. Tap Refresh to try again.";
}
