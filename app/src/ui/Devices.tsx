// Locked chat: the Devices sheet (item 61). Lists this person's devices, approves a new device with a
// 6-digit code (instant, no wallet), stops a device that was approved with the wallet only and is still
// waiting its 24 hours, and removes a device with a small transaction from the person's own wallet.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatClient, chatErrorText } from '../chatCore';
import type { LockedView } from './Locked';
import type { DeviceRow, JoinRow } from '../e2ee/client';
import { BACKUP_WARNING } from '../e2ee/texts';
import { plainLabel } from '../labelText';
import { approveCheck } from '../e2ee/deviceCheck';
import { isTamperStop, keyTag, stopText, uniqueDevices, waitingText } from './lockedRules';
export { keyTag, uniqueDevices };

export type Overview = { devices: DeviceRow[]; joins: JoinRow[]; waiting: { hash: string; name: string; readyAt: number; kind?: 'join' | 'renew' | 'remove'; self?: boolean } | null; canRemove: boolean };
/** code/groups/step: a new code being made (not saved until the person types two groups back, item 67 review C3).
 *  exposed: a removed device may know the current code; the old backup stays until a new one is saved. */
export type Backup = { on: boolean | null; available?: boolean; exposed?: boolean; code?: string; groups?: [number, number]; step?: 'show' | 'confirm' };
export type Confirm = { kind: 'approve'; join: JoinRow } | { kind: 'remove'; device: DeviceRow } | { kind: 'leave'; only: boolean }
    | { kind: 'stop'; hash: string; name: string; removal?: boolean } | { kind: 'backupOff' } | null;


const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const kindWord = (k: 'phone' | 'desktop') => (k === 'desktop' ? 'Computer' : 'Phone');
/** Device names never show hidden or direction-changing characters (part 23 review). */
const nameOf = (n: string) => plainLabel(n) || 'Unnamed device';
/** A removal that failed: say plainly whether the 0.01 GRAM already left the wallet (part 23 review). */
export function deviceRemoveErrorText(e: unknown, name: string): string {
    const base = removeErrorBase(e, name);
    // The wallet proof step may have disconnected the trading wallet: say so, as the waiting card does (part 23B).
    return e instanceof Error && (e as Error & { walletDisconnected?: boolean }).walletDisconnected
        ? `${base} Your trading wallet was disconnected for this step: connect it again to trade.` : base;
}
/** Approve's own plain texts ("That code doesn't match…") are shown as they are; anything else keeps the
 *  usual chat text. Before this, a wrong code showed "Chat is unreachable" (part 23B round 2, Perplexity). */
export function approveErrorText(e: unknown): string {
    if (e instanceof Error && / Nothing was approved\./.test(e.message)) return e.message;
    return chatErrorText(e);
}

function removeErrorBase(e: unknown, name: string): string {
    // A safety check (tampered or forked keys) stopped it after the payment: say both, never "tap again" alone (part 23B).
    if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent && isTamperStop(e))
        return `Your wallet already sent the 0.01 GRAM, but a safety check stopped removing "${name}": ${stopText(e)} Don't retry until this is cleared.`;
    if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent)
        return `Removing "${name}" didn't finish, but your wallet already sent the 0.01 GRAM. Tap Remove again within 7 days: it only asks for the free approval, not another payment.`;
    if (e instanceof Error && /^Your wallet sent the removal/.test(e.message)) return e.message;
    if (e instanceof Error && /closed|reject|cancel|noproof/i.test(e.message)) return 'The wallet did not send anything. Nothing changed.';
    return `Removing "${name}" didn't finish. ${chatErrorText(e)}`;
}

export function DevicesSheet({ v, api, sendTx, onClose }: {
    v: LockedView; api: () => ChatClient; onClose: () => void;
    /** Asks TON Connect to send one small transaction from the person's own wallet. */
    sendTx: (to: string, gram: string, payloadBoc: string) => Promise<void>;
}) {
    const [o, setO] = useState<Overview | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState<Confirm>(null);
    const [hidden, setHidden] = useState<Set<string>>(new Set());
    const [backup, setBackup] = useState<Backup>({ on: null });
    const [note, setNote] = useState('');

    // The 8 s (or 2 s) refresh and the refresh after an action can overlap: only the newest answer may change the
    // sheet, and an approve card for a request that ran out or changed is closed (part 23 review).
    const loadNo = useRef(0);
    const load = useCallback(async () => {
        const device = v.device();
        const no = ++loadNo.current;
        if (!device || !v.me) { setO(null); setConfirm(null); return; } // this device is gone: show nothing old (part 23B)
        const c = await import('../e2ee/client');
        const next = await c.devicesOverview(api(), v.me, device);
        const on = await c.backupIsOn(device);
        await c.checkBackupExposure(api(), v.me, device).catch(() => undefined);
        const exposed = await c.backupExposed().catch(() => false);
        if (no !== loadNo.current) return;
        setO(next);
        setConfirm((cf) => (cf?.kind === 'approve' && !next.joins.some((j) => j.rid === cf.join.rid && j.state === 'ready' && j.code === cf.join.code) ? null : cf));
        setBackup((b) => ({ ...b, on, exposed, available: !!c.cloudStore() }));
    }, [v.me]);

    useEffect(() => {
        load().catch((e) => setError(chatErrorText(e)));
        const t = setInterval(() => { load().catch(() => { /* keep the last list */ }); }, 8000);
        return () => clearInterval(t);
    }, [load]);

    const busyNow = useRef(false);
    const run = async (f: () => Promise<void>, ok?: () => void, errText?: (e: unknown) => string) => {
        if (busyNow.current) return; // one action at a time (part 23 review)
        busyNow.current = true;
        setBusy(true); setError(''); setNote('');
        try { await f(); } catch (e) {
            setError(errText ? errText(e) : e instanceof Error && /closed|reject|cancel/i.test(e.message) ? 'The wallet did not send anything. Nothing changed.' : chatErrorText(e));
            busyNow.current = false; setBusy(false);
            return;
        }
        ok?.(); setConfirm(null);
        // The step itself worked: a failed refresh afterwards must not look like a failed step (R8).
        try { await load(); } catch { setError('Done. The list below may be out of date; it refreshes by itself.'); }
        v.reload();
        busyNow.current = false; setBusy(false);
    };

    // The typed code goes along: the client reads the requests again and checks it at the moment of approving (part 23B).
    const approve = (j: JoinRow, typed: string) => run(async () => {
        const c = await import('../e2ee/client');
        await c.approveJoin(api(), v.me, v.device()!, j.rid, typed);
    }, undefined, approveErrorText);
    /** "Make the code": this device adds its random half; the code appears once the new device answers (item 67 review, H3). */
    const showCode = (j: JoinRow) => run(async () => {
        const c = await import('../e2ee/client');
        await c.answerJoin(api(), v.device()!.signer, j.rid);
    });
    // While a code is on its way, look every 2 seconds instead of every 8.
    const codeComing = !!o?.joins.some((j) => j.state === 'waiting');
    useEffect(() => {
        if (!codeComing) return;
        const t = setInterval(() => { load().catch(() => { /* keep the last list */ }); }, 2000);
        return () => clearInterval(t);
    }, [codeComing, load]);
    const remove = (d: DeviceRow) => run(async () => {
        const c = await import('../e2ee/client');
        // The client remembers a sent 0.01 GRAM for 7 days and tags a later failure revokeTxSent (round 3, Perplexity; part 23).
        const r = await c.removeDevice(api(), v.me, v.device()!, d.signPk, sendTx, v.walletProof);
        if (r.backupReset) setNote(`"${nameOf(d.name)}" might know your backup code. Make a new code below. Your old backup stays until the new one is saved.`);
    }, undefined, (e) => deviceRemoveErrorText(e, nameOf(d.name)));
    /** This device takes itself out: no wallet, no transaction; the devices it paired stay (round 3, Perplexity). */
    const leave = async () => {
        if (busyNow.current) return;
        busyNow.current = true;
        setBusy(true); setError(''); setNote('');
        try {
            const c = await import('../e2ee/client');
            await c.removeThisDevice(api(), v.me, v.device()!);
        } catch (e) { setError(e instanceof Error && /^(A device removal is waiting|This device is removed from locked chat)/.test(e.message) ? e.message : e instanceof Error && !('status' in e) ? 'Nothing was removed. Check your connection and try again.' : chatErrorText(e)); busyNow.current = false; setBusy(false); return; }
        // Its keys are gone: no list to refresh here. The chat screen shows the set-up card again.
        setConfirm(null); busyNow.current = false; setBusy(false); v.reload(); onClose();
    };
    const stopWaiting = (hash: string) => run(async () => {
        const c = await import('../e2ee/client');
        await c.stopWaitingDevice(api(), v.device()!, hash);
    });

    const backupOn = () => run(async () => {
        const c = await import('../e2ee/client');
        const d = await c.makeBackupDraft();
        setBackup((b) => ({ ...b, code: d.code, groups: d.groups, step: 'show' }));
    });
    const backupSave = (typed: [string, string]) => run(async () => {
        const c = await import('../e2ee/client');
        await c.saveBackupDraft(api(), v.me, v.device()!, { code: backup.code!, groups: backup.groups! }, typed);
        setBackup({ on: true, available: true, exposed: false });
    });
    const backupOff = () => run(async () => {
        const c = await import('../e2ee/client');
        await c.turnOffBackup(v.device()!);
        setBackup({ on: false, available: true });
    });
    return <DevicesView o={o} error={error} note={note} busy={busy} confirm={confirm} setConfirm={setConfirm} hidden={hidden}
        onDecline={(k) => setHidden((h) => new Set(h).add(k))} declined={hidden.size > 0} onApprove={approve} onPairCode={showCode} onRemove={remove} onLeave={leave} onStop={stopWaiting} onClose={onClose}
        backup={backup} onBackupOn={backupOn} onBackupOff={backupOff} onCodeSaved={() => setBackup((b) => ({ ...b, step: 'confirm' }))}
        onBackupSave={backupSave} onShowCode={() => setBackup((b) => ({ ...b, step: 'show' }))} onBackupDrop={() => { setError(''); setBackup((b) => ({ ...b, code: undefined, groups: undefined, step: undefined })); }} />;
}

/** The sheet itself, without loading (also used by the screenshot check). */
export function DevicesView({ o, error, note, busy, confirm, setConfirm, hidden, declined, onDecline, onApprove, onPairCode, onRemove, onLeave, onStop, onClose, backup, onBackupOn, onBackupOff, onCodeSaved, onBackupSave, onShowCode, onBackupDrop }: {
    o: Overview | null; error: string; note?: string; busy: boolean; confirm: Confirm; setConfirm: (c: Confirm) => void; hidden: Set<string>; declined?: boolean;
    onDecline: (signPk: string) => void; onApprove: (j: JoinRow, typed: string) => void; onPairCode?: (j: JoinRow) => void; onRemove: (d: DeviceRow) => void; onLeave?: () => void; onStop: (hash: string) => void; onClose: () => void;
    backup: Backup; onBackupOn: () => void; onBackupOff: () => void; onCodeSaved: () => void;
    onBackupSave?: (typed: [string, string]) => void; onShowCode?: () => void; onBackupDrop?: () => void;
}) {
    // The approver TYPES the code the new device shows (part 23 review, with item 67's two-half code, H3).
    const [typed, setTyped] = useState('');
    const approveFor = confirm?.kind === 'approve' ? confirm.join.rid : '';
    useEffect(() => { setTyped(''); }, [approveFor]);
    if (backup.code && backup.step === 'confirm' && backup.groups) {
        return <BackupConfirm groups={backup.groups} busy={busy} error={error} onSave={(t) => onBackupSave?.(t)} onBack={() => onShowCode?.()} onDrop={() => onBackupDrop?.()} />;
    }
    if (backup.code) {
        return (
            <div className="modal" role="dialog" aria-modal="true" aria-label="Your backup code">
                <div className="sheet">
                    <div className="grab" />
                    <h2 className="h2">Your backup code</h2>
                    <div className="backupcode" aria-label={'Backup code ' + backup.code.split('').join(' ')}>{backup.code}</div>
                    <div className="lockcard warncard small" role="note"><b>{BACKUP_WARNING}</b></div>
                    <div className="small">Write it down on paper and keep it safe. It is shown only now. With it, your wallet and a new device, you can read older locked messages if you lose all your devices. Anyone who has it AND your Telegram account AND your wallet could do the same.</div>
                    <div className="small muted2">Nothing is saved yet: next you type two groups of it back.</div>
                    <div className="row"><button className="btn" onClick={onCodeSaved}>I wrote it down</button>
                        <button className="ghost" onClick={() => onBackupDrop?.()}>Cancel</button></div>
                </div>
            </div>
        );
    }
    const joins = uniqueDevices((o?.joins ?? []).map((j) => ({ ...j, signPk: j.card.signPk }))).rows.filter((j) => !hidden.has(j.card.signPk));
    const devs = uniqueDevices(o?.devices ?? []);
    const now = Date.now() / 1000;
    return (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Devices" onClick={() => { if (!busy) onClose(); }}>
            <div className="sheet" onClick={(e) => e.stopPropagation()}>
                <div className="grab" />
                <h2 className="h2">Devices</h2>
                <div className="small muted2">These devices can read your locked chats. Other people see when this list changes.</div>
                {!o && !error && <div className="small muted">Loading…</div>}

                {!confirm && <>
                {o?.waiting && (
                    <div className="lockcard warncard small" role="alert">
                        {(() => { const w = waitingText(o.waiting.kind ?? 'join', `"${nameOf(o.waiting.name)}"`, o.waiting.readyAt, !!o.waiting.self, now); return <><b>{w.title}</b><div>{w.body.replace(' tap ⋯ then Devices and', '')}</div></>; })()}
                        {!o.waiting.self && <div><button className="btn" disabled={busy} onClick={() => setConfirm({ kind: 'stop', hash: o.waiting!.hash, name: o.waiting!.name, removal: o.waiting!.kind === 'remove' })}>Stop it</button></div>}
                    </div>
                )}

                {joins.map((j) => (
                    <div key={j.card.signPk} className="lockcard small">
                        <b>{kindWord(j.card.kind)} "{nameOf(j.card.name)}" wants to join</b> <span className="muted">· key {keyTag(j.card.signPk)}</span>
                        {j.state === 'ready' && j.code && <div>The new device now shows a 6-digit code. Tap Approve and type it here. Approve only a device you are holding.</div>}
                        {j.state === 'new' && <div>Did you just ask to add this device? Tap "Make the code": the new device then shows a code that you type here.</div>}
                        {j.state === 'waiting' && <div className="muted">Making the code… (waiting for the new device)</div>}
                        {j.state === 'other' && <div className="muted">Another of your devices made the code for this request. Approve it there, or ask the new device to try again.</div>}
                        {j.state === 'bad' && <div className="warnc">This request failed its security check. Don't approve it.</div>}
                        <div className="row left">
                            {j.state === 'new' && <button className="btn" disabled={busy} onClick={() => onPairCode?.(j)}>Make the code</button>}
                            {j.state === 'ready' && <button className="btn" disabled={busy} onClick={() => setConfirm({ kind: 'approve', join: j })}>Approve</button>}
                            <button className="ghost" disabled={busy} onClick={() => onDecline(j.card.signPk)}>Decline</button></div>
                    </div>
                ))}
                {declined && <div className="small muted2">Declined on this device only. The request ends by itself within 10 minutes; never approve a code you didn't ask for.</div>}

                {o && (
                    <ul className="devlist">
                        {devs.rows.map((d) => (
                            <li key={d.signPk} className="devrow">
                                <div className="devmain">
                                    <b className="ellipsis">{nameOf(d.name)}</b>
                                    <span className="small muted">{kindWord(d.kind)} · key {keyTag(d.signPk)} · added {day(d.addedAt)}{d.thisDevice ? ' · this device' : ''}</span>
                                </div>
                                {d.thisDevice && onLeave && <button className="ghost small" disabled={busy} onClick={() => setConfirm({ kind: 'leave', only: devs.rows.length <= 1 })}>Remove this device</button>}
                                {!d.thisDevice && o.canRemove && <button className="ghost small" disabled={busy} onClick={() => setConfirm({ kind: 'remove', device: d })}>Remove</button>}
                            </li>
                        ))}
                    </ul>
                )}
                {devs.repeated > 0 && <div className="warnc small" role="alert">The server listed the same device more than once. Each device is shown once here. If this keeps happening, don't trust new devices in this list.</div>}
                {o && !o.canRemove && o.devices.length > 1 && <div className="small muted2">Removing devices isn't switched on yet.</div>}
                {o && backup.exposed && (
                    <div className="lockcard warncard small" role="alert">
                        <b>Make a new backup code</b>
                        <div>A device that was removed might know your backup code. Your old backup stays until you save a new one.</div>
                        <div><button className="btn" disabled={busy} onClick={onBackupOn}>Make a new backup code</button></div>
                    </div>
                )}
                {o && backup.on !== null && backup.available && !backup.exposed && (
                    <div className="lockcard small">
                        <b>Backup code {backup.on ? 'is on' : '(optional, off)'}</b>
                        <div>{backup.on
                            ? 'Telegram keeps a locked copy of your chat keys. Only your backup code opens it.'
                            : 'If you lose ALL your devices, a backup code lets a new one read older locked messages. Without it, older messages stay unreadable (new ones still work).'}</div>
                        <div>{backup.on
                            ? <>
                                <button className="ghost" disabled={busy} onClick={() => setConfirm({ kind: 'backupOff' })}>Turn off and delete the backup</button>
                                <div className="small muted2">Lost the code or didn't write it down? <button className="link" disabled={busy} onClick={onBackupOn}>Make a new code</button> (the old code stops working once the new one is saved).</div>
                            </>
                            : <button className="ghost" disabled={busy} onClick={onBackupOn}>{busy ? 'Making it (a few seconds)…' : 'Make a backup code'}</button>}</div>
                    </div>
                )}

                </>}
                {confirm?.kind === 'approve' && (() => {
                    const check = approveCheck(confirm.join, typed, (o?.joins ?? []).filter((j) => j.state === 'ready'));
                    return (
                        <div className="lockcard small" role="alertdialog" aria-label="Type the code">
                            <b>Type the 6-digit code shown on the new {kindWord(confirm.join.card.kind).toLowerCase()} "{nameOf(confirm.join.card.name)}"</b>
                            <div className="muted2">key {keyTag(confirm.join.card.signPk)}</div>
                            <input className="codein" inputMode="numeric" autoComplete="off" maxLength={7} aria-label="Code from the new device"
                                value={typed} disabled={busy} onChange={(e) => setTyped(e.target.value.replace(/[^\d ]/g, ''))} />
                            {check === 'twin' && <div className="warnc" role="alert">Two requests have the same code, so one may be a copy. Decline both and start again on your new device.</div>}
                            {check === 'wrong' && typed.replace(/\D/g, '').length === 6 && <div className="warnc" role="alert">That code doesn't match. Don't approve: check the new device again.</div>}
                            <div>Only approve a device you are holding right now. It will be able to read your locked chats.</div>
                            <div className="row left"><button className="btn" disabled={busy || check !== 'ok'} onClick={() => onApprove(confirm.join, typed)}>{busy ? 'Approving…' : 'Approve'}</button>
                                <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                        </div>
                    );
                })()}
                {confirm?.kind === 'remove' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Remove device">
                        <b>Remove "{nameOf(confirm.device.name)}"?</b>
                        <div className="muted2">{kindWord(confirm.device.kind)} · key {keyTag(confirm.device.signPk)} · added {day(confirm.device.addedAt)}</div>
                        {!!confirm.device.alsoRemoves?.length && <div><b>These were added through it and will also be removed: {confirm.device.alsoRemoves.map(nameOf).join(', ')}.</b>{confirm.device.removesThis ? ' That includes this device.' : ''} You can add any of them again with a pair code from a device you keep.</div>}
                        {confirm.device.leavesNone && <div>No device will be left in locked chat. To use it again, you'll set up a device and approve it with your wallet.</div>}
                        <div>Your wallet sends 0.01 GRAM plus a small network fee to Twinseal's removal address. That record on the blockchain is what makes the removal stick, even if our server were hacked. It's public, like every transaction. The removed device can't read new locked messages. Messages it already opened stay on it.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => onRemove(confirm.device)}>{busy ? 'Waiting for your wallet…' : 'Remove'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {confirm?.kind === 'leave' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Remove this device">
                        <b>Remove this device from locked chat?</b>
                        <div>Do this before you give away or stop using this {kindWord(devs.rows.find((r) => r.thisDevice)?.kind ?? 'phone').toLowerCase()}. It forgets its chat keys, so it can't open any locked message after this. Devices you paired from it keep working. No wallet and no GRAM needed.</div>
                        <div>Its keys are shared by every wallet you've used with locked chat in this Telegram app, so it stops working for those too. A device still waiting for your wallet's approval to join stops waiting; add it again afterwards.</div>
                        {confirm.only && <div><b>This is your only device.</b> Locked chat stops for your wallet until you set up a device again and approve it with your wallet. Older locked messages can only come back with your backup code.</div>}
                        <div className="row left"><button className="btn" disabled={busy} onClick={onLeave}>{busy ? 'Removing…' : 'Remove this device'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {confirm?.kind === 'stop' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Stop device">
                        <b>{confirm.removal ? `Stop the removal of "${nameOf(confirm.name)}"?` : `Stop "${nameOf(confirm.name)}" from joining?`}</b>
                        <div>{confirm.removal ? "Do this only if you didn't ask your wallet to remove it. If it was you, let it finish." : "Do this only if you didn't add it yourself. If it was you, set it up again on that device."}</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => onStop(confirm.hash)}>{busy ? 'Stopping…' : 'Stop it'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {confirm?.kind === 'backupOff' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Delete backup">
                        <b>Turn off and delete the backup?</b>
                        <div>If you later lose ALL your devices, older locked messages can't be read on a new one. Your current devices keep working.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={onBackupOff}>{busy ? 'Deleting…' : 'Delete the backup'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {error && <div className="warnc small" role="alert">{error}</div>}
                {note && !error && <div className="small" role="status">{note}</div>}
                <div className="row"><button className="ghost" disabled={busy} onClick={onClose}>{busy ? 'Working…' : 'Close'}</button></div>
            </div>
        </div>
    );
}

/** Type two groups of the new code back before it is saved (item 67 review, C3): catches a code written down wrong. */
export function BackupConfirm({ groups, busy, error, onSave, onBack, onDrop }: {
    groups: [number, number]; busy: boolean; error: string; onSave: (typed: [string, string]) => void; onBack: () => void; onDrop: () => void;
}) {
    const [a, setA] = useState('');
    const [b, setB] = useState('');
    return (
        <div className="modal" role="dialog" aria-modal="true" aria-label="Check your backup code">
            <div className="sheet">
                <div className="grab" />
                <h2 className="h2">Check what you wrote down</h2>
                <div className="small">Type group {groups[0]} and group {groups[1]} of your code (each group is 4 characters).</div>
                <label className="small">Group {groups[0]}<input value={a} maxLength={6} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setA(e.target.value)} /></label>
                <label className="small">Group {groups[1]}<input value={b} maxLength={6} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setB(e.target.value)} /></label>
                {error && <div className="warnc small" role="alert">{error}</div>}
                <div className="row"><button className="btn" disabled={busy || a.trim().length < 4 || b.trim().length < 4} onClick={() => onSave([a, b])}>{busy ? 'Saving (a few seconds)…' : 'Save the backup'}</button>
                    <button className="ghost" disabled={busy} onClick={() => { setA(''); setB(''); onBack(); }}>Show the code again</button></div>
                <div className="row"><button className="ghost" disabled={busy} onClick={onDrop}>Cancel (nothing is saved)</button></div>
            </div>
        </div>
    );
}
