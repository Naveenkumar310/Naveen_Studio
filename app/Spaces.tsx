import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, LayoutGrid, Lock, Moon, Search, Sparkles, Sun, X, Plus, Inbox } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ThemeButton, setThemePref, useTheme } from './theme';
import { cached, fetchCached } from './cache';
import { overdue, type StudioState } from './model';
import { BiteLogo, BrandWord } from './Brand';

// Navigation without a sidebar or dock: a quiet top bar (wordmark home, search, Spaces, lock) and a
// glass "Spaces" panel that opens from the grid button with every page, the workspace and quick actions.

/** main: big tile · more: compact row · quiet: text link · off: reached another way (search, Settings, the + beside workspaces). */
export type Space = { id: string; label: string; Icon: LucideIcon; tier: 'main' | 'more' | 'quiet' | 'off'; hint?: string; tone?: 'act' | 'warn' };

export function TopBar({ title, back, home, search, spaces, lock, badge, overGlow }: {
    title?: string; back?: { label: string; run: () => void }; home: () => void; search: () => void; spaces: () => void; lock?: () => void; badge: number; overGlow: boolean;
}) {
    const [scrolled, setScrolled] = useState(false);
    useEffect(() => { const f = () => setScrolled(window.scrollY > 24); f(); window.addEventListener('scroll', f, { passive: true }); return () => window.removeEventListener('scroll', f); }, []);
    return <header className={'g-top' + (overGlow ? ' over' : '') + (overGlow && scrolled ? ' scrolled' : '')}>
        <div className="g-top-start">
            {back && <button className="g-circle" onClick={back.run} aria-label={back.label}><ArrowLeft size={21} /></button>}
            <button className="g-wordmark" onClick={home} aria-label="Home" title="Home"><BiteLogo /><BrandWord /></button>
        </div>
        {title && <span className="g-top-title">{title}</span>}
        <div className="g-top-end">
            <ThemeButton className="g-circle g-theme-top" />
            <button className="g-circle" onClick={search} aria-label="Search" title="Search (⌘K)"><Search size={20} /></button>
            <button className="g-circle" onClick={spaces} aria-label="Spaces" title="Spaces"><LayoutGrid size={20} />{badge > 0 && <span className="g-dot-badge" aria-label={`${badge} waiting`} />}</button>
            {lock && <button className="g-circle" onClick={lock} aria-label="Lock Naveen Studio" title="Lock"><Lock size={19} /></button>}
        </div>
    </header>;
}

/** Same rules as Home's "Needs you" rows (app/Home.tsx), so the Home tile and the Home page give the same number. */
export type Waiting = { asks: number; memory: number; proposals: number };
export const waitingUrls = (w: string) => [`/approvals?workspace=${w}`, `/w/${w}/memory/summary`, `/w/${w}/proposals/summary`];
const readWaiting = (w: string): Waiting => {
    const [a, m, p] = waitingUrls(w).map(u => cached<any>(u));
    return { asks: Array.isArray(a) ? a.length : 0, memory: m?.waiting || 0, proposals: p?.open || 0 };
};
/** What waits for the owner outside the 10-second poll; read from the page cache first, asked again each time Spaces opens. */
export function useWaiting(workspace: string, open: boolean): Waiting {
    const [value, setValue] = useState(() => readWaiting(workspace));
    useEffect(() => {
        setValue(readWaiting(workspace));
        if (!open) return;
        let alive = true;
        Promise.all(waitingUrls(workspace).map(u => fetchCached(u).catch(() => null))).then(() => { if (alive) setValue(readWaiting(workspace)); });
        return () => { alive = false; };
    }, [workspace, open]);
    return value;
}
export function needsCount(data: StudioState, waiting: Waiting, morningPending: number) {
    const known = new Set(data.projects.filter(p => p.name).map(p => p.id));
    const git = data.drawer.filter(s => known.has(s.project) && ((s.unpushed ?? 0) > 0 || s.dirty > 0)).length;
    const late = data.tasks.some(t => overdue(t.due, t.status));
    return waiting.asks + (morningPending > 0 ? 1 : 0) + git + (data.inbox.length ? 1 : 0) + (waiting.memory > 0 ? 1 : 0) + (waiting.proposals > 0 ? 1 : 0) + (late ? 1 : 0);
}

/** The light or dark look as a quiet text link (the round button lives in the top bar). */
function LookLink() {
    const { theme } = useTheme();
    const next = theme === 'light' ? 'dark' : 'light';
    return <button className="g-sp-link" onClick={() => setThemePref(next)} aria-label={`Switch to ${next} mode`}>
        {next === 'light' ? <Sun size={15} /> : <Moon size={15} />} {next === 'light' ? 'Light mode' : 'Dark mode'}</button>;
}

// Direction B (docs/concepts/spaces-v2.html, chosen 7 Dec): the four places used every day are big, the rest is smaller,
// Settings and Guide are one quiet line, and Studio Agent is the Ask bar at the bottom. Workspaces is the + beside the
// workspace switch; Developer tools is reached from Settings and search.
export function SpacesSheet({ spaces, current, go, close, workspaces, workspace, changeWorkspace, manageWorkspaces, agent, newProject, inbox, openInbox, problem, stale }: {
    spaces: Space[]; current: string; go: (id: string) => void; close: () => void;
    workspaces: { id: string; name: string }[]; workspace: string; changeWorkspace: (id: string) => void; manageWorkspaces: () => void;
    agent: () => void; newProject: () => void; inbox: number; openInbox: () => void; problem?: string; stale?: boolean;
}) {
    const panel = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const prev = document.activeElement as HTMLElement | null;
        panel.current?.querySelector<HTMLElement>('.g-sp-tile.on, .g-sp-tile')?.focus();
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        window.addEventListener('keydown', key);
        return () => { window.removeEventListener('keydown', key); prev?.focus?.(); };
    }, []);
    const tier = (t: Space['tier']) => spaces.filter(s => s.tier === t);
    const here = (s: Space) => ({ 'aria-label': s.label, 'aria-current': s.id === current ? 'page' as const : undefined, onClick: () => go(s.id) });
    return <div className="g-spaces-backdrop" onClick={close}>
        <div className="g-spaces" role="dialog" aria-modal="true" aria-label="Spaces" ref={panel} onClick={e => e.stopPropagation()}>
            <nav aria-label="Main navigation">
                <div className="g-sp-head">
                    <div className="g-ws" role="radiogroup" aria-label="Workspace">
                        {workspaces.map(w => <button key={w.id} role="radio" aria-checked={w.id === workspace} className={w.id === workspace ? 'on' : ''} onClick={() => changeWorkspace(w.id)}>{w.name.replace(/ Workspace$/, '')}</button>)}
                        <button className="g-ws-add" onClick={manageWorkspaces} aria-label="Workspaces" title="Add or manage workspaces"><Plus size={16} /></button>
                    </div>
                    <button className="g-circle sm" onClick={close} aria-label="Close spaces"><X size={18} /></button>
                </div>
                {problem && <p className="g-sp-problem" role="status">{problem}</p>}
                {inbox > 0 && <button className="g-sp-inbox" onClick={openInbox}><Inbox size={18} /><span>{inbox === 1 ? '1 new folder to file' : `${inbox} new folders to file`}</span><ChevronRight size={18} /></button>}
                <div className={'g-sp-main' + (stale ? ' stale' : '')}>{tier('main').map(s => <button key={s.id} className={'g-sp-tile g-sp-big' + (s.id === current ? ' on' : '')} {...here(s)}>
                    <span className="g-sp-ic"><s.Icon size={20} /></span>
                    <span className="g-sp-txt"><b>{s.label}</b>{s.hint && <small className={s.tone ? 'tone-' + s.tone : undefined}>{s.hint}</small>}</span>
                </button>)}</div>
                <h3 className="g-space-group">More</h3>
                <div className={'g-sp-more' + (stale ? ' stale' : '')}>{tier('more').map(s => <button key={s.id} className={'g-sp-tile g-sp-mini' + (s.id === current ? ' on' : '')} {...here(s)}>
                    <span className="g-sp-ic"><s.Icon size={17} /></span><b>{s.label}</b>
                    {/* A count fits beside the name; a "you must look" line does not, so it becomes a blue dot (its words are the title). */}
                    {s.hint && (s.tone ? <i className={'g-sp-dot tone-' + s.tone} title={s.hint} /> : <em>{s.hint}</em>)}
                </button>)}</div>
                <div className="g-sp-quiet">{tier('quiet').map(s => <button key={s.id} className={'g-sp-link' + (s.id === current ? ' on' : '')} {...here(s)}>{s.label}</button>)}<LookLink /></div>
            </nav>
            <div className="g-sp-ask">
                <button className="g-sp-askbar" onClick={agent}><Sparkles size={18} /> Ask Studio Agent…</button>
                <button className="g-sp-new" onClick={newProject} aria-label="New project" title="New project"><Plus size={22} /></button>
            </div>
        </div>
    </div>;
}
