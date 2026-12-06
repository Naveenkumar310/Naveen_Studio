import { useEffect, useMemo, useState } from 'react';
import { Brain, RefreshCw, Search, X } from 'lucide-react';
import SafeMarkdown from './SafeMarkdown';
import { api, ago, message } from './model';

// Claude's memory notes on this Mac (~/.claude/projects/<folder>/memory), read-only, behind the PIN.

type Note = { name: string; title: string; description: string; type: string; size: number; updated: string };
type Folder = { id: string; label: string; exists: boolean; files: Note[]; updated: string };
type Open = Note & { folder: string; content: string };
const typeLabel: Record<string, string> = { index: 'Index', user: 'About you', feedback: 'How to work', project: 'Project', reference: 'Reference' };

export function MemoryPage({ embedded = false }: { embedded?: boolean } = {}) {
    const [folders, setFolders] = useState<Folder[] | null>(null);
    const [error, setError] = useState('');
    const [folder, setFolder] = useState('');
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState<Open | null>(null);
    const load = () => api('/memory').then(r => { setFolders(r.folders); setError(''); setFolder(f => f || r.folders[0]?.id || ''); }).catch(e => setError(message(e)));
    useEffect(() => { load(); }, []);
    const q = query.trim().toLowerCase();
    const matches = useMemo(() => !folders ? [] : q
        ? folders.flatMap(f => f.files.filter(n => (n.title + ' ' + n.description + ' ' + n.name).toLowerCase().includes(q)).map(n => ({ f, n })))
        : (folders.find(f => f.id === folder)?.files || []).map(n => ({ f: folders.find(x => x.id === folder)!, n })), [folders, folder, q]);
    const read = (f: Folder, n: Note) => api(`/memory/${encodeURIComponent(f.id)}/${encodeURIComponent(n.name)}`).then(r => setOpen({ ...r, folder: f.label })).catch(e => setError(message(e)));

    if (!folders) return error ? <div className="page-error" role="alert"><h2>Memory couldn’t be loaded</h2><p className="muted">{error}</p><button className="button dark" onClick={load}>Try again</button></div>
        : <div className="loading"><RefreshCw size={20} /> Reading Claude’s notes…</div>;
    const total = folders.reduce((n, f) => n + f.files.length, 0);
    return <div className="mem">
        {embedded ? <p className="muted">What Claude Code remembers on this Mac: {total} notes from {folders.length} places. Read-only — they stay where Claude keeps them; Naveen Studio suggests memories from them.</p>
            : <section className="hero compact"><h1>Memory</h1><p>What Claude Code remembers on this Mac: {total} notes from {folders.length} places. Read-only — they stay where Claude keeps them.</p></section>}
        {!folders.length ? <div className="empty-state large"><Brain size={28} /><h2>No notes yet</h2><p>Claude Code writes notes here as you work with it.</p></div> : <div className="mem-layout">
            <aside className="mem-folders" aria-label="Places">
                <label className="mem-search"><Search size={16} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search all notes" aria-label="Search all notes" />{query && <button className="icon" onClick={() => setQuery('')} aria-label="Clear search"><X size={15} /></button>}</label>
                {folders.map(f => <button key={f.id} className={'mem-folder' + (!q && folder === f.id ? ' current' : '')} onClick={() => { setFolder(f.id); setQuery(''); }}>
                    <span><b>{f.label.split('/').pop() || f.label}</b><small>{f.label}</small></span><span className="count">{f.files.length}</span>
                </button>)}
            </aside>
            <section className="mem-notes" aria-label="Notes">
                {q && <p className="muted">{matches.length ? `${matches.length} notes match “${query}”` : `No note matches “${query}”`}</p>}
                {matches.map(({ f, n }) => <button key={f.id + n.name} className="mem-note" onClick={() => read(f, n)}>
                    <span className="mem-note-top"><b>{n.title}</b>{n.type && <span className={'chip mem-type ' + n.type}>{typeLabel[n.type] || n.type}</span>}</span>
                    {n.description && <span className="mem-desc">{n.description}</span>}
                    <small>{q ? f.label + ' · ' : ''}{ago(n.updated)}</small>
                </button>)}
            </section>
        </div>}
        {open && <div className="overlay" onClick={() => setOpen(null)}><article className="dialog wide mem-open" role="dialog" aria-modal="true" aria-label={open.title} onClick={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Escape') setOpen(null); }}>
            <div className="dialog-heading"><div><h2>{open.title}</h2><small className="muted">{open.folder} · {open.name} · {ago(open.updated)}</small></div><button className="icon" autoFocus onClick={() => setOpen(null)} aria-label="Close note"><X size={19} /></button></div>
            {open.description && <p className="muted">{open.description}</p>}
            <SafeMarkdown>{open.content}</SafeMarkdown>
        </article></div>}
    </div>;
}
