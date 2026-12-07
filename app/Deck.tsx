import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronRight, Clock, Gem, Pencil } from 'lucide-react';
import { Orb } from './glow/parts';
import { Spring, clamp, project as projectV, rubber, tracker } from './glow/motion';
import { ago, asset, kindOf, liveOf, type DrawerSummary, type Project } from './model';

// Projects as a fan of glass cards (the "bots" reference): drag or flick sideways, the middle card is in
// focus and its details sit below. Used by All Projects for its Cards view.

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
const wideQuery = '(min-width: 900px)';
export function useWide() {
    const [wide, setWide] = useState(() => matchMedia(wideQuery).matches);
    useEffect(() => { const m = matchMedia(wideQuery), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
    return wide;
}
export function stateLine(p: Project, s?: DrawerSummary) {
    if ((s?.unpushed ?? 0) > 0) return `${plural(s!.unpushed!, 'commit')} to push`;
    if ((s?.dirty ?? 0) > 0) return `${plural(s!.dirty, 'file')} not committed`;
    if (s?.head) return 'Up to date';
    if (s) return p.status === 'Planned' ? 'Waiting to start' : 'No git history';
    return p.status === 'Planned' ? 'Waiting to start' : 'No reports yet';
}

export function Deck({ projects, summary, notes, label, counts, open }: {
    projects: Project[]; summary: Map<string, DrawerSummary>; notes: Map<string, string>; label: (p: Project) => string;
    counts: (p: Project) => string; open: (p: Project) => void;
}) {
    const [focus, setFocus] = useState(0);
    const [out, setOut] = useState(false);
    const [shownIndex, setShownIndex] = useState(0);
    const wide = useWide();
    const cards = useRef<HTMLElement[]>([]);
    const spacing = wide ? 200 : 128;
    const layout = (pos: number) => {
        const base = wide ? 1.2 : 1;
        cards.current.forEach((c, i) => {
            if (!c || i >= projects.length) return;
            const d = i - pos, ad = Math.abs(d), sg = Math.sign(d);
            const tx = sg * (ad < 1 ? ad * spacing : spacing + (ad - 1) * spacing * 0.42);
            c.style.transform = `translate3d(${tx}px,${Math.min(ad, 2.5) * 16}px,0) rotateY(${clamp(d, -2, 2) * -12}deg) rotateZ(${clamp(d, -2.5, 2.5) * 7}deg) scale(${base * (1 - Math.min(ad, 2.5) * 0.1)})`;
            c.style.zIndex = String(100 - Math.round(ad * 10));
            c.style.opacity = String(clamp(1 - Math.max(0, ad - 1.8) * 1.2, 0, 1));
            c.style.filter = `brightness(${1 - Math.min(ad, 2) * 0.32})`;
            c.style.visibility = ad > 3.2 ? 'hidden' : '';
        });
        const n = clamp(Math.round(pos), 0, Math.max(0, projects.length - 1));
        setFocus(f => f === n ? f : n);
    };
    const layoutRef = useRef(layout); layoutRef.current = layout;
    const sp = useRef<Spring | null>(null);
    if (!sp.current) sp.current = new Spring(0, { response: 0.5, precision: 0.0006, onUpdate: x => layoutRef.current(x) });
    const ids = projects.map(p => p.id).join(',');
    // A new filter starts the fan at its first card.
    useEffect(() => { cards.current.length = projects.length; sp.current!.set(0); setShownIndex(0); setFocus(0); }, [ids]);
    useEffect(() => { layout(sp.current!.x); }, [wide]);
    useEffect(() => () => sp.current?.stop(), []);
    const timer = useRef(0);
    useEffect(() => {
        if (focus === shownIndex) return;
        setOut(true); clearTimeout(timer.current);
        timer.current = window.setTimeout(() => { setShownIndex(focus); setOut(false); }, 160);
        return () => clearTimeout(timer.current);
    }, [focus]);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable],[role=dialog]')) return;
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); sp.current!.to(clamp(focus + (e.key === 'ArrowRight' ? 1 : -1), 0, projects.length - 1), { damping: 1 }); }
        };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    });
    const g = useRef<{ x: number; s: number; m: boolean; tr: ReturnType<typeof tracker> } | null>(null);

    const p = projects[Math.min(shownIndex, projects.length - 1)];
    const s = p && summary.get(p.id);
    const live = p ? liveOf(p, s) : '';
    const sub = p ? [label(p), s?.version ? (/^\d/.test(s.version) ? 'v' + s.version : s.version) : '', s ? (s.lastCommit ? `last commit ${ago(s.lastCommit)}` : `report ${ago(s.reported)}`) : ''].filter(Boolean).join(' · ') : '';
    const note = p ? notes.get(p.id) || '' : '';

    return <div className="g-deckview">
        <div className="g-deck" aria-label="Projects. Drag sideways or use the arrow keys."
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); sp.current!.stop(); g.current = { x: e.clientX, s: sp.current!.x, m: false, tr: tracker() }; g.current.tr.add(e.clientX, e.timeStamp); }}
            onPointerMove={e => {
                const G = g.current; if (!G) return; const dx = e.clientX - G.x;
                if (!G.m && Math.abs(dx) > 6) G.m = true; if (!G.m) return;
                const max = projects.length - 1; let x = G.s - dx / spacing;
                if (x < 0) x = -rubber(-x * spacing, 400) / spacing; if (x > max) x = max + rubber((x - max) * spacing, 400) / spacing;
                sp.current!.set(x); G.tr.add(e.clientX, e.timeStamp);
            }}
            onPointerUp={e => {
                const G = g.current; g.current = null; if (!G) return;
                if (!G.m) {
                    const c = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.g-card'); if (!c) return;
                    const i = Number(c.dataset.i); if (i === Math.round(sp.current!.x)) open(projects[i]); else sp.current!.to(i, { response: 0.45 });
                    return;
                }
                const v = G.tr.v();
                sp.current!.to(clamp(Math.round(sp.current!.x - projectV(v, 0.99) / spacing), 0, projects.length - 1), { velocity: -v / spacing, damping: 0.86, response: 0.48 });
            }}
            onPointerCancel={() => { g.current = null; sp.current!.to(clamp(Math.round(sp.current!.x), 0, projects.length - 1)); }}>
            {projects.map((x, i) => {
                const sx = summary.get(x.id);
                return <article key={x.id} className="g-card" data-i={i} data-project={x.id} data-ws={x.workspace} ref={el => { if (el) { cards.current[i] = el; if (i === projects.length - 1) layoutRef.current(sp.current!.x); } }} aria-label={x.name}>
                    <div className="g-panel">
                        <span className="g-badge">{(sx?.unpushed ?? 0) > 0 ? <><ArrowUp size={14} />{sx!.unpushed}</> : (sx?.dirty ?? 0) > 0 ? <><Pencil size={13} />{sx!.dirty}</> : sx?.head ? <Check size={14} /> : <Clock size={14} />}</span>
                        <span className="g-ws-tag">{label(x)}</span>
                        {sx?.screenshot ? <img className="g-panel-shot" src={asset(x.workspace || 'personal', sx.screenshot)} alt="" loading="lazy" decoding="async" fetchPriority="low" draggable={false} /> : <Orb name={x.name} kind={kindOf(x, sx)} size={96} />}
                    </div>
                    <div className="nm">{x.name}</div>
                    <div className="mt">{stateLine(x, sx)}</div>
                </article>;
            })}
        </div>
        {p && <div className={'g-pdetail g-swap' + (out ? ' out' : '')}>
            <div className="g-badge-row"><span className="g-kind"><Gem size={13} />{kindOf(p, s)}</span><span>{p.status}</span></div>
            <h2 className="g-statement sm"><span className="l2">{p.name}<span className="dim">.</span></span><span className="l1">{stateLine(p, s)}<span className="dim">.</span></span></h2>
            <p className="g-sub one">{sub}</p>
            <div className="g-info"><div><b>Last update</b><span>{note || (s ? 'No summary in its reports yet' : 'No reports yet')}</span></div><strong>{s ? new Date(s.reported).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—'}</strong></div>
            <p className="g-counts">{counts(p)}</p>
            <button className="g-cta" onClick={() => open(p)} aria-label={`Open project ${p.name}`} data-project={p.id} data-ws={p.workspace}>Open {p.name} <ChevronRight size={20} /></button>
            <div className="g-links">{live ? <a href={live} {...external}>Live site</a> : null}{live && p.repo_url ? <i /> : null}{p.repo_url ? <a href={p.repo_url} {...external}>Repository</a> : null}{!live && !p.repo_url && <span>No links yet</span>}</div>
        </div>}
    </div>;
}
