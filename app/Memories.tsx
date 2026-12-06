import { useEffect, useState } from 'react';
import { Check, Download, RefreshCw, Search, X } from 'lucide-react';
import { MemoryPage } from './Memory';
import { api, ago, message } from './model';

// Memory (studio-os Phase 4): what Naveen Studio may remember for this workspace. Suggestions come from Claude's
// notes and from decisions in handoff notes; nothing is kept without your yes, and every item shows where it
// came from and when. Claude's own notes stay read-only in the third tab.

type Source = { kind: string; label: string; at: string };
type Memory = { id: string; workspace: string; kind: string; text: string; status: string; shared: boolean; created: string; approvedAt: string; expiresAt: string; due: boolean; sources: Source[] };
type Summary = { waiting: number; kept: number; due: number };
export type MemoryTab = 'kept' | 'waiting' | 'notes';
const KIND: Record<string, string> = { preference: 'About you', decision: 'Decision', fact: 'Fact', correction: 'How to work', 'project-note': 'Project' };
const FROM: Record<string, string> = { 'claude-note': 'Claude’s note', handoff: 'Handoff note', typed: 'You' };
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const left = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 864e5));

export function MemoriesPage({ workspace, workspaceName, start = 'kept', notify }: { workspace: string; workspaceName: string; start?: MemoryTab; notify: (s: string) => void }) {
    const [tab, setTab] = useState<MemoryTab>(start);
    const [summary, setSummary] = useState<Summary | null>(null);
    const [items, setItems] = useState<Memory[]>([]);
    const [archived, setArchived] = useState(false);
    const [q, setQ] = useState('');
    const [picked, setPicked] = useState<Set<string>>(new Set());
    const [edits, setEdits] = useState<Record<string, string>>({});
    const [editing, setEditing] = useState('');
    const [confirm, setConfirm] = useState('');
    const [draft, setDraft] = useState({ text: '', kind: 'preference' });
    const base = `/w/${workspace}/memory`;
    useEffect(() => { setTab(start); }, [start]);
    const loadSummary = () => api(`${base}/summary`).then(setSummary).catch(() => { });
    const load = () => {
        if (tab === 'notes') return;
        const url = tab === 'waiting' ? `${base}?status=waiting` : q.trim() ? `${base}/search?q=${encodeURIComponent(q.trim())}` : `${base}?status=${archived ? 'archived' : 'approved'}`;
        api(url).then((list: Memory[]) => setItems(tab === 'kept' && q.trim() ? list.filter(m => archived ? m.status === 'archived' : m.status === 'approved') : list)).catch(e => notify(message(e)));
    };
    useEffect(() => { loadSummary(); }, [workspace]);
    useEffect(() => { setPicked(new Set()); setEdits({}); setEditing(''); load(); }, [workspace, tab, archived]);
    useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [q]);
    const refresh = () => { load(); loadSummary(); };
    const run = async (fn: () => Promise<unknown>, done?: string) => { try { await fn(); if (done) notify(done); refresh(); } catch (e) { notify(message(e)); } };

    const decide = (decision: 'keep' | 'drop', ids = [...picked]) => run(async () => {
        const r = await api(`${base}/decide`, { ids, decision, edits });
        setPicked(new Set());
        notify(decision === 'keep' ? `Kept ${r.done} in ${workspaceName}.` : `Dropped ${r.done}. They will not be suggested again.`);
    });
    const look = () => run(() => api('/automations/memory-suggestions/run', {}), 'Looking through Claude’s notes and handoff notes. New suggestions appear under Waiting.');
    const save = (m: Memory, body: Record<string, unknown>, done: string) => run(() => api(`${base}/${m.id}`, body, 'PATCH'), done);
    const remove = (m: Memory) => { if (confirm !== m.id) return setConfirm(m.id); setConfirm(''); run(() => api(`${base}/${m.id}/delete`, {}), 'Deleted. It is gone from search too.'); };
    const remember = (e: React.FormEvent) => { e.preventDefault(); if (draft.text.trim().length < 3) return; run(async () => { await api(base, draft); setDraft(d => ({ ...d, text: '' })); }, 'Kept.'); };

    const meta = (m: Memory) => {
        const s = m.sources[0];
        // Waiting rows sit under a heading that already names the folder or project, so only the note's name is added.
        const from = !s ? '' : m.status === 'candidate' ? (s.kind === 'claude-note' ? `Claude’s note “${s.label.split(' · ')[0]}”` : FROM[s.kind] || s.kind) : `${FROM[s.kind] || s.kind}${s.label && s.kind !== 'typed' ? ': ' + s.label : ''}`;
        return [KIND[m.kind] || m.kind, from, m.status === 'candidate' ? `found ${ago(m.created)}` : `kept ${day(m.approvedAt || m.created)}`, m.shared ? 'both workspaces' : ''].filter(Boolean).join(' · ');
    };
    const allPicked = items.length > 0 && items.every(m => picked.has(m.id));
    // Waiting suggestions grouped by where they came from: the folder of a Claude note, or the project's handoff note.
    const groups = Object.entries(items.reduce((acc, m) => { const s = m.sources[0]; const g = !s ? 'Other' : s.kind === 'claude-note' ? (s.label.split(' · ').slice(1).join(' · ') || s.label) : s.label; (acc[g] ||= []).push(m); return acc; }, {} as Record<string, Memory[]>));
    const rows = (list: Memory[], label: string) => <ul className="memory-list" aria-label={label}>{list.map(m => <li key={m.id} className={'card memory-row' + (m.due && !archived ? ' due' : '')}>
            {tab === 'waiting' && <input type="checkbox" checked={picked.has(m.id)} onChange={() => setPicked(p => { const n = new Set(p); n.has(m.id) ? n.delete(m.id) : n.add(m.id); return n; })} aria-label={`Pick: ${m.text}`} />}
            <div className="memory-body">
                {editing === m.id
                    ? <textarea autoFocus defaultValue={edits[m.id] ?? m.text} maxLength={400} aria-label="Edit memory" onBlur={e => { const v = e.target.value; setEditing(''); if (tab === 'waiting') setEdits(x => ({ ...x, [m.id]: v })); else if (v.trim() !== m.text) save(m, { text: v }, 'Saved.'); }} />
                    : <b onDoubleClick={() => setEditing(m.id)}>{edits[m.id] ?? m.text}</b>}
                <small>{meta(m)}</small>
                {tab === 'waiting' && !m.workspace && <small className="memory-note">From a folder that isn’t linked to a project. Keeping it files it in {workspaceName}.</small>}
                {tab === 'waiting' && m.expiresAt && <small className="memory-note">Goes in {left(m.expiresAt)} days if you don’t decide.</small>}
                {m.due && !archived && <span className="memory-due">Still true? <button className="link-button" onClick={() => save(m, { reviewed: true }, 'Kept for another three months.')}>Yes</button> · <button className="link-button" onClick={() => save(m, { status: 'archived' }, 'Archived.')}>Archive it</button></span>}
            </div>
            <div className="memory-actions">
                <button className="button sm" onClick={() => setEditing(m.id)}>Edit</button>
                {tab === 'waiting' && <><button className="button sm dark" onClick={() => decide('keep', [m.id])}>Keep</button><button className="button sm" onClick={() => decide('drop', [m.id])}>Drop</button></>}
                {tab === 'kept' && <>
                    {m.kind === 'preference' && !archived && <button className="button sm" onClick={() => save(m, { shared: !m.shared }, m.shared ? 'Now only in this workspace.' : 'Now kept for both workspaces.')}>{m.shared ? 'Only here' : 'Both workspaces'}</button>}
                    <button className="button sm" onClick={() => save(m, { status: archived ? 'approved' : 'archived' }, archived ? 'Back in use.' : 'Archived: kept, but not used.')}>{archived ? 'Bring back' : 'Archive'}</button>
                    <button className="button sm" onClick={() => remove(m)}>{confirm === m.id ? 'Delete for good?' : 'Delete'}</button>
                </>}
            </div>
        </li>)}</ul>;

    return <div className="memories">
        <section className="hero compact"><h1>Memory</h1><p>What Naveen Studio may remember for {workspaceName}. Nothing is kept without your yes.</p>
            <div className="button-row hero-actions"><button className="button" onClick={look}><RefreshCw size={15} /> Look for new</button>
                <a className="button" href={`/api${base}/export`} download><Download size={15} /> Export</a></div></section>
        <div className="segmented mem-tabs" role="tablist" aria-label="Memory">
            {([['kept', `Kept${summary ? ' ' + summary.kept : ''}`], ['waiting', `Waiting${summary ? ' ' + summary.waiting : ''}`], ['notes', 'Claude’s notes']] as [MemoryTab, string][]).map(([id, text]) =>
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>{text}</button>)}
        </div>

        {tab === 'notes' && <MemoryPage embedded />}

        {tab === 'kept' && <>
            <form className="card memory-new" onSubmit={remember}>
                <input value={draft.text} onChange={e => setDraft(d => ({ ...d, text: e.target.value }))} placeholder="Remember…" title="For example: reply in plain words" aria-label="Remember something" maxLength={400} />
                <select value={draft.kind} onChange={e => setDraft(d => ({ ...d, kind: e.target.value }))} aria-label="Kind"><option value="preference">About you</option><option value="correction">How to work</option><option value="decision">Decision</option><option value="fact">Fact</option></select>
                <button className="button dark" disabled={draft.text.trim().length < 3}>Keep</button>
            </form>
            <div className="memory-tools">
                <label className="mem-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search memory" aria-label="Search memory" />{q && <button className="icon" onClick={() => setQ('')} aria-label="Clear search"><X size={15} /></button>}</label>
                <label className="check"><input type="checkbox" checked={archived} onChange={e => setArchived(e.target.checked)} /> Archived</label>
            </div>
            {summary && summary.due > 0 && !archived && <p className="muted fine">{summary.due} {summary.due === 1 ? 'memory is' : 'memories are'} three months old: still true?</p>}
        </>}

        {tab === 'waiting' && items.length > 0 && <div className="memory-tools">
            <label className="check"><input type="checkbox" checked={allPicked} onChange={() => setPicked(allPicked ? new Set() : new Set(items.map(m => m.id)))} /> All</label>
            <button className="button dark" disabled={!picked.size} onClick={() => decide('keep')}><Check size={15} /> Keep{picked.size ? ` ${picked.size}` : ''}</button>
            <button className="button" disabled={!picked.size} onClick={() => decide('drop')}>Drop</button>
            <span className="muted fine">Suggestions wait 30 days, then go.</span>
        </div>}

        {tab === 'waiting' && groups.map(([g, list]) => <section key={g} className="memory-group" aria-label={g}>
            <label className="check memory-group-head"><input type="checkbox" checked={list.every(m => picked.has(m.id))} onChange={() => setPicked(p => { const n = new Set(p); const all = list.every(m => n.has(m.id)); list.forEach(m => all ? n.delete(m.id) : n.add(m.id)); return n; })} /> <b>{g}</b> <span className="muted">{list.length}</span></label>
            {rows(list, 'Waiting for your yes: ' + g)}
        </section>)}
        {tab === 'kept' && rows(items, 'Kept')}
        {tab !== 'notes' && !items.length && <div className="empty-state"><h2>{tab === 'waiting' ? 'Nothing waiting' : q ? 'Nothing matches' : archived ? 'Nothing archived' : 'Nothing kept yet'}</h2>
            <p className="muted">{tab === 'waiting' ? 'New suggestions from Claude’s notes and handoff notes appear here every morning.' : q ? 'Try other words.' : 'Keep a suggestion from Waiting, or write one above.'}</p></div>}
    </div>;
}
