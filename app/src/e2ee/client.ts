// Locked chat glue for the app (item 60): builds the real device storage, the chat-server transport,
// and the steps that put this device into the person's key log. Only loaded when VITE_E2EE is "1".

import { CHAIN_ID, NETWORK } from '../config';
import type { ChatClient } from '../chatCore';
import { e2eeReady, fromB64, newAccountKey, toB64, utf8 } from './core';
import {
    DeviceHandle, KeystoreEnv, LoadResult, idbKeyDb, loadDevice, localMarkerStore, restorePhoneKey, startNewDevice, tgMarkerStore,
} from './keystore';
import {
    CERT_SECONDS, GENESIS, LogState, StoredEntry, activeDevices, b64url, canonical, entryHash, entrySigMessage, walletPayload, webCryptoFns,
} from './keylog';
import { MAINNET_PROVIDERS, PeerEnv, Pin, TESTNET_PROVIDERS, checkPeerLog } from './peer';
import { DeviceStore, LockedChat, Transport, accountKeysFor } from './session';
import { Address } from '@ton/core';

export const C = webCryptoFns();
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

export function peerEnv(): PeerEnv {
    return {
        crypto: C, domain: window.location.hostname, fetch: (u, i) => fetch(u, i),
        providers: NETWORK === 'mainnet' ? MAINNET_PROVIDERS : TESTNET_PROVIDERS, keyCache: new Map(),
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
    const entry = canonical({
        v: 1, net: NETWORK, wallet: me, seq: r.seq + 1, prev: r.head ?? GENESIS, type: 'add', time: now,
        device: { signPk: b64url(device.signer.signPk), boxPk: b64url(device.boxPk), kind: device.kind, name: name.slice(0, 40) },
        expires: now + CERT_SECONDS,
    });
    const { nonce } = await api.keyNonce();
    const wp = await walletProof(walletPayload(nonce, await entryHash(entry, C)));
    const res = await api.keyStep(entry, wp.stateInit ? { by: 'wallet', proof: wp.proof, stateInit: wp.stateInit } : { by: 'wallet', proof: wp.proof });
    if (res.pending) return { pending: true, readyAt: res.readyAt };
    await newAccountGeneration(api, me, device);
    return { pending: false };
}

/** A new account key, sealed to every active device, signed by this device (also used for rotation, item 61). */
export async function newAccountGeneration(api: ChatClient, me: string, device: DeviceHandle): Promise<void> {
    const s = await e2eeReady();
    const { state } = await myCheckedLog(api, me, device);
    const acc = newAccountKey();
    const now = Math.floor(Date.now() / 1000);
    const seals = activeDevices(state, now).map((d) => ({ device: d.card.signPk, box: b64url(s.crypto_box_seal(acc.sk, fromB64(d.card.boxPk))) }));
    const entry = canonical({
        v: 1, net: NETWORK, wallet: me, seq: state.seq + 1, prev: state.head, type: 'account', time: now,
        account: { gen: (state.account?.gen ?? 0) + 1, pk: b64url(acc.pk), seals },
    });
    const sig = await device.signer.signRaw(entrySigMessage(entry));
    await api.keyStep(entry, { by: 'device', device: b64url(device.signer.signPk), sig: b64url(sig) });
    s.memzero(acc.sk);
}

/** A ready locked-chat session for one chat on this device. */
export async function openSession(api: ChatClient, chatId: string, me: string, peer: string, device: DeviceHandle): Promise<LockedChat> {
    const mine = await myCheckedLog(api, me, device);
    return new LockedChat({
        net: NETWORK, chatId, me, peer, device,
        myLog: async () => (await myCheckedLog(api, me, device)).state,
        accountKeys: await accountKeysFor(mine.entries, device),
        transport: transport(api), peerEnv: peerEnv(), store: vaultStore(device),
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

export { CHAIN_ID };
