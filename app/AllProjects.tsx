import { useEffect, useMemo, useState } from 'react';
import { FileText, GitCommitHorizontal, Inbox, LayoutGrid, Plus, RefreshCw, Rows3, Search, SlidersHorizontal, History, Workflow, X } from 'lucide-react';
import { Deck, stateLine } from './Deck';
import { Orb } from './glow/parts';
import { DocReader, FlowGrid, FlowViewer } from './Flowcharts';
import { api, ago, asset, kindOf, message, type AllDoc, type AllState, type AllUpdate, type DrawerSummary, type Flowchart, type Project } from './model';
import { cached, fetchCached, prefetch } from './cache';
import { Pending } from './Pending';

// All Projects: every workspace in one place. Filters (workspace, status, type, search, sort) are remembered.
// Views: Cards (the fan), Grid, Updates (every report, newest first), Flowcharts (live from project folders)
// and Documents (every note the reports copied). Opening a project switches to its workspace.

type View = 'cards' | 'grid' | 'updates' | 'flowcharts' | 'docs';
type Filters = { ws: string; status: string; kind: string; q: string; sort: 'Latest' | 'Name' };
const STATUSES = ['All', 'In progress', 'Planned', 'On hold', 'Complete'];
const KINDS = ['All', 'Web', 'Mobile', 'Tool', 'Other'];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const read = <T,>(key: string, fallback: T): T => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return fallback; } };
const save = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { } };
const firstLine = (s: string) => s.replace(/[#*_`>]/g, '').split('\n').map(x => x.trim()).find(Boolean) || '';
const dayLabel = (iso: string) => {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return 'Today';
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
};
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

// One row per project per day: a project with several linked folders, or several reports in a day, used to
// fill the list with the same name again and again. Items arrive newest first, so a row sits at its newest report.
type UpdateRow = { project: string; workspace: string; items: AllUpdate[] };
function groupUpdates(items: AllUpdate[]): [string, UpdateRow[]][] {
    const days: [string, UpdateRow[]][] = [];
    for (const u of items) {
        const d = dayLabel(u.created);
        let day = days[days.length - 1];
        if (!day || day[0] !== d) days.push(day = [d, []]);
        let row = day[1].find(r => r.project === u.project);
        if (!row) day[1].push(row = { project: u.project, workspace: u.workspace, items: [] });
        row.items.push(u);
    }
    return days;
}
const rowCount = (items: AllUpdate[]) => new Set(items.map(u => `${u.project}|${new Date(u.created).toDateString()}`)).size;

export function AllProjects({ stamp, open, create, inbox, openInbox, notify }: {
    stamp: string; open: (workspace: string, id: string) => void; create: () => void; inbox: number; openInbox: () => void; notify: (s: string) => void;
}) {
    // Start from the last answers (fetched ahead after login, or from the last visit) and refresh quietly.
    const [all, setAll] = useState<AllState | null>(() => cached<AllState>('/all') || null);
    const [error, setError] = useState('');
    const [flows, setFlows] = useState<Flowchart[] | null>(() => cached<Flowchart[]>('/all/flowcharts') || null);
    const [docs, setDocs] = useState<AllDoc[] | null>(() => cached<AllDoc[]>('/all/docs') || null);
    const [f, setF] = useState<Filters>(() => read('all-filters', { ws: 'all', status: 'All', kind: 'All', q: '', sort: 'Latest' } as Filters));
    const [view, setView] = useState<View>(() => (read('all-view', { v: 'cards' as View })).v);
    const [updating, setUpdating] = useState(false);
    const [flow, setFlow] = useState<Flowchart | null>(null);
    const [doc, setDoc] = useState<AllDoc | null>(null);
    const [panel, setPanel] = useState(false);
    const set = (patch: Partial<Filters>) => setF(x => { const n = { ...x, ...patch }; save('all-filters', n); return n; });
    const pick = (v: View) => { setView(v); save('all-view', { v }); };

    const load = () => fetchCached<AllState>('/all').then(a => { setAll(a); setError(''); }).catch(e => setError(message(e)));
    const loadFlows = () => fetchCached<Flowchart[]>('/all/flowcharts').then(setFlows).catch(() => setFlows(f => f || []));
    const loadDocs = () => fetchCached<AllDoc[]>('/all/docs').then(setDocs).catch(() => setDocs(d => d || []));
    useEffect(() => { load(); loadFlows(); if (docs) loadDocs(); }, [stamp]);
    useEffect(() => { if (view === 'docs' && !docs) { const known = cached<AllDoc[]>('/all/docs'); if (known) setDocs(known); loadDocs(); } }, [view]);
    // The notes list is small once compressed (about 30 KB), so fetch it while the page is idle: Documents then opens at once.
    useEffect(() => { if (all && !docs) prefetch(['/all/docs']); }, [!!all]);
    // Pointing at a project (or at the Documents tab) fetches what opening it needs, so it opens without waiting.
    const warm = (e: { target: EventTarget }) => {
        const el = (e.target as HTMLElement).closest?.('[data-project]') as HTMLElement | null;
        if (el?.dataset.project) { const ws = el.dataset.ws || 'personal'; prefetch([`/w/${ws}/state`, `/w/${ws}/projects/${el.dataset.project}/drawer`, `/w/${ws}/projects/${el.dataset.project}/flowcharts`]); }
        else if ((e.target as HTMLElement).closest?.('[data-warm=docs]')) prefetch(['/all/docs']);
    };
    useEffect(() => { if (!error) return; const t = setTimeout(load, 3000); return () => clearTimeout(t); }, [error]);

    const wsName = useMemo(() => new Map((all?.workspaces || []).map(w => [w.id, w.name.replace(/ Workspace$/, '')])), [all]);
    const summary = useMemo(() => new Map((all?.drawer || []).map(s => [s.project, s])), [all]);
    const label = (p: { workspace?: string }) => wsName.get(p.workspace || '') || '';
    const recency = (p: Project, s?: DrawerSummary) => s?.lastCommit || s?.reported || p.updated || p.created;
    const projects = useMemo(() => {
        if (!all) return [];
        const q = f.q.trim().toLowerCase();
        return all.projects
            .filter(p => f.ws === 'all' || p.workspace === f.ws)
            .filter(p => f.status === 'All' || p.status === f.status)
            .filter(p => f.kind === 'All' || kindOf(p, summary.get(p.id)) === f.kind)
            .filter(p => !q || `${p.name} ${p.description} ${label(p)} ${summary.get(p.id)?.tech.join(' ') || ''}`.toLowerCase().includes(q))
            .sort((a, b) => f.sort === 'Name' ? a.name.localeCompare(b.name) : recency(b, summary.get(b.id)).localeCompare(recency(a, summary.get(a.id))));
    }, [all, f, summary, wsName]);
    const shown = useMemo(() => new Set(projects.map(p => p.id)), [projects]);
    const byId = useMemo(() => new Map((all?.projects || []).map(p => [p.id, p])), [all]);
    const notes = useMemo(() => { const m = new Map<string, string>(); for (const u of all?.updates || []) if (u.summary && !m.has(u.project)) m.set(u.project, firstLine(u.summary)); return m; }, [all]);
    const flowCount = useMemo(() => { const m = new Map<string, number>(); for (const x of flows || []) m.set(x.project, (m.get(x.project) || 0) + 1); return m; }, [flows]);
    const updatesFor = (id: string) => rowCount((all?.updates || []).filter(u => u.project === id));
    const counts = (p: Project) => [plural(updatesFor(p.id), 'update'), plural(all?.docs[p.id] || 0, 'document'), plural(flowCount.get(p.id) || 0, 'flowchart'), all?.tasks[p.id] ? plural(all.tasks[p.id], 'open task') : ''].filter(Boolean).join(' · ');
    const go = (p: { workspace?: string; id: string }) => open(p.workspace || 'personal', p.id);

    const q = f.q.trim().toLowerCase();
    const updates = (all?.updates || []).filter(u => shown.has(u.project) && (!q || `${u.summary} ${byId.get(u.project)?.name || ''} ${u.commits.map(c => c.subject).join(' ')}`.toLowerCase().includes(q) || byId.get(u.project)?.name.toLowerCase().includes(q)));
    const flowItems = (flows || []).filter(x => shown.has(x.project) || (q && x.name.toLowerCase().includes(q) && (f.ws === 'all' || x.workspace === f.ws)));
    const docItems = (docs || []).filter(d => shown.has(d.project) || (q && d.name.toLowerCase().includes(q) && (f.ws === 'all' || d.workspace === f.ws)));
    const week = rowCount((all?.updates || []).filter(u => Date.now() - Date.parse(u.created) < 7 * 864e5));
    const usedWs = (all?.workspaces || []).map(w => ({ ...w, n: all!.projects.filter(p => p.workspace === w.id).length })).filter(w => w.n > 0);
    const filtered = f.ws !== 'all' || f.status !== 'All' || f.kind !== 'All' || !!f.q;

    async function updateAll() {
        if (updating) return;
        setUpdating(true); notify('Updating every linked folder… this can take a few minutes.');
        try {
            const r = await api('/auto-update/run', { force: true });
            notify(r.busy ? 'An update is already running.' : `Updated ${plural(r.updated, 'folder')}${r.failed?.length ? `, ${r.failed.length} failed (${r.failed.map((x: { name: string }) => x.name).join(', ')})` : ''}.`);
            await load(); loadFlows(); if (docs) loadDocs();
        } catch (e) { notify(message(e)); }
        finally { setUpdating(false); }
    }

    if (!all) return <div className="g-all"><div className="g-haze" aria-hidden="true" />{error ? <div className="g-all-loading">Couldn’t load your projects. Retrying… <small>{error}</small></div> : <Pending />}</div>;
    const views: [View, string, typeof Rows3, number][] = [['cards', 'Cards', Rows3, projects.length], ['grid', 'Grid', LayoutGrid, projects.length], ['updates', 'Updates', History, rowCount(updates)], ['flowcharts', 'Flowcharts', Workflow, flowItems.length], ['docs', 'Documents', FileText, docs ? docItems.length : projects.reduce((n, p) => n + (all.docs[p.id] || 0), 0)]];

    return <div className="g-all" onPointerOver={warm} onFocus={warm}>
        <div className="g-haze" aria-hidden="true" />
        <header className="g-all-head">
            <div>
                <h1 className="g-statement sm"><span className="l2">All projects<span className="dim">.</span></span></h1>
                <p className="g-sub">{plural(all.projects.length, 'project')} · {plural(week, 'update')} this week</p>
            </div>
            <div className="g-all-actions">
                {inbox > 0 && <button className="g-chip need" onClick={openInbox} aria-label={`${inbox} in Inbox`} title="Folders waiting in the Inbox"><Inbox size={15} /> {inbox}</button>}
                {updating ? <span className="g-chip"><RefreshCw size={15} className="spin" /> Updating…</span>
                    : <button className="g-circle sm" onClick={updateAll} aria-label="Update all" title="Ask every project folder for a fresh report"><RefreshCw size={17} /></button>}
                <button className="g-circle sm" onClick={create} aria-label="New project" title="New project"><Plus size={18} /></button>
            </div>
        </header>

        <div className="g-filters">
            <div className="g-frow">
                <div className="g-frow-ws" role="radiogroup" aria-label="Workspace">
                    <button role="radio" aria-checked={f.ws === 'all'} className={'g-fchip' + (f.ws === 'all' ? ' on' : '')} onClick={() => set({ ws: 'all' })}>All <em>{all.projects.length}</em></button>
                    {usedWs.map(w => <button key={w.id} role="radio" aria-checked={f.ws === w.id} className={'g-fchip' + (f.ws === w.id ? ' on' : '')} onClick={() => set({ ws: w.id })}>{wsName.get(w.id)} <em>{w.n}</em></button>)}
                </div>
                <label className="g-search inline"><Search size={16} /><input aria-label="Search projects" placeholder="Search" value={f.q} onChange={e => set({ q: e.target.value })} />{f.q && <button onClick={() => set({ q: '' })} aria-label="Clear search"><X size={14} /></button>}</label>
                <button className={'g-fchip tool' + (panel || [f.status !== 'All', f.kind !== 'All', f.sort !== 'Latest', !!f.q].filter(Boolean).length ? ' lit' : '')} onClick={() => setPanel(x => !x)} aria-expanded={panel}><SlidersHorizontal size={15} /> Filters{[f.status !== 'All', f.kind !== 'All', f.sort !== 'Latest', !!f.q].filter(Boolean).length ? <em>{[f.status !== 'All', f.kind !== 'All', f.sort !== 'Latest', !!f.q].filter(Boolean).length}</em> : null}</button>
            </div>
            {panel && <div className="g-fpanel">
                <label className="g-search inpanel"><Search size={16} /><input aria-label="Search projects" placeholder="Search projects" value={f.q} onChange={e => set({ q: e.target.value })} /></label>
                <div className="g-fgroup"><span>Status</span>{STATUSES.map(x => <button key={x} className={'g-fchip sm' + (f.status === x ? ' on' : '')} onClick={() => set({ status: x })}>{x}</button>)}</div>
                <div className="g-fgroup"><span>Type</span>{KINDS.map(x => <button key={x} className={'g-fchip sm' + (f.kind === x ? ' on' : '')} onClick={() => set({ kind: x })}>{x}</button>)}</div>
                <div className="g-fgroup"><span>Sort</span>{(['Latest', 'Name'] as const).map(x => <button key={x} className={'g-fchip sm' + (f.sort === x ? ' on' : '')} onClick={() => set({ sort: x })}>{x === 'Latest' ? 'Latest work' : 'Name'}</button>)}</div>
                {filtered && <button className="g-fclear" onClick={() => set({ ws: 'all', status: 'All', kind: 'All', q: '', sort: 'Latest' })}>Clear all filters</button>}
            </div>}
        </div>

        <nav className="g-views" role="tablist" aria-label="View">{views.map(([v, name, Icon, n]) => <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''} data-warm={v} onClick={() => pick(v)}><Icon size={15} /> {name}<em>{n}</em></button>)}</nav>

        {!projects.length && view !== 'flowcharts' && view !== 'docs' ? <div className="g-empty"><p className="g-sub">No project matches these filters.</p><button className="g-chip" onClick={() => set({ ws: 'all', status: 'All', kind: 'All', q: '' })}>Clear filters</button></div>
            : view === 'cards' ? <Deck projects={projects} summary={summary} notes={notes} label={label} counts={counts} open={go} />
                : view === 'grid' ? <div className="g-pgrid">{projects.map(p => <ProjectTile key={p.id} p={p} s={summary.get(p.id)} label={label(p)} counts={counts(p)} open={() => go(p)} />)}</div>
                    : view === 'updates' ? <Updates items={updates} name={id => byId.get(id)?.name || 'Project'} kind={id => { const p = byId.get(id); return p ? kindOf(p, summary.get(id)) : 'Other'; }} label={u => wsName.get(u.workspace) || ''} open={u => go({ workspace: u.workspace, id: u.project })} />
                        : view === 'flowcharts' ? (flows === null ? <Pending />
                            : flowItems.length ? <div className="g-wrap-in"><FlowGrid items={flowItems} projectName={x => `${byId.get(x.project)?.name || ''} · ${wsName.get(x.workspace) || ''}`} open={setFlow} /></div>
                                : <div className="g-empty"><p className="g-sub">No flowcharts in these projects. A page or picture counts when its name says flow, flowchart, workflow or diagram.</p></div>)
                            : <Documents items={docItems} loading={!docs} name={id => byId.get(id)?.name || 'Project'} label={d => wsName.get(d.workspace) || ''} open={setDoc} />}

        {flow && <FlowViewer item={flow} title={`${byId.get(flow.project)?.name || ''} · ${wsName.get(flow.workspace) || ''}`} close={() => setFlow(null)} />}
        {doc && <DocReader workspace={doc.workspace} id={doc.id} name={doc.name} title={`${byId.get(doc.project)?.name || ''} · ${doc.folder || wsName.get(doc.workspace) || ''}`} close={() => setDoc(null)} />}
    </div>;
}

function ProjectTile({ p, s, label, counts, open }: { p: Project; s?: DrawerSummary; label: string; counts: string; open: () => void }) {
    return <button className="g-ptile" onClick={open} aria-label={`Open project ${p.name}`} data-project={p.id} data-ws={p.workspace}>
        <span className="g-ptile-visual">{s?.screenshot ? <img src={asset(p.workspace || 'personal', s.screenshot)} alt="" loading="lazy" decoding="async" fetchPriority="low" /> : <Orb name={p.name} kind={kindOf(p, s)} size={72} />}<span className="g-ws-tag">{label}</span></span>
        <span className="g-ptile-body"><b>{p.name}</b><small>{stateLine(p, s)}{s ? ` · ${ago(s.lastCommit || s.reported)}` : ''}</small><small className="c">{counts}</small></span>
    </button>;
}

function Updates({ items, name, kind, label, open }: { items: AllUpdate[]; name: (id: string) => string; kind: (id: string) => string; label: (u: AllUpdate) => string; open: (u: AllUpdate) => void }) {
    const [limit, setLimit] = useState(60);
    if (!items.length) return <div className="g-empty"><p className="g-sub">No updates in the last four months for these projects.</p></div>;
    const days = groupUpdates(items.slice(0, limit));
    return <div className="g-updates">
        {days.map(([d, rows]) => <section key={d}><h3>{d}</h3>{rows.map(r => <UpdateRowView key={r.items[0].id} row={r} name={name(r.project)} kind={kind(r.project)} label={label(r.items[0])} open={() => open(r.items[0])} />)}</section>)}
        {items.length > limit && <button className="g-chip more" onClick={() => setLimit(l => l + 60)}>Show older updates</button>}
    </div>;
}

function UpdateRowView({ row, name, kind, label, open }: { row: UpdateRow; name: string; kind: string; label: string; open: () => void }) {
    const [u] = row.items, last = row.items[row.items.length - 1];
    // Per folder: the newest report says what is unpushed or uncommitted; commits are counted once per folder.
    const folders = [...new Set(row.items.map(x => x.folder).filter(Boolean))];
    const newest = new Map<string, AllUpdate>(), commits = new Map<string, number>();
    for (const x of row.items) { if (!newest.has(x.folder)) newest.set(x.folder, x); commits.set(x.folder, Math.max(commits.get(x.folder) || 0, x.commitCount)); }
    const commitCount = [...commits.values()].reduce((a, b) => a + b, 0);
    const subjects = [...new Set(row.items.flatMap(x => x.commits.map(c => c.subject)))].slice(0, 3);
    const unpushed = [...newest.values()].reduce((a, x) => a + (x.unpushed ?? 0), 0), dirty = [...newest.values()].reduce((a, x) => a + x.dirty, 0);
    const summaries = [...new Set(row.items.map(x => x.summary.replace(/[#*_`>]/g, '').trim()).filter(Boolean))];
    const version = row.items.find(x => x.version)?.version;
    const more = row.items.length - 1;
    return <button className="g-upd" onClick={open} data-project={row.project} data-ws={row.workspace}>
        <Orb name={name} kind={kind} size={40} />
        <span className="g-upd-main">
            <span className="g-upd-top"><b>{name}</b><span className="g-ws-pill">{label}</span>{version && <span className="g-ws-pill">{/^\d/.test(version) ? 'v' + version : version}</span>}
                <small>{more ? `${clock(last.created)} – ${clock(u.created)}` : clock(u.created)}{folders.length ? ` · ${folders.length > 2 ? plural(folders.length, 'folder') : folders.join(', ')}` : ''}</small></span>
            {summaries[0] ? <span className="g-upd-text">{summaries[0]}</span> : null}
            {!!commitCount && <span className="g-upd-commits"><GitCommitHorizontal size={14} /> {plural(commitCount, 'commit')}{subjects.length ? `: ${subjects.join(' · ')}` : ''}</span>}
            {unpushed > 0 || dirty > 0 ? <span className="g-upd-git">{[unpushed > 0 ? `${unpushed} to push` : '', dirty > 0 ? `${dirty} not committed` : ''].filter(Boolean).join(' · ')}</span> : null}
            {more > 0 && <span className="g-upd-more">{plural(row.items.length, 'report')} this day{summaries.length > 1 ? ` · ${plural(summaries.length - 1, 'more note')}` : ''} · open the project for all of them</span>}
        </span>
    </button>;
}

function Documents({ items, loading, name, label, open }: { items: AllDoc[]; loading: boolean; name: (id: string) => string; label: (d: AllDoc) => string; open: (d: AllDoc) => void }) {
    if (loading) return <Pending />;
    if (!items.length) return <div className="g-empty"><p className="g-sub">No documents for these projects yet. Reports copy every note (Markdown) from the project folders.</p></div>;
    const groups = new Map<string, AllDoc[]>();
    for (const d of items) groups.set(d.project, [...(groups.get(d.project) || []), d]);
    const ordered = [...groups].sort((a, b) => b[1].length - a[1].length);
    return <div className="g-docs">{ordered.map(([project, list]) => <section key={project} className="g-docs-group">
        <h3>{name(project)} <span className="g-ws-pill">{label(list[0])}</span><small>{plural(list.length, 'document')}</small></h3>
        <div className="g-docs-list">{list.sort((a, b) => b.created.localeCompare(a.created)).map(d => <button key={d.id} className="g-doc-row" onClick={() => open(d)}>
            <FileText size={16} /><span><b>{d.name}</b><small>{[d.folder, ago(d.created), d.versions > 1 ? `${d.versions} versions` : '', `${Math.max(1, Math.round(d.size / 1024))} KB`].filter(Boolean).join(' · ')}</small></span>
        </button>)}</div>
    </section>)}</div>;
}
