// End-to-end encrypted deal chat: one locked chat on one device (item 60, design parts 5-9).
//
// Sending:  fetch the other person's key log fresh and check it (peer.ts) before EVERY send; stop with a
//           visible warning if that fails or goes back. Seal to both people's newest account keys.
//           Each device's counter only goes up (stored on the device).
// Receiving: open each message with one of this person's account keys, check the sender's device is in
//           the sender's key log, flag a replayed message (same id twice) or an out-of-order one
//           (counter not higher than before from that device).
// Message graph: every message lists the newest messages its writer had seen, so two devices can write
//           at once, and a message the server held back shows up as "missing" when a later message or a
//           signed read receipt refers to it.
// First contact: if the other person has no locked-chat keys yet, the text waits on THIS phone
//           (encrypted in the device vault) and the server only tells them someone is waiting. When
//           their first device appears, the waiting text is sealed and sent unchanged.
// Suggest a price stays a typed text inside the lock ("Proposal: 12.5 GRAM, valid 24h"), parsed by
//           chatCore.ts as before; link and address warnings are computed here on the phone.

import { AccountKey, Network, OpenedMessage, e2eeReady, fromB64, openMessage, parseEnvelope, sealMessage, toB64 } from './core';
import { ackSignedBytes } from './envelope';
import { CryptoFns, KEY32_RE, LogState, StoredEntry, b64url, canonical, fromB64url, parseEntry } from './keylog';
import { messageFlags } from './flags';
import { CheckResult, Notice, PeerCheckError, PeerEnv, Pin, REVOCATION_CACHE_MS, checkPeerLog } from './peer';
import type { DeviceHandle } from './keystore';
import { scanRevocations } from './revoke';
import type { RootChecker } from './rootcheck';
import { KeyRootError, RootState } from './keyroot';

export type ServerLockedRow = { id: string; seq: number; mine: boolean; envelope: string; at: number };
export type ServerAck = { mine: boolean; ack: string; sig: string; at: number };
export type KeyLogReply = { entries: StoredEntry[]; head: string | null; seq: number };

/** What the session needs from the chat server (chatCore wraps the real HTTP calls). */
export type Transport = {
    keyLog(wallet: string): Promise<KeyLogReply>;
    send(chatId: string, envelope: string): Promise<{ seq: number; at: number }>;
    ack(chatId: string, ack: string, sig: string): Promise<void>;
    wait(chatId: string): Promise<void>;
};

/** Small encrypted store on this device (DeviceStorage / IndexedDB through the device vault). */
export type DeviceStore = {
    get(key: string): Promise<string | null>;
    set(key: string, value: string): Promise<void>;
};

export type LockedMessage = {
    seq: number;
    mine: boolean;
    text: string;
    at: number;
    hash: string;
    device: string;
    hasLink: boolean;
    hasAddress: boolean;
    flags: ('replayed' | 'out-of-order' | 'removed-device' | 'after-removal' | 'seen-time-unknown')[];
    /** When its device was removed (seconds), for the 'after-removal' label. */
    removedAt?: number;
};

/** How many first-seen times one chat keeps (oldest dropped first). */
export const SEEN_CAP = 5000;
type SeenBook = { created: number; m: Record<string, number> };

export type ReceiveResult = {
    messages: LockedMessage[];
    /** Messages that could not be opened or checked: shown as a warning row, never as text. */
    problems: { seq: number; reason: string }[];
    /** Hashes other messages or read receipts point to, that never arrived. */
    missing: string[];
};

export type SessionOpts = {
    net: Network;
    chatId: string;
    me: string;     // my wallet (raw)
    peer: string;   // the other wallet (raw)
    device: DeviceHandle;
    myLog: () => Promise<LogState>;     // my own checked key log
    accountKeys: AccountKey[];          // every account key generation this device can open, newest first
    /** Read them again (item 66 phone test: a device joined while this chat was open and the key moved on). */
    reloadAccountKeys?: () => Promise<AccountKey[]>;
    transport: Transport;
    peerEnv: PeerEnv;
    store: DeviceStore;
    now?: () => number;                 // seconds
    root?: RootChecker;                 // the daily key check on TON (item 62); off when not set up yet
};

export class LockedChat {
    private known = new Set<string>();     // message hashes received or sent (b64url)
    private reportable = new Set<string>(); // hashes receive() accepted: opened, signed, from a device in the sender's log
    private heads = new Set<string>();     // newest messages nobody has referred to yet
    private referenced = new Set<string>();
    private ids = new Set<string>();       // message ids seen (replay check)
    private lastCounter = new Map<string, number>();
    private peerState: LogState | null = null;
    notices: Notice[] = [];
    /** Result of the last daily key check (item 62): 'warn' shows a line, 'block' stops sending. */
    rootState: RootState = { level: 'off', root: null };

    constructor(private o: SessionOpts) {}

    private now() { return (this.o.now ?? (() => Math.floor(Date.now() / 1000)))(); }
    private pinKey() { return `pin:${this.o.net}:${this.o.peer}`; }
    private counterKey() { return `ctr:${this.o.chatId}:${b64url(this.o.device.signer.signPk)}`; }
    private outboxKey() { return `outbox:${this.o.chatId}`; }
    private sendingKey() { return `outbox-sending:${this.o.chatId}`; }
    private seenKey() { return `seen:${this.o.chatId}`; }
    private seen: SeenBook | null = null;
    private seenDirty = false;
    /** This app's own record of when it first saw each message (item 67 review, H1/A2). Never from the server. */
    private async seenBook(): Promise<SeenBook> {
        if (this.seen) return this.seen;
        let book: SeenBook | null = null;
        try {
            const raw = await this.o.store.get(this.seenKey());
            const v = raw ? JSON.parse(raw) : null;
            if (v && typeof v.created === 'number' && v.m && typeof v.m === 'object') book = v;
        } catch { /* broken record: start again, everything counts as "time unknown" */ }
        if (!book) { book = { created: this.now(), m: {} }; this.seenDirty = true; }
        this.seen = book;
        return book;
    }
    private async saveSeen() {
        if (!this.seen || !this.seenDirty) return;
        const keys = Object.keys(this.seen.m);
        if (keys.length > SEEN_CAP) {
            keys.sort((a, b) => this.seen!.m[a] - this.seen!.m[b]);
            for (const k of keys.slice(0, keys.length - SEEN_CAP)) delete this.seen.m[k];
        }
        await this.o.store.set(this.seenKey(), JSON.stringify(this.seen));
        this.seenDirty = false;
    }
    /** Waiting texts that may already have gone out (the app closed while sending one): shown, never resent silently (N4). */
    uncertain: string[] = [];

    /** Fetch and check the other person's keys. Throws PeerCheckError (shown to the person) on any problem. */
    async checkPeer(): Promise<CheckResult | null> {
        const reply = await this.o.transport.keyLog(this.o.peer);
        const rawPin = await this.o.store.get(this.pinKey());
        const pin: Pin | null = rawPin ? JSON.parse(rawPin) : null;
        if (!reply.entries.length) {
            if (pin) throw new PeerCheckError("This person's security keys disappeared. Chat stopped for safety.", 'rollback');
            return null; // they never set up locked chat
        }
        // Devices the other person removed ON-CHAIN (item 61), read from two public providers.
        let revoked: Map<string, number> | undefined;
        if (this.o.peerEnv.revokeAddress) {
            const since = Math.max(0, (reply.entries[0]?.at ?? 0) - 86400);
            const cache = this.o.peerEnv.revocationCache;
            const hit = cache?.get(this.o.peer);
            const nowMs = this.now() * 1000;
            try {
                if (hit && hit.since <= since && nowMs - hit.at < REVOCATION_CACHE_MS && nowMs >= hit.at) revoked = hit.removed;
                else {
                    revoked = await scanRevocations(this.o.peerEnv.fetch, this.o.peerEnv.providers, this.o.peer, this.o.peerEnv.revokeAddress, since);
                    cache?.set(this.o.peer, { at: nowMs, since, removed: revoked });
                }
            } catch (e) {
                throw new PeerCheckError(e instanceof Error ? e.message : "Can't check removed devices right now.", 'unavailable');
            }
        }
        const r = await checkPeerLog(this.o.peerEnv, this.o.net, this.o.peer, reply.entries, pin, this.now(), revoked);
        await this.o.store.set(this.pinKey(), JSON.stringify(r.pin));
        this.peerState = r.state;
        this.notices.push(...r.notices);
        if (this.o.root) {
            const mine = await this.o.transport.keyLog(this.o.me);
            try {
                this.rootState = await this.o.root.check([
                { wallet: this.o.me, entries: mine.entries, who: 'mine' },
                { wallet: this.o.peer, entries: reply.entries, who: 'theirs' },
                ]);
            } catch (e) {
                if (e instanceof KeyRootError) throw new PeerCheckError(e.message, e.kind === 'unavailable' ? 'unavailable' : e.kind === 'rollback' ? 'rollback' : 'root-mismatch');
                throw e;
            }
        }
        return r;
    }

    private queue: Promise<unknown> = Promise.resolve();
    /**
     * One send or flush at a time for this chat on this device (item 67 H10/N4): two sends at once could take the
     * same counter (the server then refuses one), and two tabs flushing could send a waiting text twice. Across tabs
     * the browser's Web Locks are used when it has them.
     */
    private serial<T>(fn: () => Promise<T>): Promise<T> {
        const locks = (globalThis as any).navigator?.locks;
        const run = () => (locks?.request ? locks.request(`twinseal-locked:${this.o.chatId}`, fn) as Promise<T> : fn());
        const p = this.queue.then(run, run);
        this.queue = p.catch(() => undefined);
        return p;
    }

    private async nextCounter(): Promise<number> {
        const cur = Number((await this.o.store.get(this.counterKey())) ?? '0') || 0;
        const next = cur + 1;
        await this.o.store.set(this.counterKey(), String(next)); // saved BEFORE use: a crash can skip a number, never repeat one
        return next;
    }

    /** Send one text. Returns 'waiting' when the other person has no locked-chat keys yet (the text waits on this phone). */
    send(text: string): Promise<{ state: 'sent'; seq: number; envelope: string } | { state: 'waiting' }> {
        return this.serial(() => this.sendNow(text));
    }
    private async sendNow(text: string): Promise<{ state: 'sent'; seq: number; envelope: string } | { state: 'waiting' }> {
        await e2eeReady();
        const peer = await this.checkPeer();
        if (this.rootState.level === 'block') throw new PeerCheckError(this.rootState.text ?? 'Sending is paused for safety.', 'root-stale');
        // No keys yet, or their newest key can still be opened by a device they removed: the text waits on
        // this phone (encrypted) until their new key is ready (item 61).
        if (!peer || !peer.state.account || peer.state.account.stale) {
            const box = await this.outbox();
            box.push(text);
            await this.saveOutbox(box);
            await this.o.transport.wait(this.o.chatId);
            return { state: 'waiting' };
        }
        return this.sealAndSend(text, peer.state);
    }

    private async sealAndSend(text: string, peer: LogState, beforeSend?: () => Promise<void>): Promise<{ state: 'sent'; seq: number; envelope: string }> {
        // Every way out (a new text AND waiting texts) stops while the daily check is too old (item 67 review, P4-X1).
        if (this.rootState.level === 'block') throw new PeerCheckError(this.rootState.text ?? 'Sending is paused for safety.', 'root-stale');
        const mine = await this.o.myLog();
        if (!mine.account) throw new PeerCheckError('Set up locked chat on this device first.', 'invalid');
        if (mine.account.stale) throw new PeerCheckError('A device was removed, so your chat key is being renewed. Close and reopen this chat, then send again.', 'invalid');
        const myDev = mine.devices.get(b64url(this.o.device.signer.signPk));
        if (!myDev || myDev.removed || myDev.expires <= this.now()) throw new PeerCheckError('This device is not active for locked chat. Open Devices.', 'invalid');
        const counter = await this.nextCounter();
        const hexToBytes = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
        const { envelope, hash } = await sealMessage({
            header: {
                network: this.o.net, chatId: this.o.chatId, from: this.o.me, to: this.o.peer, counter, time: Date.now(),
                seen: [...this.heads].slice(-8).map(fromB64url), fromHead: hexToBytes(mine.head), toHead: hexToBytes(peer.head),
            },
            text,
            signer: this.o.device.signer,
            recipients: [fromB64url(mine.account.pk), fromB64url(peer.account!.pk)],
        });
        const env64 = toB64(envelope);
        if (beforeSend) await beforeSend();
        const r = await this.o.transport.send(this.o.chatId, env64);
        this.addToGraph(b64url(hash), []);
        // The envelope goes back too, so the screen can tell its own row from one the server swapped in
        // at the same seq (item 67 review, parts 10-11 debate A1).
        return { state: 'sent', seq: r.seq, envelope: env64 };
    }

    private async outbox(): Promise<string[]> {
        const raw = await this.o.store.get(this.outboxKey());
        return raw ? JSON.parse(raw) : [];
    }
    private async saveOutbox(box: string[]) { await this.o.store.set(this.outboxKey(), JSON.stringify(box)); }

    /** Texts waiting for the other person's first device. */
    async waiting(): Promise<string[]> { return this.outbox(); }

    /** If the other person now has keys, send every waiting text, in order, unchanged. Returns how many went. */
    flushWaiting(): Promise<number> { return this.serial(() => this.flushNow()); }
    private async flushNow(): Promise<number> {
        const box = await this.outbox();
        if (!box.length) return 0;
        const peer = await this.checkPeer();
        if (!peer || !peer.state.account || peer.state.account.stale) return 0;
        // A text marked "sending" that is still first in the box: the app stopped between sending and saving.
        // It may have gone out, so it is NOT sent again; the person is told and decides (item 67 review, N4).
        const was = await this.o.store.get(this.sendingKey());
        if (was && box.length && box[0] === was) {
            this.uncertain.push(box.shift()!);
            await this.saveOutbox(box);
        }
        if (was) await this.o.store.set(this.sendingKey(), '');
        let sent = 0;
        while (box.length) {
            // Marked just before it leaves: a stop BEFORE this (e.g. the daily check is too old) is not a maybe-sent.
            try {
                await this.sealAndSend(box[0], peer.state, () => this.o.store.set(this.sendingKey(), box[0]));
            } catch (e: any) {
                // The server answered and refused it (a 4xx): it surely didn't go out, so it stays a normal waiting
                // text, not a maybe-sent one (round 2, Perplexity). No answer at all stays a maybe-sent.
                const status = Number(e?.status);
                if (status >= 400 && status < 500) await this.o.store.set(this.sendingKey(), '');
                throw e;
            }
            box.shift();
            sent++;
            await this.saveOutbox(box);
            await this.o.store.set(this.sendingKey(), '');
        }
        return sent;
    }

    private addToGraph(hash: string, seen: string[]) {
        this.known.add(hash);
        for (const s of seen) { this.referenced.add(s); this.heads.delete(s); }
        if (!this.referenced.has(hash)) this.heads.add(hash);
    }

    /** Open and check the locked rows the server gave (in server order). */
    async receive(rows: ServerLockedRow[]): Promise<ReceiveResult> {
        await e2eeReady();
        const mine = await this.o.myLog();
        if (!this.peerState && rows.some((r) => !r.mine)) await this.checkPeer();
        const out: ReceiveResult = { messages: [], problems: [], missing: [] };
        let refreshed = false, keysReloaded = false;
        const seen = await this.seenBook();
        for (const row of rows) {
            let opened: OpenedMessage | null = null;
            let reason = 'could not be opened';
            try {
                const bytes = fromB64(row.envelope);
                const p = parseEnvelope(bytes);
                const find = () => this.o.accountKeys.find((k) => p.seals.some((s) => b64url(s.accountPk) === b64url(k.pk)));
                let acc = find();
                if (!acc && this.o.reloadAccountKeys && !keysReloaded) {
                    keysReloaded = true;
                    this.o.accountKeys = await this.o.reloadAccountKeys();
                    acc = find();
                }
                if (!acc) throw new Error('not sealed to any of your keys');
                opened = openMessage(bytes, acc, { network: this.o.net, chatId: this.o.chatId, wallets: [this.o.me, this.o.peer] });
            } catch (e: any) {
                reason = e?.message ?? reason;
            }
            if (!opened) { out.problems.push({ seq: row.seq, reason }); continue; }
            const h = opened.header;
            const fromMe = h.from === this.o.me;
            if (fromMe !== row.mine) { out.problems.push({ seq: row.seq, reason: 'sender does not match' }); continue; }
            const device = b64url(h.senderDevice);
            let ds = (fromMe ? mine : this.peerState)?.devices.get(device);
            // The other person may have added a device since we last read their keys (item 66 phone test:
            // their new PC wrote while this chat was open). Read their keys again, once, with every check.
            if (!ds && !fromMe && !refreshed) {
                refreshed = true;
                await this.checkPeer();
                ds = this.peerState?.devices.get(device);
            }
            if (!ds) { out.problems.push({ seq: row.seq, reason: 'sent from a device that is not in their security keys' }); continue; }
            const flags: LockedMessage['flags'] = [];
            if (ds.removed) flags.push('removed-device');
            const id = toB64(h.msgId);
            if (this.ids.has(id)) { flags.push('replayed'); } else this.ids.add(id);
            const last = this.lastCounter.get(device) ?? 0;
            if (h.counter <= last) flags.push('out-of-order');
            else this.lastCounter.set(device, h.counter);
            const hash = b64url(opened.hash);
            if (flags.includes('replayed')) { out.problems.push({ seq: row.seq, reason: 'this message was sent again (replayed)' }); continue; }
            this.addToGraph(hash, h.seen.map(b64url));
            // Every message this device opened and checked goes into a report WITH its text, also from a device
            // that was removed later: Twinseal labels those, so a scammer can't pull his words out of a report by
            // removing his device (item 67 review, C2; replaces the N3 rule).
            this.reportable.add(hash);
            // First seen by THIS app (H1/A2): a message from a removed device that this app first saw after the
            // removal is collapsed and labelled, never shown as normal text and never used for deal actions.
            let first = seen.m[hash];
            if (first === undefined) { first = this.now(); seen.m[hash] = first; this.seenDirty = true; }
            let removedAt: number | undefined;
            if (ds.removed && ds.removedAt !== undefined) {
                removedAt = ds.removedAt;
                if (first > ds.removedAt) {
                    flags.push('after-removal');
                    // This app's record started after the removal and the message was in its first load: it can't
                    // tell whether the message came before the removal (fresh install).
                    if (seen.created > ds.removedAt && first <= seen.created + 60) flags.push('seen-time-unknown');
                }
            }
            out.messages.push({ seq: row.seq, mine: fromMe, text: opened.text, at: row.at, hash, device, ...messageFlags(opened.text), flags, ...(removedAt !== undefined ? { removedAt } : {}) });
        }
        await this.saveSeen();
        out.missing = this.missingNow();
        return out;
    }

    /** Has this device received or sent the message with this hash? */
    knows(hash: string): boolean { return this.known.has(hash); }

    /** Messages that later messages point to but that never reached this device. */
    missingNow(): string[] {
        return [...this.referenced].filter((x) => !this.known.has(x));
    }

    /**
     * For a scam report (item 63): open these rows again and return what the reporter will show
     * Twinseal: the text, plus the sender's own signature over it. No side effects on this session.
     * Rows this device can't open, or that receive() did not accept (bad signature, unknown device, replay),
     * are left out; the report marks them as gaps.
     */
    async reveal(rows: ServerLockedRow[]): Promise<{ seq: number; text: string; kind: number; innerSig: string }[]> {
        await e2eeReady();
        const out: { seq: number; text: string; kind: number; innerSig: string }[] = [];
        for (const row of rows) {
            try {
                const bytes = fromB64(row.envelope);
                const p = parseEnvelope(bytes);
                const acc = this.o.accountKeys.find((k) => p.seals.some((s) => b64url(s.accountPk) === b64url(k.pk)));
                if (!acc) continue;
                const o = openMessage(bytes, acc, { network: this.o.net, chatId: this.o.chatId, wallets: [this.o.me, this.o.peer] });
                if (!this.reportable.has(b64url(o.hash))) continue; // goes as a marked gap instead
                out.push({ seq: row.seq, text: o.text, kind: o.kind, innerSig: b64url(o.innerSig) });
            } catch { /* not readable here */ }
        }
        return out;
    }

    /** A signed read receipt: "this device has seen these newest messages". */
    async makeAck(): Promise<{ ack: string; sig: string }> {
        const ack = canonical({ v: 1, chat: this.o.chatId, wallet: this.o.me, device: b64url(this.o.device.signer.signPk), seen: [...this.heads].slice(-8), time: this.now() });
        const sig = await this.o.device.signer.signRaw(ackSignedBytes(ack));
        return { ack, sig: b64url(sig) };
    }

    async sendAck(): Promise<void> {
        const { ack, sig } = await this.makeAck();
        await this.o.transport.ack(this.o.chatId, ack, sig);
    }

    /**
     * Check the other side's read receipts: signed by one of their devices, and every message they say
     * they saw must be one we know. Returns hashes they saw that never reached us (held back by the server).
     */
    async checkAcks(acks: ServerAck[], c: CryptoFns): Promise<{ missing: string[]; bad: number }> {
        const missing = new Set<string>();
        let bad = 0;
        for (const a of acks) {
            if (a.mine) continue;
            let o: any;
            try { o = JSON.parse(a.ack); } catch { bad++; continue; }
            const d = this.peerState?.devices.get(o?.device);
            if (!d || o.chat !== this.o.chatId || o.wallet !== this.o.peer) { bad++; continue; }
            // Shape first (item 67 review, F14): a list of up to 8 message hashes, nothing else.
            if (!Array.isArray(o.seen) || o.seen.length > 8 || !o.seen.every((h: unknown) => typeof h === 'string' && KEY32_RE.test(h))) { bad++; continue; }
            let ok = false;
            try { ok = await c.ed25519Verify(fromB64url(a.sig), ackSignedBytes(a.ack), fromB64url(o.device)); } catch { ok = false; }
            if (!ok) { bad++; continue; }
            for (const h of o.seen as string[]) if (!this.known.has(h)) missing.add(h);
        }
        return { missing: [...missing], bad };
    }
}

/**
 * Every account key generation this device can open, newest first: the generations sealed to this
 * device, plus older ones carried in a newer generation's history (so a device added later can read
 * messages from before it joined, item 61).
 */
export async function accountKeysFor(entries: StoredEntry[], device: DeviceHandle): Promise<AccountKey[]> {
    const s = await e2eeReady();
    const me = b64url(device.signer.signPk);
    const byGen = new Map<number, AccountKey>();
    for (const se of entries) {
        const e = parseEntry(se.entry);
        if (e.type !== 'account') continue;
        const a = e.account!;
        const seal = a.seals.find((x) => x.device === me);
        if (!seal) continue;
        let sk: Uint8Array;
        try { sk = await device.openSeal(fromB64url(seal.box)); } catch { continue; }
        const pk = fromB64url(a.pk);
        // The opened secret must really make the published key (item 67 review, M6/F15): a broken rotation from
        // another device is not used (messages sealed to it show as not readable here, never as wrong text).
        if (sk.length !== 32 || b64url(s.crypto_scalarmult_base(sk)) !== a.pk) continue;
        byGen.set(a.gen, { pk, sk });
        if (a.history) {
            try {
                const list = JSON.parse(new TextDecoder().decode(s.crypto_box_seal_open(fromB64url(a.history), pk, sk)));
                for (const h of list) {
                    if (!byGen.has(h.gen)) {
                        const hk = { pk: fromB64url(h.pk), sk: fromB64url(h.sk) };
                        // only keep a pair whose secret really makes its public key
                        if (b64url(s.crypto_scalarmult_base(hk.sk)) === h.pk) byGen.set(h.gen, hk);
                    }
                }
            } catch { /* history unreadable: older messages show as "not made for this device" */ }
        }
    }
    return [...byGen.entries()].sort((x, y) => y[0] - x[0]).map(([, k]) => k);
}
