import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, LayoutGrid, Lock, Search, Sparkles, X, Plus, Inbox } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ThemeButton } from './theme';
import { BiteLogo, BrandWord } from './Brand';

// Navigation without a sidebar or dock: a quiet top bar (wordmark home, search, Spaces, lock) and a
// glass "Spaces" panel that opens from the grid button with every page, the workspace and quick actions.

export type Space = { id: string; label: string; hint: string; Icon: LucideIcon; badge?: number; group?: string };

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

export function SpacesSheet({ spaces, current, go, close, workspaces, workspace, changeWorkspace, agent, newProject, inbox, openInbox, status }: {
    spaces: Space[]; current: string; go: (id: string) => void; close: () => void;
    workspaces: { id: string; name: string }[]; workspace: string; changeWorkspace: (id: string) => void;
    agent: () => void; newProject: () => void; inbox: number; openInbox: () => void; status: ReactNode;
}) {
    const panel = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const prev = document.activeElement as HTMLElement | null;
        panel.current?.querySelector<HTMLElement>('.g-space.on, .g-space')?.focus();
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        window.addEventListener('keydown', key);
        return () => { window.removeEventListener('keydown', key); prev?.focus?.(); };
    }, []);
    return <div className="g-spaces-backdrop" onClick={close}>
        <div className="g-spaces" role="dialog" aria-modal="true" aria-label="Spaces" ref={panel} onClick={e => e.stopPropagation()}>
            <div className="g-spaces-head">
                <div><h2>Spaces</h2><p>{status}</p></div>
                <div className="g-spaces-tools"><ThemeButton className="g-circle sm" /><button className="g-circle sm" onClick={close} aria-label="Close spaces"><X size={18} /></button></div>
            </div>
            <div className="g-ws" role="radiogroup" aria-label="Workspace">{workspaces.map(w => <button key={w.id} role="radio" aria-checked={w.id === workspace} className={w.id === workspace ? 'on' : ''} onClick={() => changeWorkspace(w.id)}>{w.name.replace(/ Workspace$/, '')}</button>)}</div>
            <nav className="g-space-grid" aria-label="Main navigation">{spaces.map((s, i) => <Fragment key={s.id}>
                {s.group && s.group !== spaces[i - 1]?.group && <h3 className="g-space-group">{s.group}</h3>}
                <button className={'g-space' + (s.id === current ? ' on' : '')} onClick={() => go(s.id)} aria-label={s.label} aria-current={s.id === current ? 'page' : undefined}>
                    <span className="g-space-ic"><s.Icon size={20} />{!!s.badge && <em>{s.badge}</em>}</span>
                    <b>{s.label}</b><small>{s.hint}</small>
                </button></Fragment>)}</nav>
            <div className="g-spaces-foot">
                <button className="g-chip" onClick={agent}><Sparkles size={15} /> Studio Agent</button>
                <button className="g-chip" onClick={newProject}><Plus size={15} /> New project</button>
                {inbox > 0 && <button className="g-chip need" onClick={openInbox}><Inbox size={15} /> {inbox} in Inbox</button>}
            </div>
        </div>
    </div>;
}
