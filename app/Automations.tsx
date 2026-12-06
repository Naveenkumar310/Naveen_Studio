import { useEffect, useState } from 'react';
import { Play, Pause, RotateCw, ChevronDown } from 'lucide-react';
import { api, message } from './model';

// Automations (studio-os Phase 3): what Naveen Studio does by itself, and how each run went. Every job can be run now
// or paused; Quiet mode pauses everything at once. Three failures in a row pause a job and put it in Needs you.

type Run = { id: number; status: string; started: string; finished: string; summary: string; error: string; trigger: string; attempt: number };
type Job = { id: string; label: string; about: string; schedule: string; running: boolean; paused: boolean; pausedReason: string; failures: number; retryAt: string; manual: boolean;
    last: { status: string; started: string; finished: string; summary: string; error: string; trigger: string } | null };

const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const day = (iso: string) => { const d = new Date(iso), t = new Date(), y = new Date(t); y.setDate(t.getDate() - 1); return d.toDateString() === t.toDateString() ? 'today' : d.toDateString() === y.toDateString() ? 'yesterday' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
const WORD: Record<string, string> = { ok: 'Done', failed: 'Failed', skipped: 'Skipped', cancelled: 'Stopped', running: 'Running' };
const BY: Record<string, string> = { manual: ' (you ran it)', retry: ' (another try)', event: '', schedule: '' };

function state(j: Job) {
    if (j.running) return 'Running now…';
    if (j.paused) return j.pausedReason || 'Paused';
    if (!j.last) return 'Not run yet';
    const head = `${WORD[j.last.status] || j.last.status} ${time(j.last.started)} ${day(j.last.started)}${BY[j.last.trigger] || ''}`;
    const tail = j.last.status === 'failed' ? `${j.last.error}${j.retryAt ? ` · next try ${time(j.retryAt)}` : ''}` : j.last.summary;
    return tail ? `${head} · ${tail}` : head;
}

export function AutomationsPage({ notify }: { notify: (s: string) => void }) {
    const [o, setO] = useState<{ quiet: boolean; jobs: Job[] } | null>(null);
    const [open, setOpen] = useState('');
    const [runs, setRuns] = useState<Run[]>([]);
    const load = () => fetch('/api/automations').then(r => r.ok ? r.json() : null).then(x => x && setO(x)).catch(() => { });
    useEffect(() => { load(); const t = setInterval(load, 4000); return () => clearInterval(t); }, []);
    useEffect(() => { if (!open) return; fetch(`/api/automations/${open}/runs?limit=10`).then(r => r.ok ? r.json() : []).then(setRuns).catch(() => { }); }, [open, o]);
    if (!o) return null;
    const act = async (url: string, body: unknown, done: string) => { try { setO(await api(url, body)); notify(done); } catch (e) { notify(message(e)); } };
    return <>
        <section className="card wide quiet-card">
            <div><h3>Quiet mode</h3><p className="muted">Stops every job at once, including one that is running. Nothing runs until you turn it off.</p></div>
            <label className="switch"><input type="checkbox" checked={o.quiet} onChange={e => act('/automations/quiet', { quiet: e.target.checked }, e.target.checked ? 'Quiet mode is on. Nothing runs by itself.' : 'Quiet mode is off.')} /><span />{o.quiet ? 'On' : 'Off'}</label>
        </section>
        <ul className="job-list" aria-label="Jobs">{o.jobs.map(j => <li key={j.id} className={'card job' + (j.paused ? ' paused' : '') + (j.last?.status === 'failed' && !j.paused ? ' failing' : '')}>
            <div className="job-head">
                <div className="job-t"><b>{j.label}</b><small>{j.schedule}</small></div>
                <div className="button-row">
                    {j.manual && <button className="button" disabled={j.running || o.quiet} onClick={() => act(`/automations/${j.id}/run`, {}, `${j.label} started.`)}><Play size={14} /> Run now</button>}
                    <button className="button" onClick={() => act(`/automations/${j.id}/pause`, { paused: !j.paused }, j.paused ? `${j.label} will run again.` : `${j.label} is paused.`)}>{j.paused ? <><RotateCw size={14} /> Resume</> : <><Pause size={14} /> Pause</>}</button>
                </div>
            </div>
            <p className="job-about">{j.about}</p>
            <p className={'job-state' + (j.paused || j.last?.status === 'failed' ? ' warn' : '')} aria-live="polite">{state(j)}</p>
            <button className="link-button job-more" aria-expanded={open === j.id} onClick={() => setOpen(open === j.id ? '' : j.id)}>History <ChevronDown size={14} /></button>
            {open === j.id && <ol className="run-list">{runs.length ? runs.map(r => <li key={r.id}><span>{time(r.started)} {day(r.started)}</span><b>{WORD[r.status] || r.status}{r.attempt > 1 ? ` · try ${r.attempt}` : ''}</b><small>{r.error || r.summary || (r.finished ? `took ${Math.max(1, Math.round((Date.parse(r.finished) - Date.parse(r.started)) / 1000))} s` : '')}</small></li>)
                : <li><small>No runs yet.</small></li>}</ol>}
        </li>)}</ul>
        <p className="muted fine">Times are this Mac’s. A run missed while the Mac was asleep runs once when it wakes, if it is less than 12 hours late. History is kept for 90 days (failures for a year).</p>
    </>;
}
