import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, X } from 'lucide-react';
import { DotMatrix } from './glow/parts';
import { asset, message, type DrawerSummary, type Project, type Task } from './model';
import './dates.css';

// Next date and Set a date (direction A, built 9 Dec; docs/concepts/home-features.html → "Next date"). A date set on
// a project or a task is counted down on Home in its last two weeks, in the Studio's dot-matrix digits, with the one
// useful thing to do before it. "Set a date" is a quick sheet wherever the work is shown: Home, a project's page, Tasks.

const noon = (day: string) => new Date(day + 'T12:00:00');
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const plusDays = (day: string, n: number) => { const d = noon(day); d.setDate(d.getDate() + n); return key(d); };
/** Whole calendar days from `from` to `to` (both YYYY-MM-DD); negative when `to` is earlier. */
export const daysBetween = (from: string, to: string) => Math.round((noon(to).getTime() - noon(from).getTime()) / 864e5);
export const shortDay = (day: string) => noon(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
/** "today", "tomorrow", "in 6 days", "yesterday", "3 days late". */
export function dueWords(due: string, from: string) {
    const n = daysBetween(from, due);
    return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : n === -1 ? 'yesterday' : `${-n} days late`;
}

/** The quick choices in the sheet, nearest first, each day once: today, tomorrow, Friday, next week (Monday), two weeks. */
export function quickDays(from: string) {
    const dow = noon(from).getDay();
    const toFri = (5 - dow + 7) % 7 || 7, toMon = (1 - dow + 7) % 7 || 7;
    const list = [
        { label: 'Today', day: from },
        { label: 'Tomorrow', day: plusDays(from, 1) },
        { label: toFri === 7 ? 'Next Friday' : 'Friday', day: plusDays(from, toFri) },
        { label: 'Next week', day: plusDays(from, toMon) },
        { label: 'In two weeks', day: plusDays(from, 14) },
    ];
    return list.filter((q, i) => list.findIndex(x => x.day === q.day) === i).sort((a, b) => a.day.localeCompare(b.day));
}

/** A button that opens the Set a date sheet. `what` names the project or task for the sheet and for screen readers. */
export function SetDate({ due, what, save, className, children, from }: {
    due: string; what: string; save: (due: string) => Promise<void>; className?: string; children: ReactNode; from?: string;
}) {
    const [open, setOpen] = useState(false);
    const label = due ? `Date ${shortDay(due)}: change the date for ${what}` : `Set a date for ${what}`;
    return <>
        <button type="button" className={className} aria-label={label} title={due ? `Due ${shortDay(due)}` : 'Set a date'} onClick={e => { e.stopPropagation(); setOpen(true); }}>{children}</button>
        {open && <DateSheet due={due} what={what} save={save} from={from} close={() => setOpen(false)} />}
    </>;
}

function DateSheet({ due, what, save, close, from: fromDay }: { due: string; what: string; save: (due: string) => Promise<void>; close: () => void; from?: string }) {
    const from = fromDay || key(new Date());
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [other, setOther] = useState(due);
    const head = useId(), sheet = useRef<HTMLElement>(null);
    const back = useRef<HTMLElement | null>(document.activeElement as HTMLElement);
    useEffect(() => { sheet.current?.querySelector<HTMLElement>('.sd-quick button')?.focus(); const b = back.current; return () => b?.focus(); }, []);
    const go = async (day: string) => {
        setBusy(true); setError('');
        try { await save(day); close(); } catch (e) { setError(message(e)); setBusy(false); }
    };
    return createPortal(<div className="overlay sd-overlay" onClick={() => !busy && close()}>
        <section className="dialog sd" role="dialog" aria-modal="true" aria-labelledby={head} ref={sheet} onClick={e => e.stopPropagation()} onKeyDown={e => {
            if (e.key === 'Escape' && !busy) { e.stopPropagation(); close(); }
            if (e.key === 'Tab') {
                const all = [...(sheet.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input') || [])], first = all[0], last = all.at(-1);
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
                if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
            }
        }}>
            <div className="sd-head">
                <div><h2 id={head}>{due ? 'Change the date' : 'Set a date'}</h2><p>{what}</p></div>
                <button type="button" className="icon" onClick={close} disabled={busy} aria-label="Close"><X size={19} /></button>
            </div>
            <div className="sd-quick" role="group" aria-label="Quick dates">
                {quickDays(from).map(q => <button type="button" key={q.day} aria-pressed={q.day === due} disabled={busy} onClick={() => void go(q.day)}>
                    <b>{q.label}</b><small>{shortDay(q.day)}</small></button>)}
            </div>
            <form className="sd-other" onSubmit={e => { e.preventDefault(); if (other && other !== due) void go(other); }}>
                <label>Another day<input type="date" value={other} onChange={e => setOther(e.target.value)} /></label>
                <button className="button dark" disabled={busy || !other || other === due}>Save</button>
            </form>
            {due && <button type="button" className="sd-clear" disabled={busy} onClick={() => void go('')}>Remove the date</button>}
            {error && <p className="h-err" role="alert">{error}</p>}
        </section>
    </div>, document.body);
}

/* ---------- Next date on Home ---------- */
export type DateItem = { kind: 'project' | 'task'; id: string; project: string; title: string; due: string; days: number; status: string; priority: string };
const RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
/** The nearest date from today to `within` days ahead, on a project not Complete or a task not Done. On the same day
 *  a project comes before a task, then the higher priority. Dates already past are not here: late tasks are in Needs you. */
export function nextDate(projects: Project[], tasks: Task[], from: string, within = 14): DateItem | null {
    const items: DateItem[] = [
        ...projects.filter(p => p.due && p.status !== 'Complete').map(p => ({ kind: 'project' as const, id: p.id, project: p.id, title: p.name, due: p.due, days: 0, status: p.status, priority: p.priority })),
        ...tasks.filter(t => t.due && t.status !== 'Done').map(t => ({ kind: 'task' as const, id: t.id, project: t.project, title: t.title, due: t.due, days: 0, status: t.status, priority: t.priority })),
    ].map(x => ({ ...x, days: daysBetween(from, x.due) })).filter(x => x.days >= 0 && x.days <= within);
    items.sort((a, b) => a.days - b.days || Number(b.kind === 'project') - Number(a.kind === 'project') || (RANK[a.priority] ?? 4) - (RANK[b.priority] ?? 4));
    return items[0] || null;
}
/** A project's one useful next step: its open task in progress first, then by priority and date. */
export function nextStep(tasks: Task[], project: string) {
    return tasks.filter(t => t.project === project && t.status !== 'Done')
        .sort((a, b) => Number(b.status === 'In progress') - Number(a.status === 'In progress') || (RANK[a.priority] ?? 4) - (RANK[b.priority] ?? 4) || (a.due || '9999').localeCompare(b.due || '9999'))[0] || null;
}

export function NextDate({ workspace, item, from, projectName, step, summary, setDue, setStatus, openProject }: {
    workspace: string; item: DateItem; from: string; projectName: string; step: Task | null; summary?: DrawerSummary;
    setDue: (due: string) => Promise<void>; setStatus: (status: string) => Promise<void>; openProject: () => void;
}) {
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const run = (f: () => Promise<void>) => async () => { setBusy(true); setError(''); try { await f(); } catch (e) { setError(message(e)); } finally { setBusy(false); } };
    const today = item.days === 0;
    const weekday = noon(item.due).toLocaleDateString(undefined, { weekday: 'short' }).toUpperCase();
    const unsaved = summary && (summary.dirty > 0 || (summary.unpushed ?? 0) > 0)
        ? summary.dirty > 0 && (summary.unpushed ?? 0) > 0 ? 'changes not committed or pushed' : summary.dirty > 0 ? 'changes not committed' : 'commits not pushed' : '';
    // What to do before the date: for a project its next open task (or its unsaved changes); for a task, the task itself.
    const lead = today ? 'Still to do' : 'Before then';
    const going = item.status === 'In progress';
    const what = item.kind === 'task'
        ? <span>{today ? (going ? 'Due today · started' : 'Due today · not started yet') : going ? 'Started · keep going' : 'Not started yet'}</span>
        : step ? <span>{lead}: <b>{step.title}</b></span>
            : unsaved ? <span>{lead}: <b>{unsaved}</b></span> : <span>Nothing open before then</span>;
    const shot = summary?.screenshot || '';
    return <section className="h-nd" aria-label="Next date">
        <div className="h-nd-top">
            <div className={'h-nd-tile' + (today ? ' today' : '')} role="img" aria-label={today ? 'Today' : `${item.days} ${item.days === 1 ? 'day' : 'days'} to go`}>
                {today ? <span className="h-nd-w" aria-hidden="true">TODAY</span> : <span aria-hidden="true"><DotMatrix value={item.days} label="" /></span>}
                <small aria-hidden="true">{today ? weekday : item.days === 1 ? 'DAY' : 'DAYS'}</small>
            </div>
            <div className="h-nd-t">
                <b>{item.title}</b>
                <span>{item.kind === 'project' ? 'Project' : projectName || 'Task'} · <SetDate className="h-nd-date" due={item.due} what={item.title} save={setDue} from={from}>{shortDay(item.due)}</SetDate></span>
            </div>
        </div>
        <div className="h-nd-in">
            <div>
                {what}
                {item.kind === 'task' && !going
                    ? <button type="button" className="h-nd-go" disabled={busy} onClick={run(async () => { await setStatus('In progress'); openProject(); })}>Start<i><ArrowRight size={15} /></i></button>
                    : item.kind === 'task'
                        ? <button type="button" className="h-nd-go" disabled={busy} onClick={run(() => setStatus('Done'))}>Done<i><ArrowRight size={15} /></i></button>
                        : <button type="button" className="h-nd-go" onClick={openProject}>Open project<i><ArrowRight size={15} /></i></button>}
            </div>
            {shot && <img className="h-nd-shot" src={asset(workspace, shot)} alt="" loading="lazy" />}
        </div>
        {error && <p className="h-err" role="alert">{error}</p>}
    </section>;
}
