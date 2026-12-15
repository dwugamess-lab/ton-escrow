// Locked chat: pairing a new device with a 6-digit code (item 61), commit-then-reveal since the item 67
// review (H3). Both random halves must be known before any code exists:
//   new device:  sends card + commitment to n1 (signed)            -> startJoin
//   old device:  answers with its own random n2 (signed)            -> answerJoin
//   new device:  reveals n1; both show code(n1, n2, card, approver) -> joinCode / joinRows
// A dishonest server has to choose a fake card before it sees n2, so it gets one guess in a million.
// Kept free of import.meta so the tests can import it.
import type { PairRequestRow } from '../chatCore';
import {
    CryptoFns, PAIR_NONCE_RE, PAIR_REQUEST_SECONDS, PairCard, b64url, fromB64url, pairAnswerSigMessage, pairCode, pairCommit,
    pairRequestSigMessage, webCryptoFns,
} from './keylog';

export type PairApi = {
    keyRequest(r: { card: PairCard; rid: string; time: number; commit: string; sig: string }): Promise<{ ok: true; expiresAt: number }>;
    keyRequests(): Promise<{ requests: PairRequestRow[] }>;
    keyPairAnswer(rid: string, n2: string, device: string, sig: string): Promise<{ ok: true }>;
    keyPairReveal(rid: string, n1: string): Promise<{ ok: true }>;
};
export type PairSigner = { signPk: Uint8Array; signRaw(m: Uint8Array): Promise<Uint8Array> };

/** 16 random bytes, base64url. */
export const pairNonce = (): string => b64url(globalThis.crypto.getRandomValues(new Uint8Array(16)));

/** A device name as it goes into a request: no control characters, no "|", at most 40 characters. */
export const cleanDeviceName = (name: string): string => name.replace(/[\u0000-\u001f\u007f|]/g, ' ').trim().slice(0, 40) || 'Device';

/** What the new device keeps in memory while it waits (n1 never leaves it until the other half arrived). */
export type JoinTicket = { rid: string; n1: string; card: PairCard; expiresAt: number };

export async function startJoin(api: PairApi, signer: PairSigner, boxPk: Uint8Array, kind: 'phone' | 'desktop', name: string,
    c: CryptoFns = webCryptoFns(), nowS = Math.floor(Date.now() / 1000)): Promise<JoinTicket> {
    const card: PairCard = { signPk: b64url(signer.signPk), boxPk: b64url(boxPk), kind, name: cleanDeviceName(name) };
    const rid = pairNonce(), n1 = pairNonce();
    const commit = await pairCommit(n1, card, c);
    const sig = b64url(await signer.signRaw(pairRequestSigMessage(rid, nowS, commit, card)));
    const r = await api.keyRequest({ card, rid, time: nowS, commit, sig });
    return { rid, n1, card, expiresAt: r.expiresAt ?? nowS + PAIR_REQUEST_SECONDS };
}

/** New device, polled: null until the other device answered; then reveals n1 (once) and returns the code. */
export async function joinCode(api: PairApi, t: JoinTicket, c: CryptoFns = webCryptoFns()): Promise<string | null> {
    const row = (await api.keyRequests()).requests.find((r) => r.rid === t.rid);
    if (!row) throw new Error('The request ran out. Try again.');
    if (!row.n2 || !row.approver || !PAIR_NONCE_RE.test(row.n2)) return null;
    if (!row.n1) await api.keyPairReveal(t.rid, t.n1);
    return pairCode({ n1: t.n1, n2: row.n2, card: t.card, approver: row.approver }, c);
}

/**
 * The approving device's own n2 per request, in memory only: the code is made from THIS copy, never from the
 * server's. (After an app reload it is gone: the row then says "ask the new device to try again".)
 */
const myHalves = new Map<string, string>();
export const forgetHalves = () => myHalves.clear();

/** Old device: tap "Show code" on a request. Sends this device's random half. */
export async function answerJoin(api: PairApi, signer: PairSigner, rid: string): Promise<void> {
    const n2 = pairNonce();
    const sig = b64url(await signer.signRaw(pairAnswerSigMessage(rid, n2)));
    await api.keyPairAnswer(rid, n2, b64url(signer.signPk), sig);   // refused when someone already answered: keep the first half
    myHalves.set(rid, n2);
}

/**
 * new: nobody answered yet (button "Show code"). waiting: this device answered, the new device hasn't revealed.
 * ready: code shown, Approve allowed. other: another of the person's devices (or this one before a reload)
 * answered. bad: the request's signature or reveal doesn't check out (never approve).
 */
export type JoinState = 'new' | 'waiting' | 'ready' | 'other' | 'bad';
export type JoinRow = { card: PairCard; at: number; rid: string; state: JoinState; code: string | null };

export async function joinRows(rows: PairRequestRow[], mySignPk: string, c: CryptoFns = webCryptoFns()): Promise<JoinRow[]> {
    return Promise.all(rows.map(async (r): Promise<JoinRow> => {
        const card: PairCard = { signPk: r.card.signPk, boxPk: r.card.boxPk, kind: r.card.kind, name: r.card.name };
        const base = { card, at: r.at, rid: r.rid, code: null };
        let sigOk = false;
        try { sigOk = await c.ed25519Verify(fromB64url(r.sig), pairRequestSigMessage(r.rid, r.time, r.commit, card), fromB64url(card.signPk)); } catch { sigOk = false; }
        if (!sigOk) return { ...base, state: 'bad' };
        if (r.n1 && (await pairCommit(r.n1, card, c)) !== r.commit) return { ...base, state: 'bad' };
        if (!r.n2) return { ...base, state: 'new' };
        const mine = myHalves.get(r.rid);
        if (r.approver !== mySignPk || !mine) return { ...base, state: 'other' };
        if (r.n2 !== mine) return { ...base, state: 'bad' };   // the server changed this device's half
        if (!r.n1) return { ...base, state: 'waiting' };
        return { ...base, state: 'ready', code: await pairCode({ n1: r.n1, n2: mine, card, approver: mySignPk }, c) };
    }));
}
