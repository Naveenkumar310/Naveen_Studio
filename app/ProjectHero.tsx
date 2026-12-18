import { useEffect, useRef, useState } from 'react';
import { CalendarPlus, ChevronLeft } from 'lucide-react';
import { SetDate } from './Dates';
import { Hero, PageTop, type Chip } from './Shell';
import { DotMatrix, DotSphere } from './glow/parts';
import { Spring, clamp, project as projectV, rubber, tracker } from './glow/motion';
import { asset, host, type DrawerSummary, type Project, type ProjectDrawer, type Snapshot } from './model';

// The top of a project page, direction B "The site at the top" (owner, 15 Dec; docs/concepts/project-page.html):
// back | the project's pill (tap = Edit) | the date; the newest screenshot of the site in a browser frame over the
// dots, a moon to drag back through every report (the picture, the line and the sentence follow), then one line and
// one sentence about what matters, and the sections as chips. Styles: app/shell.css (pt-*).

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const Words = (n: number) => n < NUM.length ? NUM[n] : String(n);
export const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** "today, 8:00 pm", "yesterday, 9:10 am", "6 Dec, 8:00 pm". */
export function when(iso: string) {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    const day = d.toDateString() === now.toDateString() ? 'today' : d.toDateString() === y.toDateString() ? 'yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
    return `${day}, ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`;
}

/** What matters about the project now, in one sentence (the same words as Home and Projects). */
export function nowSentence(p: Project, s: DrawerSummary | undefined, drawer: ProjectDrawer | null) {
    const push = s?.unpushed ?? 0, dirty = s?.dirty ?? 0;
    if (push > 0) return push === 1 ? 'One commit lives only on this Mac.' : `${Words(push)} commits live only on this Mac.`;
    if (dirty > 0) return dirty === 1 ? 'One file isn’t committed yet.' : `${Words(dirty)} files aren’t committed yet.`;
    if (!s) {
        if (drawer?.repos.length) return 'Waiting for the first report.';
        return p.status === 'Planned' ? 'Waiting to start.' : 'No folder is linked yet.';
    }
    if (s.head && s.unpushed === null) return 'This branch isn’t on GitHub yet.';
    if (s.head) return 'Everything is on GitHub.';
    return 'This folder has no git yet.';
}

/** An older report: its first sentence, or what git said then. */
function thenSentence(s: Snapshot) {
    const first = s.summary.replace(/[#*_`>[\]]/g, '').trim().split(/(?<=[.!?])\s/)[0] || '';
    if (first) return first.length > 90 ? first.slice(0, 88).replace(/\s+\S*$/, '') + '…' : first;
    if ((s.unpushed ?? 0) > 0) return s.unpushed === 1 ? 'One commit was not on GitHub.' : `${Words(s.unpushed!)} commits were not on GitHub.`;
    if (s.dirty > 0) return s.dirty === 1 ? 'One file was not committed.' : `${Words(s.dirty)} files were not committed.`;
    return s.head ? 'Everything was on GitHub.' : 'No git in this report.';
}

export function ProjectTop({ workspace, workspaceName, project: p, summary, drawer, back, edit, setDue, chips, view }: {
    workspace: string; workspaceName: string; project: Project; summary?: DrawerSummary; drawer: ProjectDrawer | null;
    back: () => void; edit: () => void; setDue: (due: string) => Promise<void>; chips: Chip[]; view: (src: string) => void;
}) {
    const snaps = (drawer?.snapshots || []).slice().reverse(); // oldest → newest
    const n = snaps.length;
    const [index, setIndex] = useState(Math.max(0, n - 1));
    useEffect(() => { setIndex(Math.max(0, n - 1)); }, [n, p.id]);
    const i = clamp(index, 0, Math.max(0, n - 1)), s = snaps[i];
    const latest = i === n - 1;
    const shot = snaps.slice(0, i + 1).reverse().find(x => x.screenshot);
    const version = snaps.slice(0, i + 1).reverse().find(x => /^\d/.test(x.version))?.version || '';

    // The moon follows the finger; on release it lands on the report nearest where the flick would stop.
    const scrub = useRef<HTMLDivElement>(null), moon = useRef<HTMLButtonElement>(null), fill = useRef<HTMLDivElement>(null);
    const nRef = useRef(n); nRef.current = n;
    const railW = () => Math.max(0, (scrub.current?.clientWidth || 0) - 28);
    const step = () => (nRef.current > 1 ? railW() / (nRef.current - 1) : 0);
    const indexRef = useRef(i); indexRef.current = i;
    const sx = useRef(new Spring(0, { response: 0.35, precision: 0.2, onUpdate: x => {
        if (moon.current) moon.current.style.transform = `translateX(${x}px)`;
        if (fill.current) fill.current.style.width = Math.max(0, x) + 'px';
        const st = step(); const k = st ? clamp(Math.round(x / st), 0, nRef.current - 1) : 0;
        if (k !== indexRef.current) { indexRef.current = k; setIndex(k); }
    } }));
    const aim = useRef(i); // where the moon is going (arrow keys step from here, not from where it is mid-flight)
    useEffect(() => { aim.current = Math.max(0, n - 1); sx.current.set(Math.max(0, n - 1) * step()); }, [n, p.id]);
    useEffect(() => { const ro = new ResizeObserver(() => sx.current.set(indexRef.current * step())); if (scrub.current) ro.observe(scrub.current); return () => ro.disconnect(); }, [n > 1]);
    useEffect(() => () => sx.current.stop(), []);
    const g = useRef<{ x: number; s: number; m: boolean; tr: ReturnType<typeof tracker> } | null>(null);
    const goTo = (k: number) => { aim.current = clamp(k, 0, n - 1); sx.current.to(aim.current * step(), { damping: 1 }); };

    const high = p.priority === 'High' || p.priority === 'Urgent';
    const top = <PageTop title={p.name} sub={[p.status, high ? `${p.priority} priority` : workspaceName.replace(/\s+workspace$/i, '')].join(' · ')}
        left={<button className="ha-circ" onClick={back} aria-label="Back to projects"><ChevronLeft size={22} /></button>}
        mark={<span className="pt-mark" aria-hidden="true">{p.name.trim()[0]?.toUpperCase() || '·'}</span>}
        pill={{ label: `Edit ${p.name}`, run: edit }}
        right={<SetDate className="ha-circ pt-date" due={p.due} what={p.name} save={setDue}>
            {p.due ? <span><b>{Number(p.due.slice(8))}</b><small>{new Date(p.due + 'T12:00:00').toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}</small></span> : <CalendarPlus size={20} />}
        </SetDate>} />;

    // Before the reports load, the summary's newest screenshot stands in, so the picture does not jump.
    const file = shot?.screenshot || (!drawer ? summary?.screenshot || '' : ''), site = shot ? host(shot.screenshot_url) : host(summary?.live || '');
    const picture = file
        ? <button className="pt-site" onClick={() => view(asset(workspace, file))} aria-label={`${p.name} at this report, full size`}>
            <span className="pt-bar" aria-hidden="true"><i /><i /><i /><span>{site || p.name}</span></span>
            <img src={asset(workspace, file)} alt="" />
        </button>
        : version ? <div className="pt-version"><DotMatrix value={version} label={`Version ${version}`} /></div>
            : <div className="pt-sphere" aria-hidden="true"><DotSphere hollow={false} /></div>;

    const art = <div className="pt-art">
        <i className="pt-dots" aria-hidden="true" />
        {picture}
        {n > 1 && <div className="pt-scrub" ref={scrub} aria-label="Reports, drag to go back in time"
            onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId); sx.current.stop();
                const onMoon = e.target === moon.current;
                g.current = { x: e.clientX, s: sx.current.x, m: !onMoon, tr: tracker() }; g.current.tr.add(e.clientX, e.timeStamp);
                if (!onMoon) { const r = e.currentTarget.getBoundingClientRect(); g.current.s = clamp(e.clientX - r.left - 14, 0, railW()); sx.current.set(g.current.s); }
            }}
            onPointerMove={e => {
                const G = g.current; if (!G) return; const dx = e.clientX - G.x;
                if (!G.m && Math.abs(dx) > 3) G.m = true; if (!G.m) return;
                const W = railW(); let x = G.s + dx; if (x < 0) x = -rubber(-x, 80); if (x > W) x = W + rubber(x - W, 80);
                sx.current.set(x); G.tr.add(e.clientX, e.timeStamp);
            }}
            onPointerUp={() => { const G = g.current; g.current = null; if (!G) return; const st = step(); if (!st) return; const v = G.tr.v(); aim.current = clamp(Math.round((sx.current.x + projectV(v, 0.99)) / st), 0, n - 1); sx.current.to(aim.current * st, { velocity: v, damping: 0.9 }); }}
            onPointerCancel={() => { g.current = null; goTo(indexRef.current); }}>
            <i className="pt-rail" /><div className="pt-fill" ref={fill} />
            {snaps.map((x, k) => <i key={x.id} className="pt-tick" style={{ left: `calc(14px + (100% - 28px) * ${k / (n - 1)})` }} />)}
            <button className="pt-moon" ref={moon} aria-label={`Report ${i + 1} of ${n}, ${when(s!.created)}. Use the arrow keys to move.`}
                onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); goTo(aim.current + (e.key === 'ArrowRight' ? 1 : -1)); } }} />
        </div>}
        {s && <p className="pt-when">{[version && 'v' + version, n > 1 ? (latest ? `Drag back through ${n} reports` : `Report ${i + 1} of ${n}`) : 'The first report'].filter(Boolean).join(' · ')}</p>}
    </div>;

    const prompt = s ? `${latest ? 'Last report' : 'Report'} ${when(s.created)}` : p.status === 'Planned' ? 'Planned' : 'No reports yet';
    return <Hero top={top} art={art} name={p.name} prompt={prompt} sentence={latest || !s ? nowSentence(p, summary, drawer) : thenSentence(s)} chips={chips} tabs="Project sections" />;
}
