// Locked chat: the Devices sheet (item 61). Lists this person's devices, approves a new device with a
// 6-digit code (instant, no wallet), stops a device that was approved with the wallet only and is still
// waiting its 24 hours, and removes a device with a small transaction from the person's own wallet.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatClient, chatErrorText } from '../chatCore';
import type { LockedView } from './Locked';
import type { DeviceRow, JoinRow } from '../e2ee/client';
import { BACKUP_WARNING } from '../e2ee/texts';
import { plainLabel } from '../labelText';
import { readPaid, writePaid } from '../e2ee/paidRemoval';
import { approveCheck, keyId } from '../e2ee/deviceCheck';

export type Overview = { devices: DeviceRow[]; joins: JoinRow[]; waiting: { hash: string; name: string; readyAt: number } | null; canRemove: boolean };
export type Backup = { on: boolean | null; available?: boolean; code?: string };
export type Confirm = { kind: 'approve'; join: JoinRow } | { kind: 'remove'; device: DeviceRow }
    | { kind: 'stop'; hash: string; name: string } | { kind: 'backupOff' } | null;

const day = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const kindWord = (k: 'phone' | 'desktop') => (k === 'desktop' ? 'Computer' : 'Phone');
/** Device names come from the person's own devices, but never show hidden or direction-changing characters. */
const nameOf = (n: string) => plainLabel(n) || 'Unnamed device';
/** What went wrong while removing a device: say plainly whether the 0.01 GRAM already left the wallet. */
export function deviceRemoveErrorText(e: unknown): string {
    if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent)
        return 'Your wallet already sent the 0.01 GRAM removal, but the last step did not finish. Tap Remove again: it will not ask for another payment.';
    if (e instanceof Error && /closed|reject|cancel/i.test(e.message)) return 'The wallet did not send anything. Nothing changed.';
    return chatErrorText(e);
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

    // Part 23 review: the 8 s refresh and the refresh after an action can overlap; only the newest
    // answer may change the sheet, and a confirm card for a join request that ran out is closed.
    const loadNo = useRef(0);
    const load = useCallback(async () => {
        const device = v.device();
        if (!device || !v.me) return;
        const no = ++loadNo.current;
        const c = await import('../e2ee/client');
        const next = await c.devicesOverview(api(), v.me, device);
        const on = await c.backupIsOn(device);
        if (no !== loadNo.current) return;
        setO(next);
        setConfirm((cf) => (cf?.kind === 'approve' && !next.joins.some((j) => j.card.signPk === cf.join.card.signPk) ? null : cf));
        setBackup((b) => ({ ...b, on, available: !!c.cloudStore() }));
    }, [v.me]);

    useEffect(() => {
        load().catch((e) => setError(chatErrorText(e)));
        const t = setInterval(() => { load().catch(() => { /* keep the last list */ }); }, 8000);
        return () => clearInterval(t);
    }, [load]);

    const run = async (f: () => Promise<void>, errText: (e: unknown) => string = chatErrorText) => {
        if (busy) return;
        setBusy(true); setError('');
        try { await f(); setConfirm(null); await load().catch(() => { /* the 8 s refresh tries again */ }); v.reload(); } catch (e) {
            setError(errText(e));
        } finally { setBusy(false); }
    };
    // Removal payments that already went out from this device (7 days), so a retry never pays twice.
    const paidKey = v.me ? `twinseal.paidRemoval.${v.me}` : '';

    const approve = (j: JoinRow) => run(async () => {
        const c = await import('../e2ee/client');
        await c.approveJoin(api(), v.me, v.device()!, j.card);
    });
    const remove = (d: DeviceRow) => run(async () => {
        const c = await import('../e2ee/client');
        try {
            await c.removeDevice(api(), v.me, v.device()!, d.signPk, sendTx, { txAlreadySent: readPaid(paidKey).has(d.signPk) });
        } catch (e) {
            if (e instanceof Error && (e as Error & { revokeTxSent?: boolean }).revokeTxSent) writePaid(paidKey, d.signPk, true);
            throw e;
        }
        writePaid(paidKey, d.signPk, false);
    }, deviceRemoveErrorText);
    const stopWaiting = (hash: string) => run(async () => {
        const c = await import('../e2ee/client');
        await c.stopWaitingDevice(api(), v.device()!, hash);
    });

    const backupOn = () => run(async () => {
        const c = await import('../e2ee/client');
        const r = await c.turnOnBackup(api(), v.me, v.device()!);
        setBackup({ on: true, available: true, code: r.code });
    });
    const backupOff = () => run(async () => {
        const c = await import('../e2ee/client');
        await c.turnOffBackup(v.device()!);
        setBackup({ on: false, available: true });
    });
    return <DevicesView o={o} error={error} busy={busy} confirm={confirm} setConfirm={setConfirm} hidden={hidden}
        onDecline={(k) => setHidden((h) => new Set(h).add(k))} onApprove={approve} onRemove={remove} onStop={stopWaiting} onClose={onClose}
        backup={backup} onBackupOn={backupOn} onBackupOff={backupOff} onCodeSaved={() => setBackup((b) => ({ ...b, code: undefined }))} />;
}

/** The sheet itself, without loading (also used by the screenshot check). */
export function DevicesView({ o, error, busy, confirm, setConfirm, hidden, onDecline, onApprove, onRemove, onStop, onClose, backup, onBackupOn, onBackupOff, onCodeSaved }: {
    o: Overview | null; error: string; busy: boolean; confirm: Confirm; setConfirm: (c: Confirm) => void; hidden: Set<string>;
    onDecline: (signPk: string) => void; onApprove: (j: JoinRow) => void; onRemove: (d: DeviceRow) => void; onStop: (hash: string) => void; onClose: () => void;
    backup: Backup; onBackupOn: () => void; onBackupOff: () => void; onCodeSaved: () => void;
}) {
    const [typed, setTyped] = useState('');
    const approveFor = confirm?.kind === 'approve' ? confirm.join.card.signPk : '';
    useEffect(() => { setTyped(''); }, [approveFor]);
    if (backup.code) {
        return (
            <div className="modal" role="dialog" aria-modal="true" aria-label="Your backup code">
                <div className="sheet">
                    <div className="grab" />
                    <h2 className="h2">Your backup code</h2>
                    <div className="backupcode" aria-label={'Backup code ' + backup.code.split('').join(' ')}>{backup.code}</div>
                    <div className="lockcard warncard small" role="note"><b>{BACKUP_WARNING}</b></div>
                    <div className="small">Write it down on paper and keep it safe. It is shown only now. With it, your wallet and a new device, you can read older locked messages if you lose all your devices. Anyone who has it AND your Telegram account AND your wallet could do the same.</div>
                    <div className="row"><button className="btn" onClick={onCodeSaved}>I wrote it down</button></div>
                </div>
            </div>
        );
    }
    const joins = (o?.joins ?? []).filter((j) => !hidden.has(j.card.signPk));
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
                        <b>"{nameOf(o.waiting.name)}" was approved with your wallet only.</b>
                        <div>{o.waiting.readyAt > now ? `It can join in about ${Math.max(1, Math.ceil((o.waiting.readyAt - now) / 3600))} hours.` : 'It can join now.'} If this wasn't you, stop it.</div>
                        <div><button className="btn" disabled={busy} onClick={() => setConfirm({ kind: 'stop', hash: o.waiting!.hash, name: o.waiting!.name })}>Stop it</button></div>
                    </div>
                )}

                {joins.map((j) => (
                    <div key={j.card.signPk} className="lockcard small">
                        <b>{kindWord(j.card.kind)} "{nameOf(j.card.name)}" wants to join</b>
                        <div className="muted2">Approve only a device you are holding. You will type the code it shows.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => setConfirm({ kind: 'approve', join: j })}>Approve</button>
                            <button className="ghost" disabled={busy} onClick={() => onDecline(j.card.signPk)}>Decline</button></div>
                    </div>
                ))}

                {o && (
                    <ul className="devlist">
                        {o.devices.map((d) => (
                            <li key={d.signPk} className="devrow">
                                <div className="devmain">
                                    <b className="ellipsis">{nameOf(d.name)}</b>
                                    <span className="small muted">{kindWord(d.kind)} · added {day(d.addedAt)} · key {keyId(d.signPk)}{d.thisDevice ? ' · this device' : ''}</span>
                                </div>
                                {!d.thisDevice && o.canRemove && <button className="ghost small" disabled={busy} onClick={() => setConfirm({ kind: 'remove', device: d })}>Remove</button>}
                            </li>
                        ))}
                    </ul>
                )}
                {o && !o.canRemove && o.devices.length > 1 && <div className="small muted2">Removing devices isn't switched on yet.</div>}
                {o && backup.on !== null && backup.available && (
                    <div className="lockcard small">
                        <b>Backup code {backup.on ? 'is on' : '(optional, off)'}</b>
                        <div>{backup.on
                            ? 'Telegram keeps a locked copy of your chat keys. Only your backup code opens it.'
                            : 'If you lose ALL your devices, a backup code lets a new one read older locked messages. Without it, older messages stay unreadable (new ones still work).'}</div>
                        <div>{backup.on
                            ? <>
                                <button className="ghost" disabled={busy} onClick={() => setConfirm({ kind: 'backupOff' })}>Turn off and delete the backup</button>
                                <div className="small muted2">Lost the code or didn't write it down? <button className="link" disabled={busy} onClick={onBackupOn}>Make a new code</button> (the old code stops working).</div>
                            </>
                            : <button className="ghost" disabled={busy} onClick={onBackupOn}>{busy ? 'Making it (a few seconds)…' : 'Make a backup code'}</button>}</div>
                    </div>
                )}

                </>}
                {confirm?.kind === 'approve' && (() => {
                    const check = approveCheck(confirm.join, typed, o?.joins ?? []);
                    return (
                        <div className="lockcard small" role="alertdialog" aria-label="Type the code">
                            <b>Type the 6-digit code shown on the new {kindWord(confirm.join.card.kind).toLowerCase()} "{nameOf(confirm.join.card.name)}"</b>
                            <input className="codein" inputMode="numeric" autoComplete="off" maxLength={7} aria-label="Code from the new device"
                                value={typed} disabled={busy} onChange={(e) => setTyped(e.target.value.replace(/[^\d ]/g, ''))} />
                            {check === 'twin' && <div className="warnc" role="alert">Two requests show the same code, so one may be a copy. Decline both and start again on your new device.</div>}
                            {check === 'wrong' && typed.replace(/\D/g, '').length === 6 && <div className="warnc" role="alert">That code doesn't match. Don't approve: check the new device again.</div>}
                            <div>Only approve a device you are holding right now. It will be able to read your locked chats.</div>
                            <div className="row left"><button className="btn" disabled={busy || check !== 'ok'} onClick={() => onApprove(confirm.join)}>{busy ? 'Approving…' : 'Approve'}</button>
                                <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                        </div>
                    );
                })()}
                {confirm?.kind === 'stop' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Stop the waiting device">
                        <b>Stop "{nameOf(confirm.name)}" from joining?</b>
                        <div>If it is your own device, you can add it again later.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => onStop(confirm.hash)}>{busy ? 'Stopping…' : 'Stop it'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {confirm?.kind === 'backupOff' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Turn off the backup">
                        <b>Turn off and delete the backup?</b>
                        <div>Your backup code stops working. If you then lose ALL your devices, older locked messages can't be opened again.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={onBackupOff}>{busy ? 'Deleting…' : 'Turn off'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {confirm?.kind === 'remove' && (
                    <div className="lockcard small" role="alertdialog" aria-label="Remove device">
                        <b>Remove "{nameOf(confirm.device.name)}"?</b>
                        <div className="muted2">{kindWord(confirm.device.kind)} · added {day(confirm.device.addedAt)} · key {keyId(confirm.device.signPk)}</div>
                        <div>Your wallet sends 0.01 GRAM plus a small network fee to Twinseal's removal address. That record on the blockchain is what makes the removal stick, even if our server were hacked. It's public, like every transaction. The removed device can't read new locked messages. Messages it already opened stay on it.</div>
                        <div className="row left"><button className="btn" disabled={busy} onClick={() => onRemove(confirm.device)}>{busy ? 'Waiting for your wallet…' : 'Remove'}</button>
                            <button className="ghost" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button></div>
                    </div>
                )}
                {error && <div className="warnc small" role="alert">{error}</div>}
                <div className="row"><button className="ghost" disabled={busy} onClick={onClose}>{busy ? 'Working…' : 'Close'}</button></div>
            </div>
        </div>
    );
}
