import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, FileText, GitCommitHorizontal, Inbox, LayoutGrid, RefreshCw, Search, SlidersHorizontal, History, Workflow, X } from 'lucide-react';
import { AskBar, Cards, Circle, Hero, PageTop, type Card, type Chip } from './Shell';
import { Orb } from './glow/parts';
import { DocReader, FlowGrid, FlowViewer } from './Flowcharts';
import { api, ago, asset, kindOf, message, type AllDoc, type AllState, type AllUpdate, type DrawerSummary, type Flowchart, type Project } from './model';
import { cached, fetchCached, prefetch } from './cache';
import { Pending } from './Pending';

// All Projects: every workspace in one place. Filters (workspace, status, type, search, sort) are remembered.
// Views: Projects (one card each), Updates (every report, newest first), Flowcharts (live from project folders)
// and Documents (every note the reports copied). Opening a project switches to its workspace.
// Built on the page structure (app/Shell.tsx, owner 14 Dec): the sentence says which projects have work not on GitHub,
// the views are the chips, each project is a card with one line, and the one that needs you most is blue.

type View = 'projects' | 'updates' | 'flowcharts' | 'docs';
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
type Filters = { ws: string; status: string; kind: string; q: string; sort: 'Latest' | 'Name' };
const STATUSES = ['All', 'In progress', 'Planned', 'On hold', 'Complete'];
const KINDS = ['All', 'Web', 'Mobile', 'Tool', 'Other'];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const read = <T,>(key: string, fallback: T): T => { try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) || '{}') }; } catch { return fallback; } };
const save = (key: string, value: unknown) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { } };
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

export function AllProjects({ stamp, open, create, inbox, openInbox, notify, spaces, ask }: {
    stamp: string; open: (workspace: string, id: string) => void; create: () => void; inbox: number; openInbox: () => void; notify: (s: string) => void;
    spaces: () => void; ask: (question?: string, talk?: boolean) => void;
}) {
    // Start from the last answers (fetched ahead after login, or from the last visit) and refresh quietly.
    const [all, setAll] = useState<AllState | null>(() => cached<AllState>('/all') || null);
    const [error, setError] = useState('');
    const [flows, setFlows] = useState<Flowchart[] | null>(() => cached<Flowchart[]>('/all/flowcharts') || null);
    const [docs, setDocs] = useState<AllDoc[] | null>(() => cached<AllDoc[]>('/all/docs') || null);
    const [f, setF] = useState<Filters>(() => read('all-filters', { ws: 'all', status: 'All', kind: 'All', q: '', sort: 'Latest' } as Filters));
    // 'cards' and 'grid' (the fan and the grid before 14 Dec) are now one view.
    const [view, setView] = useState<View>(() => { const v = read('all-view', { v: 'projects' as string }).v; return (['updates', 'flowcharts', 'docs'].includes(v) ? v : 'projects') as View; });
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

    // The sentence: which projects have work that is not on GitHub yet; otherwise which one moved last.
    const open_ = (p: Project) => summary.get(p.id);
    const unsaved = projects.filter(p => (open_(p)?.unpushed ?? 0) > 0 || (open_(p)?.dirty ?? 0) > 0)
        .sort((a, b) => ((open_(b)?.unpushed ?? 0) - (open_(a)?.unpushed ?? 0)) || ((open_(b)?.dirty ?? 0) - (open_(a)?.dirty ?? 0)));
    const sentence = !all.projects.length ? 'No projects yet. Add one, or file a folder from the Inbox.'
        : !projects.length ? 'No project matches these filters.'
        : unsaved.length === 1 ? `${unsaved[0].name} has work not on GitHub.`
        : unsaved.length > 1 ? `${unsaved.length <= 10 ? NUM[unsaved.length] : unsaved.length} projects have work not on GitHub.`
        : `Everything is saved. ${projects[0].name} moved last.`;
    const lineOf = (p: Project) => {
        const st = open_(p);
        if ((st?.unpushed ?? 0) > 0) return plural(st!.unpushed!, 'commit') + ' to push';
        if ((st?.dirty ?? 0) > 0) return plural(st!.dirty, 'file') + ' changed';
        if (st?.lastCommit) return 'Last commit ' + ago(st.lastCommit);
        if (st) return 'No git yet';
        return p.status === 'Planned' ? 'Waiting to start' : 'No folder linked';
    };
    const many = f.ws === 'all' && usedWs.length > 1;
    const first = unsaved[0];
    // Latest work: what is not on GitHub comes first (it is what the sentence is about), then the rest by recency.
    const ordered = f.sort === 'Latest' ? [...unsaved, ...projects.filter(p => !unsaved.includes(p))] : [...(first ? [first] : []), ...projects.filter(p => p !== first)];
    const cards: Card[] = ordered.map(p => ({
        key: p.id, letter: (p.name.trim()[0] || '?').toUpperCase(), title: p.name, line: lineOf(p), run: () => go(p), hot: p === first,
        tag: many ? label(p) : undefined, aria: `Open project ${p.name}`, data: { project: p.id, ws: p.workspace || 'personal' },
    }));
    const chips: Chip[] = ([['projects', 'Projects', LayoutGrid], ['updates', 'Updates', History], ['flowcharts', 'Flowcharts', Workflow], ['docs', 'Documents', FileText]] as const)
        .map(([v, name, Icon]) => ({ key: v, Icon, label: name, on: view === v, run: () => pick(v) }));
    const nFilters = [f.status !== 'All', f.kind !== 'All', f.sort !== 'Latest'].filter(Boolean).length;

    return <div className="ha page g-all-a" onPointerOver={warm} onFocus={warm}>
        <Hero tabs="View" chips={chips} prompt={`${plural(all.projects.length, 'project')} · ${plural(week, 'update')} this week`} sentence={sentence}
            top={<PageTop spaces={spaces} title="Projects" sub={f.ws === 'all' ? 'All workspaces' : wsName.get(f.ws) || ''}
                right={<Circle Icon={RefreshCw} label={updating ? 'Updating every folder' : 'Update all'} run={updateAll} on={updating} />} />} />
        <div className="ha-sheet">
            {/* Not a view, so not a tab: the one thing waiting for you here, as a row above the projects. */}
            {inbox > 0 && <button className="ha-row ha-inbox" onClick={openInbox} aria-label="Folders waiting in the Inbox">
                <span className="ha-tile"><Inbox size={18} /></span><span className="ha-card-t"><b>{inbox === 1 ? 'A new folder to file' : 'New folders to file'}</b><small>Waiting in the Inbox</small></span><ChevronRight size={18} />
            </button>}
            <div className="ha-frow">
                <div className="ha-seg" role="radiogroup" aria-label="Workspace">
                    <button role="radio" aria-checked={f.ws === 'all'} className={f.ws === 'all' ? 'on' : ''} onClick={() => set({ ws: 'all' })}>All</button>
                    {usedWs.map(w => <button key={w.id} role="radio" aria-checked={f.ws === w.id} className={f.ws === w.id ? 'on' : ''} onClick={() => set({ ws: w.id })}>{wsName.get(w.id)}</button>)}
                </div>
                <label className="ha-search"><Search size={16} /><input aria-label="Search projects" placeholder="Search" value={f.q} onChange={e => set({ q: e.target.value })} />{f.q && <button onClick={() => set({ q: '' })} aria-label="Clear search"><X size={14} /></button>}</label>
                <button className={'ha-ftool' + (panel || nFilters ? ' on' : '')} onClick={() => setPanel(x => !x)} aria-expanded={panel} aria-label="Filters"><SlidersHorizontal size={17} />{nFilters ? <i /> : null}</button>
            </div>
            {panel && <div className="g-fpanel ha-fpanel">
                <div className="g-fgroup"><span>Status</span>{STATUSES.map(x => <button key={x} className={'g-fchip sm' + (f.status === x ? ' on' : '')} onClick={() => set({ status: x })}>{x}</button>)}</div>
                <div className="g-fgroup"><span>Type</span>{KINDS.map(x => <button key={x} className={'g-fchip sm' + (f.kind === x ? ' on' : '')} onClick={() => set({ kind: x })}>{x}</button>)}</div>
                <div className="g-fgroup"><span>Sort</span>{(['Latest', 'Name'] as const).map(x => <button key={x} className={'g-fchip sm' + (f.sort === x ? ' on' : '')} onClick={() => set({ sort: x })}>{x === 'Latest' ? 'Latest work' : 'Name'}</button>)}</div>
                {filtered && <button className="g-fclear" onClick={() => set({ ws: 'all', status: 'All', kind: 'All', q: '', sort: 'Latest' })}>Clear all filters</button>}
            </div>}
            {!projects.length && view === 'projects' ? <div className="g-empty">{filtered && <button className="g-chip" onClick={() => set({ ws: 'all', status: 'All', kind: 'All', q: '' })}>Clear filters</button>}</div>
                : view === 'projects' ? <Cards cards={cards} label="Projects" />
                    : view === 'updates' ? <Updates items={updates} name={id => byId.get(id)?.name || 'Project'} kind={id => { const p = byId.get(id); return p ? kindOf(p, summary.get(id)) : 'Other'; }} label={u => wsName.get(u.workspace) || ''} open={u => go({ workspace: u.workspace, id: u.project })} />
                        : view === 'flowcharts' ? (flows === null ? <Pending />
                            : flowItems.length ? <FlowGrid items={flowItems} projectName={x => `${byId.get(x.project)?.name || ''} · ${wsName.get(x.workspace) || ''}`} open={setFlow} />
                                : <div className="g-empty"><p className="g-sub">No flowcharts in these projects. A page or picture counts when its name says flow, flowchart, workflow or diagram.</p></div>)
                            : <Documents items={docItems} loading={!docs} name={id => byId.get(id)?.name || 'Project'} label={d => wsName.get(d.workspace) || ''} open={setDoc} />}
        </div>
        <AskBar add={create} addLabel="New project" ask={() => ask()} talk={() => ask('', true)} placeholder="Ask about your projects…" />
        {flow && <FlowViewer item={flow} title={`${byId.get(flow.project)?.name || ''} · ${wsName.get(flow.workspace) || ''}`} close={() => setFlow(null)} />}
        {doc && <DocReader workspace={doc.workspace} id={doc.id} name={doc.name} title={`${byId.get(doc.project)?.name || ''} · ${doc.folder || wsName.get(doc.workspace) || ''}`} close={() => setDoc(null)} />}
    </div>;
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
