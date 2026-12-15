// End-to-end encrypted deal chat: the key log on the chat server (item 58, design part 3).
// The rules themselves live in app/src/e2ee/keylog.ts (shared with the app, so both apply the same).
//
// Switched OFF unless the server variable E2EE is "1". Off = every /api/keys call answers 404.
//
// What the server can and cannot do here: it stores each wallet's chain of device keys and refuses
// anything that breaks the rules (bad signature, wrong previous hash, a second entry with the same
// number, a wallet proof that doesn't match). It can't make a device key for someone: every entry
// is signed by one of their devices or by their wallet, and other people's apps check those
// signatures themselves (item 59), so a server that lied would be caught.
import { Address } from '@ton/core';
import {
    Approval, KeyAuth, KeyLogError, StoredEntry, WALLET_ADD_WAIT, activeDevices, applyEntry, approvalTree, cancelSigMessage,
    emptyState, entryHash, fromB64url, parseAuth, parseEntry, replayLog, splitWalletPayload, webCryptoFns, LogState,
    MAX_ENTRIES,
} from '../../app/src/e2ee/keylog';
import { TonProof, checkTonProofShape, rawAddress, verifyTonProof, hex } from './lib';
import { ackSignedBytes, innerSignedBytes, outerSignedBytes, parseEnvelope, KIND_TEXT } from '../../app/src/e2ee/envelope';
import { KEY32_RE, PAIR_NONCE_RE, PAIR_REQUEST_SECONDS, PairCard, b64url, canonical, pairAnswerSigMessage, pairCommit, pairRequestSigMessage } from '../../app/src/e2ee/keylog';
import type { ChainReads } from './chain';
import { leafKey, leafValue, makeProof, mapRoot } from '../../app/src/e2ee/keyroot';

export interface KeysEnv {
    DB: any;
    KEYS_DB?: any;      // own D1 database for keys (owner step); falls back to DB
    E2EE?: string;      // "1" = locked chat switched on
    E2EE_REVOKE?: string; // the on-chain removal address (same as the app's VITE_E2EE_REVOKE); lets finish() refuse a removed key
    TON_NETWORK?: string;
    FRONTEND_DOMAIN: string;
    BOT_TOKEN: string;
    BOT_USERNAME?: string;
}

type Me = { tg: { id: number }; wallet: string | null };

export type KeyDeps<E extends KeysEnv> = {
    auth(req: Request, env: E): Promise<Me>;
    allow(env: E, key: string, limit: number, windowSec: number): Promise<boolean>;
    withChain<T>(env: E, tgId: number, reads: number, f: (r: ChainReads) => Promise<T>): Promise<T>;
    botSay(env: E, chatId: number, text: string): Promise<unknown>;
    later(ctx: any, job: Promise<unknown>): unknown;
    body(req: Request): Promise<any>;
    fail(status: number, message: string, code?: string): Error;
    now(): number;
    show(env: E, raw: string): string;
};

type PairRow = { wallet: string; device: string; rid: string; card: string; commit_h: string; sig: string; time: number; at: number; n2: string | null; approver: string | null; n1: string | null };
const C = webCryptoFns();
const NONCE_TTL = 900;
export const KEY_LIMITS = {
    nonce: { n: 10, per: 900 },     // wallet approval codes per Telegram account per 15 minutes
    write: { n: 30, per: 86400 },   // key log steps per Telegram account per day
    read: { n: 600, per: 3600 },    // key log reads per Telegram account per hour
};

export const e2eeOn = (env: KeysEnv) => env.E2EE === '1';
// No silent default (item 67 review): a missing or misspelt TON_NETWORK stops locked chat instead of quietly
// checking keys against the wrong network.
const net = (env: KeysEnv): 'mainnet' | 'testnet' => {
    if (env.TON_NETWORK === 'mainnet' || env.TON_NETWORK === 'testnet') return env.TON_NETWORK;
    throw Object.assign(new Error('Locked chat is not set up on this server (network)'), { status: 503 });
};
const kdb = (env: KeysEnv) => env.KEYS_DB ?? env.DB;

type Row = { wallet: string; seq: number; hash: string; entry: string; auth: string; at: number };
type PendingRow = Row & { tg_id: number; ready_at: number };

/** Stored wallet approvals were checked when they arrived (with the chain key); the server trusts its own check. */
const trustStored = async () => true;

export async function loadLog(env: KeysEnv, wallet: string): Promise<{ rows: Row[]; state: LogState }> {
    const { results } = await kdb(env).prepare('SELECT * FROM key_log WHERE wallet = ? ORDER BY seq ASC LIMIT ?').bind(wallet, MAX_ENTRIES + 1).all();
    const rows = results as Row[];
    const entries: StoredEntry[] = rows.map((r) => ({ entry: r.entry, auth: JSON.parse(r.auth), at: r.at, hash: r.hash }));
    const state = await replayLog(net(env), wallet, entries, C, trustStored);
    return { rows, state };
}

export function keyRoutes<E extends KeysEnv>(d: KeyDeps<E>) {
    const off = () => d.fail(404, 'Not found');

    async function nonce(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!(await d.allow(env, `knonce:${m.tg.id}`, KEY_LIMITS.nonce.n, KEY_LIMITS.nonce.per))) {
            throw d.fail(429, 'Too many wallet approvals. Wait 15 minutes, then try again.');
        }
        const n = hex(crypto.getRandomValues(new Uint8Array(16)));
        await env.DB.batch([
            env.DB.prepare('DELETE FROM proof_payloads WHERE expires_at < ?').bind(d.now()),
            env.DB.prepare('INSERT INTO proof_payloads (payload, tg_id, expires_at) VALUES (?, ?, ?)').bind('k' + n, m.tg.id, d.now() + NONCE_TTL),
        ]);
        return { nonce: n };
    }

    async function read(req: Request, env: E, walletParam: string) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        if (!(await d.allow(env, `kread:${m.tg.id}`, KEY_LIMITS.read.n, KEY_LIMITS.read.per))) throw d.fail(429, 'Too many key checks. Wait a few minutes.');
        let raw: string;
        try { raw = rawAddress(decodeURIComponent(walletParam)); } catch { throw d.fail(400, 'Bad wallet address'); }
        const { results } = await kdb(env).prepare('SELECT seq, hash, entry, auth, at FROM key_log WHERE wallet = ? ORDER BY seq ASC LIMIT ?').bind(raw, MAX_ENTRIES + 1).all();
        const pending = await kdb(env).prepare('SELECT seq, hash, entry, at, ready_at FROM key_pending WHERE wallet = ?').bind(raw).first() as any;
        const rows = results as Row[];
        return {
            wallet: d.show(env, raw),
            raw,
            entries: rows.map((r) => ({ seq: r.seq, hash: r.hash, entry: r.entry, auth: JSON.parse(r.auth), at: r.at })),
            head: rows.length ? rows[rows.length - 1].hash : null,
            seq: rows.length,
            pending: pending ? { seq: pending.seq, hash: pending.hash, entry: pending.entry, at: pending.at, readyAt: pending.ready_at } : null,
        };
    }

    /** Checks a wallet approval: shape, website, time, single-use nonce, payload = nonce + this entry's hash, and the wallet's key read from the blockchain. */
    async function checkWallet(env: E, tgId: number, wallet: string, auth: KeyAuth & { by: 'wallet' }, hash: string) {
        const p = auth.proof as TonProof;
        try { checkTonProofShape(p, env.FRONTEND_DOMAIN); } catch (e: any) { throw d.fail(400, e.message); }
        const parts = splitWalletPayload(p.payload);
        if (parts.hash !== hash) throw d.fail(400, 'The wallet approved a different step. Try again.');
        const used = await env.DB.prepare('DELETE FROM proof_payloads WHERE payload = ? AND tg_id = ? AND expires_at >= ?').bind('k' + parts.nonce, tgId, d.now()).run();
        if (used.meta.changes !== 1) throw d.fail(400, 'Approval request expired, try again');
        const key = await d.withChain(env, tgId, 1, (r) => r.publicKey(Address.parseRaw(wallet)));
        if (!key) throw d.fail(400, 'This wallet is not active yet. Send any transaction from it once, then try again.');
        try { await verifyTonProof({ address: wallet, proof: p, publicKeyHex: key, expectedDomain: env.FRONTEND_DOMAIN }); } catch (e: any) { throw d.fail(400, e.message); }
    }

    async function append(env: E, wallet: string, row: { seq: number; hash: string; entry: string; auth: string; at: number }) {
        // INSERT fails on a second entry with the same (wallet, seq): two writers at once can't fork the log.
        try {
            await kdb(env).batch([
                kdb(env).prepare('INSERT INTO key_log (wallet, seq, hash, entry, auth, at) VALUES (?, ?, ?, ?, ?, ?)').bind(wallet, row.seq, row.hash, row.entry, row.auth, row.at),
                kdb(env).prepare('DELETE FROM key_pending WHERE wallet = ?').bind(wallet),
            ]);
        } catch {
            throw d.fail(409, 'Your keys changed on another device at the same moment. Reload and try again.', 'key-conflict');
        }
    }

    /** A device name for a bot notice: names in the log are sealed ("s1:...") since M20, so say the kind instead. */
    // Always the kind word, never the name itself: an old plain name is chosen by whoever added the device, and a
    // bot notice is the wrong place for it (round 2, DeepSeek).
    const noticeName = (c?: { name?: string; kind?: string }) => (!c ? 'device' : c.kind === 'desktop' ? 'Computer' : 'Phone');

    async function write(req: Request, env: E, ctx: any) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const wallet = m.wallet;
        const b = await d.body(req);
        if (!(await d.allow(env, `kwrite:${m.tg.id}`, KEY_LIMITS.write.n, KEY_LIMITS.write.per))) throw d.fail(429, 'Too many key changes today. Try again tomorrow.');
        let entryText: string;
        let auth: KeyAuth;
        try {
            entryText = String(b.entry ?? '');
            parseEntry(entryText);
            auth = parseAuth(b.auth);
        } catch (e: any) {
            throw d.fail(400, e instanceof KeyLogError ? e.message : 'Bad request');
        }
        const t = d.now();
        const { state } = await loadLog(env, wallet);
        const hash = await entryHash(entryText, C);
        const e = parseEntry(entryText);
        if (e.wallet !== wallet) throw d.fail(403, 'You can only change the keys of your own confirmed wallet');

        let approval: Approval;
        if (auth.by === 'wallet') {
            // Check the entry against the log first (cheap), so a bad step never costs a blockchain read or a nonce.
            try { await applyEntry(state, entryText, { by: 'wallet', verified: true }, t, C); } catch (err: any) { throw d.fail(409, err.message, 'key-conflict'); }
            await checkWallet(env, m.tg.id, wallet, auth, hash);
            approval = { by: 'wallet', verified: true };
        } else {
            approval = auth;
        }
        let res;
        try { res = await applyEntry(state, entryText, approval, t, C); } catch (err: any) {
            throw d.fail(err instanceof KeyLogError && /already taken|missing|previous/.test(err.message) ? 409 : 400, err.message, 'key-conflict');
        }

        // A waiting wallet-only REMOVAL can't be undone by the device being removed (or one added through it):
        // any step it signs would push the waiting step out of date, so it signs nothing until the removal is
        // decided (whole-picture review, W-A). Its owner's other devices can still "Stop it".
        const waitingRow = await kdb(env).prepare('SELECT hash, entry, ready_at FROM key_pending WHERE wallet = ?').bind(wallet).first() as { hash: string; entry: string; ready_at: number } | null;
        let waitingEntry: any = null;
        try { waitingEntry = waitingRow ? JSON.parse(waitingRow.entry) : null; } catch { waitingEntry = null; }
        if (waitingEntry?.type === 'remove' && auth.by === 'device' &&
            (auth.device === waitingEntry.target || approvalTree(state, String(waitingEntry.target)).has(auth.device))) {
            throw d.fail(403, 'This device is being removed by your wallet. It can\'t change your keys.', 'key-being-removed');
        }

        // A wallet-only new device while other devices are active waits WALLET_ADD_WAIT (24 h): a wallet
        // signature can be tricked out of someone, a device signature can't be phished the same way.
        // The same goes for bringing back an expired device with the wallet only (item 61).
        // A wallet-only REMOVAL waits too (item 67 review, H6): someone who tricked a wallet signature out of the
        // owner could otherwise remove every device at once and add their own. The on-chain removal (public, costs
        // GRAM, only from the wallet) stays instant: when the removal address is set and the wallet's transaction
        // already names this device, there is no wait.
        let onChain = false;
        if (auth.by === 'wallet' && e.type === 'remove' && activeDevices(state, t).length > 0 && String(env.E2EE_REVOKE ?? '').trim()) {
            try {
                const rv = await d.withChain(env, m.tg.id, 1, async (r) => r.revocations ? r.revocations(Address.parseRaw(wallet), Address.parse(String(env.E2EE_REVOKE).trim()), t - 7 * 86400) : new Map());
                onChain = rv.has(e.target!);
            } catch { onChain = false; /* can't read now: it waits like any wallet-only removal */ }
        }
        if (auth.by === 'wallet' && (e.type === 'add' || e.type === 'renew' || (e.type === 'remove' && !onChain)) && activeDevices(state, t).length > 0) {
            // The same removal asked again (a retry builds a new entry with a new time, so a new hash): it is the step
            // that is already waiting. Answer with that one and keep its clock (whole-picture review, round 2).
            if (waitingRow && waitingEntry?.type === 'remove' && e.type === 'remove' && waitingEntry.target === e.target) {
                return { pending: true, readyAt: waitingRow.ready_at, seq: Number(waitingEntry.seq), hash: waitingRow.hash };
            }
            // One waiting step per wallet: a second one never silently replaces the first (whole-picture review,
            // W-B). The same step again is fine; anything else waits until the first is finished or stopped.
            if (waitingRow && waitingRow.hash !== hash && t < waitingRow.ready_at + 86400) { // left over a day past ready = abandoned
                const left = Math.max(0, waitingRow.ready_at - t);
                const hours = left ? ` (about ${Math.ceil(left / 3600)} hours left)` : '';
                throw d.fail(409, `${waitingEntry?.type === 'remove' ? 'A device removal' : 'Another step'} approved with your wallet is already waiting${hours}. Wait for it, or stop it in Devices on a device you trust, then try again.`, 'key-waiting-other');
            }
            // One statement, so two steps racing can't both pass the check above (round 2, Mistral): a different
            // step only replaces an abandoned one; the same step keeps its original ready time.
            const put = await kdb(env).prepare(
                `INSERT INTO key_pending (wallet, seq, hash, entry, auth, at, tg_id, ready_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                 ON CONFLICT(wallet) DO UPDATE SET seq = ?2, hash = ?3, entry = ?4, auth = ?5, at = ?6, tg_id = ?7,
                   ready_at = CASE WHEN key_pending.hash = ?3 THEN key_pending.ready_at ELSE ?8 END
                 WHERE key_pending.hash = ?3 OR ?6 >= key_pending.ready_at + 86400`,
            ).bind(wallet, e.seq, hash, entryText, JSON.stringify(auth), t, m.tg.id, t + WALLET_ADD_WAIT).run();
            if (!put.meta?.changes) throw d.fail(409, 'Another step approved with your wallet is already waiting. Wait for it, or stop it in Devices on a device you trust, then try again.', 'key-waiting-other');
            const kept = await kdb(env).prepare('SELECT ready_at FROM key_pending WHERE wallet = ? AND hash = ?').bind(wallet, hash).first() as { ready_at: number } | null;
            const readyAt = Number(kept?.ready_at ?? t + WALLET_ADD_WAIT);
            if (env.BOT_TOKEN) {
                d.later(ctx, d.botSay(env, m.tg.id,
                    (e.type === 'remove'
                        ? `Security notice: your wallet ${d.show(env, wallet).slice(0, 4)}…${d.show(env, wallet).slice(-4)} asked to remove the device "${noticeName(state.devices.get(e.target!)?.card)}" from locked chat. ` +
                          `It will be removed in 24 hours.\n\nIf that was you, do nothing (removing it from Devices on another device, which sends a small transaction, is instant). If not: open Twinseal on a device you already use, open any chat, tap ⋯ then Devices, and tap "Stop it". Chat can never move your GRAM or items.`
                        : `Security notice: ${e.type === 'add' ? `a new device ("${noticeName(e.device)}")` : `an expired device ("${noticeName(state.devices.get(e.target!)?.card)}")`} was approved with your wallet ${d.show(env, wallet).slice(0, 4)}…${d.show(env, wallet).slice(-4)} for locked chat. ` +
                          `It can read your chats in 24 hours.\n\nIf that was you, do nothing. If not: open Twinseal on a device you already use, open any chat, tap ⋯ then Devices, and tap "Stop it". Chat can never move your GRAM or items.`)));
            }
            return { pending: true, readyAt, seq: e.seq, hash };
        }
        await append(env, wallet, { seq: e.seq, hash, entry: entryText, auth: JSON.stringify(auth), at: t });
        if (e.type === 'add') {
            await kdb(env).prepare('DELETE FROM pair_requests WHERE wallet = ? AND device = ?').bind(wallet, e.device!.signPk).run();
            // Every new device is announced (a new computer most of all): if it wasn't you, remove it in Devices.
            if (env.BOT_TOKEN && e.seq > 1) {
                d.later(ctx, d.botSay(env, m.tg.id,
                    `A new ${e.device!.kind === 'desktop' ? 'computer' : 'phone'} ("${noticeName(e.device)}") was added to your Twinseal locked chat. ` +
                    `If that wasn't you, open Twinseal on a device you trust, open any chat, tap ⋯ then Devices, and remove it. Chat can never move your GRAM or items.`));
            }
        }
        return { pending: false, seq: e.seq, hash };
    }

    /** After the wait: put the waiting device into the log, if nothing changed in between. */
    async function finish(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const p = await kdb(env).prepare('SELECT * FROM key_pending WHERE wallet = ?').bind(m.wallet).first() as PendingRow | null;
        if (!p) throw d.fail(404, 'Nothing is waiting');
        let isRemoval = false;
        try { isRemoval = JSON.parse(p.entry)?.type === 'remove'; } catch { /* checked by applyEntry */ }
        const what = isRemoval ? 'This removal' : 'This new device';
        const again = isRemoval ? 'Remove the device again.' : 'Add it again.';
        // Only the Telegram account that started the wait can finish it (item 67 review, L18).
        // A waiting REMOVAL was signed by this same wallet and only takes a device out: any account holding the
        // wallet may put it in (round 2, Mistral), so it doesn't wait forever when the first account is gone.
        if (!isRemoval && Number(p.tg_id) !== Number(m.tg.id)) throw d.fail(403, `${what} was started from another Telegram account. Finish it there, or start it again here.`, 'key-other-account');
        const t = d.now();
        if (t < p.ready_at) throw d.fail(409, `Still waiting for safety. Try again in about ${Math.ceil((p.ready_at - t) / 3600)} hours.`, 'key-waiting');
        const { state } = await loadLog(env, m.wallet);
        // The owner may have stopped the waiting device by removing its key ON-CHAIN (the stop that needs only the
        // wallet, item 67 review N7). Peers refuse it anyway; the server refuses too, so it never enters the log.
        const revokeTo = String(env.E2EE_REVOKE ?? '').trim();
        if (revokeTo) {
            let target = '';
            // A waiting removal whose device is also removed on-chain is exactly what it asked for: it goes in.
            if (!isRemoval) try { target = JSON.parse(p.entry)?.device?.signPk ?? JSON.parse(p.entry)?.target ?? ''; } catch { /* checked by applyEntry */ }
            let rv: Map<string, number> | undefined;
            try {
                rv = await d.withChain(env, m.tg.id, 1, async (r) => r.revocations ? r.revocations(Address.parseRaw(m.wallet!), Address.parse(revokeTo), Number(p.at) - 7 * 86400) : new Map());
            } catch { throw d.fail(503, "Can't check the blockchain right now. Try again in a minute.", 'chain-busy'); }
            if (target && rv?.has(target)) {
                await kdb(env).prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(m.wallet, p.hash).run();
                throw d.fail(409, 'This new device was removed on the blockchain by your wallet. It can\'t join.', 'key-conflict');
            }
        }
        try {
            await applyEntry(state, p.entry, { by: 'wallet', verified: true }, t, C);
        } catch (err: any) {
            // Something changed while it waited (e.g. another device stopped it): it can't go in.
            await kdb(env).prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(m.wallet, p.hash).run();
            throw d.fail(409, `${what} was stopped or your keys changed while it waited. ${again}`, 'key-conflict');
        }
        // Only if it is STILL waiting: a "Stop it" from another device that lands between the read above
        // and this write must win (item 67 review, P8-X1). The insert runs only while the waiting row exists.
        const db = kdb(env);
        try {
            await db.batch([
                db.prepare(`INSERT INTO key_log (wallet, seq, hash, entry, auth, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
                    WHERE EXISTS (SELECT 1 FROM key_pending WHERE wallet = ?1 AND hash = ?3)`).bind(m.wallet, p.seq, p.hash, p.entry, p.auth, t),
                db.prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(m.wallet, p.hash),
            ]);
        } catch {
            throw d.fail(409, 'Your keys changed on another device at the same moment. Reload and try again.', 'key-conflict');
        }
        const inLog = await db.prepare('SELECT 1 AS x FROM key_log WHERE wallet = ? AND seq = ? AND hash = ?').bind(m.wallet, p.seq, p.hash).first();
        if (!inLog) throw d.fail(409, `${what} was stopped or your keys changed while it waited. ${again}`, 'key-conflict');
        return { ok: true, seq: p.seq, hash: p.hash };
    }

    /**
     * A waiting wallet-only REMOVAL whose on-chain transaction has landed since: put it into the log now, without
     * the 24 h wait (item 67 review, H6). The app asks this a few times right after the wallet sends the removal
     * transaction, because the blockchain can take a few seconds to show it. No new wallet approval is needed:
     * the waiting row already holds it.
     */
    async function pendingOnChain(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        if (!(await d.allow(env, `kponchain:${m.tg.id}`, 30, 3600))) throw d.fail(429, 'Too many checks. Wait a few minutes.');
        const p = await kdb(env).prepare('SELECT * FROM key_pending WHERE wallet = ?').bind(m.wallet).first() as PendingRow | null;
        if (!p) return { done: false, waiting: false };
        let target = '';
        try { const pe = JSON.parse(p.entry); if (pe?.type === 'remove') target = String(pe.target ?? ''); } catch { /* not a removal */ }
        const revokeTo = String(env.E2EE_REVOKE ?? '').trim();
        if (!target || !revokeTo) return { done: false, waiting: true };
        let rv: Map<string, number>;
        try {
            rv = await d.withChain(env, m.tg.id, 1, async (r) => r.revocations ? r.revocations(Address.parseRaw(m.wallet!), Address.parse(revokeTo), Number(p.at) - 7 * 86400) : new Map());
        } catch { return { done: false, waiting: true }; }
        if (!rv.has(target)) return { done: false, waiting: true };
        const t = d.now();
        const { state } = await loadLog(env, m.wallet);
        try { await applyEntry(state, p.entry, { by: 'wallet', verified: true }, t, C); } catch {
            await kdb(env).prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(m.wallet, p.hash).run();
            throw d.fail(409, 'Your keys changed while this removal waited. Remove the device again.', 'key-conflict');
        }
        await commitPending(env, m.wallet, p, t);
        return { done: true, waiting: false };
    }

    /** Move a waiting row into the log, only if it is still waiting (a "Stop it" in between wins, P8-X1). */
    async function commitPending(env: E, wallet: string, p: PendingRow, t: number) {
        const db = kdb(env);
        try {
            await db.batch([
                db.prepare(`INSERT INTO key_log (wallet, seq, hash, entry, auth, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
                    WHERE EXISTS (SELECT 1 FROM key_pending WHERE wallet = ?1 AND hash = ?3)`).bind(wallet, p.seq, p.hash, p.entry, p.auth, t),
                db.prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(wallet, p.hash),
            ]);
        } catch {
            throw d.fail(409, 'Your keys changed on another device at the same moment. Reload and try again.', 'key-conflict');
        }
        const inLog = await db.prepare('SELECT 1 AS x FROM key_log WHERE wallet = ? AND seq = ? AND hash = ?').bind(wallet, p.seq, p.hash).first();
        if (!inLog) throw d.fail(409, 'This step was stopped or your keys changed while it waited. Try again.', 'key-conflict');
    }

    /** An active device stops a waiting wallet-only device (signature over the waiting entry's hash). */
    async function cancel(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const b = await d.body(req);
        const p = await kdb(env).prepare('SELECT * FROM key_pending WHERE wallet = ?').bind(m.wallet).first() as PendingRow | null;
        if (!p) throw d.fail(404, 'Nothing is waiting');
        const { state } = await loadLog(env, m.wallet);
        const dev = state.devices.get(String(b.device ?? ''));
        if (!dev || dev.removed || dev.expires <= d.now()) throw d.fail(403, 'Only one of your active devices can stop this');
        // The device being removed (or one added through it) can't stop its own removal (item 67 review, H6).
        try {
            const pe = JSON.parse(p.entry);
            if (pe?.type === 'remove' && (pe.target === b.device || approvalTree(state, pe.target).has(String(b.device)))) {
                throw d.fail(403, "The device being removed can't stop its own removal", 'key-self-stop');
            }
        } catch (err: any) { if (err?.code === 'key-self-stop' || err?.status === 403) throw err; }
        let ok = false;
        try { ok = await C.ed25519Verify(fromB64url(String(b.sig ?? '')), cancelSigMessage(p.hash), fromB64url(dev.card.signPk)); } catch { ok = false; }
        if (!ok) throw d.fail(403, 'Device signature is wrong');
        await kdb(env).prepare('DELETE FROM key_pending WHERE wallet = ? AND hash = ?').bind(m.wallet, p.hash).run();
        return { ok: true };
    }

    /**
     * A new device asks to join this wallet's key log (item 61; commit-reveal since item 67 review, H3): its
     * public keys, a commitment to a secret n1, a single-use request id and the time, signed by the new device.
     */
    async function request(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        if (!(await d.allow(env, `kreq:${m.tg.id}`, 10, 3600))) throw d.fail(429, 'Too many requests. Wait an hour.');
        const b = await d.body(req);
        const c = b.card ?? {};
        const ok = typeof c.signPk === 'string' && KEY32_RE.test(c.signPk) && typeof c.boxPk === 'string' && KEY32_RE.test(c.boxPk)
            && (c.kind === 'phone' || c.kind === 'desktop') && typeof c.name === 'string' && c.name.length >= 1 && c.name.length <= 40 && !/[\u0000-\u001f\u007f|]/.test(c.name);
        if (!ok) throw d.fail(400, 'Bad device');
        const t = d.now();
        const rid = String(b.rid ?? ''), commit = String(b.commit ?? ''), time = Number(b.time);
        if (!PAIR_NONCE_RE.test(rid) || !KEY32_RE.test(commit)) throw d.fail(400, 'Bad request');
        if (!Number.isInteger(time) || Math.abs(time - t) > PAIR_REQUEST_SECONDS) throw d.fail(400, 'Request time is off. Check the clock on this device.');
        const card: PairCard = { signPk: c.signPk, boxPk: c.boxPk, kind: c.kind, name: c.name };
        let sigOk = false;
        try { sigOk = await C.ed25519Verify(fromB64url(String(b.sig ?? '')), pairRequestSigMessage(rid, time, commit, card), fromB64url(card.signPk)); } catch { sigOk = false; }
        if (!sigOk) throw d.fail(403, 'Device signature is wrong');
        await kdb(env).prepare('DELETE FROM pair_requests WHERE at < ?').bind(t - PAIR_REQUEST_SECONDS).run();
        const r = await (
            // A request id is used once: a new request from the same device replaces the old one with a NEW id.
            kdb(env).prepare(`INSERT INTO pair_requests (wallet, device, rid, card, commit_h, sig, time, at) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
                WHERE (SELECT COUNT(*) FROM pair_requests WHERE wallet = ?1 AND device <> ?2) < 3
                AND NOT EXISTS (SELECT 1 FROM pair_requests WHERE rid = ?3)
                ON CONFLICT(wallet, device) DO UPDATE SET rid = ?3, card = ?4, commit_h = ?5, sig = ?6, time = ?7, at = ?8, n2 = NULL, approver = NULL, n1 = NULL`)
                .bind(m.wallet, card.signPk, rid, JSON.stringify(card), commit, String(b.sig), time, t).run());
        if (r.meta.changes !== 1) throw d.fail(409, 'Too many join requests at once, or this request was already used. Try again in 10 minutes.');
        return { ok: true, expiresAt: t + PAIR_REQUEST_SECONDS };
    }

    async function requests(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const { results } = await kdb(env).prepare('SELECT * FROM pair_requests WHERE wallet = ? AND at >= ? ORDER BY at DESC LIMIT 3').bind(m.wallet, d.now() - PAIR_REQUEST_SECONDS).all();
        return {
            requests: (results as PairRow[]).map((r) => ({
                card: JSON.parse(r.card), at: r.at, rid: r.rid, commit: r.commit_h, sig: r.sig, time: r.time,
                ...(r.n2 ? { n2: r.n2, approver: r.approver } : {}), ...(r.n1 ? { n1: r.n1 } : {}),
            })),
        };
    }

    /** Step 2: one of the person's active devices answers a request with its random half n2 (signed). */
    async function pairAnswer(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const b = await d.body(req);
        const rid = String(b.rid ?? ''), n2 = String(b.n2 ?? ''), device = String(b.device ?? '');
        if (!PAIR_NONCE_RE.test(rid) || !PAIR_NONCE_RE.test(n2)) throw d.fail(400, 'Bad request');
        const { state } = await loadLog(env, m.wallet);
        const dev = state.devices.get(device);
        if (!dev || dev.removed || dev.expires <= d.now()) throw d.fail(403, 'Only one of your active devices can answer this');
        let ok = false;
        try { ok = await C.ed25519Verify(fromB64url(String(b.sig ?? '')), pairAnswerSigMessage(rid, n2), fromB64url(dev.card.signPk)); } catch { ok = false; }
        if (!ok) throw d.fail(403, 'Device signature is wrong');
        const r = await kdb(env).prepare('UPDATE pair_requests SET n2 = ?1, approver = ?2 WHERE wallet = ?3 AND rid = ?4 AND n2 IS NULL AND at >= ?5')
            .bind(n2, device, m.wallet, rid, d.now() - PAIR_REQUEST_SECONDS).run();
        if (r.meta.changes !== 1) throw d.fail(409, 'Another of your devices is already handling this request, or it ran out.', 'pair-taken');
        return { ok: true };
    }

    /** Step 3: the new device reveals n1. The server checks it matches the commitment (the apps check again). */
    async function pairReveal(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!m.wallet) throw d.fail(403, 'Connect and confirm your wallet first', 'no-wallet');
        const b = await d.body(req);
        const rid = String(b.rid ?? ''), n1 = String(b.n1 ?? '');
        if (!PAIR_NONCE_RE.test(rid) || !PAIR_NONCE_RE.test(n1)) throw d.fail(400, 'Bad request');
        const row = await kdb(env).prepare('SELECT * FROM pair_requests WHERE wallet = ? AND rid = ? AND at >= ?').bind(m.wallet, rid, d.now() - PAIR_REQUEST_SECONDS).first() as PairRow | null;
        if (!row || !row.n2) throw d.fail(404, 'Nothing to reveal yet');
        if ((await pairCommit(n1, JSON.parse(row.card), C)) !== row.commit_h) throw d.fail(400, 'This does not match the request');
        await kdb(env).prepare('UPDATE pair_requests SET n1 = ? WHERE wallet = ? AND rid = ? AND n1 IS NULL').bind(n1, m.wallet, rid).run();
        return { ok: true };
    }

    /** Proof that this wallet's newest key log step is (or isn't) in daily root n (item 62). */
    async function proof(req: Request, env: E, walletParam: string) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (!(await d.allow(env, `kproof:${m.tg.id}`, 300, 3600))) throw d.fail(429, 'Too many requests. Wait a bit.');
        let raw: string;
        try { raw = Address.parse(decodeURIComponent(walletParam)).toRawString(); } catch { throw d.fail(400, 'Bad wallet'); }
        const n = Number(new URL(req.url).searchParams.get('n'));
        if (!Number.isInteger(n) || n < 1) throw d.fail(400, 'Bad root number');
        const row = await kdb(env).prepare('SELECT n, map FROM key_roots WHERE n = ?').bind(n).first() as { n: number; map: string } | null;
        if (!row) throw d.fail(404, 'That daily check is not kept any more', 'no-root');
        return { n, proof: await makeProof(C, JSON.parse(row.map), await leafKey(C, net(env), raw)) };
    }

    /**
     * Claim backup generation `gen` for this Telegram account before writing a new backup (item 67 review, E3):
     * allowed only as the next number after the one stored (any number for the first claim), in one atomic statement, so two
     * devices can't both replace the backup. GET tells a device which generation is current.
     */
    async function backupGen(req: Request, env: E) {
        if (!e2eeOn(env)) throw off();
        const m = await d.auth(req, env);
        if (req.method === 'GET') {
            const row = await env.DB.prepare('SELECT gen FROM backup_gens WHERE tg_id = ?').bind(m.tg.id).first() as { gen: number } | null;
            return { gen: row?.gen ?? 0 };
        }
        if (!(await d.allow(env, `kbgen:${m.tg.id}`, 20, 3600))) throw d.fail(429, 'Too many backup changes. Wait an hour.');
        const body = await d.body(req) as { gen?: unknown };
        const gen = body?.gen;
        if (!Number.isSafeInteger(gen) || (gen as number) < 1) throw d.fail(400, 'Bad backup number');
        const r = await env.DB.prepare(
            `INSERT INTO backup_gens (tg_id, gen, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT (tg_id) DO UPDATE SET gen = excluded.gen, updated_at = excluded.updated_at WHERE backup_gens.gen = excluded.gen - 1`,
        ).bind(m.tg.id, gen, d.now()).run();
        if (!r.meta.changes) {
            throw d.fail(409, 'A newer backup was made on another device. Its code is the current one.', 'backup-newer');
        }
        return { gen };
    }

    /** Returns a Response-producing handler or null when the path is not a key route. */
    function match(p: string, method: string): ((req: Request, env: E, ctx: any) => Promise<unknown>) | null {
        if (p === '/api/keys/nonce' && method === 'GET') return (r, e) => nonce(r, e);
        if (p === '/api/keys' && method === 'POST') return (r, e, c) => write(r, e, c);
        if (p === '/api/keys/pending/finish' && method === 'POST') return (r, e) => finish(r, e);
        if (p === '/api/keys/pending/cancel' && method === 'POST') return (r, e) => cancel(r, e);
        if (p === '/api/keys/pending/onchain' && method === 'POST') return (r, e) => pendingOnChain(r, e);
        if (p === '/api/keys/request' && method === 'POST') return (r, e) => request(r, e);
        if (p === '/api/keys/requests' && method === 'GET') return (r, e) => requests(r, e);
        if (p === '/api/keys/request/answer' && method === 'POST') return (r, e) => pairAnswer(r, e);
        if (p === '/api/keys/request/reveal' && method === 'POST') return (r, e) => pairReveal(r, e);
        if (p === '/api/keys/backup-gen' && (method === 'GET' || method === 'POST')) return (r, e) => backupGen(r, e);
        const pr = /^\/api\/keys\/proof\/([A-Za-z0-9_%:\-]{40,80})$/.exec(p);
        if (pr && method === 'GET') return (r, e) => proof(r, e, pr[1]);
        const m = /^\/api\/keys\/([A-Za-z0-9_%:\-]{40,80})$/.exec(p);
        if (m && method === 'GET') return (r, e) => read(r, e, m[1]);
        return null;
    }

    return { match, nonce, read, write, finish, cancel, request, requests, pairAnswer, pairReveal, proof, backupGen };
}

export { emptyState };

// ---------- the daily key check (item 62) ----------

export const ROOT_EVERY = 20 * 3600; // a new root at most every 20 h (the daily cron may drift)
export const ROOTS_KEPT = 30;

/** Make today's root from the newest step of every key log. Returns the new root, or null if not due. */
export async function makeDailyRoot(env: KeysEnv, t: number): Promise<{ n: number; root: string; count: number } | null> {
    if (!e2eeOn(env)) return null;
    const db = kdb(env);
    const last = await db.prepare('SELECT n, time FROM key_roots ORDER BY n DESC LIMIT 1').first() as { n: number; time: number } | null;
    if (last && t - last.time < ROOT_EVERY) return null;
    const { results } = await db.prepare(`SELECT k.wallet AS wallet, k.seq AS seq, k.hash AS hash FROM key_log k
        JOIN (SELECT wallet, MAX(seq) AS m FROM key_log GROUP BY wallet) x ON x.wallet = k.wallet AND x.m = k.seq`).all();
    const map: Record<string, string> = {};
    for (const r of results as { wallet: string; seq: number; hash: string }[]) map[await leafKey(C, net(env), r.wallet)] = leafValue({ seq: r.seq, head: r.hash });
    const root = await mapRoot(C, map);
    const n = (last?.n ?? 0) + 1;
    const count = Object.keys(map).length;
    await db.batch([
        db.prepare('INSERT INTO key_roots (n, time, root, count, map) VALUES (?, ?, ?, ?, ?)').bind(n, t, root, count, JSON.stringify(map)),
        db.prepare('DELETE FROM key_roots WHERE n <= ?').bind(n - ROOTS_KEPT),
    ]);
    return { n, root, count };
}

/** Public map file for root n (or the newest): anyone can rebuild the root and compare it with the blockchain. */
export async function rootFile(env: KeysEnv, n: number | null): Promise<object | null> {
    if (!e2eeOn(env)) return null;
    const db = kdb(env);
    const row = (n === null
        ? await db.prepare('SELECT * FROM key_roots ORDER BY n DESC LIMIT 1').first()
        : await db.prepare('SELECT * FROM key_roots WHERE n = ?').bind(n).first()) as { n: number; time: number; root: string; count: number; map: string } | null;
    if (!row) return null;
    return { v: 1, net: net(env), n: row.n, time: row.time, root: row.root, count: row.count, map: JSON.parse(row.map) };
}

// ---------- locked messages (item 60) ----------

export const MAX_ENVELOPE_CHARS = 12_000; // 8,192-byte padded text + header + seals, in base64url
export const MAX_ACK_CHARS = 1_200;

/**
 * Checks a locked message before the server stores it. The server can't read it; it checks that it is
 * well formed, for this chat and these two wallets, signed (outer signature) by a device that is
 * active in the sender's key log right now, sealed to both people's newest account keys, and that
 * the device's counter went up. Returns what the server stores about it.
 */
export async function checkLockedSend(env: KeysEnv, a: { envelope: unknown; chatId: string; from: string; to: string; at: number; lastCounter: number | null }) {
    const fail = (m: string, code = 'locked-bad') => Object.assign(new Error(m), { status: 400, code });
    if (typeof a.envelope !== 'string' || a.envelope.length < 100 || a.envelope.length > MAX_ENVELOPE_CHARS) throw fail('Bad locked message');
    let bytes: Uint8Array;
    let p;
    try {
        bytes = fromB64url(a.envelope);
        p = parseEnvelope(bytes);
    } catch {
        throw fail('Bad locked message');
    }
    const h = p.header;
    if (h.network !== net(env)) throw fail('Locked message is for another network');
    if (h.chatId !== a.chatId) throw fail('Locked message is for another chat');
    if (h.from !== a.from || h.to !== a.to) throw fail('Locked message names the wrong people');
    if (!(await C.ed25519Verify(p.outerSig, outerSignedBytes(p), h.senderDevice))) throw fail('Locked message signature is wrong');
    const device = b64url(h.senderDevice);
    const [mine, theirs] = await Promise.all([loadLog(env, a.from), loadLog(env, a.to)]);
    const d = mine.state.devices.get(device);
    if (!d || d.removed || d.expires <= a.at) throw fail('This device is not active for locked chat. Open Devices and set it up again.', 'locked-device');
    if (!theirs.state.account) throw fail('The other person has not set up locked chat yet', 'locked-waiting');
    if (!mine.state.account) throw fail('Set up locked chat on this device first', 'locked-device');
    // A removed device could still open the current account key: wait for the new one (item 61).
    if (mine.state.account.stale || theirs.state.account.stale) {
        throw Object.assign(new Error('A device was removed, so a chat key is being renewed. Try again in a moment.'), { status: 409, code: 'locked-keys-changed' });
    }
    const sealedTo = new Set(p.seals.map((x) => b64url(x.accountPk)));
    if (!sealedTo.has(theirs.state.account.pk) || !sealedTo.has(mine.state.account.pk)) {
        throw Object.assign(new Error('Security keys changed while sending. Check the new keys, then send again.'), { status: 409, code: 'locked-keys-changed' });
    }
    if (a.lastCounter !== null && h.counter <= a.lastCounter) throw fail('This locked message was already sent (or is out of order)', 'locked-replay');
    return { device, counter: h.counter, msgId: hex(h.msgId) };
}

/** A signed "read up to" note from one device: { v, chat, wallet, device, seen: [hashes], time }. */
export async function checkAck(env: KeysEnv, a: { ack: unknown; sig: unknown; chatId: string; wallet: string; at: number }) {
    const fail = (m: string) => Object.assign(new Error(m), { status: 400, code: 'locked-bad' });
    if (typeof a.ack !== 'string' || a.ack.length > MAX_ACK_CHARS || typeof a.sig !== 'string') throw fail('Bad read receipt');
    let o: any;
    try { o = JSON.parse(a.ack); } catch { throw fail('Bad read receipt'); }
    if (!o || canonical(o) !== a.ack || o.v !== 1 || o.chat !== a.chatId || o.wallet !== a.wallet || typeof o.device !== 'string'
        || !Array.isArray(o.seen) || o.seen.length > 8 || o.seen.some((x: unknown) => typeof x !== 'string' || !KEY32_RE.test(x))
        || !Number.isSafeInteger(o.time)) throw fail('Bad read receipt');
    const { state } = await loadLog(env, a.wallet);
    const d = state.devices.get(o.device);
    if (!d || d.removed || d.expires <= a.at) throw fail('This device is not active for locked chat');
    let ok = false;
    try { ok = await C.ed25519Verify(fromB64url(a.sig), ackSignedBytes(a.ack), fromB64url(o.device)); } catch { ok = false; }
    if (!ok) throw fail('Read receipt signature is wrong');
    return { device: o.device as string };
}

// ---------- verifiable scam reports (item 63) ----------

export const REPORT_MAX_MESSAGES = 200;
export const REPORT_MAX_CHARS = 400_000;

export type ReportRow = { seq: number; from_wallet: string; ciphertext: string; created_at: number };
export type ReportItem = { seq: number; text: string; kind: number; innerSig: string } | { seq: number; unreadable: true };
export type CheckedReportItem = { seq: number; from: string; device: string; counter: number; at: number; text: string; unreadable?: true;
    /** Labels for the reviewer, never a reason to drop signed text (item 67 review, C2): the sender's device was
     *  removed or expired when the server stored the row, or was removed in the log later (with the log time). */
    deviceNote?: 'removed-then' | 'expired-then'; removedLater?: number };

/**
 * Check what a reporter shows Twinseal from a locked chat. For every message in the range:
 *  - it is the stored locked message with that number in THIS chat (the header comes from what the
 *    server stored, never from the reporter),
 *  - the text matches the sender device's own signature inside the message,
 *  - that device was active in the sender's key log when the message arrived.
 * And the range is closed: every locked message between the first and the last is included. A message the
 * reporter's device could not open goes along as { seq, unreadable: true }: it keeps the range closed and is
 * stored as "could not be opened", never as text (item 67 review, D3: one unopenable message used to block
 * reporting everything before it). At least one message must be readable.
 * This proves who wrote the shown messages, not that nothing else was said elsewhere.
 * `rows` = every locked row of the chat with seq in [min, max], from the database.
 */
export async function checkLockedReport(env: KeysEnv, a: { chatId: string; items: unknown; rows: ReportRow[] }): Promise<{ items: CheckedReportItem[]; counterGaps: number }> {
    const fail = (m: string) => Object.assign(new Error(m), { status: 400, code: 'report-bad' });
    if (!Array.isArray(a.items) || a.items.length < 1 || a.items.length > REPORT_MAX_MESSAGES) throw fail(`A report holds 1 to ${REPORT_MAX_MESSAGES} messages`);
    let chars = 0;
    const items: ReportItem[] = a.items.map((x: any) => {
        if (x && x.unreadable === true && Number.isSafeInteger(x.seq) && Object.keys(x).length === 2) return { seq: x.seq, unreadable: true as const };
        if (!x || !Number.isSafeInteger(x.seq) || typeof x.text !== 'string' || x.kind !== KIND_TEXT || typeof x.innerSig !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(x.innerSig)) throw fail('Bad report');
        chars += x.text.length;
        return { seq: x.seq, text: x.text, kind: x.kind, innerSig: x.innerSig };
    });
    if (chars > REPORT_MAX_CHARS) throw fail('Report is too long. Report fewer messages.');
    if (items.every((x) => 'unreadable' in x)) throw fail('Bad report');
    items.sort((x, y) => x.seq - y.seq);
    for (let i = 1; i < items.length; i++) if (items[i].seq === items[i - 1].seq) throw fail('Bad report');
    const lo = items[0].seq, hi = items[items.length - 1].seq;
    const rows = a.rows.filter((r) => r.seq >= lo && r.seq <= hi).sort((x, y) => x.seq - y.seq);
    if (rows.length !== items.length || rows.some((r, i) => r.seq !== items[i].seq)) {
        throw fail('The report leaves out locked messages in the middle. Report a whole stretch of the chat.');
    }
    const logs = new Map<string, { entries: StoredEntry[] }>();
    const out: CheckedReportItem[] = [];
    const lastCounter = new Map<string, number>();
    const states = new Map<string, LogState>();
    let counterGaps = 0;
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i], it = items[i];
        let p;
        try { p = parseEnvelope(fromB64url(row.ciphertext)); } catch { throw fail(`Message ${row.seq} is damaged`); }
        const h = p.header;
        if (h.chatId !== a.chatId || h.network !== net(env) || h.from !== row.from_wallet) throw fail(`Message ${row.seq} does not belong here`);
        if ('unreadable' in it) {
            // Kept in the record as a gap: who sent it and when, but no text (nothing to check it against).
            const gd = b64url(h.senderDevice);
            const gp = lastCounter.get(gd);
            if (gp !== undefined && h.counter !== gp + 1) counterGaps++;
            lastCounter.set(gd, h.counter);
            out.push({ seq: row.seq, from: row.from_wallet, device: gd, counter: h.counter, at: row.created_at, text: '', unreadable: true });
            continue;
        }
        let ok = false;
        try { ok = await C.ed25519Verify(fromB64url(it.innerSig), innerSignedBytes(p.headerBytes, it.kind, it.text), h.senderDevice); } catch { ok = false; }
        if (!ok) throw fail(`Message ${row.seq}: the text does not match what the sender signed`);
        // the device must have been active in the sender's key log at the time the message arrived
        if (!logs.has(row.from_wallet)) {
            const { rows: lr } = await loadLog(env, row.from_wallet);
            logs.set(row.from_wallet, { entries: lr.map((r) => ({ entry: r.entry, auth: JSON.parse(r.auth), at: r.at, hash: r.hash })) });
        }
        const upTo = logs.get(row.from_wallet)!.entries.filter((e) => e.at <= row.created_at);
        const memoKey = `${row.from_wallet}:${upTo.length}`;
        if (!states.has(memoKey)) states.set(memoKey, await replayLog(net(env), row.from_wallet, upTo, C, trustStored));
        const state = states.get(memoKey)!;
        const device = b64url(h.senderDevice);
        const d = state.devices.get(device);
        // A device that was never in the sender's log by then can't have written it. A removed or expired one
        // did sign it: the text stays in the report with a label, so removing a device can't pull a scammer's
        // words out of a report (item 67 review, C2/E3).
        if (!d) throw fail(`Message ${row.seq} came from a device that was not in the sender's keys then`);
        const fullKey = `${row.from_wallet}:all`;
        if (!states.has(fullKey)) states.set(fullKey, await replayLog(net(env), row.from_wallet, logs.get(row.from_wallet)!.entries, C, trustStored));
        const later = states.get(fullKey)!.devices.get(device);
        const prev = lastCounter.get(device);
        if (prev !== undefined && h.counter !== prev + 1) counterGaps++;
        lastCounter.set(device, h.counter);
        out.push({ seq: row.seq, from: row.from_wallet, device, counter: h.counter, at: row.created_at, text: it.text,
            ...(d.removed ? { deviceNote: 'removed-then' as const } : d.expires <= row.created_at ? { deviceNote: 'expired-then' as const } : {}),
            ...(!d.removed && later?.removed && later.removedAt !== undefined ? { removedLater: later.removedAt } : {}) });
    }
    return { items: out, counterGaps };
}
