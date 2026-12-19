// Locked chat glue for the app (item 60): builds the real device storage, the chat-server transport,
// and the steps that put this device into the person's key log. Only loaded when VITE_E2EE is "1".

import { APP_DOMAIN, CHAIN_ID, E2EE_REVOKE, E2EE_ROOT, NETWORK } from '../config';
import { rootChecker } from './rootcheck';
import { LegacyItem, openLegacy } from './legacy';
import { BackupKey, backupGenOf, backupParams, confirmGroups, deriveBackupKey, groupsMatch, makeCode, newSalt, openBackup, openBackupFull, sealBackup } from './backup';
import { REVOKE_GRAM, paidMemory, revokePayloadBoc } from './revoke';
import { chainFetch } from '../throttle';
import type { ChatClient } from '../chatCore';
import { e2eeReady, fromB64, newAccountKey, toB64, utf8 } from './core';
import {
    DeviceHandle, KeystoreEnv, LoadResult, forgetThisDevice, idbKeyDb, loadDevice, localMarkerStore, restorePhoneKey, startNewDevice, tgMarkerStore,
} from './keystore';
import {
    CERT_SECONDS, GENESIS, LogState, MAX_HISTORY_CHARS, StoredEntry, activeDevices, approvalTree, b64url, deviceRemoveBlock, canonical, entryHash, entrySigMessage, walletPayload, webCryptoFns,
} from './keylog';
import { MAINNET_PROVIDERS, OLD_APP_DOMAIN, PeerEnv, Pin, TESTNET_PROVIDERS, checkPeerLog } from './peer';
import { DeviceStore, LockedChat, Transport, accountKeysFor } from './session';
import { JoinRow, JoinTicket, answerJoin, joinCode, joinRows, startJoin } from './pairing';
import { approveCheck } from './deviceCheck';
import { isSealedName, kindName, logDeviceName, ownDeviceName } from './devname';
import { Address } from '@ton/core';

export const C = webCryptoFns();
/** Where device-removal transactions go (owner sets VITE_E2EE_REVOKE; empty = removal off). */
export const REVOKE_ADDRESS = E2EE_REVOKE;
const tg = () => (window as any).Telegram?.WebApp;

export function keystoreEnv(): KeystoreEnv {
    const t = tg();
    const ds = t?.DeviceStorage && (!t.isVersionAtLeast || t.isVersionAtLeast('9.0')) ? t.DeviceStorage : null;
    return {
        ctx: { network: NETWORK, origin: window.location.origin },
        tg: t ?? null,
        subtle: globalThis.crypto?.subtle ?? null,
        db: typeof indexedDB === 'undefined' ? null : idbKeyDb(),
        marker: ds ? tgMarkerStore(ds) : localMarkerStore(window.localStorage),
    };
}

export const loadThisDevice = (create: boolean): Promise<LoadResult> => loadDevice(keystoreEnv(), { create });
export const restoreThisDevice = () => restorePhoneKey(keystoreEnv());
export const replaceThisDevice = () => startNewDevice(keystoreEnv());

/** Small store on this device whose values are encrypted with the device's vault key. */
export function vaultStore(device: DeviceHandle): DeviceStore {
    const env = keystoreEnv();
    const prefix = `e2ee_v_${NETWORK}_`;
    return {
        get: async (k) => {
            const raw = await env.marker.get(prefix + k);
            if (!raw) return null;
            try { return new TextDecoder().decode(await device.vault.open(fromB64(raw))); } catch { return null; }
        },
        set: async (k, v) => { await env.marker.set(prefix + k, toB64(await device.vault.seal(utf8(v)))); },
    };
}

// Shared for as long as the app is open (item 66 test 10: opening a chat took 10+ s because every check
// read the same wallet keys and removal list from the blockchain again, one request per second).
const WALLET_KEYS = new Map<string, string>();
const REVOCATIONS: NonNullable<PeerEnv['revocationCache']> = new Map();

export function peerEnv(): PeerEnv {
    return {
        crypto: C, domain: APP_DOMAIN,
        // Live mainnet app only: its key logs from before the move to app.twinseal.app name the old address.
        oldDomain: NETWORK === 'mainnet' && APP_DOMAIN === 'app.twinseal.app' ? OLD_APP_DOMAIN : undefined,
        fetch: (u, i) => chainFetch(u, i),
        providers: NETWORK === 'mainnet' ? MAINNET_PROVIDERS : TESTNET_PROVIDERS, keyCache: WALLET_KEYS,
        revokeAddress: REVOKE_ADDRESS || undefined, revocationCache: REVOCATIONS,
    };
}

export const rawOf = (a: string) => Address.parse(a).toRawString();

export function transport(api: ChatClient): Transport {
    return {
        keyLog: async (wallet) => { const r = await api.keyLog(wallet); return { entries: r.entries as StoredEntry[], head: r.head, seq: r.seq }; },
        send: async (chatId, envelope) => api.sendLocked(chatId, envelope),
        ack: async (chatId, ack, sig) => { await api.ack(chatId, ack, sig); },
        wait: async (chatId) => { await api.wait(chatId); },
    };
}

/** My own key log, checked on this device exactly like someone else's (pinned too). */
export async function myCheckedLog(api: ChatClient, me: string, device: DeviceHandle): Promise<{ state: LogState; entries: StoredEntry[] }> {
    const r = await api.keyLog(me);
    const store = vaultStore(device);
    const pinRaw = await store.get(`mypin:${me}`);
    const pin: Pin | null = pinRaw ? JSON.parse(pinRaw) : null;
    const res = await checkPeerLog(peerEnv(), NETWORK, me, r.entries as StoredEntry[], pin, Math.floor(Date.now() / 1000));
    await store.set(`mypin:${me}`, JSON.stringify(res.pin));
    return { state: res.state, entries: r.entries as StoredEntry[] };
}

export type WalletProof = { proof: { timestamp: number; domain: { lengthBytes: number; value: string }; payload: string; signature: string }; stateInit?: string };

/**
 * Put this device into the key log.
 *  - First device of this wallet: approved by the wallet (walletProof asks TON Connect for a ton_proof
 *    with the given payload), then this device makes the first account key.
 *  - Otherwise: the wallet approves, and the server makes it wait 24 h (item 61 adds "approve from
 *    your other device", which is instant).
 */
export async function addThisDevice(api: ChatClient, me: string, device: DeviceHandle, name: string,
    walletProof: (payload: string) => Promise<WalletProof>): Promise<{ pending: boolean; readyAt?: number }> {
    await e2eeReady();
    const r = await api.keyLog(me);
    const now = Math.floor(Date.now() / 1000);
    const myPk = b64url(device.signer.signPk);
    // Already in the log but its 7-day certificate ran out: the wallet renews it (item 61).
    const checked = r.entries.length ? (await myCheckedLog(api, me, device)).state : undefined;
    const known = checked?.devices.get(myPk);
    if (known?.removed) throw new Error('This device was removed. Set it up as a new device.');
    const entry = known
        ? canonical({ v: 1, net: NETWORK, wallet: me, seq: r.seq + 1, prev: r.head ?? GENESIS, type: 'renew', time: now, target: myPk, expires: now + CERT_SECONDS })
        : canonical({
            v: 1, net: NETWORK, wallet: me, seq: r.seq + 1, prev: r.head ?? GENESIS, type: 'add', time: now,
            // The real name is sealed to my own account key: the people I chat with see "Phone" (item 67 review, M20).
            device: { signPk: myPk, boxPk: b64url(device.boxPk), kind: device.kind, name: await logDeviceName(name, device.kind, checked?.account?.pk) },
            expires: now + CERT_SECONDS,
        });
    const { nonce } = await api.keyNonce();
    const wp = await walletProof(walletPayload(nonce, await entryHash(entry, C)));
    const res = await api.keyStep(entry, wp.stateInit ? { by: 'wallet', proof: wp.proof, stateInit: wp.stateInit } : { by: 'wallet', proof: wp.proof });
    if (res.pending) return { pending: true, readyAt: res.readyAt };
    if (!known) await newAccountGeneration(api, me, device);
    else await maintain(api, me, device); // a new account key if the device set changed meanwhile
    return { pending: false };
}

/**
 * A new account key, sealed to every active device, signed by this device. Older generations this
 * device can open go along, sealed to the new key, so devices added later can read older messages.
 * Used after a device is added or removed and every 7 days (item 61).
 */
export async function newAccountGeneration(api: ChatClient, me: string, device: DeviceHandle): Promise<void> {
    const s = await e2eeReady();
    const { state, entries } = await myCheckedLog(api, me, device);
    const acc = newAccountKey();
    const now = Math.floor(Date.now() / 1000);
    const seals = activeDevices(state, now).map((d) => ({ device: d.card.signPk, box: b64url(s.crypto_box_seal(acc.sk, fromB64(d.card.boxPk))) }));
    const older = await accountKeysFor(entries, device);
    // Keys brought back from a backup code on this new device (item 65) go along too.
    const restored: BackupKey[] = JSON.parse((await vaultStore(device).get('restoreKeys')) || '[]');
    const gens = entries.map((se) => JSON.parse(se.entry)).filter((e) => e.type === 'account').map((e) => e.account.gen as number);
    const pkToGen = new Map(entries.map((se) => JSON.parse(se.entry)).filter((e) => e.type === 'account').map((e) => [e.account.pk as string, e.account.gen as number]));
    let hist = older.map((k, i) => ({ gen: pkToGen.get(b64url(k.pk)) ?? (gens.length - i), pk: b64url(k.pk), sk: b64url(k.sk) }));
    for (const r of restored) if (!hist.some((h) => h.pk === r.pk)) hist.push(r);
    hist.sort((a, b) => b.gen - a.gen);
    let history: string | undefined;
    while (hist.length) {
        history = b64url(s.crypto_box_seal(utf8(JSON.stringify(hist)), acc.pk));
        if (history.length <= MAX_HISTORY_CHARS) break;
        hist = hist.slice(0, -1); // drop the oldest until it fits (about a year of weekly keys)
        history = undefined;
    }
    const entry = canonical({
        v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'account', time: now,
        account: { gen: (state.account?.gen ?? 0) + 1, pk: b64url(acc.pk), seals, ...(history ? { history } : {}) },
    });
    const sig = await device.signer.signRaw(entrySigMessage(entry));
    await api.keyStep(entry, { by: 'device', device: b64url(device.signer.signPk), sig: b64url(sig) });
    s.memzero(acc.sk);
    if (restored.length) await vaultStore(device).set('restoreKeys', '[]');
    await refreshBackup(api, me, device).catch(() => null); // keep the backup (if on) up to date
}

// ---------- old messages (item 64) ----------

/** Open my locked copy of this chat's old messages (sealed to one of my account keys). */
export async function openOlderMessages(api: ChatClient, chatId: string, me: string, device: DeviceHandle): Promise<{ label: string; items: LegacyItem[] } | null> {
    const s = await e2eeReady();
    const r = await api.legacy(chatId);
    if (!r.section) return null;
    const { entries } = await myCheckedLog(api, me, device);
    const acc = (await accountKeysFor(entries, device)).find((k) => b64url(k.pk) === r.section!.accountPk);
    if (!acc) throw new Error("This device doesn't have the key for the older messages. Open them on the device you used when they were moved, or restore with your backup code.");
    const items = await openLegacy(crypto.subtle, (sk, pk) => s.crypto_scalarmult(sk, pk), acc, fromB64(r.section.blob), chatId);
    return { label: r.label, items };
}

// ---------- optional backup code (item 65) ----------

const BACKUP_KEY = `e2ee_backup_${NETWORK}`;
type Cloud = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; remove(k: string): Promise<void> };
/** Telegram CloudStorage (kept by Telegram for this bot and this Telegram account), or null outside Telegram. */
export function cloudStore(): Cloud | null {
    const cs = tg()?.CloudStorage;
    if (!cs || (tg()?.isVersionAtLeast && !tg().isVersionAtLeast('6.9'))) return null;
    const p = <T,>(f: (cb: (err: unknown, v: T) => void) => void) => new Promise<T>((res, rej) => f((err, v) => (err ? rej(new Error(String(err))) : res(v))));
    return {
        get: (k) => p<string>((cb) => cs.getItem(k, cb)).then((v) => v || null),
        set: (k, v) => p<boolean>((cb) => cs.setItem(k, v, cb)).then(() => undefined),
        remove: (k) => p<boolean>((cb) => cs.removeItem(k, cb)).then(() => undefined),
    };
}

/** Every account key this device holds, with its generation number (newest first). */
async function keysWithGen(api: ChatClient, me: string, device: DeviceHandle): Promise<BackupKey[]> {
    const { entries } = await myCheckedLog(api, me, device);
    const pkToGen = new Map(entries.map((se) => JSON.parse(se.entry)).filter((e) => e.type === 'account').map((e) => [e.account.pk as string, e.account.gen as number]));
    return (await accountKeysFor(entries, device)).map((k) => ({ gen: pkToGen.get(b64url(k.pk)) ?? 0, pk: b64url(k.pk), sk: b64url(k.sk) })).filter((k) => k.gen > 0);
}

const BACKUP_NEXT = `e2ee_backup_next_${NETWORK}`;
/** Set (on Telegram's cloud, so every device of this Telegram account sees it) when a removed device may know
 *  the backup code: the old backup stays until a new one is saved (item 67 review, C3). */
const BACKUP_EXPOSED = `e2ee_backup_exposed_${NETWORK}`;
/** The key-log position when the current backup code was made, on Telegram's cloud too, so EVERY device of this
 *  Telegram account can see a later removal, not only the one that made the code (round 2, Perplexity). */
const BACKUP_SEQ = `e2ee_backup_seq_${NETWORK}`;

/** Mark the backup exposed if the log has a removal newer than the backup code. Any device may run it. */
export async function checkBackupExposure(api: ChatClient, me: string, device: DeviceHandle): Promise<void> {
    const cloud = cloudStore();
    if (!cloud || !(await cloud.get(BACKUP_KEY)) || (await cloud.get(BACKUP_EXPOSED)) === '1') return;
    const seq = Number(await cloud.get(BACKUP_SEQ));
    if (!Number.isSafeInteger(seq) || seq <= 0) return; // an older backup: the device that made it still checks
    const { entries } = await myCheckedLog(api, me, device);
    if (removalAfter(entries, seq)) await cloud.set(BACKUP_EXPOSED, '1');
}

export async function backupIsOn(device: DeviceHandle): Promise<boolean> {
    return !!(await vaultStore(device).get('backup'));
}

/** Is there a backup on this Telegram account whose code a removed device may know? */
export async function backupExposed(): Promise<boolean> {
    const cloud = cloudStore();
    return !!cloud && (await cloud.get(BACKUP_EXPOSED)) === '1' && !!(await cloud.get(BACKUP_KEY));
}

/** A new backup code that is NOT saved yet: shown once, then the person types two of its groups back. */
export type BackupDraft = { code: string; groups: [number, number] };
export async function makeBackupDraft(): Promise<BackupDraft> {
    const s = await e2eeReady();
    return { code: await makeCode(), groups: confirmGroups(s.randombytes_buf(2)) };
}

/**
 * Save a backup draft (item 67 review, C3/E3): the person typed two groups of the code back; this device claims the
 * next backup number on Twinseal (refused if another device made a newer one), locks the keys, writes them to a
 * spare slot, reads them back and opens them with the code, and only then replaces the old backup.
 * If anything fails before the swap, the old backup is untouched.
 */
export async function saveBackupDraft(api: ChatClient, me: string, device: DeviceHandle, draft: BackupDraft, typed: [string, string]): Promise<{ kept: number }> {
    const cloud = cloudStore();
    if (!cloud) throw new Error('Backup codes need the Telegram app (Telegram keeps the locked backup).');
    if (!groupsMatch(draft.code, draft.groups, typed)) throw new Error(`Groups ${draft.groups[0]} and ${draft.groups[1]} don't match the code. Check what you wrote down.`);
    const keys = await keysWithGen(api, me, device);
    const logSeq = (await myCheckedLog(api, me, device)).state.seq; // a removal after this makes the new code exposed
    const current = Math.max((await api.backupGen()).gen, backupGenOf(await cloud.get(BACKUP_KEY)));
    const gen = current + 1;
    try { await api.claimBackupGen(gen); } catch (e: any) {
        if (e?.code === 'backup-newer' || e?.status === 409) throw new Error('A newer backup code was made on another device. That code is the current one; this one was not saved.');
        throw e;
    }
    const salt = await newSalt();
    const lockKey = await deriveBackupKey(draft.code, salt);
    const { blob, kept } = await sealBackup(lockKey, salt, keys, undefined, undefined, gen);
    await cloud.set(BACKUP_NEXT, blob);
    const back = await cloud.get(BACKUP_NEXT);
    if (back !== blob) throw new Error('Telegram did not keep the new backup. Your old backup is unchanged. Try again.');
    const opened = await openBackupFull(await deriveBackupKey(draft.code, salt), back);
    if (opened.gen !== gen || opened.keys.length !== kept) throw new Error('The new backup did not check out. Your old backup is unchanged. Try again.');
    await cloud.set(BACKUP_KEY, blob);
    // Read the swap back too (whole-picture review): if Telegram didn't keep it, the checked copy stays in the spare slot.
    if ((await cloud.get(BACKUP_KEY)) !== blob) throw new Error('Telegram did not keep the new backup. Try again: the new backup is kept aside until it is saved.');
    await cloud.remove(BACKUP_NEXT);
    await cloud.set(BACKUP_SEQ, String(logSeq));
    await cloud.remove(BACKUP_EXPOSED);
    // The lock key (not the code) stays on this device, encrypted, so weekly new keys can be added.
    await vaultStore(device).set('backup', JSON.stringify({ key: toB64(lockKey), salt: toB64(salt), gen, seq: logSeq }));
    return { kept };
}

/** Re-lock the backup with the newest keys (after a key change), without asking for the code. */
export async function refreshBackup(api: ChatClient, me: string, device: DeviceHandle): Promise<void> {
    const raw = await vaultStore(device).get('backup');
    const cloud = cloudStore();
    if (!raw || !cloud) return;
    const { key, salt, gen, seq } = JSON.parse(raw);
    // Another device made a newer backup, or turned it off: this device's lock key is old. Never overwrite (E3).
    const stored = await cloud.get(BACKUP_KEY);
    if (!stored || backupGenOf(stored) !== (gen ?? 0)) { await vaultStore(device).set('backup', ''); return; }
    // A removed device may know this code: new keys are never locked with it (whole-picture review, W-A). Only a new
    // code (saveBackupDraft) replaces it. Known from the flag on Telegram's cloud, or from the log itself: a removal
    // after this backup was made (so a removal from another device, by wallet or on-chain is caught too).
    if ((await cloud.get(BACKUP_EXPOSED)) === '1') return;
    const { entries } = await myCheckedLog(api, me, device);
    if (removalAfter(entries, Number.isSafeInteger(seq) ? seq : 0)) { await cloud.set(BACKUP_EXPOSED, '1').catch(() => undefined); return; }
    await cloud.set(BACKUP_KEY, (await sealBackup(fromB64(key), fromB64(salt), await keysWithGen(api, me, device), undefined, undefined, gen)).blob);
}

/** Is there a device removal in the log after log position `seq`? (A backup made at `seq` may be known to it.) */
export function removalAfter(entries: { entry: string }[], seq: number): boolean {
    return entries.some((se) => { try { const e = JSON.parse(se.entry); return e.type === 'remove' && Number(e.seq) > seq; } catch { return false; } });
}

/** A device was removed that may know the backup code: keep the old backup, but mark it to be replaced (C3). */
export async function markBackupExposed(): Promise<boolean> {
    const cloud = cloudStore();
    if (!cloud || !(await cloud.get(BACKUP_KEY))) return false;
    await cloud.set(BACKUP_EXPOSED, '1');
    return true;
}

export async function turnOffBackup(device: DeviceHandle): Promise<void> {
    await cloudStore()?.remove(BACKUP_KEY);
    await cloudStore()?.remove(BACKUP_EXPOSED);
    await cloudStore()?.remove(BACKUP_SEQ);
    await vaultStore(device).set('backup', '');
}

/**
 * On a new device: open the backup with the typed code and keep the keys (encrypted on this device)
 * until this device is in the key log; its first new account key then carries them (older messages).
 */
export async function loadBackupWithCode(device: DeviceHandle, code: string): Promise<number> {
    const cloud = cloudStore();
    const blob = cloud ? await cloud.get(BACKUP_KEY) : null;
    if (!blob) throw new Error('No backup was found for this Telegram account.');
    backupParams(blob);
    const keys = await openBackup(code, blob);
    if (!keys.length) throw new Error('The backup has no keys in it.');
    await vaultStore(device).set('restoreKeys', JSON.stringify(keys));
    return keys.length;
}

export const ROTATE_SECONDS = 7 * 86400;
export const RENEW_BEFORE = 3 * 86400;

/**
 * Housekeeping when locked chat opens: renew this device's 7-day certificate when it ends within 3
 * days (building on the newest head), and make a new account key when the current one is 7 days old
 * or the set of devices changed since it was made.
 */
export async function maintain(api: ChatClient, me: string, device: DeviceHandle): Promise<{ renewed: boolean; rotated: boolean }> {
    await e2eeReady();
    // A wallet-only removal waiting its 24 h is put in first when it can be (on-chain seen, or its wait is over):
    // any other step would push it out of date, so routine steps pause while it waits (whole-picture review, W-B).
    // No exception for a certificate about to end (round 2, ChatGPT, DeepSeek, Mistral, Perplexity): any key step
    // would push the waiting removal out of date. A device whose certificate ends meanwhile is brought back after.
    await checkBackupExposure(api, me, device).catch(() => undefined);
    if (await landWaitingRemoval(api, me, device) === 'waiting') return { renewed: false, rotated: false };
    let { state, entries } = await myCheckedLog(api, me, device);
    const now = Math.floor(Date.now() / 1000);
    const mine = state.devices.get(b64url(device.signer.signPk));
    let renewed = false;
    if (mine && !mine.removed && mine.expires > now && mine.expires - now < RENEW_BEFORE) {
        const entry = canonical({ v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'renew', time: now, target: b64url(device.signer.signPk), expires: now + CERT_SECONDS });
        const sig = await device.signer.signRaw(entrySigMessage(entry));
        await api.keyStep(entry, { by: 'device', device: b64url(device.signer.signPk), sig: b64url(sig) });
        renewed = true;
        ({ state, entries } = await myCheckedLog(api, me, device));
    }
    const accEntry = [...entries].reverse().find((se) => JSON.parse(se.entry).type === 'account');
    const active = new Set(activeDevices(state, now).map((d) => d.card.signPk));
    const sealed = new Set<string>(accEntry ? JSON.parse(accEntry.entry).account.seals.map((x: any) => x.device) : []);
    const changed = active.size !== sealed.size || [...active].some((k) => !sealed.has(k));
    const old = !accEntry || now - accEntry.at >= ROTATE_SECONDS;
    let rotated = false;
    if (mine && !mine.removed && (changed || old)) { await newAccountGeneration(api, me, device); rotated = true; }
    return { renewed, rotated };
}

/**
 * A wallet-only removal waiting on the server: put it into the log as soon as it may go in (its on-chain transaction
 * is seen, or its 24 h are over). Any of my active devices can do it, except the one being removed (the server
 * refuses that one). 'none' = nothing waits, 'landed' = it went in now, 'waiting' = it still waits.
 * (Whole-picture review, W-B: before, nothing finished a waiting removal unless the remover kept the screen open.)
 */
const lastOnChainCheck = new Map<string, number>(); // per wallet (round 3, Meta)
export async function landWaitingRemoval(api: ChatClient, me: string, device: DeviceHandle): Promise<'none' | 'landed' | 'waiting'> {
    const log = await api.keyLog(me);
    if (!log.pending || typeof log.pending.entry !== 'string') return 'none';
    let e: any;
    try { e = JSON.parse(log.pending.entry); } catch { return 'none'; }
    if (e?.type !== 'remove') return 'none';
    if (e.target === b64url(device.signer.signPk)) return 'waiting';
    const now = Math.floor(Date.now() / 1000);
    try {
        if (Number(log.pending.readyAt) <= now) { await api.keyFinish(); return 'landed'; }
        // At most once every 5 minutes from here, so routine openings don't use up the server's 30-an-hour
        // allowance that the removal screen's own polling needs (round 2, Perplexity).
        if (REVOKE_ADDRESS && Date.now() - (lastOnChainCheck.get(me) ?? 0) > 5 * 60_000) {
            lastOnChainCheck.set(me, Date.now());
            if ((await api.keyPendingOnChain()).done) return 'landed';
        }
    } catch { /* another account started it, or it was stopped: it stays as the server says */ }
    return 'waiting';
}

/** This (new) device asks to join (item 67 review, H3): no code yet; poll joinCode until the other device answered. */
export async function askToJoin(api: ChatClient, device: DeviceHandle, name: string): Promise<JoinTicket> {
    return startJoin(api, device.signer, device.boxPk, device.kind, name);
}

/** An existing device approves a join request (instant: no 24 h wait, it's signed by a device). */
export async function approveJoin(api: ChatClient, me: string, device: DeviceHandle, rid: string, typed: string): Promise<void> {
    const { state } = await myCheckedLog(api, me, device);
    // Read the requests again right now and work out the code from THIS device's own half (never the server's copy),
    // so a request that ran out, changed or got a twin since the screen last looked is never approved (part 23B review).
    const known = new Set(state.devices.keys());
    const rows = await joinRows((await api.keyRequests()).requests.filter((r) => !known.has(r.card.signPk)), b64url(device.signer.signPk));
    const join = rows.find((j) => j.rid === rid);
    // Only after both halves are in (item 67 review, H3) and the person typed the code the new device shows.
    if (!join || join.state !== 'ready' || !join.code) throw new Error('This request ran out or changed. Nothing was approved. Ask the new device to try again.');
    const check = approveCheck(join, typed, rows.filter((j) => j.state === 'ready'));
    if (check === 'twin') throw new Error('Two requests show the same code. Nothing was approved. Ask the new device to try again.');
    if (check !== 'ok') throw new Error("That code doesn't match the new device. Nothing was approved.");
    const card = { ...join.card, name: '' };
    const now = Math.floor(Date.now() / 1000);
    card.name = await logDeviceName(join.card.name, join.card.kind, state.account?.pk);
    const entry = canonical({ v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'add', time: now, device: card, expires: now + CERT_SECONDS });
    const sig = await device.signer.signRaw(entrySigMessage(entry));
    await api.keyStep(entry, { by: 'device', device: b64url(device.signer.signPk), sig: b64url(sig) });
    await newAccountGeneration(api, me, device);
}

/** Stop a device that was approved with the wallet only and is still waiting its 24 hours. */
export async function stopWaitingDevice(api: ChatClient, device: DeviceHandle, pendingHash: string): Promise<void> {
    const { cancelSigMessage } = await import('./keylog');
    const sig = await device.signer.signRaw(cancelSigMessage(pendingHash));
    await api.keyCancel(b64url(device.signer.signPk), b64url(sig));
}

// A removal whose 0.01 GRAM was already sent, kept on this phone for 7 days (part 22 review), so a retry after a failed log step
// finishes the log step without paying again (item 67 review, M18).
const paid = paidMemory(() => (typeof localStorage === 'undefined' ? null : localStorage), `e2ee_revoke_paid_${NETWORK}`);
const removalPaid = (target: string) => paid.has(target);
const markPaid = (target: string, on: boolean) => paid.mark(target, on);
async function payRemovalOnce(target: string, sendTx: (to: string, gram: string, payloadBoc: string) => Promise<void>) {
    if (!REVOKE_ADDRESS || removalPaid(target)) return;
    await sendTx(REVOKE_ADDRESS, REVOKE_GRAM, revokePayloadBoc(target));
    markPaid(target, true);
}

/**
 * After a wallet-approved removal step: when the server keeps it waiting (its 24 h rule for wallet-only removals,
 * item 67 review H6) because the on-chain transaction hadn't landed yet, ask it to look again for up to ~2 minutes.
 * Returns true once the removal is in the log.
 */
async function landRemoval(api: ChatClient, r: { pending: boolean; readyAt?: number }, wait = (ms: number) => new Promise((res) => setTimeout(res, ms))): Promise<boolean> {
    if (!r.pending) return true;
    // A retry of a removal that already waited its 24 h: put it in now (round 2, Perplexity).
    if (Number(r.readyAt) > 0 && Number(r.readyAt) <= Math.floor(Date.now() / 1000)) {
        try { await api.keyFinish(); return true; } catch { /* stopped, or keys changed: falls through */ }
    }
    if (!REVOKE_ADDRESS) return false;
    for (let i = 0; i < 12; i++) {
        await wait(10_000);
        try { if ((await api.keyPendingOnChain()).done) return true; } catch { /* try again */ }
    }
    return false;
}
// Says only what is known: the wallet sent it; nobody has seen it on the blockchain yet (round 2, Perplexity).
export const REMOVAL_SLOW = "Your wallet sent the removal, but the blockchain doesn't show it yet. Once it does (usually within a few minutes), your other devices and the people you chat with treat that device as removed. Open Devices again in a few minutes. You won't pay again if you retry within 7 days, and without the transaction the removal still goes through after 24 hours.";

/**
 * Remove a device: first the on-chain transaction from the person's own wallet (sendTx asks TON
 * Connect; the person pays about 0.01 GRAM plus network fee), then the log step, then a new account key
 * so the removed device can't read anything new.
 */
export async function removeDevice(api: ChatClient, me: string, device: DeviceHandle, target: string,
    sendTx: (to: string, gram: string, payloadBoc: string) => Promise<void>,
    walletProof?: (payload: string) => Promise<WalletProof>): Promise<{ backupReset: boolean; byWallet: boolean }> {
    if (!REVOKE_ADDRESS) throw new Error('Removing devices is not switched on yet.');
    const self = b64url(device.signer.signPk);
    // The screen never offers this; if anything asks, nothing is paid for a step that wouldn't be sent (Meta W3).
    if (target === self) throw new Error('To take this device out, use "Remove this device" on it.');
    await payRemovalOnce(target, sendTx);
    // A failure between the payment and an accepted log step says the 0.01 GRAM already went out (the paid mark is
    // kept, so a retry only asks for the free step), never "nothing changed" (part 23 review).
    const paidStep = async <T,>(f: () => Promise<T>): Promise<T> => {
        try { return await f(); } catch (e) {
            if (removalPaid(target)) throw Object.assign(e instanceof Error ? e : new Error(String(e)), { revokeTxSent: true });
            throw e;
        }
    };
    const { state } = await paidStep(() => myCheckedLog(api, me, device));
    let byWallet = false;
    if (target !== self) {
        const now = Math.floor(Date.now() / 1000);
        const entry = canonical({ v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'remove', time: now, target });
        // This device may sign the removal only for a device added through it, and never to end up alone with
        // its own tree; otherwise the wallet signs the step (item 67 review, F1-F3).
        if (deviceRemoveBlock(state, self, target, now) === null) {
            await paidStep(async () => {
                const sig = await device.signer.signRaw(entrySigMessage(entry));
                return api.keyStep(entry, { by: 'device', device: self, sig: b64url(sig) });
            });
        } else {
            const r = await paidStep(async () => {
                if (!walletProof) throw new Error('Removing this device needs your wallet to approve it.');
                const { nonce } = await api.keyNonce();
                const wp = await walletProof(walletPayload(nonce, await entryHash(entry, C)));
                return api.keyStep(entry, wp.stateInit ? { by: 'wallet', proof: wp.proof, stateInit: wp.stateInit } : { by: 'wallet', proof: wp.proof });
            });
            byWallet = true;
            await markBackupExposed().catch(() => false); // also when it still has to land (round 2, Perplexity)
            if (!(await landRemoval(api, r))) throw new Error(REMOVAL_SLOW); // paid mark kept: a retry won't pay again
        }
        markPaid(target, false);
        // The old backup code may have been seen or saved on the removed device: the old backup stays (so there is
        // never a moment without one) but is marked to be replaced; every device asks for a new code (C3). Marked
        // BEFORE the new account key, so the new key is never locked with that code (whole-picture review, W-A).
        // A Telegram cloud hiccup here doesn't undo a removal that already happened: the log check in
        // refreshBackup still stops the old code from getting new keys.
        const exposed = await markBackupExposed().catch(() => true);
        await newAccountGeneration(api, me, device);
        if (exposed) return { backupReset: true, byWallet };
    }
    return { backupReset: false, byWallet };
}

/**
 * This device takes itself out (phone swap, giving a device away): a log step signed by this device only, with no
 * wallet and no on-chain transaction. A transaction would name this device on the blockchain, and every app treats
 * an on-chain removal as removing the devices added through it too; a device that leaves by itself keeps the
 * devices it paired, so a new phone paired by the old one stays (whole-picture review, round 3, Perplexity).
 * Then this device forgets its keys; your other devices make a new chat key on their next check.
 */
export async function removeThisDevice(api: ChatClient, me: string, device: DeviceHandle): Promise<void> {
    await e2eeReady();
    // A waiting wallet-only removal would be pushed out of date by any other step (W-B): finish or stop it first.
    if (await landWaitingRemoval(api, me, device) === 'waiting') {
        throw new Error('A device removal is waiting. Let it finish or stop it, then try again.');
    }
    const { state } = await myCheckedLog(api, me, device);
    const self = b64url(device.signer.signPk);
    const mine = state.devices.get(self);
    if (mine && !mine.removed) {
        // This device may have seen the backup code: mark it BEFORE the step, and stop if that can't be saved
        // (round 4, ChatGPT). Other devices also see the removal in the log (checkBackupExposure).
        await markBackupExposed();
        const now = Math.floor(Date.now() / 1000);
        const entry = canonical({ v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'remove', time: now, target: self });
        const sig = await device.signer.signRaw(entrySigMessage(entry));
        await api.keyStep(entry, { by: 'device', device: self, sig: b64url(sig) });
    }
    // Strict: if a key can't be deleted, the marker stays and the person is told (round 4, ChatGPT).
    try { await forgetThisDevice(keystoreEnv(), true); } catch {
        throw new Error(REMOVED_KEYS_LEFT);
    }
}
export const REMOVED_KEYS_LEFT = "This device is removed from locked chat, but its keys couldn't be deleted here. Tap \"Set up as a new device\" on the chat screen to replace them, or clear Telegram's data for this app.";

/**
 * Lost every trusted device and a lost or stolen one is still in the log (it could keep stopping new
 * devices)? The WALLET removes it: the on-chain transaction (when removal is switched on), then a
 * wallet-approved remove step. Instant once the transaction is on the blockchain (without it, a wallet-only removal
 * waits 24 h: item 67 review, H6); a new account key follows as soon as one of your devices is active.
 */
export async function removeWithWallet(api: ChatClient, me: string, target: string,
    walletProof: (payload: string) => Promise<WalletProof>, sendTx: (to: string, gram: string, payloadBoc: string) => Promise<void>): Promise<void> {
    await payRemovalOnce(target, sendTx);
    let step: { pending: boolean; readyAt?: number };
    try {
        const r = await api.keyLog(me);
        const now = Math.floor(Date.now() / 1000);
        const entry = canonical({ v: 1, net: NETWORK, wallet: me, seq: r.seq + 1, prev: r.head ?? GENESIS, type: 'remove', time: now, target });
        const { nonce } = await api.keyNonce();
        const wp = await walletProof(walletPayload(nonce, await entryHash(entry, C)));
        step = await api.keyStep(entry, wp.stateInit ? { by: 'wallet', proof: wp.proof, stateInit: wp.stateInit } : { by: 'wallet', proof: wp.proof });
    } catch (e) {
        // The 0.01 GRAM already left the wallet (now or on an earlier try): say so, so the person isn't told "nothing
        // changed"; the paid mark is kept, so a retry only asks for the free approval (part 22 review, M18).
        if (removalPaid(target)) throw Object.assign(e instanceof Error ? e : new Error(String(e)), { revokeTxSent: true });
        throw e;
    }
    // The removed device may know the backup code: marked as soon as the removal is accepted, also when it still
    // has to land (round 2, Perplexity).
    await markBackupExposed().catch(() => false);
    if (!(await landRemoval(api, step))) throw new Error(REMOVAL_SLOW); // paid mark kept: a retry won't pay again
    markPaid(target, false);
}

/** The devices in my log right now (for the "remove with wallet" list on the waiting card). */
export async function activeDeviceList(api: ChatClient, me: string): Promise<{ signPk: string; name: string; kind: 'phone' | 'desktop'; addedAt: number }[]> {
    const r = await api.keyLog(me);
    if (!r.entries.length) return [];
    const res = await checkPeerLog(peerEnv(), NETWORK, me, r.entries as StoredEntry[], null, Math.floor(Date.now() / 1000));
    // No device here, so no account key: sealed names show as "Phone" / "Computer" (item 67 review, M20).
    return activeDevices(res.state, Math.floor(Date.now() / 1000)).map((d) => ({ signPk: d.card.signPk, name: isSealedName(d.card.name) ? kindName(d.card.kind) : d.card.name, kind: d.card.kind, addedAt: d.addedAt }));
}

/** A ready locked-chat session for one chat on this device. */
export async function openSession(api: ChatClient, chatId: string, me: string, peer: string, device: DeviceHandle): Promise<LockedChat> {
    const mine = await myCheckedLog(api, me, device);
    return new LockedChat({
        net: NETWORK, chatId, me, peer, device,
        myLog: async () => (await myCheckedLog(api, me, device)).state,
        accountKeys: await accountKeysFor(mine.entries, device),
        reloadAccountKeys: async () => accountKeysFor((await myCheckedLog(api, me, device)).entries, device),
        transport: transport(api), peerEnv: peerEnv(), store: vaultStore(device),
        root: E2EE_ROOT ? rootChecker({
            c: C, net: NETWORK, fetch: (u, i) => chainFetch(u, i), providers: NETWORK === 'mainnet' ? MAINNET_PROVIDERS : TESTNET_PROVIDERS,
            publisher: E2EE_ROOT, store: vaultStore(device), proof: async (w, n) => (await api.keyProof(w, n)).proof,
        }) : undefined,
    });
}

/** Is this device an active member of my key log with an account key it can open? */
export function deviceStatus(state: LogState, device: DeviceHandle): 'active' | 'expired' | 'removed' | 'absent' | 'no-account' {
    const d = state.devices.get(b64url(device.signer.signPk));
    if (!d) return 'absent';
    if (d.removed) return 'removed';
    if (d.expires <= Math.floor(Date.now() / 1000)) return 'expired';
    if (!state.account) return 'no-account';
    return 'active';
}

export type DeviceRow = { signPk: string; name: string; kind: 'phone' | 'desktop'; addedAt: number; expires: number; thisDevice: boolean; byWallet: boolean;
    /** Names of active devices added through this one: removing it removes them too (C1(c)). */ alsoRemoves?: string[]; /** Removing it would remove THIS device too. */ removesThis?: boolean; /** Removing it would leave no device (E2(c)). */ leavesNone?: boolean };

/** Everything the Devices sheet shows: active devices, join requests (with codes), a waiting wallet-only device. */
export async function devicesOverview(api: ChatClient, me: string, device: DeviceHandle): Promise<{
    devices: DeviceRow[]; joins: JoinRow[]; waiting: { hash: string; name: string; readyAt: number } | null; canRemove: boolean;
}> {
    const { state, entries } = await myCheckedLog(api, me, device);
    const now = Math.floor(Date.now() / 1000);
    const mine = b64url(device.signer.signPk);
    // Names are sealed to my account key (item 67 review, M20): open them with every generation I hold.
    const keys = await accountKeysFor(entries, device).catch(() => []);
    const devices: DeviceRow[] = (await Promise.all(activeDevices(state, now).map(async (d) => ({
        signPk: d.card.signPk, name: await ownDeviceName(d.card, keys), kind: d.card.kind, addedAt: d.addedAt, expires: d.expires, thisDevice: d.card.signPk === mine, byWallet: d.byWallet,
    })))).sort((a, b) => Number(b.thisDevice) - Number(a.thisDevice) || a.addedAt - b.addedAt);
    // Which devices go with each one if it is removed (the agreed cascade): shown on the removal screen first.
    const nameOf = new Map(devices.map((d) => [d.signPk, d.name]));
    for (const d of devices) {
        const tree = [...approvalTree(state, d.signPk)].filter((k) => nameOf.has(k));
        d.alsoRemoves = tree.map((k) => nameOf.get(k)!);
        d.removesThis = tree.includes(mine);
        d.leavesNone = tree.length + 1 >= devices.length;
    }
    const known = new Set(state.devices.keys());
    const reqs = (await api.keyRequests()).requests.filter((r) => !known.has(r.card.signPk));
    const joins = await joinRows(reqs, mine);
    const log = await api.keyLog(me);
    let waiting: { hash: string; name: string; readyAt: number; kind: 'join' | 'renew' | 'remove'; self: boolean } | null = null;
    if (log.pending && typeof log.pending.entry === 'string') {
        try {
            const e = JSON.parse(log.pending.entry);
            const card = e.device ?? state.devices.get(e.target)?.card;
            const kind = e.type === 'remove' ? 'remove' : e.type === 'renew' ? 'renew' : 'join';
            waiting = { hash: String(log.pending.hash), name: card ? await ownDeviceName({ name: String(card.name ?? ''), kind: card.kind === 'desktop' ? 'desktop' : 'phone' }, keys) : 'Device', readyAt: Number(log.pending.readyAt), kind, self: kind === 'remove' && e.target === mine };
        } catch { waiting = null; }
    }
    return { devices, joins, waiting, canRemove: !!REVOKE_ADDRESS };
}

/** Has this device been approved into the log yet? (polled while it waits for the other device) */
export async function isApproved(api: ChatClient, me: string, device: DeviceHandle): Promise<boolean> {
    const r = await api.keyLog(me);
    const pkStr = b64url(device.signer.signPk);
    if (!r.entries.some((se: StoredEntry) => se.entry.includes(pkStr))) return false;
    const { state } = await myCheckedLog(api, me, device);
    return deviceStatus(state, device) === 'active';
}

export { CHAIN_ID, answerJoin, joinCode };
export type { JoinRow, JoinTicket };
