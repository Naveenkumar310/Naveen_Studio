import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { ArrowRight, FolderKanban, Inbox, LayoutGrid, Plus, Search, type LucideIcon } from 'lucide-react';
import { AppIcon } from './Drawer';
import { asset, ago, type DrawerSummary, type Project } from './model';

// The navigation: a floating dock at the bottom of the screen instead of a sidebar. Icons grow as the
// pointer passes over them, a highlight slides to the current page, and two panels open above it:
// Projects (recent projects as cards) and More (the other pages and actions).

export type DockPage = { id: string; label: string; Icon: LucideIcon; badge?: number; phone?: boolean };
export type DockAction = { id: string; label: string; Icon: LucideIcon; run: () => void; active?: boolean; phoneOnly?: boolean };

export function Dock({ pages, active, go, actions, projects, summary, workspace, openProject, newProject, allProjects, search, inbox, openInbox }: {
    pages: DockPage[]; active: string | null; go: (id: string) => void; actions: DockAction[];
    projects: Project[]; summary: Map<string, DrawerSummary>; workspace: string;
    openProject: (id: string) => void; newProject: () => void; allProjects: () => void;
    search: () => void; inbox: number; openInbox: () => void;
}) {
    const [panel, setPanel] = useState<'projects' | 'more' | null>(null);
    const [mark, setMark] = useState<{ x: number; w: number } | null>(null);
    const nav = useRef<HTMLElement>(null);
    const frame = useRef(0);
    const moreActive = actions.some(a => a.active);
    const calm = () => matchMedia('(prefers-reduced-motion: reduce), (hover: none)').matches;

    // The sliding highlight follows the current page (or More, for pages that live there).
    const place = () => {
        const el = nav.current?.querySelector<HTMLElement>('.dock-item.current');
        setMark(el && el.offsetParent ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    useLayoutEffect(place, [active, moreActive, inbox > 0, pages.length]);
    useEffect(() => {
        window.addEventListener('resize', place);
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setPanel(null); };
        window.addEventListener('keydown', key);
        return () => { window.removeEventListener('resize', place); window.removeEventListener('keydown', key); cancelAnimationFrame(frame.current); };
    }, []);

    // Magnify: each icon grows with closeness to the pointer, like a desktop dock.
    const magnify = (e: MouseEvent) => {
        if (calm()) return;
        const x = e.clientX;
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => nav.current?.querySelectorAll<HTMLElement>('.dock-item').forEach(el => {
            const r = el.getBoundingClientRect();
            el.style.setProperty('--s', (1 + 0.36 * Math.max(0, 1 - Math.abs(x - (r.left + r.width / 2)) / 120)).toFixed(3));
        }));
    };
    const rest = () => { cancelAnimationFrame(frame.current); nav.current?.querySelectorAll<HTMLElement>('.dock-item').forEach(el => el.style.setProperty('--s', '1')); };
    const toggle = (p: 'projects' | 'more') => setPanel(panel === p ? null : p);
    const run = (fn: () => void) => { setPanel(null); fn(); };

    return <>
        {panel && <div className="dock-scrim" onClick={() => setPanel(null)} />}
        <div className="dock-wrap">
            {panel === 'projects' && <section className="dock-panel projects-panel" role="dialog" aria-label="Projects">
                <div className="dock-panel-head">
                    <b>Projects</b>
                    <span className="button-row">
                        <button className="button slim" onClick={() => run(newProject)}><Plus size={15} /> New</button>
                        <button className="button slim" onClick={() => run(allProjects)}>All projects <ArrowRight size={15} /></button>
                    </span>
                </div>
                {projects.length ? <div className="project-strip">{projects.slice(0, 12).map((p, i) => {
                    const s = summary.get(p.id);
                    const when = s?.lastCommit ? `Commit ${ago(s.lastCommit)}` : s ? `Report ${ago(s.reported)}` : p.status;
                    return <button key={p.id} className="project-tile" style={{ '--i': i } as CSSProperties} onClick={() => run(() => openProject(p.id))}>
                        <span className="project-shot">{s?.screenshot ? <img src={asset(workspace, s.screenshot)} alt="" loading="lazy" /> : <AppIcon project={p} size="large" />}</span>
                        <b>{p.name}</b>
                        <small><span className={'status-dot small status-' + p.status.toLowerCase().replaceAll(' ', '-')} />{when}</small>
                    </button>;
                })}</div> : <p className="muted">No projects in this workspace yet.</p>}
            </section>}
            {panel === 'more' && <section className="dock-panel more-panel" role="dialog" aria-label="More">
                <div className="more-grid">{actions.map((a, i) => <button key={a.id} className={'more-tile' + (a.active ? ' active' : '') + (a.phoneOnly ? ' phone-only' : '')} style={{ '--i': i } as CSSProperties} onClick={() => run(a.run)}>
                    <span className="more-icon"><a.Icon size={20} /></span><span>{a.label}</span>
                </button>)}</div>
            </section>}
            <nav className="dock" aria-label="Main navigation" ref={nav} onMouseMove={magnify} onMouseLeave={rest}>
                {mark && <span className="dock-mark" style={{ transform: `translateX(${mark.x}px)`, width: mark.w }} />}
                {pages.map(p => <button key={p.id} className={'dock-item' + (active === p.id ? ' current' : '') + (p.phone === false ? ' not-on-phone' : '')}
                    aria-label={p.label} aria-current={active === p.id ? 'page' : undefined} data-tip={p.label} onClick={() => { setPanel(null); go(p.id); }}>
                    <span className="dock-icon"><p.Icon size={21} /></span>{!!p.badge && <span className="dock-badge">{p.badge}</span>}
                </button>)}
                <span className="dock-sep" />
                <button className={'dock-item' + (panel === 'projects' ? ' open' : '')} aria-label="Projects" aria-expanded={panel === 'projects'} data-tip="Projects" onClick={() => toggle('projects')}>
                    <span className="dock-icon"><FolderKanban size={21} /></span>
                </button>
                <button className="dock-item not-on-phone" aria-label="Search" data-tip="Search  ⌘K" onClick={() => { setPanel(null); search(); }}><span className="dock-icon"><Search size={21} /></span></button>
                {inbox > 0 && <button className="dock-item" aria-label="Inbox" data-tip="Inbox" onClick={() => { setPanel(null); openInbox(); }}><span className="dock-icon"><Inbox size={21} /></span><span className="dock-badge strong">{inbox}</span></button>}
                <button className={'dock-item' + (moreActive && !active ? ' current' : '') + (panel === 'more' ? ' open' : '')} aria-label="More" aria-expanded={panel === 'more'} data-tip="More" onClick={() => toggle('more')}>
                    <span className="dock-icon"><LayoutGrid size={21} /></span>
                </button>
            </nav>
        </div>
    </>;
}
