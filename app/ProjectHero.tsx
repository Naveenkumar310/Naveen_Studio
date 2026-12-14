import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarPlus, ChevronDown, Pencil } from 'lucide-react';
import { SetDate } from './Dates';
import SafeMarkdown from './SafeMarkdown';
import { DotMatrix, DotSphere, Orb } from './glow/parts';
import { Spring, clamp, project as projectV, rubber, tracker } from './glow/motion';
import { asset, host, kindOf, shortHash, type DrawerSummary, type Project, type ProjectDrawer } from './model';

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
/** A project's git state in a few words (was in Deck.tsx, the card fan, until 14 Dec). */
function stateLine(p: Project, s?: DrawerSummary) {
    if ((s?.unpushed ?? 0) > 0) return `${plural(s!.unpushed!, 'commit')} to push`;
    if ((s?.dirty ?? 0) > 0) return `${plural(s!.dirty, 'file')} not committed`;
    if (s?.head) return 'Up to date';
    if (s) return p.status === 'Planned' ? 'Waiting to start' : 'No git history';
    return p.status === 'Planned' ? 'Waiting to start' : 'No reports yet';
}


// The top of a project page (the "breathing test" reference): a dot sphere with the project's number in
// dots, and a glowing sheet with a scrubber through every report. On a phone the sheet drags up; on a
// wide screen it is a panel on the right.

const external = { target: '_blank', rel: 'noopener noreferrer' } as const;
const stamp = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const wideQuery = '(min-width: 900px)';

export function ProjectHero({ workspace, project: p, summary, drawer, live, repo, edit, details, setDue }: {
    workspace: string; project: Project; summary?: DrawerSummary; drawer: ProjectDrawer | null; live: string; repo: string; edit: () => void; details: () => void;
    setDue: (due: string) => Promise<void>;
}) {
    const snaps = (drawer?.snapshots || []).slice().reverse(); // oldest → newest
    const n = snaps.length;
    const [index, setIndex] = useState(Math.max(0, n - 1));
    const [wide, setWide] = useState(() => matchMedia(wideQuery).matches);
    useEffect(() => { const m = matchMedia(wideQuery), f = () => setWide(m.matches); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
    useEffect(() => { setIndex(Math.max(0, n - 1)); }, [n, p.id]);
    const i = clamp(index, 0, Math.max(0, n - 1)), s = snaps[i];
    const latestShown = i === n - 1;
    // The newest report counts every linked folder (the summary); older ones show what that report said.
    const pushN = s ? (latestShown && summary ? summary.unpushed : s.unpushed) : null;
    const dirtyN = s ? (latestShown && summary ? summary.dirty : s.dirty) : null;
    const version = s?.version && /^\d/.test(s.version) ? s.version : '';
    // Showcase: the site as it looked at this report (the newest screenshot up to it), else the version in dots, else the project's shape.
    const shot = snaps.slice(0, i + 1).reverse().find(x => x.screenshot);

    // Scrubber: the moon follows the finger; on release it lands on the report nearest where the flick would stop.
    const scrub = useRef<HTMLDivElement>(null), moon = useRef<HTMLButtonElement>(null), fill = useRef<HTMLDivElement>(null);
    const nRef = useRef(n); nRef.current = n;
    const railW = () => Math.max(0, (scrub.current?.clientWidth || 0) - 40);
    const step = () => (nRef.current > 1 ? railW() / (nRef.current - 1) : 0);
    const indexRef = useRef(i); indexRef.current = i;
    const sx = useRef(new Spring(0, { response: 0.35, precision: 0.2, onUpdate: x => {
        if (moon.current) moon.current.style.transform = `translateX(${x}px)`;
        if (fill.current) fill.current.style.width = Math.max(0, x) + 'px';
        const st = step(); const k = st ? clamp(Math.round(x / st), 0, nRef.current - 1) : 0;
        if (k !== indexRef.current) { indexRef.current = k; setIndex(k); }
    } }));
    useEffect(() => { sx.current.set(Math.max(0, n - 1) * step()); }, [n, p.id, wide]);
    useEffect(() => { const ro = new ResizeObserver(() => sx.current.set(indexRef.current * step())); if (scrub.current) ro.observe(scrub.current); return () => ro.disconnect(); }, []);
    const g = useRef<{ x: number; s: number; m: boolean; tr: ReturnType<typeof tracker> } | null>(null);
    const goTo = (k: number) => sx.current.to(clamp(k, 0, n - 1) * step(), { damping: 1 });

    // Sheet (phone only).
    const section = useRef<HTMLElement>(null), sheet = useRef<HTMLDivElement>(null), more = useRef<HTMLDivElement>(null), orbit = useRef<HTMLDivElement>(null), when = useRef<HTMLParagraphElement>(null);
    const snaps2 = () => { const H = section.current?.clientHeight || innerHeight; return { open: 136, closed: H - (more.current?.offsetTop || 280) - 20 }; };
    const sy = useRef(new Spring(0, { response: 0.32, precision: 0.3, onUpdate: y => {
        if (matchMedia(wideQuery).matches || !sheet.current) return;
        sheet.current.style.transform = `translateY(${y}px)`;
        const { open, closed } = snaps2(); const k = clamp((closed - y) / Math.max(1, closed - open), 0, 1);
        if (orbit.current) { orbit.current.style.transform = k ? `translateY(${-k * 70}px) scale(${1 - k * 0.32})` : ''; orbit.current.style.opacity = String(1 - k * 0.5); }
        if (when.current) when.current.style.opacity = String(1 - k);
    } }));
    useEffect(() => {
        if (wide) { if (sheet.current) sheet.current.style.transform = ''; if (orbit.current) { orbit.current.style.transform = ''; orbit.current.style.opacity = ''; } if (when.current) when.current.style.opacity = ''; return; }
        const place = () => sy.current.set(snaps2().closed);
        place(); const t = setTimeout(place, 60); // after fonts settle
        return () => clearTimeout(t);
    }, [wide, p.id, !!drawer]);
    const gs = useRef<{ y: number; s: number; m: boolean; tr: ReturnType<typeof tracker> } | null>(null);
    useEffect(() => () => { sx.current.stop(); sy.current.stop(); }, []);

    const commits = s?.commits.slice(0, 5) || [];
    return <section className="g-phero" ref={section} aria-label={`${p.name} overview`}>
        <div className="g-dotgrid" aria-hidden="true" />
        <div className="g-phero-top">
            {/* The project's date, like a page torn from a calendar; a plus when it has none (Next date, 9 Dec). */}
            <SetDate className="g-circle" due={p.due} what={p.name} save={setDue}>
                {p.due ? <span className="g-date-in"><b>{Number(p.due.slice(8))}</b><small>{new Date(p.due + 'T12:00:00').toLocaleDateString(undefined, { month: 'short' }).toUpperCase()}</small></span> : <CalendarPlus size={19} />}
            </SetDate>
            <h1 className="g-ttl">{p.name}</h1>
            {live ? <a className="g-circle" href={live} {...external} aria-label="Open live site"><ArrowUpRight size={22} /></a> : <button className="g-circle" onClick={edit} aria-label="Edit project"><Pencil size={19} /></button>}
        </div>
        <div className={'g-orbit' + (shot ? ' has-shot' : '')}><div className="g-orbit-in" ref={orbit}><DotSphere />
            {shot ? <figure className="g-shot"><figcaption className="g-shot-bar"><i /><i /><i /><span>{host(shot.screenshot_url || live) || p.name}</span></figcaption><img src={asset(workspace, shot.screenshot)} alt={`${p.name} at this report`} /></figure>
                : version ? <div className="g-readout"><DotMatrix value={version} label={`Version ${version}`} /><span className="g-lbl">Version</span></div>
                    : <div className="g-readout"><Orb name={p.name} kind={kindOf(p, summary)} size={112} /><span className="g-lbl">{stateLine(p, summary)}</span></div>}
        </div></div>
        <p className="g-when" ref={when}>{s ? [shot && version ? 'v' + version : '', stamp(s.created), latestShown ? 'latest report' : ''].filter(Boolean).join(' · ') : drawer ? 'No reports yet' : ''}</p>
        <div className="g-sheet" ref={sheet}>
            <div className="g-grab"
                onPointerDown={e => { if (wide) return; e.currentTarget.setPointerCapture(e.pointerId); sy.current.stop(); gs.current = { y: e.clientY, s: sy.current.x, m: false, tr: tracker() }; gs.current.tr.add(e.clientY, e.timeStamp); }}
                onPointerMove={e => {
                    const G = gs.current; if (!G) return; const dy = e.clientY - G.y;
                    if (!G.m && Math.abs(dy) > 6) G.m = true; if (!G.m) return;
                    const { open, closed } = snaps2(); let y = G.s + dy;
                    if (y < open) y = open - rubber(open - y, 400); if (y > closed) y = closed + rubber(y - closed, 400);
                    sy.current.set(y); G.tr.add(e.clientY, e.timeStamp);
                }}
                onPointerUp={() => {
                    const G = gs.current; gs.current = null; if (!G) return; const { open, closed } = snaps2();
                    if (!G.m) { sy.current.to(Math.abs(sy.current.x - open) < 4 ? closed : open); return; }
                    const v = G.tr.v(), at = sy.current.x + projectV(v, 0.995);
                    sy.current.to(Math.abs(at - open) < Math.abs(at - closed) ? open : closed, { velocity: v, damping: 0.86 });
                }}
                onPointerCancel={() => { gs.current = null; sy.current.to(snaps2().closed); }}>
                <i className="g-handle" />
                <div className="g-srow">
                    <div className="g-stat"><b>{pushN ?? '—'}</b><span>{pushN === null && s ? 'no upstream' : 'to push'}</span></div>
                    <div className="g-mid"><svg viewBox="0 0 22 18" aria-hidden="true"><circle cx="11" cy="2" r="1.6" /><circle cx="7" cy="7" r="1.6" /><circle cx="11" cy="7" r="1.6" /><circle cx="15" cy="7" r="1.6" /><circle cx="3" cy="12" r="1.6" /><circle cx="7" cy="12" r="1.6" /><circle cx="11" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg><span>{n ? `Report ${i + 1} of ${n}` : 'No reports'}</span></div>
                    <div className="g-stat r"><b>{dirtyN ?? '—'}</b><span>not committed</span></div>
                </div>
            </div>
            <div className={'g-scrub' + (n < 2 ? ' off' : '')} ref={scrub} aria-label="Reports, drag to go back in time"
                onPointerDown={e => {
                    if (n < 2) return; e.currentTarget.setPointerCapture(e.pointerId); sx.current.stop();
                    const onMoon = e.target === moon.current;
                    g.current = { x: e.clientX, s: sx.current.x, m: !onMoon, tr: tracker() }; g.current.tr.add(e.clientX, e.timeStamp);
                    if (!onMoon) { const r = e.currentTarget.getBoundingClientRect(); g.current.s = clamp(e.clientX - r.left - 20, 0, railW()); sx.current.set(g.current.s); }
                }}
                onPointerMove={e => {
                    const G = g.current; if (!G) return; const dx = e.clientX - G.x;
                    if (!G.m && Math.abs(dx) > 3) G.m = true; if (!G.m) return;
                    const W = railW(); let x = G.s + dx; if (x < 0) x = -rubber(-x, 80); if (x > W) x = W + rubber(x - W, 80);
                    sx.current.set(x); G.tr.add(e.clientX, e.timeStamp);
                }}
                onPointerUp={() => { const G = g.current; g.current = null; if (!G) return; const st = step(); if (!st) return; const v = G.tr.v(); sx.current.to(clamp(Math.round((sx.current.x + projectV(v, 0.99)) / st), 0, n - 1) * st, { velocity: v, damping: 0.9 }); }}
                onPointerCancel={() => { g.current = null; goTo(indexRef.current); }}>
                <div className="g-rail" /><div className="g-fill" ref={fill} />
                <div className="g-ticks">{snaps.map((x, k) => <i key={x.id} className={k <= i ? 'past' : ''} style={{ left: n > 1 ? `${(k / (n - 1)) * 100}%` : '0' }} />)}</div>
                <i className="g-goal" />
                <button className="g-moon" ref={moon} aria-label={`Report ${i + 1} of ${n}. Use the arrow keys to move.`} disabled={n < 2}
                    onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); goTo(i + (e.key === 'ArrowRight' ? 1 : -1)); } }} />
            </div>
            <div className="g-acts">
                <button className="g-circle lg" onClick={edit} aria-label="Edit project"><Pencil size={20} /></button>
                {live || repo ? <a className="g-pill-act" href={live || repo} {...external}><span>{live ? 'Live site' : 'Repository'}<small>{host(live || repo)}</small></span><i className="g-wc"><ArrowUpRight size={20} /></i></a>
                    : <button className="g-pill-act" onClick={edit}><span>Add a live link<small>Edit the project</small></span><i className="g-wc"><Pencil size={18} /></i></button>}
            </div>
            <div className="g-more" ref={more}>
                <div className="g-summary">{s?.summary ? <SafeMarkdown>{s.summary}</SafeMarkdown> : <p>{s ? 'No summary in this report, only the git numbers.' : 'When you close a session in this project’s folder, its first report appears here.'}</p>}</div>
                {!!commits.length && <ul className="g-commits">{commits.map(c => <li key={c.hash}><code>{shortHash(c.hash)}</code><span>{c.subject}</span></li>)}</ul>}
                <button className="g-details-btn" onClick={details}>Screens, tasks, builds and docs <ChevronDown size={18} /></button>
            </div>
        </div>
        <button className="g-scroll-hint" onClick={details} aria-label="Show all details"><ChevronDown size={20} /></button>
    </section>;
}
