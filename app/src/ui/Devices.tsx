// Locked chat: the Devices sheet (item 61). Lists this person's devices, approves a new device with a
// 6-digit code (instant, no wallet), stops a device that was approved with the wallet only and is still
// waiting its 24 hours, and removes a device with a small transaction from the person's own wallet.
import { useCallback, useEffect, useState } from 'react';
import { ChatClient, chatErrorText } from '../chatCore';
import type { LockedView } from './Locked';
import type { DeviceRow, JoinRow } from '../e2ee/client';
import { BACKUP_WARNING } from '../e2ee/texts';
import { keyTag, uniqueDevices, waitingText } from './lockedRules';
export { keyTag, uniqueDevices };

export type Overview = { devices: DeviceRow[]; joins: JoinRow[]; waiting: { hash: string; name: string; readyAt: number; kind?: 'join' | 'renew' | 'remove'; self?: boolean } | null; canRemove: boolean };
/** code/groups/step: a new code being made (not saved until the person types two groups back, item 67 review C3).
 *  exposed: a removed device may know the current code; the old backup stays until a new one is saved. */
export type Backup = { on: boolean | null; available?: boolean; exposed?: boolean; code?: string; groups?: [number, number]; step?: 'show' | 'confirm' };
export type Confirm = { kind: 'approve'; join: JoinRow } | { kind: 'remove'; device: DeviceRow } | { kind: 'leave'; only: boolean }
    | { kind: 'stop'; hash: string; name: string; removal?: boolean } | { kind: 'backupOff' } | null;


const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const kindWord = (k: 'phone' | 'desktop') => (k === 'desktop' ? 'Computer' : 'Phone');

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

    const load = useCallback(async () => {
        const device = v.device();
        if (!device || !v.me) return;
        const c = await import('../e2ee/client');
        setO(await c.devicesOverview(api(), v.me, device));
        const on = await c.backupIsOn(device);
        await c.checkBackupExposure(api(), v.me, device).catch(() => undefined);
        const exposed = await c.backupExposed().catch(() => false);
        setBackup((b) => ({ ...b, on, exposed, available: !!c.cloudStore() }));
    }, [v.me]);

    useEffect(() => {
        load().catch((e) => setError(chatErrorText(e)));
        const t = setInterval(() => { load().catch(() => { /* keep the last list */ }); }, 8000);
        return () => clearInterval(t);
    }, [load]);

    const run = async (f: () => Promise<void>, ok?: () => void) => {
        setBusy(true); setError(''); setNote('');
        try { await f(); } catch (e) {
            setError(e instanceof Error && /closed|reject|cancel/i.test(e.message) ? 'The wallet did not send anything. Check the list before you try again.'
                : e instanceof Error && /^(Removing "|Your wallet sent the removal)/.test(e.message) ? e.message : chatErrorText(e));
            setBusy(false);
            return;
        }
        ok?.(); setConfirm(null);
        // The step itself worked: a failed refresh afterwards must not look like a failed step (R8).
        try { await load(); } catch { setError('Done. The list below may be out of date; it refreshes by itself.'); }
        v.reload();
        setBusy(false);
    };

    const approve = (j: JoinRow) => run(async () => {
        const c = await import('../e2ee/client');
        await c.approveJoin(api(), v.me, v.device()!, j);
    });
    /** "Show code": this device adds its random half; the code appears once the new device answers (item 67 review, H3). */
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
        let r: { backupReset: boolean };
        try { r = await c.removeDevice(api(), v.me, v.device()!, d.signPk, sendTx, v.walletProof); } catch (e) {
            // The wallet may already have sent the 0.01 GRAM before a later step failed (round 3, Perplexity).
            if (e instanceof Error && (/closed|reject|cancel|noproof/i.test(e.message) || /^Your wallet sent the removal/.test(e.message))) throw e;
            throw new Error(`Removing "${d.name}" didn't finish. If your wallet showed a transaction, it was probably sent. Try again from this device within a day: it finishes the removal without asking you to pay again.`);
        }
        if (r.backupReset) setNote(`"${d.name}" might know your backup code. Make a new code below. Your old backup stays until the new one is saved.`);
    });
    /** This device takes itself out: no wallet, no transaction; the devices it paired stay (round 3, Perplexity). */
    const leave = async () => {
        setBusy(true); setError(''); setNote('');
        try {
            const c = await import('../e2ee/client');
            await c.removeThisDevice(api(), v.me, v.device()!);
        } catch (e) { setError(e instanceof Error && /^(A device removal is waiting|This device is removed from locked chat)/.test(e.message) ? e.message : e instanceof Error && !('status' in e) ? 'Nothing was removed. Check your connection and try again.' : chatErrorText(e)); setBusy(false); return; }
        // Its keys are gone: no list to refresh here. The chat screen shows the set-up card again.
        setConfirm(null); setBusy(false); v.reload(); onClose();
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
    onDecline: (signPk: string) => void; onApprove: (j: JoinRow) => void; onPairCode?: (j: JoinRow) => void; onRemove: (d: DeviceRow) => void; onLeave?: () => void; onStop: (hash: string) => void; onClose: () => void;
    backup: Backup; onBackupOn: () => void; onBackupOff: () => void; onCodeSaved: () => void;
    onBackupSave?: (typed: [string, string]) => void; onShowCode?: () => void; onBackupDrop?: () => void;
}) {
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
        <div className="modal" role="dialog" aria-modal="true" aria-label="Devices" onClick={onClose}>
            <div className="sheet" onClick={(e) => e.stopPropagation()}>
                <div className="grab" />
                <h2 className="h2">Devices</h2>
                <div className="small muted2">These devices can read your locked chats. Other people see when this list changes.</div>
                {!o && !error && <div className="small muted">Loading…</div>}

                {!confirm && <>
                {o?.waiting && (
                    <div className="lockcard warncard small" role="alert">
                        {(() => { const w = waitingText(o.waiting.kind ?? 'join', `"${o.waiting.name}"`, o.waiting.readyAt, !!o.waiting.self, now); return <><b>{w.title}</b><div>{w.body.replace(' tap ⋯ then Devices and', '')}</div></>; })()}
                        {!o.waiting.self && <div><button className="btn" disabled={busy} onClick={() => setConfirm({ kind: 'stop', hash: o.waiting!.hash, name: o.waiting!.name, removal: o.waiting!.kind === 'remove' })}>Stop it</button></div>}
                    </div>
                )}

                {joins.map((j) => (
                    <div key={j.card.signPk} className="lockcard small">
                        <b>{kindWord(j.card.kind)} "{j.card.name}" wants to join</b> <span className="muted">· key {keyTag(j.card.signPk)}</span>
                        {j.state === 'ready' && j.code && <div>Code <span className="paircode inline">{j.code.slice(0, 3)} {j.code.slice(3)}</span></div>}
                        {j.state === 'new' && <div>Did you just ask to add this device? Tap "Show code", then check that both screens show the same code.</div>}
                        {j.state === 'waiting' && <div className="muted">Making the code… (waiting for the new device)</div>}
                        {j.state === 'other' && <div className="muted">Another of your devices is showing the code for this request. Approve it there, or ask the new device to try again.</div>}
                        {j.state === 'bad' && <div className="warnc">This request failed its security check. Don't approve it.</div>}
                        <div className="row left">
                            {j.state === 'new' && <button className="btn" disabled={busy} onClick={() => onPairCode?.(j)}>Show code</button>}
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
                                    <b className="ellipsis">{d.name}</b>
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
                            ? <button className="ghost" disabled={busy} onClick={() => setConfirm({ kind: 'backupOff' })}>Turn off and delete the backup</button>
                            : <button className="ghost" disabled={busy} onClick={onBackupOn}>{busy ? 'Making it (a few seconds)…' : 'Make a backup code'}</button>}</div>
                    </div>
                )}

                </>}
                {confirm?.kind === 'approve' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Check the code">
                        <b>Does the new device show {(confirm.join.code ?? '').slice(0, 3)} {(confirm.join.code ?? '').slice(3)}?</b>
                        <div>Only approve a device you are holding right now. It will be able to read your locked chats.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => onApprove(confirm.join)}>{busy ? 'Approving…' : 'Yes, same code'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>No</button></div>
                    </div>
                )}
                {confirm?.kind === 'remove' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Remove device">
                        <b>Remove "{confirm.device.name}"?</b>
                        {!!confirm.device.alsoRemoves?.length && <div><b>These were added through it and will also be removed: {confirm.device.alsoRemoves.join(', ')}.</b>{confirm.device.removesThis ? ' That includes this device.' : ''} You can add any of them again with a pair code from a device you keep.</div>}
                        {confirm.device.leavesNone && <div>No device will be left in locked chat. To use it again, you'll set up a device and approve it with your wallet.</div>}
                        <div>Your wallet sends 0.01 GRAM plus a small network fee to Twinseal's removal address. That record on the blockchain is what makes the removal stick, even if our server were hacked. It's public, like every transaction. The removed device can't read new locked messages.</div>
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
                        <b>{confirm.removal ? `Stop the removal of "${confirm.name}"?` : `Stop "${confirm.name}" from joining?`}</b>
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
                <div className="row"><button className="ghost" onClick={onClose}>Close</button></div>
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
