// Old (server-readable) messages around the switch to end-to-end encryption (item 64).
//  - Before the switch date: a notice with "Copy older messages", so people can keep their own copy.
//  - After: a separate, clearly labelled section that only this person can open (sealed to their own
//    key). Never mixed in with locked messages and never shown as verified.
import { useEffect, useRef, useState } from 'react';
import { chatErrorText } from '../chatCore';
import type { ChatClient, ChatDetail, ChatMessage } from '../chatCore';
import type { LockedView } from './Locked';
import type { LegacyItem } from '../e2ee/legacy';

const LABEL = "Older messages, from before end-to-end encryption. Twinseal's server could read these and moved them here. Unlike locked messages, they don't carry the sender's own signature.";
const when = (t: number) => new Date(t * 1000).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const dateOnly = (t: number) => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export function olderAsText(msgs: { mine: boolean; text: string; at: number }[], otherName: string): string {
    return msgs.map((m) => `[${when(m.at)}] ${m.mine ? 'You' : otherName}: ${m.text}`).join('\n');
}

export function LegacyNotice({ chat, otherName }: { chat: ChatDetail; otherName: string }) {
    const [copied, setCopied] = useState('');
    const plain = chat.messages.filter((m: ChatMessage) => !m.locked && m.text);
    if (!chat.legacyNotice || !plain.length) return null;
    const copy = () => (navigator.clipboard ? navigator.clipboard.writeText(olderAsText(plain, otherName)) : Promise.reject(new Error('no clipboard')))
        .then(() => setCopied(`Copied ${plain.length} message${plain.length === 1 ? '' : 's'}, from ${when(Math.min(...plain.map((m) => m.at)))} to ${when(Math.max(...plain.map((m) => m.at)))}. Paste it somewhere you keep notes.`))
        .catch(() => setCopied("Couldn't copy here. Select the messages and copy them by hand."));
    return (
        <div className="lockcard small" role="note">
            <b>From {dateOnly(chat.legacyNotice)}, chat is end-to-end encrypted.</b>
            <div>The messages here so far move into a locked "Older messages" section that only you and the other person can open, and Twinseal deletes its readable copy. If you haven't turned on locked chat by then, you can't open them later, so copy them now if you want to keep them.</div>
            <div><button className="ghost" onClick={copy}>Copy older messages</button></div>
            {copied && <div className="muted2" role="status">{copied}</div>}
        </div>
    );
}

export function OlderMessages({ v, chat, otherName, api }: { v: LockedView; chat: ChatDetail; otherName: string; api: () => ChatClient }) {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<LegacyItem[] | null>(null);
    const [error, setError] = useState('');
    const opening = useRef(false);
    // Each open gets a number; turning locked chat off or another chat or wallet makes the old open count for
    // nothing, so a slow answer can't fill the section later, and a new open isn't blocked by it (part 23B).
    const openNo = useRef(0);
    const load = async () => {
        if (items || !v.active || opening.current) return;
        const no = ++openNo.current;
        opening.current = true;
        setError('');
        try {
            const c = await import('../e2ee/client');
            const r = await c.openOlderMessages(api(), chat.id, v.me, v.device()!);
            if (no === openNo.current && activeNow.current) setItems(r?.items ?? []);
        } catch (e) {
            // Part 23 review: a plain message, and a later open tries again (the error no longer sticks).
            if (no === openNo.current) setError(`Couldn't open the older messages. Close and open this section to try again. (${chatErrorText(e)})`);
        } finally { if (no === openNo.current) opening.current = false; }
    };
    // Locked chat turned on while the section is open: open the messages now. Turned off (this device
    // removed, or another account): forget what was opened, so nothing stays on screen (part 23 review).
    const activeNow = useRef(v.active);
    activeNow.current = v.active;
    useEffect(() => { if (open && v.active && !items) void load(); }, [open, v.active]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { if (!v.active) { openNo.current++; opening.current = false; setItems(null); setError(''); } }, [v.active]);
    // Another chat or wallet in the same screen: start closed and empty (part 23B).
    const firstFor = useRef(`${chat.id}|${v.me}`);
    useEffect(() => {
        const k = `${chat.id}|${v.me}`;
        if (firstFor.current === k) return;
        firstFor.current = k;
        openNo.current++; opening.current = false; setOpen(false); setItems(null); setError('');
    }, [chat.id, v.me]);
    if (!chat.legacySection) return null;
    const show = () => { setOpen(true); void load(); };
    return (
        <div className="oldersec">
            <button className="olderhead" aria-expanded={open} onClick={() => (open ? setOpen(false) : show())}>
                <span>{open ? '▾' : '▸'} Older messages</span>
            </button>
            {open && (
                <div className="olderbody">
                    <div className="small muted2">{LABEL}</div>
                    {!v.active && <div className="small">Turn on locked chat on this device to open them.</div>}
                    {error && <div className="small warnc" role="alert">{error}</div>}
                    {v.active && !items && !error && <div className="small muted">Opening…</div>}
                    {v.active && items?.length === 0 && <div className="small muted">Nothing here.</div>}
                    {v.active && items?.map((m) => (
                        <div key={m.seq} className="olderrow">
                            <span className="small muted">{m.from === v.me ? 'You' : otherName} · {when(m.at)}</span>
                            <span className="btext">{m.text}</span>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
