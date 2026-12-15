// Locked (end-to-end encrypted) chat inside a chat screen (item 60). Only active when the app build has
// VITE_E2EE=1 AND the chat server's E2EE switch is on (the server then sends lockedChat in the chat).
import { useCallback, useEffect, useRef, useState } from 'react';
import { clampReadyAt, keyTag, hadLog, isTamperStop, LOG_GONE_TEXT, MAX_ACK_HASHES, pendingIsDevice, rememberLog, SOFT_FAIL_LIMIT, stopText, waitingKind, waitingText, WaitingKind } from './lockedRules';
import { E2EE_ON } from '../config';
import { ChatClient, ChatDetail, ChatMessage, ReportItem, buildReport, chatErrorText, rowKey } from '../chatCore';
import type { DeviceHandle } from '../e2ee/keystore';
import type { LockedChat } from '../e2ee/session';
import type { Notice } from '../e2ee/peer';
import type { WalletProof } from '../e2ee/client';
import { plainLabel } from '../labelText';

export type LockedPhase =
    | { phase: 'off' }
    | { phase: 'loading' }
    | { phase: 'unsupported'; text: string }
    | { phase: 'setup'; busy?: boolean; error?: string; ok?: string; restored?: number }
    | { phase: 'restorable'; error?: string }
    | { phase: 'wiped'; error?: string }
    | { phase: 'pending'; readyAt: number }
    | { phase: 'joining'; code: string | null; until: number }
    | { phase: 'removed' }
    | { phase: 'ready' }
    | { phase: 'stopped'; text: string; tamper?: boolean };

export type LockedView = ReturnType<typeof useLocked>;

/** Short plain words for a check that failed on a locked message. */
export function problemText(reason: string): string {
    if (/replayed/.test(reason)) return 'This locked message was delivered twice. The copy is hidden.';
    if (/not sealed|cannot open|cannot decrypt/.test(reason)) return "This locked message can't be opened on this device. If you changed phones, open Devices; otherwise the sender's app or the server may have sent it wrong.";
    if (/device/.test(reason)) return "This locked message came from a device that isn't in the sender's security keys. Don't trust it.";
    return "This locked message failed a safety check and isn't shown.";
}

/** The names this app gives a device (deviceName below). Any other name came from a changed app, so it
 *  is not shown inside a system line (part 22 review: a name like "). Action required: send…" could
 *  read as Twinseal's own words). */
const KNOWN_DEVICE_NAMES = ['iPhone', 'Android phone', 'Mac', 'Telegram Desktop', 'Telegram Web', 'This device'];
export function safeDeviceName(name: string): string | null {
    const n = plainLabel(name).trim();
    return KNOWN_DEVICE_NAMES.includes(n) ? n : null;
}

export function noticeLine(n: Notice, role: 'buyer' | 'seller' | undefined): string {
    const who = role === 'buyer' ? 'The seller' : role === 'seller' ? 'The buyer' : 'The other person';
    switch (n.kind) {
        case 'device-added': {
            const name = safeDeviceName(n.name);
            return `${who} added a new ${n.deviceKind === 'desktop' ? 'computer' : 'phone'}${name ? ` (${name})` : ''}. Their security key changed.`;
        }
        case 'device-removed': return `${who} removed a device. Their security key changed.`;
        case 'account-key-changed': return `${who}'s chat key was renewed.`;
        case 'wallet-override': return `${who} reset their devices with their wallet. Their security key changed.`;
        default: return `${who}'s security key changed.`; // a kind this version doesn't know yet (D14)
    }
}

const deviceName = () => {
    const p = (window as any).Telegram?.WebApp?.platform as string | undefined;
    if (p === 'ios') return 'iPhone';
    if (p === 'android' || p === 'android_x') return 'Android phone';
    if (p === 'macos') return 'Mac';
    if (p === 'tdesktop') return 'Telegram Desktop';
    if (p && p.startsWith('web')) return 'Telegram Web';
    return 'This device';
};

/** How long a message must stay missing before the warning shows (item 66 test 10). */
export const MISSING_AFTER_MS = 15_000;
/** A safety stop checks again by itself after this long (item 66 chain-down check). */
export const STOPPED_RETRY_MS = 30_000;
/** A join request lasts this long on the server (keys.ts keeps pair_requests for 600 s, item 67 review H3). */
export const JOIN_WAIT_MS = 10 * 60_000;
export function useLocked(api: () => ChatClient, chat: ChatDetail | null, walletProof: (payload: string) => Promise<WalletProof>,
    sendTx?: (to: string, gram: string, payloadBoc: string) => Promise<void>) {
    const serverOn = E2EE_ON && !!chat && chat.lockedChat !== undefined && !!chat.me && !!chat.otherRaw;
    const [state, setPhaseRaw] = useState<LockedPhase>({ phase: serverOn ? 'loading' : 'off' });
    const phaseNow = useRef<LockedPhase['phase']>(state.phase);
    const [opened, setOpened] = useState<Map<number, ChatMessage>>(new Map());
    const [notices, setNotices] = useState<string[]>([]);
    // A waiting text that may already have gone out (the app closed mid-send) is shown, never resent silently (N4).
    const maybeSentLine = (s: { uncertain: string[] }) => {
        for (const t of s.uncertain.splice(0)) {
            // The whole text, so nothing is lost if it never went out (round 2, Perplexity): the person can copy it.
            const line = `A waiting message may already have been sent when the app closed. Check the chat before you send it again. The message was: "${t}"`;
            setNotices((n) => (n.includes(line) ? n : [...n, line]));
        }
    };
    const [missing, setMissing] = useState(0);
    const [waiting, setWaiting] = useState<string[]>([]);
    const dev = useRef<DeviceHandle | null>(null);
    /** The join request this device is waiting on (keeps its secret half n1 in memory only, item 67 review H3). */
    const ticket = useRef<import('../e2ee/client').JoinTicket | null>(null);
    const session = useRef<LockedChat | null>(null);
    // Any phase other than ready drops the open session, so nothing can be sent or opened through it
    // (part 22 review: send() only looked at the session; the chat screen gates on "active" too).
    const setPhase = useCallback((p: LockedPhase) => {
        phaseNow.current = p.phase;
        if (p.phase !== 'ready') session.current = null;
        setPhaseRaw(p);
    }, []);
    const setState = setPhase;
    const done = useRef(new Set<string>());
    const lastAckFor = useRef(0);
    // A device approved with the wallet only, still waiting its 24 hours (R7: shown in the chat, not only in Devices).
    const [otherWaiting, setOtherWaiting] = useState<{ name: string; readyAt: number; kind: WaitingKind; self: boolean } | null>(null);
    const softFails = useRef(0);
    /** Background key steps (renewal, waiting messages, read receipts): retried later, but repeated failures are shown (D8). */
    const soft = useCallback(async <T,>(p: Promise<T>, keyStep = false): Promise<T | null> => {
        try { const v = await p; softFails.current = 0; return v; } catch {
            softFails.current++;
            // A failed key renewal (e.g. right after a device was removed) shows at once (round 3, Perplexity).
            if (keyStep) {
                const t = "Locked chat couldn't renew your chat key just now. Messages can wait until it works; close and reopen the chat to try again.";
                setNotices((n) => (n.includes(t) ? n : [...n, t]));
            } else if (softFails.current === SOFT_FAIL_LIMIT) {
                const t = "Locked chat couldn't finish a background key step a few times in a row. It keeps trying; if this stays, close and reopen the chat.";
                setNotices((n) => (n.includes(t) ? n : [...n, t]));
            }
            return null;
        }
    }, []);
    // Hashes the other side says they saw that we don't have yet, with when we first noticed. A message
    // can be on its way for a moment (it is still being opened, or arrives on the next refresh), so the
    // warning shows only when one stays missing for MISSING_AFTER_MS. A held-back message stays missing.
    const missingSince = useRef(new Map<string, number>());
    // One start at a time, newest wins (D7): overlapping starts (opening, the join check, the 30 s retry, the
    // buttons) could renew keys twice or put an older session over a newer one. Each start() run gets a number;
    // only the newest one may change what the card shows (part 22 review).
    const startChain = useRef<Promise<void>>(Promise.resolve());
    const runNo = useRef(0);
    // The chat screen is mounted once per chat, so this normally never runs; it is a second guard so
    // nothing opened in one chat (or for one wallet) can show in another (D6, part 22 review).
    const chatKey = `${chat?.id ?? ''}|${chat?.me ?? ''}`;
    const lastKey = useRef(chatKey);
    if (lastKey.current !== chatKey) {
        const hadChat = !lastKey.current.startsWith('|');
        lastKey.current = chatKey;
        if (hadChat) {
            runNo.current++;
            session.current = null; dev.current = null; done.current = new Set(); lastAckFor.current = 0;
            ticket.current = null; // a join started for the old chat or wallet holds its secret half: drop it (part 23B)
            missingSince.current = new Map();
            setOpened(new Map()); setNotices([]); setMissing(0); setWaiting([]); setOtherWaiting(null);
            setPhase({ phase: serverOn ? 'loading' : 'off' });
        }
    }

    const startRun = useCallback(async (create: boolean, no: number) => {
        if (!chat?.me || !chat.otherRaw) return;
        const live = () => no === runNo.current;
        const setState = (p: LockedPhase) => { if (live()) setPhase(p); };
        const c = await import('../e2ee/client');
        const r = await c.loadThisDevice(create);
        if (r.state === 'none') { setState({ phase: 'setup' }); return; }
        if (r.state === 'restorable') { setState({ phase: 'restorable' }); return; }
        if (r.state === 'wiped') { setState({ phase: 'wiped' }); return; }
        if (r.state === 'unsupported') {
            const { unsupportedText } = await import('../e2ee/keystore');
            setState({ phase: 'unsupported', text: unsupportedText(r.reason) });
            return;
        }
        dev.current = r.device;
        // A fresh start opens every row again: a row that failed before is not skipped forever (D1).
        done.current = new Set();
        const log = await api().keyLog(chat.me);
        if (!log.entries.length && hadLog(chat.me)) throw Object.assign(new Error(LOG_GONE_TEXT), { code: 'log-gone' });
        const mine = log.entries.length ? await c.myCheckedLog(api(), chat.me, r.device) : null;
        if (mine) rememberLog(chat.me);
        if (!live()) return;
        const status = mine ? c.deviceStatus(mine.state, r.device) : 'absent';
        if (status === 'removed') { setState({ phase: 'removed' }); return; }
        const thisPending = !!log.pending && pendingIsDevice(log.pending.entry, (await import('../e2ee/keylog')).b64url(r.device.signer.signPk));
        if (status === 'absent' || status === 'expired') {
            if (thisPending) {
                setState({ phase: 'pending', readyAt: clampReadyAt(Number(log.pending!.readyAt)) });
                return;
            }
            setState({ phase: 'setup' });
            return;
        }
        if (status === 'no-account') await c.newAccountGeneration(api(), chat.me, r.device);
        // Renew this device's 7-day certificate and rotate the account key when due (item 61). A failure
        // here (e.g. another device rotated at the same moment) is harmless: it runs again next time.
        else await soft(c.maintain(api(), chat.me, r.device), true);
        if (!live()) return;
        const opened = await c.openSession(api(), chat.id, chat.me, chat.otherRaw, r.device);
        if (!live()) return;
        session.current = opened;
        // Messages written before the other person turned on locked chat go out now (item 66 phone test:
        // before, they only went out once a locked message had arrived, so a quiet chat kept them forever).
        if ((await opened.waiting()).length) { await soft(opened.flushWaiting()); maybeSentLine(opened); }
        const w = await opened.waiting();
        if (!live()) return;
        setWaiting(w);
        if (log.pending && !thisPending) {
            let name = 'A device';
            const kind = waitingKind(log.pending.entry);
            let self = false;
            try {
                const e = JSON.parse(String(log.pending.entry));
                // Names in the log are sealed (M20): a removal or renew names its device by kind.
                const card = e?.device ?? (mine ? mine.state.devices.get(String(e?.target))?.card : undefined);
                if (typeof card?.name === 'string') name = card.name.startsWith('s1:') ? `${kind === 'join' ? 'A new' : 'Your'} ${card.kind === 'desktop' ? 'computer' : 'phone'}` : `"${plainLabel(card.name)}"`;
                self = kind === 'remove' && e?.target === (await import('../e2ee/keylog')).b64url(r.device.signer.signPk);
            } catch { /* keep the plain name */ }
            if (!live()) return;
            setOtherWaiting({ name, readyAt: clampReadyAt(Number(log.pending.readyAt)), kind, self });
        } else setOtherWaiting(null);
        setState({ phase: 'ready' });
    }, [chat?.id, chat?.me, chat?.otherRaw, soft, setPhase]);
    /** Runs the checks, one run at a time; a failure of the newest run shows the safety stop. Older runs are ignored. */
    const start = useCallback((create: boolean): Promise<void> => {
        const no = ++runNo.current;
        const run = startChain.current.catch(() => undefined).then(async () => {
            if (no !== runNo.current) return;
            try { await startRun(create, no); } catch (e) { if (no === runNo.current) setPhase({ phase: 'stopped', text: stopText(e), tamper: isTamperStop(e) }); throw e; }
        });
        startChain.current = run.catch(() => undefined);
        return run;
    }, [startRun, setPhase]);

    useEffect(() => {
        if (!serverOn) { setState({ phase: 'off' }); return; }
        start(false).catch(() => { /* shown by start() */ });
    }, [serverOn, start]);

    /** Turn on locked chat on this device: make keys, then the wallet approves this device. */
    const setup = useCallback(async () => {
        if (!chat?.me) return;
        runNo.current++;
        setState({ phase: 'setup', busy: true });
        try {
            const c = await import('../e2ee/client');
            const r = await c.loadThisDevice(true);
            if (r.state !== 'ready') { await start(false).catch(() => { /* shown by start(): its safety stop stays (part 23B) */ }); return; }
            const res = await c.addThisDevice(api(), chat.me, r.device, deviceName(), walletProof);
            if (res.pending) { setState({ phase: 'pending', readyAt: clampReadyAt(res.readyAt ?? 0) }); return; }
            await start(false).catch(() => { /* shown by start(): its safety stop stays (part 23B) */ });
        } catch (e) {
            setState({ phase: 'setup', error: approvalErrorText(e) });
        }
    }, [chat?.me, start, walletProof]);

    const restore = useCallback(async () => {
        runNo.current++; // a queued check must not change the card while Telegram brings the key back (part 23B)
        const failed = { phase: 'restorable' as const, error: "Telegram couldn't bring the key back. Set this device up again instead." };
        try {
            const c = await import('../e2ee/client');
            const r = await c.restoreThisDevice();
            if (r.state === 'ready') await start(false).catch(() => { /* shown by start() */ }); else { runNo.current++; setState(failed); }
        } catch { runNo.current++; setState(failed); }
    }, [start]);

    const replace = useCallback(async () => {
        runNo.current++;
        try {
            const c = await import('../e2ee/client');
            await c.replaceThisDevice();
            setState({ phase: 'setup' });
        } catch (e) {
            setState({ phase: 'stopped', text: `Couldn't reset this device's chat key: ${chatErrorText(e)}` });
        }
    }, []);

    /** Lost every device? Open the optional backup with its code first (item 65), then the wallet approves. */
    const restoreWithCode = useCallback(async (code: string) => {
        if (!chat?.me) return;
        runNo.current++;
        setState({ phase: 'setup', busy: true });
        try {
            const c = await import('../e2ee/client');
            const r = await c.loadThisDevice(true);
            if (r.state !== 'ready') { await start(false).catch(() => { /* shown by start(): its safety stop stays (part 23B) */ }); return; }
            const n = await c.loadBackupWithCode(r.device, code);
            setState({ phase: 'setup', restored: n });
        } catch (e) {
            setState({ phase: 'setup', error: e instanceof Error ? e.message : chatErrorText(e) });
        }
    }, [chat?.me, start]);

    /** "Approve from my other device": this device asks to join and shows a 6-digit code. */
    const join = useCallback(async () => {
        if (!chat?.me) return;
        runNo.current++;
        setState({ phase: 'setup', busy: true });
        try {
            const c = await import('../e2ee/client');
            const r = await c.loadThisDevice(true);
            if (r.state !== 'ready') { await start(false).catch(() => { /* shown by start(): its safety stop stays (part 23B) */ }); return; }
            dev.current = r.device;
            ticket.current = await c.askToJoin(api(), r.device, deviceName());
            setState({ phase: 'joining', code: null, until: Date.now() + JOIN_WAIT_MS });
        } catch (e) {
            setState({ phase: 'setup', error: chatErrorText(e) });
        }
    }, [chat?.me, start]);
    // Cancels the wait on this device only; the request on the server ends by itself (D13).
    const cancelJoin = useCallback(() => setState({ phase: 'setup', error: 'Cancelled on this device. If your other device still shows the request, tap Decline there; it ends by itself within 10 minutes.' }), []);

    // While waiting for the other device, look every 5 seconds whether it approved this one.
    useEffect(() => {
        if (state.phase !== 'joining' || !chat?.me || !dev.current) return;
        const until = state.until;
        let busy = false;
        const t = setInterval(async () => {
            if (busy) return;
            if (Date.now() > until) { clearInterval(t); setState({ phase: 'setup', error: 'The request ran out after 10 minutes. Try again.' }); return; }
            busy = true;
            try {
                const c = await import('../e2ee/client');
                // The code appears only after the other device added its random half (item 67 review, H3).
                if (ticket.current) {
                    const code = await c.joinCode(api(), ticket.current).catch((e) => { if (/ran out/.test(String(e?.message))) throw e; return null; });
                    if (code) setPhaseRaw((st) => (st.phase === 'joining' && st.code !== code ? { ...st, code } : st));
                }
                if (await c.isApproved(api(), chat.me!, dev.current!)) { clearInterval(t); ticket.current = null; await start(false).catch(() => { /* shown by start() */ }); }
            } catch { /* try again in 5 s */ } finally { busy = false; }
        }, 5000);
        return () => clearInterval(t);
    }, [state.phase, chat?.me, start]);

    const finishPending = useCallback(async () => {
        try { await api().keyFinish(); } catch (e) { runNo.current++; setState({ phase: 'stopped', text: stopText(e), tamper: isTamperStop(e) }); return; }
        await start(false).catch(() => { /* shown by start() */ });
    }, [start]);

    // Open new locked rows whenever the chat refreshes. Runs ONE AT A TIME, in order (item 66 test 10:
    // a slow run was cancelled by the next refresh and two runs overlapped, which could open a message
    // twice and show a false "missing" warning).
    const chatRef = useRef(chat);
    chatRef.current = chat;
    const queue = useRef<Promise<void>>(Promise.resolve());
    const updateMissing = useCallback((s: LockedChat, list: string[]) => {
        const now = Date.now();
        const m = missingSince.current;
        const hashes = new Set(list.slice(0, MAX_ACK_HASHES));
        // Once a warning has shown it stays until the message really arrives: the server dropping the
        // other side's "seen" list must not make it go away (R6).
        for (const [h, t] of [...m]) if (!hashes.has(h) && (now - t < MISSING_AFTER_MS || s.knows(h))) m.delete(h);
        for (const h of hashes) if (!m.has(h) && m.size < MAX_ACK_HASHES) m.set(h, now);
        setMissing([...m.values()].filter((t) => now - t >= MISSING_AFTER_MS).length);
    }, []);
    const checkMissing = useCallback(async (s: LockedChat, graphMissing: string[]) => {
        const { C } = await import('../e2ee/client');
        const acks = await s.checkAcks(chatRef.current?.acks ?? [], C);
        updateMissing(s, [...graphMissing, ...acks.missing]);
    }, [updateMissing]);

    useEffect(() => {
        const s = session.current;
        if (state.phase !== 'ready' || !s || !chat) return;
        queue.current = queue.current.then(async () => {
            const c = chatRef.current;
            if (!c || session.current !== s) return;
            const rows = c.messages.filter((m) => m.locked && m.envelope && !done.current.has(rowKey(m)));
            if (!rows.length && !(c.acks?.length) && !waiting.length) return;
            const r = await s.receive(rows.map((m) => ({ id: m.id, seq: m.seq, mine: m.mine, envelope: m.envelope!, at: m.at })));
            if (session.current !== s) return; // another chat, wallet or run since: its answer must not land here (part 23B)
            // Marked only once they were opened (or turned into a warning): if receive throws, the next run (after
            // the safety stop clears) tries them again instead of leaving them on "Opening…" for good (D1, part 22).
            for (const m of rows) done.current.add(rowKey(m));
            const mineBySeq = new Map(rows.map((m) => [m.seq, m.mine]));
            setOpened((old) => {
                const n = new Map(old);
                for (const m of r.messages) n.set(m.seq, { id: String(m.seq), seq: m.seq, mine: m.mine, text: m.text, at: m.at, hasLink: m.hasLink, hasAddress: m.hasAddress, locked: true, lockedFlags: m.flags, lockedRemovedAt: m.removedAt });
                for (const p of r.problems) n.set(p.seq, { id: String(p.seq), seq: p.seq, mine: mineBySeq.get(p.seq) ?? false, text: '', at: 0, hasLink: false, locked: true, problem: problemText(p.reason) });
                return n;
            });
            await checkMissing(s, r.missing);
            const fresh = s.notices.splice(0).map((x) => noticeLine(x, c.role));
            if (fresh.length) setNotices((n) => [...n, ...fresh]);
            const newest = rows.filter((m) => !m.mine).reduce((a, m) => Math.max(a, m.seq), 0);
            if (newest > lastAckFor.current) { lastAckFor.current = newest; void soft(s.sendAck()); }
            // The other person may have set up keys since we wrote: send what was waiting, unchanged.
            if ((await s.waiting()).length) { await soft(s.flushWaiting()); maybeSentLine(s); setWaiting(await s.waiting()); }
        }).catch((e) => {
            if (session.current !== s) return; // a failure from an older chat or run never stops the current one (part 23B)
            runNo.current++; setState({ phase: 'stopped', text: stopText(e), tamper: isTamperStop(e) });
        });
    // Every refresh (not only a longer list): a row swapped in place must be seen too (D1/A1).
    }, [state.phase, chat?.messages, chat?.acks?.length, waiting.length]);

    // Look again every 10 s, so a "missing" warning appears (or goes away) even when nothing new arrives.
    useEffect(() => {
        if (state.phase !== 'ready') return;
        const t = setInterval(() => {
            const s = session.current;
            if (!s) return;
            queue.current = queue.current.then(() => checkMissing(s, s.missingNow())).catch(() => { /* next time */ });
        }, 10_000);
        return () => clearInterval(t);
    }, [state.phase, checkMissing]);

    /** Send through the lock. Returns the message to show, or null when it waits for the other person's keys. */
    const send = useCallback(async (text: string): Promise<ChatMessage | null> => {
        const s = session.current;
        if (!s || phaseNow.current !== 'ready') throw new Error('Locked chat is not ready on this device');
        const r = await s.send(text);
        const fresh = s.notices.splice(0).map((x) => noticeLine(x, chat?.role));
        if (fresh.length) setNotices((n) => [...n, ...fresh]);
        // Daily key check on TON (item 62): an old check shows one line (sending stops after 72 h).
        const rw = s.rootState.level === 'warn' ? s.rootState.text : undefined;
        if (rw) setNotices((n) => (n.includes(rw) ? n : [...n, rw]));
        if (r.state === 'waiting') { setWaiting(await s.waiting()); return null; }
        const m: ChatMessage = { id: String(r.seq), seq: r.seq, mine: true, text, at: Math.floor(Date.now() / 1000), hasLink: false, locked: true };
        done.current.add(rowKey({ seq: r.seq, envelope: r.envelope }));
        // The number comes from the server: never put my text over a row already opened there (round 3, N8).
        setOpened((old) => (old.has(r.seq) ? old : new Map(old).set(r.seq, m)));
        return m;
    }, [chat?.role]);

    /** Messages to show: locked rows replaced by their opened text (or a warning). */
    const show = useCallback((messages: ChatMessage[]): ChatMessage[] => messages.map((m) => {
        if (!m.locked) return m;
        const o = opened.get(m.seq);
        if (o) return { ...o, id: m.id, at: m.at || o.at };
        if (!m.envelope) return { ...m, text: '', problem: "This locked message arrived damaged and can't be opened. Don't act on it." };
        return { ...m, text: '', problem: state.phase === 'ready' ? 'Opening…' : 'Locked message. Turn on locked chat on this device to read it.' };
    }), [opened, state.phase]);

    // Locked chat is used for sending when this device is ready (and always once the chat is locked).
    const active = state.phase === 'ready';
    /**
     * For a report (item 63): the newest locked messages of this chat (up to 200) with their senders'
     * signatures, as one unbroken stretch. A message this device can't open goes along as a marked gap (D3).
     */
    const reportItems = useCallback(async (messages: ChatMessage[]): Promise<{ items: ReportItem[]; gaps: number }> => {
        const s = session.current;
        if (!s) return { items: [], gaps: 0 };
        const rows = messages.filter((m) => m.locked).slice(-200);
        const withEnv = rows.filter((m) => m.envelope);
        const got = await s.reveal(withEnv.map((m) => ({ id: m.id, seq: m.seq, mine: m.mine, envelope: m.envelope!, at: m.at })));
        return buildReport(rows, got);
    }, []);

    /** Lost or stolen device still in the log? List them, and remove one with the wallet (item 61). */
    const listMyDevices = useCallback(async () => {
        if (!chat?.me) return [];
        const c = await import('../e2ee/client');
        return c.activeDeviceList(api(), chat.me);
    }, [chat?.me]);
    // A 0.01 GRAM removal payment is remembered by the client for 7 days, so a retry (also after a reload) only
    // asks for the free approval (item 67 review M18, part 22 review).
    const removing = useRef(false);
    const removeWithWallet = useCallback(async (target: string) => {
        if (!chat?.me || removing.current) return;
        removing.current = true;
        runNo.current++; // a queued check must not swap the card while the wallet is open (part 23B)
        try {
            const c = await import('../e2ee/client');
            await c.removeWithWallet(api(), chat.me, target, walletProof, sendTx ?? (async () => { throw new Error('Connect your wallet first'); }));
        } finally { removing.current = false; }
        runNo.current++;
        // A device waiting for its 24 hours was built on the old log: set this one up again (instant if none is left).
        setState({ phase: 'setup', ok: 'Device removed. Now tap "Turn on locked chat" again.' });
    }, [chat?.me, walletProof, sendTx]);

    const reload = useCallback(() => start(false).catch(() => { /* shown by start() */ }), [start]);
    // Item 66 chain-down check: a safety stop (chain services busy or down) used to stay until the
    // person left and reopened the chat. Now it checks again by itself every 30 s and has a button.
    // Retrying runs every check again from the start, so it never skips one.
    useEffect(() => {
        // A stop from data that failed a safety check waits for the person (R6): if the server later shows
        // good data again, the warning must not vanish by itself.
        if (state.phase !== 'stopped' || state.tamper) return;
        const t = setTimeout(reload, STOPPED_RETRY_MS);
        return () => clearTimeout(t);
    }, [state, reload]);
    return { state, active, send, show, reportItems, listMyDevices, removeWithWallet, walletProof, setup, restoreWithCode, join, cancelJoin, restore, replace, finishPending, notices, missing, waiting, otherWaiting, reload, device: () => dev.current, me: chat?.me ?? '' };
}

/** On the waiting card: a lost or stolen device can stop new devices, so the wallet can remove it (item 61). */
function LostDevices({ v }: { v: LockedView }) {
    const [list, setList] = useState<{ signPk: string; name: string; kind: 'phone' | 'desktop'; addedAt: number }[] | null>(null);
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    if (!list) return <div className="muted2">Lost your other device, or it was stolen? <button className="link" onClick={() => v.listMyDevices().then(setList).catch((e) => setError(chatErrorText(e)))}>Remove it with my wallet</button>{error && <div className="warnc">{error}</div>}</div>;
    return (
        <div className="lostdev">
            <div className="muted2">Your wallet removes the device at once. When removal is switched on, your wallet also sends 0.01 GRAM plus a small network fee to Twinseal's removal address, which makes it stick.</div>
            {list.length === 0 && <div className="muted2">No other devices are in your locked chat.</div>}
            {list.map((d) => (
                <div key={d.signPk} className="devrow">
                    <div className="devmain"><b className="ellipsis">{plainLabel(d.name) || 'Unnamed device'}</b><span className="small muted">{d.kind === 'desktop' ? 'Computer' : 'Phone'} · key {keyTag(d.signPk)} · added {new Date(d.addedAt * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span></div>
                    <button className="ghost small" disabled={!!busy} onClick={async () => {
                        setBusy(d.signPk); setError('');
                        try { await v.removeWithWallet(d.signPk); } catch (e) { setError(removeErrorText(e)); } finally { setBusy(''); }
                    }}>{busy === d.signPk ? 'Waiting for wallet…' : 'Remove'}</button>
                </div>
            ))}
            {error && <div className="warnc">{error}</div>}
        </div>
    );
}

/** "Set up as a new device" asks once more first (D15): it throws away this device's chat key for good. */
function ReplaceButton({ v, label, link }: { v: LockedView; label: string; link?: boolean }) {
    const [sure, setSure] = useState(false);
    if (!sure) return <div><button className={link ? 'link' : 'btn'} onClick={() => setSure(true)}>{label}</button></div>;
    return (
        <div className="lockcard small" role="alertdialog" aria-label="Set up as a new device">
            <b>Start over on this device?</b>
            <div>This device's old chat key is deleted. Locked messages it could read before may stay unreadable here, and the other person sees that your security key changed.</div>
            <div className="row left"><button className="btn" onClick={() => { setSure(false); v.replace(); }}>Yes, set up again</button>
                <button className="ghost" onClick={() => setSure(false)}>Cancel</button></div>
        </div>
    );
}

/** "Lost your phone? I have a backup code" (item 65): a small form on the setup card. */
function RestoreCode({ busy, onRestore }: { busy: boolean; onRestore: (code: string) => void }) {
    const [open, setOpen] = useState(false);
    const [code, setCode] = useState('');
    if (!open) return <div className="muted2">Lost all your devices and saved a backup code? <button className="link" disabled={busy} onClick={() => setOpen(true)}>Use backup code</button></div>;
    return (
        <form className="restorecode" onSubmit={(e) => { e.preventDefault(); if (code.trim()) onRestore(code); }}>
            <label className="lbl" htmlFor="bcode">Backup code (starts with TS-)</label>
            <input id="bcode" autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="TS-XXXX-XXXX-XXXX-XXXX-XXXX" value={code} onChange={(e) => setCode(e.target.value)} />
            <div className="muted2">Never type your wallet's recovery words here. Twinseal will never ask for them.</div>
            <div className="row left"><button className="btn" type="submit" disabled={busy || !code.trim()}>{busy ? 'Opening (a few seconds)…' : 'Open backup'}</button><button className="ghost" type="button" onClick={() => setOpen(false)}>Cancel</button></div>
        </form>
    );
}

/** Removing a lost device: say plainly whether the 0.01 GRAM already left the wallet. */
export function removeErrorText(e: unknown): string {
    // Paid and approved, but the blockchain doesn't show it yet: the client's own words say what is known.
    if (e instanceof Error && /^Your wallet sent the removal/.test(e.message)) return e.message;
    // A safety check stopped it after the payment: say both, never "tap again" alone (part 23B round 2, Mistral).
    if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent && isTamperStop(e))
        return `Your wallet already sent the 0.01 GRAM, but a safety check stopped the removal: ${stopText(e)} Don't retry until this is cleared.`;
    if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent)
        return 'Your wallet already sent the 0.01 GRAM removal, but the second (free) approval did not finish. Tap Remove again: this time it only asks for the free approval, not another payment.';
    if (e instanceof Error && /reject/i.test(e.message) && !/wrong network|same wallet/i.test(e.message)) return 'The wallet did not approve. Nothing changed.';
    return approvalErrorText(e);
}

/** Says which of the wallet steps went wrong (item 66 phone test: one plain message hid three different causes). */
export function approvalErrorText(e: unknown): string {
    const base = approvalErrorBase(e);
    return e instanceof Error && (e as Error & { walletDisconnected?: boolean }).walletDisconnected
        ? `${base} Your trading wallet was disconnected for this step: connect it again to trade.` : base;
}
function approvalErrorBase(e: unknown): string {
    const m = e instanceof Error ? e.message : '';
    if (/wrong network/i.test(m)) return 'Your wallet is on the wrong network. Nothing changed. Switch it to mainnet, connect your trading wallet again, then try again.';
    if (/same wallet/i.test(m)) return 'A different wallet was connected. Nothing changed. Connect the wallet you trade with in this chat, then try again.';
    if (m === 'noproof') return 'The wallet connected but did not send its approval. Nothing changed. Try again; if it repeats, this wallet app may not support it yet.';
    if (m === 'closed') return 'The wallet window was closed before the wallet connected. Nothing changed. Try again.';
    if (/wallet/i.test(m)) return 'The wallet did not approve. Nothing changed. Try again.';
    return chatErrorText(e);
}

/** The card above the message box that sets up / explains locked chat on this device. */
export function LockedPanel({ v, role }: { v: LockedView; role: 'buyer' | 'seller' | undefined }) {
    const s = v.state;
    const other = role === 'buyer' ? 'the seller' : role === 'seller' ? 'the buyer' : 'the other person';
    return (
        <>
            {v.notices.map((n, i) => <div key={'n' + i} className="sysline keyline" role="status">{n}</div>)}
            {v.missing > 0 && <div className="lockcard warncard small" role="alert"><b>A locked message seems to be missing.</b><div>The other side saw {v.missing === 1 ? 'a message' : `${v.missing} messages`} that never reached you. The server may have held it back. Don't act on this chat until it shows up.</div></div>}
            {v.waiting.map((t, i) => <div key={'w' + i} className="bubble me waitingb"><span className="btext">{t}</span><span className="btime">Waiting for {other} to turn on locked chat</span></div>)}
            {s.phase === 'loading' && <div className="sysline">Checking locked chat on this device…</div>}
            {s.phase === 'unsupported' && <div className="lockcard small">{s.text}</div>}
            {v.otherWaiting && s.phase === 'ready' && (
                <div className="lockcard warncard small" role="alert">
                    {(() => { const w = waitingText(v.otherWaiting.kind, v.otherWaiting.name, v.otherWaiting.readyAt, v.otherWaiting.self); return <><b>{w.title}</b><div>{w.body}</div></>; })()}
                </div>
            )}
            {s.phase === 'stopped' && <div className="stopcard small" role="alert"><b>Locked chat stopped for safety.</b><div>{s.text}</div>
                <div className="muted2">{s.tamper ? "This stays until you check again: something failed a safety check, so it doesn't clear by itself. Don't act on this chat until it's fixed." : 'It checks again by itself every 30 seconds.'}</div>
                <div><button className="ghost sm" onClick={v.reload}>{s.tamper ? 'Check again' : 'Try again now'}</button></div></div>}
            {s.phase === 'pending' && (
                <div className="lockcard small">
                    <b>This device is waiting for safety.</b>
                    <div>It was approved with your wallet only, so your other devices get 24 hours to stop it.
                        {s.readyAt > Date.now() / 1000
                            ? <> Ready in about {Math.max(1, Math.ceil((s.readyAt - Date.now() / 1000) / 3600))} hours.</>
                            : null}</div>
                    {s.readyAt <= Date.now() / 1000 && <div><button className="btn" onClick={v.finishPending}>Finish setting up</button></div>}
                    <LostDevices v={v} />
                </div>
            )}
            {s.phase === 'setup' && (
                <div className="lockcard small">
                    <b>Turn on locked chat on this device.</b>
                    <div>Your messages get locked on this device so only you and {other} can read them, not Twinseal. Your wallet approves this device once (no transaction, no cost).</div>
                    <div><button className="btn" disabled={s.busy} onClick={v.setup}>{s.busy ? 'Waiting…' : 'Turn on locked chat'}</button></div>
                    <div className="muted2">Already use locked chat on another phone or computer? <button className="link" disabled={s.busy} onClick={v.join}>Approve from my other device</button> (no wallet needed, ready at once).</div>
                    {s.restored
                        ? <div className="okc">Backup opened: {s.restored} chat {s.restored === 1 ? 'key' : 'keys'} ready. Now tap "Turn on locked chat" so your wallet approves this device; older messages open after that.</div>
                        : <RestoreCode busy={!!s.busy} onRestore={v.restoreWithCode} />}
                    {s.ok && <div className="okc">{s.ok}</div>}
                    {s.error && <div className="warnc">{s.error}</div>}
                </div>
            )}
            {s.phase === 'joining' && (
                <div className="lockcard small" role="status">
                    <b>Approve this device on your other device.</b>
                    <div>Open Twinseal there, open any chat, tap ⋯ then Devices, and tap "Make the code" on the request from this device.</div>
                    {s.code
                        ? <><div>On your other device, tap Approve, and type this code there:</div>
                            <div className="paircode" aria-label={'Code ' + s.code.split('').join(' ')}>{s.code.slice(0, 3)} {s.code.slice(3)}</div></>
                        : <div className="muted">Waiting for your other device… The code shows here once you tap "Make the code" there.</div>}
                    <div className="muted2">Never type this code anywhere else, and never send it to anyone. The request lasts 10 minutes.</div>
                    <div><button className="link" onClick={v.cancelJoin}>Cancel</button></div>
                </div>
            )}
            {s.phase === 'removed' && (
                <div className="lockcard small" role="alert">
                    <b>This device was removed from your locked chat.</b>
                    <div>It can't read new locked messages. If you still use it, set it up again as a new device; the other person will see that your security key changed.</div>
                    <ReplaceButton v={v} label="Set up as a new device" />
                </div>
            )}
            {s.phase === 'restorable' && (
                <div className="lockcard small">
                    <b>Your chat key can be brought back.</b>
                    <div>Telegram kept it on this phone and asks you first.</div>
                    <div><button className="btn" onClick={v.restore}>Restore my chat key</button></div>
                    <ReplaceButton v={v} label="Set up as a new device instead" link />
                    {s.error && <div className="warnc">{s.error}</div>}
                </div>
            )}
            {s.phase === 'wiped' && (
                <div className="lockcard small" role="alert">
                    <b>This device lost its chat key.</b>
                    <div>Its storage was cleared, so old locked messages can't be opened here. Set it up again; the other person will see that your security key changed.</div>
                    <ReplaceButton v={v} label="Set up again" />
                </div>
            )}
        </>
    );
}
