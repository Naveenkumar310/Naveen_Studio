import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { Glow, Slider } from './glow/parts';
import { Spring, project as projectV, tracker } from './glow/motion';
import { api, overdue, type MorningStatus, type StudioState } from './model';
import type { Activity } from './Overview';

// Today: the home screen. One blue light, one statement at a time (what needs you, the latest report,
// Morning Pull, the whole studio), and a slide control to open it. Everything comes from this workspace's
// data; nothing here is made up.

type Story = { key: string; l1: string; l2: string; sub: string; cap?: string; verb: string; title: string; short: string; run: () => void };
const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clean = (s: string) => s.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();
function sentences(s: string, max = 170) {
    const parts = clean(s).match(/[^.!?]+[.!?]?/g) || [];
    let out = '';
    for (const p of parts) { if ((out + p).length > max && out) break; out += p; }
    return (out || clean(s)).trim().slice(0, max + 40);
}
function greeting() {
    const h = new Date().getHours();
    return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
function when(iso: string) {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return d.getHours() < 12 ? 'this morning' : d.getHours() < 17 ? 'this afternoon' : 'this evening';
    if (d.toDateString() === y.toDateString()) return 'yesterday';
    return 'on ' + day(iso);
}

export function Today({ workspace, workspaceName, data, autoUpdate, openProject, openProjects, openInbox, openTasks, openMorning }: {
    workspace: string; workspaceName: string; data: StudioState; autoUpdate: { enabled: boolean; time: string };
    openProject: (id: string) => void; openProjects: () => void; openInbox: () => void; openTasks: () => void; openMorning: () => void;
}) {
    const [activity, setActivity] = useState<Activity | null>(null);
    const [morning, setMorning] = useState<MorningStatus | null>(null);
    const [index, setIndex] = useState(0);
    const [shown, setShown] = useState(0);
    const [out, setOut] = useState(false);
    const stamp = data.drawer.map(s => s.reported).sort().at(-1) || '';
    useEffect(() => {
        let alive = true;
        api(`/w/${workspace}/activity?days=90`).then(a => alive && setActivity(a)).catch(() => { });
        return () => { alive = false; };
    }, [workspace, stamp]);
    useEffect(() => {
        let alive = true;
        api('/morning').then(m => alive && setMorning(m)).catch(() => { });
        return () => { alive = false; };
    }, []);

    const stories = useMemo(() => {
        const name = (id: string) => data.projects.find(p => p.id === id)?.name || 'A project';
        const git = (s: { unpushed: number | null; dirty: number }) => [
            (s.unpushed ?? 0) > 0 ? `${count(s.unpushed!, 'commit')} not on GitHub` : '', s.dirty > 0 ? `${count(s.dirty, 'file')} not committed` : '',
        ].filter(Boolean).join(' and ');
        const needs = [
            ...data.drawer.filter(s => (s.unpushed ?? 0) > 0 || s.dirty > 0).map(s => ({ text: `${name(s.project)} has ${git(s)}.`, who: name(s.project), act: () => openProject(s.project) })),
            ...data.inbox.map(i => ({ text: `${i.name} is waiting in the Inbox.`, who: i.name, act: openInbox })),
            ...data.tasks.filter(t => overdue(t.due, t.status)).map(t => ({ text: `“${t.title}” is overdue.`, who: t.title, act: openTasks })),
        ];
        const list: Story[] = [];
        const n = needs.length;
        list.push(n ? {
            key: 'needs', l1: greeting() + '.', l2: n <= 10 ? `${NUM[n]} need${n === 1 ? 's' : ''} you` : `${n} things need you`,
            sub: needs.slice(0, 2).map(x => x.text).join(' ') + (n > 2 ? ` And ${count(n - 2, 'more thing')}.` : ''),
            verb: 'Review', title: n === 1 ? 'One needs you' : `${n} need you`, short: [...new Set(needs.map(x => x.who))].slice(0, 3).join(', '), run: needs[0].act,
        } : {
            key: 'needs', l1: greeting() + '.', l2: 'All clear', sub: `Nothing is unpushed, uncommitted or overdue in ${workspaceName}.`,
            verb: 'Projects', title: 'All clear', short: 'Nothing needs you', run: openProjects,
        });
        const latest = activity?.recent.find(r => r.summary && data.projects.some(p => p.id === r.project));
        if (latest) list.push({
            key: 'latest', l1: name(latest.project), l2: `reported ${when(latest.created)}`, sub: `“${sentences(latest.summary)}”`,
            cap: [latest.version ? (/^\d/.test(latest.version) ? 'v' + latest.version : latest.version) : '', `${day(latest.created)}, ${clock(latest.created)}`].filter(Boolean).join(' · '),
            verb: 'Read', title: `${name(latest.project)} reported`, short: when(latest.created).replace(/^on /, ''), run: () => openProject(latest.project),
        });
        if (morning) {
            const f = morning.check?.folders || [];
            const pull = f.filter(x => x.status === 'ok' && (x.behind || 0) > 0).length, push = f.filter(x => x.status === 'ok' && (x.ahead || 0) > 0).length;
            const last = morning.check ? `${morning.check.day === morning.day ? 'Checked ' + clock(morning.check.at) + ' today' : 'Last check on ' + day(morning.check.at)}: ${count(f.length, 'folder')}, ${pull ? count(pull, 'to pull', 'to pull') : 'nothing new on GitHub'}${push ? `, ${push} to push` : ''}.` : 'Not checked yet.';
            list.push(morning.pending > 0
                ? { key: 'morning', l1: 'Morning Pull', l2: `${morning.pending} to decide`, sub: `GitHub has new work in ${count(morning.pending, 'folder')}. Nothing changes until you choose.`, verb: 'Decide', title: `Morning Pull: ${morning.pending} to decide`, short: last.split(':')[0], run: openMorning }
                : !morning.settings.enabled
                    ? { key: 'morning', l1: 'Morning Pull', l2: 'is off', sub: `${last} Turn it on to get a text at ${morning.settings.time.replace(/^0/, '')}.`, verb: 'Set up', title: 'Morning Pull is off', short: last.split(':')[0], run: openMorning }
                    : { key: 'morning', l1: 'Morning Pull', l2: 'nothing to decide', sub: last, verb: 'Open', title: 'Morning Pull', short: last.split(':')[0], run: openMorning });
        }
        const open = data.tasks.filter(t => t.status !== 'Done').length;
        list.push({
            key: 'studio', l1: count(data.projects.length, 'project') + '.', l2: count(data.repos.length, 'folder'),
            sub: `${count(open, 'open task')} in ${workspaceName}. ${autoUpdate.enabled ? `Every linked folder reports at ${autoUpdate.time}.` : 'The evening auto-update is off.'}`,
            verb: 'See all', title: `${count(data.projects.length, 'project')}, ${count(data.repos.length, 'folder')}`, short: workspaceName, run: openProjects,
        });
        return list;
    }, [data, activity, morning, workspaceName, autoUpdate.enabled, autoUpdate.time]);

    // Change story: fade the words out, move the light, fade the new words in.
    const timer = useRef(0);
    const pick = (i: number) => {
        const next = (i + stories.length) % stories.length;
        if (next === index) return;
        setIndex(next); setOut(true); clearTimeout(timer.current);
        timer.current = window.setTimeout(() => { setShown(next); setOut(false); }, 200);
    };
    useEffect(() => () => clearTimeout(timer.current), []);
    useEffect(() => { if (index >= stories.length) { setIndex(0); setShown(0); } }, [stories.length]);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable],[role=dialog]')) return;
            if (e.key === 'ArrowRight') pick(index + 1);
            if (e.key === 'ArrowLeft') pick(index - 1);
        };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    });

    // Swipe the words sideways to change story; they follow the finger a little and spring back.
    const hero = useRef<HTMLDivElement>(null);
    const hx = useRef(new Spring(0, { response: 0.4, precision: 0.3, onUpdate: x => { if (hero.current) hero.current.style.transform = x ? `translateX(${x}px)` : ''; } }));
    const drag = useRef<{ x: number; y: number; m: boolean; id: number; tr: ReturnType<typeof tracker> } | null>(null);
    const s = stories[Math.min(shown, stories.length - 1)];
    const current = stories[Math.min(index, stories.length - 1)];
    const today = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

    return <div className="g-today"
        onPointerDown={e => { if ((e.target as HTMLElement).closest('button,a,.g-track')) return; drag.current = { x: e.clientX, y: e.clientY, m: false, id: e.pointerId, tr: tracker() }; drag.current.tr.add(e.clientX, e.timeStamp); }}
        onPointerMove={e => {
            const g = drag.current; if (!g) return; const dx = e.clientX - g.x, dy = e.clientY - g.y;
            if (!g.m) { if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { g.m = true; e.currentTarget.setPointerCapture(g.id); } else return; }
            hx.current.set(dx * 0.35); g.tr.add(e.clientX, e.timeStamp);
        }}
        onPointerUp={e => {
            const g = drag.current; drag.current = null; if (!g?.m) return;
            const v = g.tr.v(), p = e.clientX - g.x + projectV(v, 0.99);
            if (p < -90) pick(index + 1); else if (p > 90) pick(index - 1);
            hx.current.to(0, { velocity: v * 0.35, damping: 0.85 });
        }}
        onPointerCancel={() => { drag.current = null; hx.current.to(0); }}>
        <Glow scene={index} />
        <div className="g-today-hero" ref={hero}>
            <span className="g-tag">Today · {today}</span>
            <div className={'g-swap' + (out ? ' out' : '')} aria-live="polite">
                <h1 className="g-statement"><span className="l1">{s.l1}</span><span className="l2">{s.l2}<span className="dim">.</span></span></h1>
                <p className="g-sub">{s.sub}</p>
                <p className="g-cap">{s.cap || ' '}</p>
            </div>
        </div>
        <ol className="g-stories" aria-label="Today’s stories">{stories.map((x, i) => <li key={x.key}>
            <button className={'g-story' + (i === index ? ' on' : '')} onClick={() => i === index ? x.run() : pick(i)} aria-current={i === index}>
                <span className="n">{String(i + 1).padStart(2, '0')}</span><span className="t"><b>{x.title}</b><span>{x.short}</span></span><ChevronRight size={16} />
            </button></li>)}</ol>
        <div className="g-pager" aria-hidden="true">{stories.map((x, i) => <i key={x.key} className={i === index ? 'on' : ''} />)}</div>
        <div className="g-control">
            <button className="g-circle lg" onClick={() => pick(index - 1)} aria-label="Previous story"><ArrowLeft size={22} /></button>
            <Slider label={current.verb} onTap={() => pick(index + 1)} onCommit={() => current.run()} />
        </div>
    </div>;
}
