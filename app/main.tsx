import './fonts.css';
import { KairoAsk, KairoSkills } from './Kairo';
import { CitedAnswer, type Source } from './Cited';
import { Component, useState, useEffect, useRef, type FormEvent, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import {
    Search, X, ArrowRight, Check, Circle, Clock, FileText, Folder, Sun, RefreshCw, Pause, Play, Shield, Bot, Layers, Copy, ChevronRight,
    LayoutDashboard, Archive, ListChecks, BookOpen, Settings as SettingsIcon, Code, Plus, CircleHelp, Wand2, Sunrise, Brain, House, History, CalendarClock
} from 'lucide-react';
import guide from '../docs/GUIDE.md?raw';
import SafeMarkdown from './SafeMarkdown';
import Library from './Library';
import { DrawerHome, ProjectPage, InboxDialog } from './Drawer';
import { Overview } from './Overview';
import { TaskHome } from './Tasks';
import { SkillsPage } from './Skills';
import { Home, ReplayDay } from './Home';
import { AutomationsPage } from './Automations';
import { AllProjects } from './AllProjects';
import { TopBar, SpacesSheet, useWaiting, needsCount, waitingUrls, type Space } from './Spaces';
import { MorningPage } from './Morning';
import { MorningSettings } from './MorningSettings';
import { MemoriesPage, type MemoryTab } from './Memories';
import { Gate, LockSettings, lockNow } from './Lock';
import { StartAtLogin, AgentSources, LocalAI, AgentsPage } from './Sources';
import { api, message, colors, kinds, priorities, projectStatuses, taskStatuses, emptyState, ago, overdue, today, type Project, type Task, type Doc, type StudioState } from './model';
import { AppearanceSettings } from './theme';
import { Listen, VoicesSettings } from './Voice';
import { cached, prefetch, remember } from './cache';
import { Pending } from './Pending';
import './style.css';
import './glow.css';
import './sky.css';
import './home.css';
import './flat.css';
import './living.css';
import './shell.css';
import './motion.css';
import './responsive.css';

type Page = 'Today' | 'Replay' | 'Automations' | 'Projects' | 'Morning' | 'Tasks' | 'Library' | 'Skills' | 'Memory' | 'Workspaces' | 'AI Agents' | 'Settings' | 'Developer Tools' | 'Guide';
type Form = { kind: 'project'; item?: Project } | { kind: 'task'; project: string; item?: Task; status?: string } | { kind: 'workspace' };
type AutoResult = { at: string; updated: number; skipped: number; failed: { name: string; error: string }[] };
type Sync = {
    paused: boolean; interval: number; lastScan: string | null; error: string | null; outbox: string | null; reporter: string;
    autoUpdate: { enabled: boolean; time: string; lastRun: string | null; lastResult: AutoResult | null }; autoRunning?: boolean;
};
// Every page, in the order of the Spaces panel (app/Spaces.tsx, direction B chosen 7 Dec): main = the four big tiles used
// every day, more = the smaller cards (Settings and Guide too since 8 Dec), off = reached another way (Workspaces is the + beside the
// workspace switch, Developer Tools is in Settings; both stay in search). 'Today' is the Home page's id.
const SPACES: [Page, typeof LayoutDashboard, Space['tier']][] = [
    ['Today', House, 'main'], ['Morning', Sunrise, 'main'], ['Projects', Archive, 'main'], ['Tasks', ListChecks, 'main'],
    ['Library', BookOpen, 'more'], ['Memory', Brain, 'more'], ['Skills', Wand2, 'more'], ['Replay', History, 'more'], ['Automations', CalendarClock, 'more'], ['AI Agents', Bot, 'more'],
    ['Settings', SettingsIcon, 'more'], ['Guide', CircleHelp, 'more'],
    ['Workspaces', Layers, 'off'], ['Developer Tools', Code, 'off'],
];
const allPages: Page[] = SPACES.map(([p]) => p);
const icons = new Map(SPACES.map(([p, Icon]) => [p, Icon]));
const label = (p: Page) => p === 'Morning' ? 'Morning Pull' : p === 'Today' ? 'Home' : p;
const glowPages: Page[] = ['Today', 'Projects', 'Morning'];
const readRecent = (w: string): string[] => { try { return JSON.parse(localStorage.getItem('recent:' + w) || '[]'); } catch { return []; } };
const store = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { } };

/** One page failing to render shows a message with "Try again" instead of blanking the whole app. */
class PageBoundary extends Component<{ resetKey: string; children: ReactNode }, { error: Error | null }> {
    state = { error: null as Error | null };
    static getDerivedStateFromError(error: Error) { return { error }; }
    componentDidUpdate(previous: { resetKey: string }) { if (previous.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null }); }
    render() {
        if (!this.state.error) return this.props.children;
        return <div className="page-error" role="alert"><h2>This page couldn’t be shown</h2><p className="muted">{this.state.error.message}</p>
            <div className="button-row"><button className="button dark" onClick={() => this.setState({ error: null })}>Try again</button><button className="button" onClick={() => location.reload()}>Reload Naveen Studio</button></div></div>;
    }
}

function App() {
    const [workspaces, setWorkspaces] = useState<{ id: string; name: string; archived?: boolean }[]>([]);
    const visible = workspaces.filter(w => !w.archived), hidden = workspaces.filter(w => w.archived);
    const [workspace, setWorkspace] = useState(()=>{try{return sessionStorage.getItem('studio:active-space')||'personal'}catch{return 'personal'}});
    const [data, setData] = useState<StudioState>(emptyState);
    const [page, setPage] = useState<Page>('Today');
    const [memoryStart, setMemoryStart] = useState<MemoryTab>('kept');
    const [replayStart, setReplayStart] = useState<string | undefined>();
    // A day pressed on Home opens Replay on that day once; any other way into Replay starts at today.
    useEffect(() => { if (page !== 'Replay') setReplayStart(undefined); }, [page]);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [selectedDoc, setSelectedDoc] = useState<Doc | null>(null);
    const [sync, setSync] = useState<Sync>({ paused: false, interval: 30, lastScan: null, error: null, outbox: null, reporter: '', autoUpdate: { enabled: true, time: '19:00', lastRun: null, lastResult: null } });
    const [form, setForm] = useState<Form | null>(null);
    const [palette, setPalette] = useState(false);
    const [inboxOpen, setInboxOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [found, setFound] = useState<Doc[]>([]);
    const [notice, setNotice] = useState('');
    const [spacesOpen, setSpacesOpen] = useState(false);
    const [lockable, setLockable] = useState(false);
    const [assistant, setAssistant] = useState(false);
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState<any>(null);
    // Talk: the ask bar's mic opens KAIRO already listening.
    const [talkNow, setTalkNow] = useState(false);
    function openKairo(skill: string, talk = false) { setQuestion(skill); setAnswer(null); setTalkNow(talk); setAssistant(true); }
    const [recent, setRecent] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [offline, setOffline] = useState('');
    const [morning, setMorning] = useState({ pending: 0, checking: false });
    const waiting = useWaiting(workspace, spacesOpen);
    const offlineRef = useRef('');
    const active = useRef(workspace);
    const generation = useRef(0);
    const dirty = useRef(false); // unsaved edits in the open Library document
    active.current = workspace;
    const project = data.projects.find(p => p.id === selectedId);
    const wpath = '/w/' + workspace;
    const workspaceName = workspaces.find(w => w.id === workspace)?.name || 'Personal Workspace';

    const refresh = async () => {
        const version = ++generation.current;
        const [state, health, mp] = await Promise.all([api(wpath + '/state'), api('/sync'), api('/morning/summary')]);
        setMorning(mp);
        remember(wpath + '/state', state);
        if (active.current !== workspace || generation.current !== version) return;
        setData({ ...emptyState, ...state }); setSync(health); setLoading(false);
    };
    const run = async (fn: () => Promise<void>) => { try { await fn(); } catch (e) { setNotice(message(e)); } };
    /** Every way out of an open document goes through here, so unsaved edits are never dropped silently. */
    const leave = () => {
        if (!dirty.current) return true;
        if (!window.confirm('You have unsaved document changes. Discard them?')) return false;
        dirty.current = false;
        return true;
    };

    // Poll the local service: every 10 s normally, every 3 s while it cannot be reached, so the app
    // recovers by itself after a restart instead of staying on a loading screen.
    useEffect(() => {
        let alive = true, timer = 0;
        setRecent(readRecent(workspace));
        const tick = async () => {
            try {
                // The workspace list and the workspace's data are asked for together, not one after the other.
                await Promise.all([workspaces.length ? null : api('/workspaces').then(setWorkspaces), refresh()]);
                offlineRef.current = ''; if (alive) setOffline('');
            } catch (e) {
                offlineRef.current = message(e); if (alive) setOffline(message(e));
            }
            if (alive) timer = window.setTimeout(tick, offlineRef.current ? 3000 : 10000);
        };
        tick();
        return () => { alive = false; clearTimeout(timer); };
    }, [workspace]);
    const retryNow = () => run(async () => { if (!workspaces.length) setWorkspaces(await api('/workspaces')); await refresh(); offlineRef.current = ''; setOffline(''); });
    // Once the first page is up, fetch what is opened next while the browser is idle: the other workspaces
    // (most projects open in another workspace from All Projects) and All Projects itself (app/cache.ts).
    const ready = !loading && workspaces.length > 0;
    useEffect(() => {
        if (!ready) return;
        prefetch([...visible.filter(w => w.id !== workspace).map(w => `/w/${w.id}/state`), '/all', '/all/flowcharts', ...waitingUrls(workspace)]);
    }, [ready]);
    // Dark or Light (Sky) look: app/theme.tsx sets data-theme; see docs/concepts/blue-glow.html and app/sky.css.
    useEffect(() => { fetch('/api/lock').then(r => r.json()).then(l => setLockable(!!l.required && !!l.configured)).catch(() => { }); }, []);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(p => !p); }
            if (e.key === 'Escape') { setPalette(false); setAssistant(false); setInboxOpen(false); setSpacesOpen(false); }
        };
        const unload = (e: BeforeUnloadEvent) => { if (dirty.current) { e.preventDefault(); e.returnValue = ''; } };
        window.addEventListener('keydown', key); window.addEventListener('beforeunload', unload);
        return () => { window.removeEventListener('keydown', key); window.removeEventListener('beforeunload', unload); };
    }, []);
    useEffect(() => {
        let alive = true;
        setFound([]);
        const timer = setTimeout(() => { if (query.trim()) api(wpath + '/search?q=' + encodeURIComponent(query)).then(r => { if (alive) setFound(r); }).catch(e => { if (alive) setNotice(message(e)); }); }, 150);
        return () => { alive = false; clearTimeout(timer); };
    }, [query, workspace]);

    // A hidden workspace is never left open: move to the first visible one.
    useEffect(() => {
        if (visible.length && !visible.some(w=>w.id===workspace)) changeWorkspace(visible[0].id);
    }, [workspaces]);
    async function setHidden(id: string, value: boolean) {
        try { setWorkspaces(await api(`/workspaces/${id}/hidden`, { hidden: value })); setNotice(value ? 'Workspace hidden. Everything in it is kept.' : 'Workspace shown again.'); }
        catch (e) { setNotice(message(e)); }
    }
    function changeWorkspace(id: string) {
        if (id === workspace || !leave()) return false;
        active.current = id; generation.current++;
        // Show the workspace's last known data at once (fetched ahead after login) while it refreshes.
        const known = cached<StudioState>(`/w/${id}/state`);
        try {sessionStorage.setItem('studio:active-space',id)} catch { /* storage disabled */ }
        setTalkNow(false);
        setWorkspace(id); setData(known ? { ...emptyState, ...known } : emptyState); setSelectedId(null); setSelectedDoc(null); setForm(null); setInboxOpen(false);
        setQuestion(''); setAnswer(null); setFound([]); setQuery(''); setLoading(!known);
        return true;
    }
    function go(p: Page, projectId: string | null = null) {
        if (!leave()) { setSpacesOpen(false); return; }
        setPage(p); setSelectedId(projectId); setSelectedDoc(null); setPalette(false); setSpacesOpen(false);
        window.scrollTo({ top: 0 });
    }
    /** Settings → Voices, where the one-time voice download is. */
    function openVoices() {
        go('Settings');
        setTimeout(() => document.getElementById('voices-settings')?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }), 80);
    }
    /** Open a project from All Projects, switching to its workspace first when needed. */
    function openAny(ws: string, id: string) {
        if (ws !== workspace) { if (!changeWorkspace(ws)) return; }
        else if (!leave()) return;
        setPage('Projects'); setSelectedId(id); setSelectedDoc(null); setPalette(false); setSpacesOpen(false);
        window.scrollTo({ top: 0 });
    }
    function openDoc(d: Doc) {
        if (selectedDoc?.id !== d.id && !leave()) return;
        setSelectedDoc(d); setSelectedId(null); setPage('Library'); setPalette(false);
        if (query.trim()) { const items = [query, ...recent.filter(x => x !== query)].slice(0, 6); setRecent(items); store('recent:' + workspace, JSON.stringify(items)); }
    }
    async function saveForm(value: Record<string, string>) {
        if (!form) return;
        if (form.kind === 'workspace') {
            const w = await api('/workspaces', { name: value.name });
            setWorkspaces(await api('/workspaces'));
            setForm(null);
            if (changeWorkspace(w.id)) setPage('Today');
            return;
        }
        if (form.kind === 'project') {
            const p = await api(wpath + '/projects' + (form.item ? '/' + form.item.id : ''), value, form.item ? 'PATCH' : 'POST');
            await refresh(); setForm(null); go('Projects', p.id);
            return;
        }
        await api(wpath + '/projects/' + (value.project || form.project) + '/tasks' + (form.item ? '/' + form.item.id : ''), value, form.item ? 'PATCH' : 'POST');
        await refresh(); setForm(null);
    }
    const updateTask = async (task: Task, status: string) => {
        await api(`${wpath}/projects/${task.project}/tasks/${task.id}`, { status }, 'PATCH'); await refresh();
    };
    // Set a date (Next date, 9 Dec): the sheet shows its own error, so these do not go through run().
    const setTaskDue = async (task: Task, due: string) => { await api(`${wpath}/projects/${task.project}/tasks/${task.id}`, { due }, 'PATCH'); await refresh(); };
    const setProjectDue = (id: string) => async (due: string) => { await api(`${wpath}/projects/${id}`, { due }, 'PATCH'); await refresh(); };
    const linkDoc = (projectId: string) => (id: string, linked: boolean) => run(async () => {
        setData(prev => ({ ...prev, links: linked ? [...prev.links.filter(l => !(l.project === projectId && l.document === id)), { project: projectId, document: id }] : prev.links.filter(l => !(l.project === projectId && l.document === id)) }));
        try { await api(`${wpath}/projects/${projectId}/documents/${id}`, { linked }); } finally { await refresh(); }
    });
    const status = offline ? { cls: 'error', short: 'Not connected', text: 'Naveen Studio’s local service is not answering' } : sync.error ? { cls: 'error', short: 'Needs attention', text: 'Indexing needs attention: ' + sync.error } : sync.outbox ? { cls: 'error', short: 'Report problem', text: sync.outbox } : sync.paused ? { cls: 'paused', short: 'Paused', text: 'Indexing paused' } : { cls: '', short: 'Up to date', text: 'Local and up to date' };
    const summary = new Map(data.drawer.map(s => [s.project, s]));
    const recency = (p: Project) => summary.get(p.id)?.lastCommit || summary.get(p.id)?.reported || p.updated || p.created;
    const recentProjects = [...data.projects].sort((a, b) => recency(b).localeCompare(recency(a)));
    const openTasks = data.tasks.filter(t => t.status !== 'Done').length;
    // One live line per big card in Spaces, in words: no numbers on any card (owner, 8 Dec). Blue when only the owner can
    // decide, red only for overdue. A small card shows a dot instead; its hint is the dot's title.
    const spaceHint = (p: Page): Pick<Space, 'hint' | 'tone'> => {
        const needs = needsCount(data, waiting, morning.pending);
        const late = data.tasks.filter(t => overdue(t.due, t.status)).length;
        const dueToday = data.tasks.filter(t => t.due === today() && !['Done', 'Complete'].includes(t.status)).length;
        switch (p) {
            case 'Today': return needs ? { hint: 'Needs you', tone: 'act' } : { hint: 'All clear' };
            case 'Morning': return morning.pending ? { hint: 'Waiting for you', tone: 'act' } : { hint: 'Nothing to decide' };
            case 'Projects': return { hint: 'All workspaces' };
            case 'Tasks': return late ? { hint: 'Something is overdue', tone: 'warn' } : dueToday ? { hint: 'Due today', tone: 'act' } : { hint: openTasks ? 'Nothing due today' : 'Nothing open' };
            case 'Memory': return waiting.memory ? { hint: 'New memory to review', tone: 'act' } : {};
            case 'Skills': return waiting.proposals ? { hint: 'New skills to review', tone: 'act' } : {};
            case 'Automations': return waiting.asks ? { hint: 'An automation stopped', tone: 'act' } : {};
            default: return {};
        }
    };
    const glow = glowPages.includes(page);
    const back = project && page === 'Projects' ? { label: 'Back to projects', run: () => go('Projects') } : selectedDoc && page === 'Library' ? { label: 'Back to Library', run: () => go('Library') } : undefined;

    return <div className="studio">
        <div className="main">
            {page !== 'Today' && page !== 'Projects' && <TopBar title={glow ? undefined : selectedDoc && page === 'Library' ? selectedDoc.title : label(page)} back={back} home={() => go('Today')} search={() => setPalette(true)}
                spaces={() => setSpacesOpen(true)} lock={lockable ? lockNow : undefined} badge={morning.pending + data.inbox.length} overGlow={glow} />}
            <main key={page} className={'canvas' + (glow ? ' bleed' : '')}>
                {notice && <div className="notice" role="status"><span>{notice}</span><button className="icon" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={16} /></button></div>}
                {offline && !loading && <div className="notice offline" role="status"><span>Lost the connection to Naveen Studio’s local service. Showing the last loaded data and retrying every few seconds.</span><button className="button" onClick={retryNow}>Retry now</button></div>}
                {loading ? (offline
                    ? <div className="page-error" role="alert"><h2>Naveen Studio’s local service isn’t answering</h2><p className="muted">It may be starting or restarting. Retrying every few seconds. If this stays, open <b>Start Naveen Studio.command</b> and keep its Terminal window open.</p><p className="muted fine">{offline}</p><div className="button-row"><button className="button dark" onClick={retryNow}>Retry now</button></div></div>
                    : <Pending />) : <PageBoundary resetKey={`${workspace}|${page}|${selectedId}|${selectedDoc?.id || ''}`}>
                    {page === 'Morning' && <MorningPage workspace={workspace} openVoices={openVoices} onPending={pending => setMorning(x => ({ ...x, pending }))} openSettings={() => { go('Settings'); setTimeout(() => document.getElementById('morning-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }} />}
                    {page === 'Memory' && <MemoriesPage workspace={workspace} workspaceName={workspaceName} start={memoryStart} notify={setNotice} />}
                    {page === 'Today' && <Home key={workspace} ask={(q, talk) => openKairo(q || '', talk)} openSpaces={() => setSpacesOpen(true)} workspaceName={workspaceName}
                        newTask={() => data.projects.length ? setForm({ kind: 'task', project: data.projects[0].id }) : setForm({ kind: 'project' })} workspace={workspace} data={data} openProject={id => go('Projects', id)} openInbox={() => setInboxOpen(true)} openTasks={() => go('Tasks')}
                        openMorning={() => go('Morning')} openGuide={() => go('Guide')} openReplay={day => { setReplayStart(day); go('Replay'); }} openAutomations={() => go('Automations')} openMemory={() => { setMemoryStart('waiting'); go('Memory'); }} openSkills={() => go('Skills')} openVoices={openVoices} refresh={refresh} />}
                    {page === 'Automations' && <><PageHead title="Automations" description="What Naveen Studio does by itself, and how each run went." /><AutomationsPage notify={setNotice} /></>}
                    {page === 'Replay' && <><PageHead title="Replay" description={`What happened in ${workspaceName}, day by day.`} />
                        <ReplayDay workspace={workspace} data={data} start={replayStart} />
                        <Overview embedded workspace={workspace} workspaceName={workspaceName} data={data} openProject={id => go('Projects', id)} openInbox={() => setInboxOpen(true)} openTasks={() => go('Tasks')} notify={setNotice} /></>}
                    {page === 'Projects' && (project
                        ? <ProjectPage key={project.id} workspace={workspace} workspaceName={workspaceName} ask={talk => openKairo('', talk)} project={project} summary={summary.get(project.id)} data={data} reporter={sync.reporter} back={() => go('Projects')}
                            edit={() => setForm({ kind: 'project', item: project })}
                            addTask={s => setForm({ kind: 'task', project: project.id, status: s })} editTask={t => setForm({ kind: 'task', project: project.id, item: t })}
                            updateTask={(t, s) => run(() => updateTask(t, s))} setDue={setProjectDue(project.id)} setTaskDue={setTaskDue} openDoc={openDoc} linkDoc={linkDoc(project.id)} notify={setNotice} refresh={refresh} />
                        : <AllProjects spaces={() => setSpacesOpen(true)} ask={(q, talk) => openKairo(q || '', talk)} stamp={`${workspace}|${data.drawer.map(s => s.reported).sort().at(-1) || ''}|${data.projects.length}`} open={openAny} create={() => setForm({ kind: 'project' })}
                            inbox={data.inbox.length} openInbox={() => setInboxOpen(true)} notify={setNotice} />)}
                    {page === 'Tasks' && <TaskHome tasks={data.tasks} projects={data.projects} edit={t => setForm({ kind: 'task', project: t.project, item: t })}
                        create={() => data.projects.length ? setForm({ kind: 'task', project: data.projects[0].id }) : setForm({ kind: 'project' })}
                        update={(t, s) => run(() => updateTask(t, s))} setDue={setTaskDue} openProject={id => go('Projects', id)} />}
                    {page === 'Library' && <Library key={workspace} workspace={workspace} documents={data.documents} selected={selectedDoc} onSelect={setSelectedDoc} refresh={refresh} notify={setNotice} onDirtyChange={d => { dirty.current = d; }} />}
                    {page === 'Skills' && <><KairoSkills open={openKairo} /><SkillsPage key={workspace} workspace={workspace} workspaceName={workspaceName} openProject={id => go('Projects', id)} notify={setNotice} /></>}
                    {page === 'Workspaces' && <><PageHead title="Workspaces" description="Each workspace keeps its projects, tasks, documents and reports separate." action={<button className="button dark" onClick={() => setForm({ kind: 'workspace' })}><Plus size={16} /> New workspace</button>} />
                        <ul className="ws-list">{visible.map((w, i) => <li key={w.id} className={w.id === workspace ? 'on' : ''}>
                            <button className="ws-row" onClick={() => { if (changeWorkspace(w.id) || w.id === workspace) go('Today'); }} aria-current={w.id === workspace ? 'true' : undefined}>
                                <span className={`app-icon large cover-${colors[i % colors.length]}`}><Layers size={22} /></span>
                                <span className="ws-row-text"><b>{w.name}</b><small>{w.id === workspace ? 'Open now' : 'Switch to it'}</small></span>
                                {w.id !== workspace && <ChevronRight size={18} className="ws-row-go" />}
                            </button>
                            {w.id !== workspace && visible.length > 1 && <button className="button sm ws-hide" onClick={() => setHidden(w.id, true)} aria-label={`Hide ${w.name}`}>Hide</button>}
                        </li>)}</ul>
                        {hidden.length > 0 && <section className="card wide ws-hidden"><h3>Hidden</h3><p className="muted">Hidden workspaces keep everything. They are left out of the switcher and All Projects until you show them again.</p>
                            <div className="hidden-workspaces">{hidden.map(w => <div className="button-row" key={w.id}><b>{w.name}</b><button className="button sm" onClick={() => setHidden(w.id, false)} aria-label={`Show ${w.name} again`}>Show again</button></div>)}</div></section>}</>}
                    {page === 'AI Agents' && <><PageHead title="AI Agents" description="What is connected to Naveen Studio. It never starts an AI tool by itself." /><KairoSkills open={openKairo} /><AgentsPage openSettings={() => go('Settings')} /></>}
                    {page === 'Settings' && <Settings sync={sync} setSync={setSync} data={data} workspace={workspace} run={run} notify={setNotice} refresh={refresh} open={p => go(p)} />}
                    {page === 'Guide' && <article className="card guide"><SafeMarkdown>{guide}</SafeMarkdown></article>}
                    {page === 'Developer Tools' && <><PageHead title="Developer tools" description="Where Naveen Studio keeps its files, and the commands that run it." /><section className="card"><h3>Managed files</h3><p>Markdown lives in <code>workspaces/{workspace}/</code>; report screenshots in <code>workspaces/{workspace}/assets/</code>. Outside folders are only read: reports read linked project folders, the Skills page reads their <code>.claude/skills</code> and <code>.agents/skills</code> plus <code>~/.claude</code>, and Memory reads <code>~/.claude/projects/*/memory</code>. The one exception is Morning Pull: a folder changes only when you press Pull or Merge for it.</p><div className="command-list"><code>npm run dev</code><code>npm run build</code><code>npm test</code></div></section></>}
                </PageBoundary>}
            </main>
        </div>
        {spacesOpen && <SpacesSheet current={page} go={id => go(id as Page)} close={() => setSpacesOpen(false)}
            search={() => { setSpacesOpen(false); setPalette(true); }} lock={lockable ? lockNow : undefined}
            spaces={SPACES.map(([p, Icon, tier]): Space => ({ id: p, label: label(p), Icon, tier, ...spaceHint(p) }))}
            workspaces={visible} workspace={workspace} changeWorkspace={id => { if (changeWorkspace(id)) setSpacesOpen(false); }} manageWorkspaces={() => go('Workspaces')}
            agent={() => { setSpacesOpen(false); openKairo(''); }} newProject={() => { setSpacesOpen(false); setForm({ kind: 'project' }); }}
            inbox={data.inbox.length} openInbox={() => { setSpacesOpen(false); setInboxOpen(true); }}
            problem={offline ? 'Can’t reach Naveen Studio. Last known numbers.' : status.cls ? status.text : undefined} stale={!!offline} />}
        {form && <ItemForm key={form.kind + ('item' in form ? form.item?.id || 'new' : 'new')} form={form} projects={data.projects} close={() => setForm(null)} save={saveForm} />}
        {inboxOpen && <InboxDialog workspace={workspace} workspaceName={workspaceName} inbox={data.inbox} projects={data.projects} close={() => setInboxOpen(false)} notify={setNotice}
            filed={async id => { await refresh(); if (id) { setInboxOpen(false); go('Projects', id); } }} />}
        {palette && <div className="overlay" onClick={() => setPalette(false)}><section className="command-palette" role="dialog" aria-label="Search workspace" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="command-input"><Search size={19} /><input autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Projects, tasks, documents…" /><button className="icon" onClick={() => setPalette(false)} aria-label="Close search"><X size={17} /></button></div>
            <div className="command-results">{query.trim() ? <>
                <small>Projects</small>{data.projects.filter(p => (p.name + p.description).toLowerCase().includes(query.toLowerCase())).map(p => <button key={p.id} onClick={() => go('Projects', p.id)}><Folder size={16} />{p.name}</button>)}
                <small>Tasks</small>{data.tasks.filter(t => (t.title + t.description).toLowerCase().includes(query.toLowerCase())).slice(0, 10).map(t => <button key={t.id} onClick={() => { setForm({ kind: 'task', project: t.project, item: t }); setPalette(false); }}><Circle size={16} />{t.title}</button>)}
                <small>Documents · full text</small>{found.map(d => <button key={d.id} onClick={() => openDoc(d)}><FileText size={16} /><div><b>{d.title}</b><p>{d.content.slice(0, 90)}</p></div></button>)}{!found.length && <p className="search-empty">No document matches.</p>}
            </> : <><small>Go to</small>{allPages.map(p => { const Icon = icons.get(p)!; return <button key={p} onClick={() => go(p)}><Icon size={16} />{label(p)}</button>; })}{!!recent.length && <small>Recent searches</small>}{recent.map(q => <button key={q} onClick={() => setQuery(q)}><Clock size={15} />{q}</button>)}</>}</div>
            <div className="command-footer">Searching {workspaceName} only<span>esc to close</span></div>
        </section></div>}
        {assistant && <div className="assistant-backdrop" onClick={() => setAssistant(false)}><section className="assistant-sheet" role="dialog" aria-modal="true" aria-label="Studio Agent" onClick={e => e.stopPropagation()}>
            <div className="assistant-title"><h2>KAIRO</h2><button className="icon" aria-label="Close Studio Agent" onClick={() => setAssistant(false)}><X size={19} /></button></div>
            <div className="k-context">
                <label>Workspace<select aria-label="KAIRO workspace" value={workspace} onChange={e=>{if(changeWorkspace(e.target.value))setPage('Today')}}>
                    {visible.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}
                </select></label>
                {page==='Projects' && project && <strong>{project.name}</strong>}
            </div>
            <div className="k-result" key={`answer-${workspace}`} aria-live="polite">
            {answer && <CitedAnswer answer={answer} open={(s: Source) => {
                if (s.kind === 'document') { const d = data.documents.find(x => x.id === s.id); if (d) { openDoc(d); setAssistant(false); } }
                else if (s.kind === 'memory') { setAssistant(false); go('Memory'); }
                else if (s.kind === 'studio') { setAssistant(false); go('Today'); }
                else if (s.project) { setAssistant(false); go('Projects', s.project); }
            }}><Listen workspace={workspace} who={answer.who || 'kairo'} sources={answer.sources} getText={() => answer.answer} onSetup={() => { setAssistant(false); openVoices(); }} /></CitedAnswer>}
            </div>
            <KairoAsk hasAnswer={!!answer} projectId={page==='Projects'?project?.id:undefined} projectName={page==='Projects'?project?.name:undefined} key={workspace} workspace={workspace} initial={question} talk={talkNow} show={value=>{if(active.current===workspace)setAnswer(value)}} />
        </section></div>}
    </div>;
}

function PageHead({ title, description, action }: { title: string; description: ReactNode; action?: ReactNode }) {
    return <section className="hero compact"><h1>{title}</h1><p>{description}</p>{action}</section>;
}

function Settings({ sync, setSync, data, workspace, run, notify, refresh, open }: {
    sync: Sync; setSync: (s: Sync) => void; data: StudioState; workspace: string;
    run: (fn: () => Promise<void>) => Promise<void>; notify: (s: string) => void; refresh: () => Promise<void>; open: (p: Page) => void;
}) {
    const [autoBusy, setAutoBusy] = useState(false);
    const last = sync.autoUpdate.lastResult;
    const times = [...new Set(['17:00', '18:00', '19:00', '20:00', '21:00', '22:00', sync.autoUpdate.time])].sort();
    const fmtTime = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    return <><PageHead title="Settings" description="Appearance, Morning Pull, PIN lock, indexing, end-of-day reports and backups." />
        <div className="settings-grid">
            <AppearanceSettings />
            <MorningSettings notify={notify} />
            <LockSettings notify={notify} />
            <section className="card"><h3>Indexing</h3><p className="muted">{sync.error ? 'Scan failed: ' + sync.error : sync.lastScan ? 'Last successful scan ' + ago(sync.lastScan) : 'No successful scan yet'}</p>
                <label className="setting-select">Scan every<select value={sync.interval} onChange={e => run(async () => setSync(await api('/sync', { interval: Number(e.target.value) })))}>{[10, 30, 60, 300].map(n => <option key={n} value={n}>{n} seconds</option>)}</select></label>
                <div className="button-row"><button className="button" onClick={() => run(async () => setSync(await api('/sync', { paused: !sync.paused })))}>{sync.paused ? <Play size={15} /> : <Pause size={15} />} {sync.paused ? 'Resume' : 'Pause'}</button><button className="button" onClick={() => run(async () => { setSync(await api('/sync', { refresh: true })); notify('Scan finished.'); })}><RefreshCw size={15} /> Scan now</button></div></section>
            <section className="card wide"><h3>Evening auto-update</h3>
                <p className="muted">Each day after the chosen time, Naveen Studio refreshes every linked folder that has not reported that day: git status, version, docs and Cloudflare links, plus a screenshot if the last one is more than a week old. It only runs while Naveen Studio is open.</p>
                <div className="button-row">
                    <label className="switch"><input type="checkbox" checked={sync.autoUpdate.enabled} onChange={e => run(async () => setSync(await api('/sync', { autoUpdate: { enabled: e.target.checked } })))} /><span />{sync.autoUpdate.enabled ? 'On' : 'Off'}</label>
                    <label className="setting-select">at<select value={sync.autoUpdate.time} disabled={!sync.autoUpdate.enabled} onChange={e => run(async () => setSync(await api('/sync', { autoUpdate: { time: e.target.value } })))}>{times.map(t => <option key={t} value={t}>{fmtTime(t)}</option>)}</select></label>
                    <button className="button" disabled={autoBusy || sync.autoRunning || !data.repos.length && !sync.autoUpdate.lastRun} onClick={() => run(async () => {
                        setAutoBusy(true);
                        try { const r = await api('/auto-update/run', {}); notify(`Auto-update finished: ${r.updated} updated, ${r.skipped} already reported today${r.failed?.length ? `, ${r.failed.length} failed` : ''}.`); setSync(await api('/sync')); await refresh(); }
                        finally { setAutoBusy(false); }
                    })}><RefreshCw size={15} /> {autoBusy || sync.autoRunning ? 'Updating…' : 'Run now'}</button>
                </div>
                <p className="muted">{last ? <>Last run {ago(last.at)}: {last.updated} updated, {last.skipped} already reported{last.failed.length ? <>, <span className="warn">{last.failed.length} failed ({last.failed.map(f => f.name).join(', ')})</span></> : null}.</> : 'Not run yet.'}</p>
            </section>
            <section className="card wide"><h3>End-of-day reports</h3>
                <p className="muted">Close-session runs this command in the project folder. Only folders linked below go straight into a project; others wait in the Inbox.</p>
                {sync.reporter && <div className="command"><code>{sync.reporter}</code><button className="icon" aria-label="Copy reporter command" onClick={() => navigator.clipboard.writeText(sync.reporter).then(() => notify('Command copied.'), () => notify('Copy failed; select the command instead.'))}><Copy size={15} /></button></div>}
                {sync.outbox && <p className="form-error">{sync.outbox}</p>}
                <h4>Linked folders in this workspace</h4>
                {data.repos.length ? <div className="data-table">{data.repos.map(r => <div className="row" key={r.id}><span><b>{r.name}</b><small>{r.path}</small></span><span>{data.projects.find(p => p.id === r.project)?.name || '—'}</span><span><button className="button" onClick={() => {
                    if (window.confirm(`Unlink ${r.name}? Past reports stay; new ones will wait in the Inbox.`)) run(async () => { await api(`/w/${workspace}/repos/${r.id}/unlink`, {}); await refresh(); });
                }}>Unlink</button></span></div>)}</div> : <p className="muted">No folders linked yet.</p>}
            </section>
            <StartAtLogin notify={notify} />
            <LocalAI notify={notify} />
            <VoicesSettings workspace={workspace} notify={notify} />
            <Backups run={run} notify={notify} />
            <AgentSources workspace={workspace} projects={data.projects} notify={notify} />
            <section className="card"><h3>Workspaces and files</h3><p className="muted">Add, switch or hide workspaces, and see where Naveen Studio keeps its files and which commands run it.</p>
                <div className="button-row"><button className="button" onClick={() => open('Workspaces')}><Layers size={15} /> Workspaces</button><button className="button" onClick={() => open('Developer Tools')}><Code size={15} /> Developer tools</button></div></section>
        </div></>;
}

function ItemForm({ form, projects, close, save }: { form: Form; projects: Project[]; close: () => void; save: (v: Record<string, string>) => Promise<void> }) {
    const item = 'item' in form ? form.item : undefined;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [color, setColor] = useState(form.kind === 'project' ? form.item?.color || 'lilac' : 'lilac');
    const [taskProject, setTaskProject] = useState(form.kind === 'task' ? form.project : '');
    const dialog = useRef<HTMLFormElement>(null);
    const previousFocus = useRef<HTMLElement | null>(document.activeElement as HTMLElement);
    useEffect(() => () => previousFocus.current?.focus(), []);
    const submit = async (e: FormEvent<HTMLFormElement>) => {
        e.preventDefault(); setBusy(true); setError('');
        const value = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
        if (form.kind === 'project') value.color = color;
        try { await save(value); } catch (err) { setError(message(err)); setBusy(false); }
    };
    const p = form.kind === 'project' ? form.item : undefined;
    return <div className="overlay" onClick={() => { if (!busy) close(); }}><form className="dialog" role="dialog" aria-modal="true" aria-label={(item ? 'Edit ' : 'New ') + form.kind} ref={dialog} onClick={e => e.stopPropagation()} onSubmit={submit} onKeyDown={e => {
        if (e.key === 'Escape' && !busy) { e.stopPropagation(); close(); }
        if (e.key === 'Tab') {
            const controls = Array.from(dialog.current?.querySelectorAll<HTMLElement>('input,select,textarea,button:not(:disabled)') || []);
            const first = controls[0], last = controls[controls.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
            if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
        }
    }}>
        <div className="dialog-heading"><h2>{item ? 'Edit' : 'New'} {form.kind}</h2><button type="button" className="icon" onClick={close} disabled={busy} aria-label="Close form"><X size={19} /></button></div>
        {form.kind === 'project' && <div className="color-row" role="group" aria-label="Icon color">{colors.map(c => <button type="button" key={c} className={'color-option cover-' + c + (color === c ? ' picked' : '')} onClick={() => setColor(c)} aria-label={'Choose ' + c + ' icon'}>{color === c && <Check size={13} />}</button>)}</div>}
        <label>{form.kind === 'task' ? 'Task title' : 'Name'}<input name={form.kind === 'task' ? 'title' : 'name'} autoFocus required maxLength={form.kind === 'task' ? 240 : 160} defaultValue={form.kind === 'task' ? form.item?.title : p?.name || ''} placeholder={form.kind === 'task' ? 'What needs to happen?' : 'What are you working on?'} /></label>
        {form.kind !== 'workspace' && <>
            {form.kind === 'task' && !form.item && <label>Project<select name="project" value={taskProject} onChange={e => setTaskProject(e.target.value)}>{projects.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>}
            <label>Description<textarea name="description" maxLength={10000} defaultValue={item?.description || ''} placeholder="A little context goes a long way." /></label>
            <div className="form-grid">
                <label>Status<select name="status" defaultValue={item?.status || (form.kind === 'task' ? form.status || 'To do' : 'Planned')}>{(form.kind === 'project' ? projectStatuses : taskStatuses).map(s => <option key={s}>{s}</option>)}</select></label>
                <label>Priority<select name="priority" defaultValue={item?.priority || 'Medium'}>{priorities.map(x => <option key={x}>{x}</option>)}</select></label>
                <label>Due date<input type="date" name="due" defaultValue={item?.due || ''} /></label>
                <label>Owner<input name="owner" maxLength={120} defaultValue={item?.owner || ''} placeholder="e.g. You, Anne" /></label>
                {form.kind === 'project' && <>
                    <label>Type<select name="kind" defaultValue={p?.kind || ''}><option value="">Auto (from reports)</option>{kinds.map(k => <option key={k}>{k}</option>)}</select></label>
                    <label>Live link<input type="url" name="live_url" maxLength={500} defaultValue={p?.live_url || ''} placeholder="https://…" /></label>
                    <label className="span-2">Repository link<input type="url" name="repo_url" maxLength={500} defaultValue={p?.repo_url || ''} placeholder="https://github.com/…" /></label>
                </>}
            </div>
            {form.kind === 'task' && form.item && <div className="form-context"><Folder size={14} />{projects.find(x => x.id === taskProject)?.name}</div>}
        </>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="button" disabled={busy} onClick={close}>Cancel</button><button className="button dark" disabled={busy}>{busy ? 'Saving…' : item ? 'Save changes' : 'Create ' + form.kind}<ArrowRight size={15} /></button></div>
    </form></div>;
}

createRoot(document.getElementById('root')!).render(<Gate><App /></Gate>);

/** Settings → Backups: make a copy, see the copies, and put one back. */
function Backups({ run, notify }: { run: (fn: () => Promise<void>) => Promise<void>; notify: (s: string) => void }) {
    type Backup = { name: string; kind: string; created: string; withDocuments: boolean };
    const [b, setB] = useState<{ backups: Backup[]; canRestore: boolean; last: { ok: boolean; name?: string; restored?: string; safety?: string; error?: string; at: string } | null } | null>(null);
    const [confirm, setConfirm] = useState('');
    const load = () => fetch('/api/backups').then(r => r.ok ? r.json() : null).then(setB).catch(() => { });
    useEffect(() => { load(); }, []);
    const restore = async (name: string) => {
        if (confirm !== name) return setConfirm(name);
        setConfirm('');
        try { await api(`/backups/${encodeURIComponent(name)}/restore`, {}); notify('Restoring. Naveen Studio restarts and opens again in a few seconds; then enter your PIN.'); }
        catch (e) { notify(message(e)); }
    };
    const list = b?.backups || [];
    return <section className="card"><h3>Backups</h3>
        <p className="muted">Copies the database, Markdown and screenshots into <code>backups/</code>. Nothing leaves this Mac. Naveen Studio also keeps a copy by itself before every upgrade{b?.canRestore ? ', and before every restore.' : '.'}</p>
        <div><button className="button" onClick={() => run(async () => { const r = await api('/backup', {}); notify('Backup created: ' + r.path); load(); })}><Shield size={15} /> Create backup</button></div>
        {b?.last && <p className={b.last.ok ? 'muted fine' : 'warn'}>{b.last.ok ? `Restored ${b.last.restored} ${ago(b.last.at)}. What was there before is kept as ${b.last.safety}.` : `The last restore did not happen: ${b.last.error}`}</p>}
        {list.length > 0 && <ul className="backup-list">{list.slice(0, 5).map(x => <li key={x.name}><div><b>{new Date(x.created).toLocaleString()}</b><small>{x.kind}{x.withDocuments ? ' · with documents' : ''} · {x.name}</small></div>
            {b?.canRestore && <button className="button" onClick={() => restore(x.name)}>{confirm === x.name ? 'Restore this copy?' : 'Restore'}</button>}</li>)}</ul>}
        {list.length > 0 && !b?.canRestore && <p className="muted">To put one back: stop Naveen Studio, then run <code>node bin/studio-restore.mjs {list[0].name}</code> in this folder. With Start at login on, a Restore button appears here instead.</p>}
    </section>;
}
