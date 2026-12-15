import { useEffect, useMemo, useState } from 'react';
import { Address } from '@ton/core';
import { OwnedNft, ownedNfts } from '../chain';
import { Monogram } from './common';

/** The Sell item picker, as agreed by the five reviewers: Option A (compact) plus a
 *  sticky one-line toolbar (search, "A→Z ▾", Tiles | List), groups per collection with
 *  5 items + "+N more", unverified collections collapsed but never hidden, letter
 *  dividers and a letter-jump sheet for expanded groups over 50 items. */
const SHOW = 5;
const BIG = 50;

type Group = { key: string; label: string; vetted: boolean; items: OwnedNft[] };

export function NftPicker({ me, value, onPick, paste }: { me: string; value: string; onPick: (n: OwnedNft) => void; paste?: boolean }) {
    const [list, setList] = useState<OwnedNft[] | null>(null);
    const [failed, setFailed] = useState(false);
    const saved = (() => { try { return JSON.parse(localStorage.getItem('twinseal.picker') || '{}') ?? {}; } catch { return {}; } })();
    const [view, setView] = useState<'tiles' | 'list'>(saved.view === 'list' ? 'list' : 'tiles');
    const [desc, setDesc] = useState(false);
    const [q, setQ] = useState('');
    const [open, setOpen] = useState<Record<string, boolean>>({});
    const [sortSheet, setSortSheet] = useState(false);
    useEffect(() => { try { localStorage.setItem('twinseal.picker', JSON.stringify({ view })); } catch { /* storage unavailable */ } }, [view]);
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        setList(null); setFailed(false);
        if (!me) return;
        let live = true;
        ownedNfts(Address.parse(me)).then((l) => { if (live) setList(l); }).catch(() => { if (live) setFailed(true); });
        return () => { live = false; };
    }, [me, attempt]);

    const groups: Group[] = useMemo(() => {
        if (!list) return [];
        const needle = q.trim().toLowerCase().replace(/^[@+]/, '');
        const m = new Map<string, Group>();
        for (const n of list) {
            if (needle && !n.name.toLowerCase().includes(needle) && !n.group.label.toLowerCase().includes(needle)) continue;
            const g = m.get(n.group.key) ?? { key: n.group.key, label: n.group.label, vetted: n.group.vetted, items: [] };
            g.items.push(n); m.set(n.group.key, g);
        }
        const order = (a: OwnedNft, b: OwnedNft) => (desc ? -1 : 1) * a.name.localeCompare(b.name, undefined, { numeric: true });
        return Array.from(m.values()).map((g) => ({ ...g, items: g.items.sort(order) }))
            .sort((a, b) => Number(b.vetted) - Number(a.vetted) || b.items.length - a.items.length || a.label.localeCompare(b.label));
    }, [list, q, desc]);

    if (!me) return <p className="muted small">Connect your wallet to see your items.</p>;
    if (failed) return (
        <div className="stack">
            <p className="muted small">Couldn't load your items: the network data service is busy. Try again in a moment{paste ? ", or paste the item's address below" : ''}.</p>
            <button className="ghost" onClick={() => setAttempt((a) => a + 1)}>Try again</button>
        </div>
    );
    if (!list) return <p className="muted small">Loading your items…</p>;
    if (!list.length) return <p className="muted small">This wallet holds no NFTs. Connect the wallet that holds the item.</p>;

    const sel = (() => { try { return value ? Address.parse(value) : null; } catch { return null; } })();
    const searching = q.trim().length > 0;
    const vetted = groups.filter((g) => g.vetted);
    const other = groups.filter((g) => !g.vetted);
    const bigOpen = groups.find((g) => open[g.key] && g.items.length > BIG);
    const letterOf = (n: OwnedNft) => (n.name.replace(/^[@+]/, '')[0] ?? '#').toUpperCase();

    const one = (n: OwnedNft) => {
        const on = !!sel && sel.equals(n.address);
        return view === 'tiles'
            ? <button key={n.address.toString()} className={'ptile' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onPick(n)}>{n.name}</button>
            : <button key={n.address.toString()} className={'prow' + (on ? ' on' : '')} aria-pressed={on} onClick={() => onPick(n)}><Monogram name={n.name} size={32} picSize={52} nft={n.address} /><span className="grow">{n.name}</span></button>;
    };
    const body = (g: Group) => {
        const expanded = open[g.key] || searching;
        const items = expanded ? g.items : g.items.slice(0, g.items.length > SHOW + 1 ? SHOW : SHOW + 1);
        const more = g.items.length - items.length;
        const withLetters = expanded && g.items.length > BIG;
        const out: JSX.Element[] = [];
        let last = '';
        for (const n of items) {
            if (withLetters && letterOf(n) !== last) { last = letterOf(n); out.push(<div key={'L' + last} id={`pk-${g.key}-${last}`} className="letter">{last}</div>); }
            out.push(one(n));
        }
        return (
            <div className={view === 'tiles' ? 'pgrid' : 'plist'}>
                {out}
                {more > 0 && <button className={view === 'tiles' ? 'ptile more' : 'prow more'} onClick={() => setOpen({ ...open, [g.key]: true })}>+{more} more</button>}
            </div>
        );
    };
    const jump = (letter: string) => {
        setSortSheet(false);
        if (!bigOpen) return;
        document.getElementById(`pk-${bigOpen.key}-${letter}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    const letters = bigOpen ? Array.from(new Set(bigOpen.items.map(letterOf))) : [];

    return (
        <div className="picker">
            <div className="ptools">
                <label className="search"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
                    <input aria-label="Search your items" placeholder="Search, e.g. ajp" value={q} onChange={(e) => setQ(e.target.value)} /></label>
                <button className="tool" aria-label="Sort and jump to letter" onClick={() => setSortSheet(true)}>{desc ? 'Z→A' : 'A→Z'} ▾</button>
                <div className="seg" role="group" aria-label="View">
                    <button aria-pressed={view === 'tiles'} className={view === 'tiles' ? 'on' : ''} onClick={() => setView('tiles')}>Tiles</button>
                    <button aria-pressed={view === 'list'} className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>List</button>
                </div>
            </div>
            {!groups.length && <p className="muted small">Nothing matches “{q}”.</p>}
            {vetted.map((g) => (
                <section key={g.key} className="pgroup">
                    <div className={'phead' + (open[g.key] && g.items.length > BIG ? ' sticky' : '')}><b>{g.label} <span className="muted">{g.items.length}</span></b><span className="small ok">✓ Known collection · each item is checked when picked</span></div>
                    {body(g)}
                </section>
            ))}
            {other.length > 0 && <div className="lbl">Other collections (unverified)</div>}
            {other.map((g) => (open[g.key] || searching) ? (
                <section key={g.key} className="pgroup">
                    <div className="phead"><b>{g.label} <span className="muted">{g.items.length}</span></b><button className="link small" onClick={() => setOpen({ ...open, [g.key]: false })}>Hide</button></div>
                    <div className="small warnc">Unverified: the Twinseal app does not let buyers buy this yet</div>
                    {body(g)}
                </section>
            ) : (
                <button key={g.key} className="pcollapsed" onClick={() => setOpen({ ...open, [g.key]: true })}>
                    <span><b>{g.label}</b> · {g.items.length}<br /><span className="small warnc">Unverified: the Twinseal app does not let buyers buy this yet</span></span><span aria-hidden="true">▸</span>
                </button>
            ))}
            {sortSheet && (
                <div className="modal" role="dialog" aria-modal="true" aria-label="Sort" onClick={() => setSortSheet(false)}>
                    <div className="sheet" onClick={(e) => e.stopPropagation()}>
                        <div className="grab" />
                        <h2 className="h2">Sort</h2>
                        <div className="row">
                            <button className={desc ? 'ghost' : 'btn'} onClick={() => { setDesc(false); setSortSheet(false); }}>A→Z</button>
                            <button className={desc ? 'btn' : 'ghost'} onClick={() => { setDesc(true); setSortSheet(false); }}>Z→A</button>
                        </div>
                        {bigOpen && <>
                            <h2 className="h2">Jump to letter</h2>
                            <div className="letters">{letters.map((l) => <button key={l} onClick={() => jump(l)}>{l}</button>)}</div>
                        </>}
                    </div>
                </div>
            )}
        </div>
    );
}
