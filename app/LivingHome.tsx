import { useEffect, useRef, useState, type RefObject, type ReactNode } from 'react';
import { AudioLines, BookOpen, ChevronRight, X } from 'lucide-react';
import { dateLabel, priorities, type StudioState } from './model';
import { headline, type DayReport, type Part } from './HomeParts';
import { Listen } from './Voice';

type Props = {
    part: Part; data: StudioState; workspace: string; today: string; date: string; greeting: string;
    fallback: ReactNode; source: string; statement: RefObject<HTMLHeadingElement | null>; spoken: () => string;
    reports: DayReport[] | null; reportDay: string; filed?: number; failed: boolean; pick?: string;
    ask: () => void; project: (id: string) => void; read: () => void; voices?: () => void;
};

// The first-unlock text links to ?report=today (server/unlock-summary.js): the report opens once, then the address is clean.
let wantReport = typeof location !== 'undefined' && new URLSearchParams(location.search).get('report') === 'today';
function takeReport() {
    if (!wantReport) return false;
    wantReport = false;
    try { history.replaceState(null, '', location.pathname + location.hash); } catch { /* old browser: the address keeps it */ }
    return true;
}

function Orb({ part, count, ask }: Pick<Props, 'part' | 'ask'> & { count: number }) {
    const turn = { morning: -65, day: -10, evening: 45 }[part];
    return <button className="lh-orb" onClick={ask} aria-label="Ask KAIRO about this workspace">
        <svg viewBox="-200 -175 400 350" aria-hidden="true">
            <defs>
                <radialGradient id="lh-core" cx=".35" cy=".18" r=".85">
                    <stop stopColor="#649eff"/><stop offset=".6" stopColor="#174dd1"/><stop offset="1" stopColor="#061956"/>
                </radialGradient>
                <linearGradient id="lh-rim" x2="1" y2="1">
                    <stop stopColor="#fff"/><stop offset=".45" stopColor="#93d5ff"/><stop offset="1" stopColor="#397aff"/>
                </linearGradient>
            </defs>
            <circle r="124" fill="url(#lh-core)"/>
            {Array.from({ length: 66 }, (_, i) => <ellipse key={i} rx={119+i*.68} ry={87+i*.71}
                transform={`rotate(${turn+i*1.9})`} fill="none" stroke="url(#lh-rim)" opacity=".6" strokeWidth=".9"/>)}
        </svg>
        <span>KAIRO<strong>{count}</strong>Open {count === 1 ? 'task' : 'tasks'}</span>
    </button>;
}

export function LivingHome(p: Props) {
    const { part, data, today, reports, reportDay } = p;
    const [panel, setPanel] = useState<'report' | 'proof' | null>(() => takeReport() ? 'report' : null);
    const [proof, setProof] = useState(false);
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => { if (panel) dialog.current?.showModal(); }, [panel]);
    const project = (id: string) => data.projects.find(x => x.id === id)?.name;
    const open = data.tasks.filter(t => t.status !== 'Done' && t.status !== 'Complete');
    const sorted = open.slice().sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999')
        || priorities.indexOf(b.priority) - priorities.indexOf(a.priority));
    const late = sorted.filter(t => t.due && t.due < today);
    const due = sorted.filter(t => t.due === today);
    const active = sorted.filter(t => t.status === 'In progress');
    const focus = late[0] || due[0] || active[0] || sorted[0];
    const short = (text: string) => text.length > 65 ? text.slice(0,62) + '…' : text;
    const title = { morning: 'Morning report', day: 'Afternoon update', evening: 'Day in review' }[part];
    const reportLabel = part === 'morning' ? 'Yesterday’s work' : 'Work reported';
    const lead = p.pick ? (part === 'evening' ? 'Tomorrow, start with ' : 'Start with ') + short(p.pick)
        : late.length ? '“' + short(late[0].title) + '” is overdue.'
        : due.length ? '“' + short(due[0].title) + '” is due today.'
        : part === 'day' && active.length ? 'Continue with ' + short(active[0].title) : p.fallback;
    const missing = sorted.filter(t => !t.due);
    const insight = late.length ? [late, 'overdue'] as const : due.length ? [due, 'due today'] as const
        : active.length ? [active, 'in progress'] as const : missing.length ? [missing, 'without a date'] as const
        : [sorted, 'scheduled'] as const;
    const [evidence, state] = insight;
    const total = sorted.length;
    const what = state === 'without a date' ? 'missing a due date' : state;
    const tasksWord = (n: number) => n === 1 ? 'task' : 'tasks';
    const explanation = !total ? 'No open tasks in this workspace.'
        : evidence.length === total ? (total === 1 ? `Your one open task is ${what}.` : state === 'without a date' ? `None of your ${total} open tasks has a due date.` : `All ${total} open tasks are ${what}.`)
        : `${evidence.length} of ${total} open ${tasksWord(total)} ${evidence.length === 1 ? 'is' : 'are'} ${what}.`;
    const sameProject = evidence.filter(t => t.project === evidence[0]?.project);
    const group = sameProject.length > 1 && project(sameProject[0].project);
    const where = group ? (sameProject.length === evidence.length ? `All of them are in ${group}. ` : `${sameProject.length} of them are in ${group}. `) : '';
    const tip = state === 'without a date' ? where + 'Give the most important one a date, and Next date will remind you before it is due.'
        : late.length ? where + 'Start with the oldest one, or move its date if it no longer holds.'
        : due.length ? where + 'Finish these before taking on anything new today.'
        : active.length > 1 ? where + 'Finishing one of these before starting another keeps the work in progress small.'
        : focus ? 'Next up · ' + focus.title : 'Open the daily summary to check for project deadlines and reports.';
    const unavailable = p.failed ? 'Studio couldn’t load these reports.' : !reports ? 'Checking project reports…'
        : p.filed ? `${p.filed} ${p.filed === 1 ? 'report' : 'reports'} came in, but none had a written summary.` : 'No project reports for this date.';
    const updates = [...(reports || [])].reverse();
    const projectDates = data.projects.filter(x => x.status !== 'Complete' && x.due).sort((a,b) => a.due.localeCompare(b.due));
    const pending = data.drawer.filter(s => project(s.project) && (s.dirty || s.unpushed));
    const rows = (tasks: typeof sorted) => tasks.map(t => <button className="lh-item" key={t.id} onClick={() => p.project(t.project)}>
        <span>{t.title}<small>{project(t.project)} · {t.status} · {dateLabel(t.due)}</small></span><ChevronRight size={17}/>
    </button>);
    return <>
        <section className="lh-hero">
            <div><span className="g-tag">{p.date}</span>
                <h1 className="g-statement h-statement" ref={p.statement}><span className="l1">{p.greeting}.</span><span className="l2">{lead}</span></h1>
                <p className="h-src">{p.pick ? 'From your saved plan' : lead !== p.fallback ? 'From this workspace’s tasks' : p.source}</p>
                <div className="h-voice">
                    <button className="h-read lh-primary" onClick={() => setPanel('report')}><BookOpen size={17}/>{title}</button>
                    <button className="h-read" onClick={p.ask}><AudioLines size={17}/>Ask KAIRO</button>
                    <Listen workspace={p.workspace} who="kairo" getText={p.spoken} tone="glow" onSetup={p.voices}/>
                </div>
            </div>
            <Orb part={part} count={total} ask={p.ask}/>
        </section>
        <div className="lh-panels">
            <section className="lh-panel">
                <div className="lh-head"><h2>{updates.length ? reportLabel : 'Open work'}</h2>
                    {!!updates.length && <button className="lh-proof" onClick={p.read}>{part === 'morning' ? 'Read yesterday' : 'Read the day'} <ChevronRight size={16}/></button>}
                </div>
                {updates.length ? updates.slice(0,3).map((r,i) => <button className="lh-item" key={i} onClick={p.read}>
                    <span>{headline(r.summary)}<small>{project(r.project)} · {new Date(r.created).toLocaleString()}</small></span><ChevronRight size={17}/>
                </button>) : total ? rows(sorted.slice(0,3)) : <p>{unavailable}</p>}
            </section>
            <section className="lh-panel">
                <b className="lh-label">Something you should know</b>
                <h2>{explanation}</h2><p>{tip}</p>
                {!!total && <progress aria-label={state} value={evidence.length} max={total}/>}
                {!!evidence.length && <button className={'lh-proof' + (proof ? ' on' : '')} aria-expanded={proof} onClick={() => setProof(x => !x)}>
                    {proof ? 'Hide evidence' : 'See evidence'} <ChevronRight size={16}/></button>}
                {proof && <div className="lh-evidence" role="region" aria-label="Evidence">
                    <small>{evidence.length === 1 ? 'The task behind this' : `The ${evidence.length} tasks behind this`} · counted from every task not Done or Complete</small>
                    {rows(evidence.slice(0, 4))}
                    {evidence.length > 4 && <button className="lh-proof" onClick={() => setPanel('proof')}>See all {evidence.length} <ChevronRight size={16}/></button>}
                </div>}
            </section>
        </div>
        {panel && <dialog className="lh-dialog lh-panel" ref={dialog} onClose={() => setPanel(null)} aria-label={panel === 'proof' ? 'Task evidence' : title}>
            <button className="lh-close" aria-label="Close report" onClick={() => dialog.current?.close()}><X size={19}/></button>
            <b className="lh-label">{p.date}</b>
            <h2>{panel === 'proof' ? 'Task evidence' : title}</h2>
            <p>{explanation} {tip}</p>
            {panel === 'proof' ? <>{rows(evidence)}<p>Counted from all workspace tasks except Done and Complete.</p></> : <>
                {p.pick && <p>{part === 'evening' ? 'Tomorrow' : 'Your pick'} · {p.pick}</p>}
                <h3>{reportLabel} · {dateLabel(reportDay)}</h3>
                {updates.length ? <>{updates.map((r,i) => <p key={i}><strong>{project(r.project)}</strong> · {headline(r.summary)}</p>)}
                    <button className="lh-proof" onClick={() => { setPanel(null); p.read(); }}>Read full reports <ChevronRight size={16}/></button></> : <p>{unavailable}</p>}
                <h3>Open tasks · {total}</h3>{rows(sorted)}
                {!!projectDates.length && <><h3>Project deadlines</h3>{projectDates.map(x => <button className="lh-item" key={x.id} onClick={() => p.project(x.id)}>{x.name} · {dateLabel(x.due)}<ChevronRight size={17}/></button>)}</>}
                {!!pending.length && <><h3>Changes in saved reports</h3>{pending.map(s => <button className="lh-item" key={s.project} onClick={() => p.project(s.project)}>
                    <span>{project(s.project)} · {new Date(s.reported).toLocaleString()}<small>Uncommitted files {s.dirty} · Unpushed commits {s.unpushed ?? 'unknown'}</small></span><ChevronRight size={17}/>
                </button>)}</>}
            </>}
        </dialog>}
    </>;
}
