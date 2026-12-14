import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, LayoutGrid, Lock, Search, Sparkles, Sun, X, Plus, Inbox } from 'lucide-react';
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
            {/* No dot on this button (owner, 8 Dec, circled it): what needs you is on Home and on the Home card inside. */}
            <button className="g-circle" onClick={spaces} aria-label="Spaces" title="Spaces"><LayoutGrid size={20} /></button>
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

/** The look as a card like the others, across the whole row, with a switch that shows which look is on (owner, 8 Dec:
 *  "Settings, Guide, Dark mode: give me proper cards like Library"). The round button in the top bar does the same. */
function LookCard() {
    const { theme } = useTheme();
    const light = theme === 'light';
    return <button className="g-sp-tile g-sp-mini g-sp-look" role="switch" aria-checked={light} onClick={() => setThemePref(light ? 'dark' : 'light')}>
        <span className="g-sp-ic"><Sun size={17} /></span><b>Light mode</b>
        <i className="g-sp-switch" aria-hidden="true" />
    </button>;
}

// Direction B (docs/concepts/spaces-v2.html, chosen 7 Dec): the four places used every day are big, the rest is smaller,
// and Studio Agent is the Ask bar at the bottom. 8 Dec (owner): Settings and Guide are cards like the rest, the look is a
// card with a switch, and no card shows a number: words on the big cards, a blue dot on the small ones. Workspaces is the + beside the
// workspace switch; Developer tools is reached from Settings and search.
export function SpacesSheet({ spaces, current, go, close, search, lock, workspaces, workspace, changeWorkspace, manageWorkspaces, agent, newProject, inbox, openInbox, problem, stale }: {
    spaces: Space[]; current: string; go: (id: string) => void; close: () => void; search?: () => void; lock?: () => void;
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
    const here = (s: Space) => ({ 'aria-label': s.hint && s.tier === 'more' ? `${s.label}: ${s.hint}` : s.label, 'aria-current': s.id === current ? 'page' as const : undefined, onClick: () => go(s.id) });
    return <div className="g-spaces-backdrop" onClick={close}>
        <div className="g-spaces" role="dialog" aria-modal="true" aria-label="Spaces" ref={panel} onClick={e => e.stopPropagation()}>
            <nav aria-label="Main navigation">
                <div className="g-sp-head">
                    <div className="g-ws" role="radiogroup" aria-label="Workspace">
                        {workspaces.map(w => <button key={w.id} role="radio" aria-checked={w.id === workspace} className={w.id === workspace ? 'on' : ''} onClick={() => changeWorkspace(w.id)}>{w.name.replace(/ Workspace$/, '')}</button>)}
                        <button className="g-ws-add" onClick={manageWorkspaces} aria-label="Workspaces" title="Add or manage workspaces"><Plus size={16} /></button>
                    </div>
                    {/* Home A has no top bar (14 Dec): Search and Lock live here too. */}
                    {search && <button className="g-circle sm" onClick={search} aria-label="Search" title="Search (⌘K)"><Search size={17} /></button>}
                    {lock && <button className="g-circle sm" onClick={lock} aria-label="Lock Naveen Studio" title="Lock"><Lock size={16} /></button>}
                    <button className="g-circle sm" onClick={close} aria-label="Close spaces"><X size={18} /></button>
                </div>
                {problem && <p className="g-sp-problem" role="status">{problem}</p>}
                {inbox > 0 && <button className="g-sp-inbox" onClick={openInbox}><Inbox size={18} /><span>{inbox === 1 ? 'A new folder to file' : 'New folders to file'}</span><ChevronRight size={18} /></button>}
                <div className={'g-sp-main' + (stale ? ' stale' : '')}>{tier('main').map(s => <button key={s.id} className={'g-sp-tile g-sp-big' + (s.id === current ? ' on' : '')} {...here(s)}>
                    <span className="g-sp-ic"><s.Icon size={20} /></span>
                    <span className="g-sp-txt"><b>{s.label}</b>{s.hint && <small className={s.tone ? 'tone-' + s.tone : undefined}>{s.hint}</small>}</span>
                </button>)}</div>
                <h3 className="g-space-group">More</h3>
                <div className={'g-sp-more' + (stale ? ' stale' : '')}>{tier('more').map(s => <button key={s.id} className={'g-sp-tile g-sp-mini' + (s.id === current ? ' on' : '')} {...here(s)}>
                    <span className="g-sp-ic"><s.Icon size={17} /></span><b>{s.label}</b>
                    {/* No numbers on a card: when something waits here, a dot (its words are the name and the title). */}
                    {s.hint && <i className={'g-sp-dot tone-' + (s.tone || 'act')} title={s.hint} />}
                </button>)}<LookCard /></div>
            </nav>
            <div className="g-sp-ask">
                <button className="g-sp-askbar" onClick={agent}><Sparkles size={18} /> Ask Studio Agent…</button>
                <button className="g-sp-new" onClick={newProject} aria-label="New project" title="New project"><Plus size={22} /></button>
            </div>
        </div>
    </div>;
}
