import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight, Clock, Flag, Lightbulb, Moon, Quote, Sun } from 'lucide-react';
import { ago, asset, type Task } from './model';
import { speak, stopVoice, usePlay, useVoiceStatus, voiceReady } from './Voice';
import type { StudioEvent } from './Home';

// Home, direction A "Today, by the clock" (chosen 8 Dec, docs/concepts/home-features.html). The parts below the
// Briefing that change with the time of day: the live session bar, Close the day (evening), Start with (morning),
// the day folders, and the reader for a whole day (Read or Listen). Each part is made only from data the Studio
// already has, and a part with nothing to show is not drawn.

export type Part = 'morning' | 'day' | 'evening';
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atNoon = (day: string) => new Date(day + 'T12:00:00');
export const partOf = (d: Date): Part => { const h = d.getHours(); return h >= 5 && h < 12 ? 'morning' : h >= 12 && h < 18 ? 'day' : 'evening'; };
/** The day being worked: until 5 am it is still the evening before. */
export function workDay(d: Date) { const x = new Date(d); if (x.getHours() < 5) x.setDate(x.getDate() - 1); x.setHours(0, 0, 0, 0); return x; }
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
/** A clock that moves every `ms` (default 30 s), so minutes and the part of the day stay right while Home is open. */
export function useNow(ms = 30000) {
    const [now, setNow] = useState(() => new Date());
    useEffect(() => { const t = setInterval(() => setNow(new Date()), ms); return () => clearInterval(t); }, [ms]);
    return now;
}
const clock = (t: number | string) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const span = (ms: number) => { const m = Math.max(1, Math.round(ms / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
export function dayLabel(day: string, now: Date) {
    const today = workDay(now);
    if (day === ymd(today)) return 'Today';
    if (day === ymd(addDays(today, -1))) return 'Yesterday';
    return atNoon(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/* ---------- words, as the voice service reads them (same rules as server/voice.js) ---------- */
export function speakable(text: string) {
    return String(text || '')
        .replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, 'a link')
        .replace(/[*_`#>]+/g, '')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,!?;:…])/g, '$1')
        .trim();
}
export function sentences(text: string) {
    const out: string[] = [];
    for (const raw of String(text).match(/[^.!?…]+(?:[.!?…]+["”’)\]]*|$)/g) || []) {
        let s = raw.trim();
        while (s.length > 240) {
            const cut = Math.max(s.lastIndexOf(', ', 240), s.lastIndexOf('; ', 240));
            const at = cut > 80 ? cut + 1 : (s.lastIndexOf(' ', 240) > 80 ? s.lastIndexOf(' ', 240) : 240);
            out.push(s.slice(0, at).trim()); s = s.slice(at).trim();
        }
        if (s) out.push(s);
    }
    return out.filter(s => /[\p{L}\p{N}]/u.test(s));
}
/** A report's headline: its first sentence, cut at the first ":", "(" or ";" (same as server/drawer.js). */
export function headline(summary: string, max = 52) {
    const text = String(summary || '').replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    let first = (text.match(/^[^.!?]+/) || [text])[0].trim();
    const cut = first.search(/:\s|\s\(|;\s|\s[—–]\s/);
    if (cut >= 12) first = first.slice(0, cut).trim();
    if (first.length > max) { const c = first.lastIndexOf(', ', max); first = c >= 16 ? first.slice(0, c) : first.slice(0, max - 1).trimEnd() + '…'; }
    return first;
}

/* ---------- Live now: a Claude or Codex session that is running, or ended a moment ago ---------- */
const AGENT: Record<string, string> = { 'claude-code': 'Claude', codex: 'Codex' };
export type Live = { actor: string; project: string; start: number; last: number; lastKind: string; ended: number | null; step: string; others: string[] };
/** The newest agent session that had an event in the last 15 minutes (or ended in the last 20), from the event log. */
export function liveSession(events: StudioEvent[], now: number): Live | null {
    const by = new Map<string, StudioEvent[]>();
    for (const e of events) {
        const s = e.payload.session;
        if (typeof s !== 'string' || !(e.actor in AGENT)) continue;
        const k = e.actor + ':' + s;
        (by.get(k) || by.set(k, []).get(k)!).push(e);
    }
    const list: Live[] = [];
    for (const evs of by.values()) {
        evs.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
        const start = Date.parse(evs[0].at), lastEv = evs[evs.length - 1], last = Date.parse(lastEv.at);
        const end = evs.find(e => e.kind === 'session.end'), ended = end ? Date.parse(end.at) : null;
        if (ended === null ? now - last > 15 * 60e3 : now - ended > 20 * 60e3) continue;
        const tool = [...evs].reverse().find(e => e.kind === 'tool.used');
        const step = !tool ? '' : tool.payload.skill ? `used the ${tool.payload.skill} skill` : tool.payload.tool ? `used ${tool.payload.tool}` : '';
        list.push({ actor: evs[0].actor, project: evs.find(e => e.project)?.project || '', start, last, lastKind: lastEv.kind, ended, step, others: [] });
    }
    list.sort((a, b) => Number(a.ended !== null) - Number(b.ended !== null) || b.last - a.last);
    if (!list.length) return null;
    return { ...list[0], others: list.slice(1).filter(l => l.ended === null).map(l => l.project) };
}

export function LiveBar({ live, now, name, openProject }: { live: Live; now: Date; name: (id: string) => string; openProject: (id: string) => void }) {
    const [open, setOpen] = useState(false);
    const who = AGENT[live.actor] || 'Agent', where = name(live.project) || 'a folder not linked yet';
    if (live.ended !== null) return <button type="button" className="h-live done" onClick={() => live.project && openProject(live.project)} aria-label={`${who} finished in ${where}. Open the project`}>
        <span className="h-live-ok" aria-hidden="true"><Check size={12} strokeWidth={3} /></span><b>{who} finished</b><span>{where}</span><em>{span(live.ended - live.start)}</em>
    </button>;
    const waiting = live.lastKind === 'turn.end';
    const same = live.others.filter(p => p === live.project).length, elsewhere = [...new Set(live.others.filter(p => p !== live.project).map(p => name(p) || 'another folder'))];
    return <button type="button" className={'h-live' + (open ? ' open' : '')} aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <i className="h-live-dot" aria-hidden="true" /><b>{who}</b><span>{where}</span><em>{waiting ? 'Your turn' : span(now.getTime() - live.start)}</em>
        {open && <span className="h-live-more">
            Started {clock(live.start)} · {waiting ? `finished a reply ${ago(new Date(live.last).toISOString())}; it waits for you in the chat` : `last step ${ago(new Date(live.last).toISOString())}${live.step ? ' · ' + live.step : ''}`}.
            {same > 0 && <> Another session is running here too.</>}
            {elsewhere.length > 0 && <> Also running in {elsewhere.join(' and ')}.</>}
        </span>}
    </button>;
}

/* ---------- Close the day (evening) and Start with (the next morning) ---------- */
export type Pick = { text: string; task: string; day: string; at: string };
/** The pick for `day`, from the newest "day.pick" event for that day (an empty one means it was cleared). */
export function pickFor(events: StudioEvent[], day: string): Pick | null {
    const e = events.filter(x => x.kind === 'day.pick' && x.payload.day === day).sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)[0];
    return e && !e.payload.cleared && e.subject ? { text: e.subject, task: String(e.payload.task || ''), day, at: e.at } : null;
}
const RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3 };
/** Up to three open tasks to start with: those in progress first, then by priority, newest first. */
export const choicesFrom = (tasks: Task[]) => tasks.filter(t => t.status !== 'Done')
    .sort((a, b) => Number(b.status === 'In progress') - Number(a.status === 'In progress') || (RANK[a.priority] ?? 4) - (RANK[b.priority] ?? 4) || b.created.localeCompare(a.created))
    .slice(0, 3).map(t => ({ text: t.title, task: t.id }));

export type Unsaved = { project: string; name: string; line: string };
/** "Not committed", "not pushed" or both, for a project's folders. */
export const unsavedLine = (dirty: number, unpushed: number) => dirty > 0 && unpushed > 0 ? 'not committed or pushed' : dirty > 0 ? 'not committed' : 'not pushed';
export function CloseDay({ done, unsaved, choices, pick, save, openProject }: {
    done: string[]; unsaved: Unsaved[]; choices: { text: string; task: string }[]; pick: Pick | null;
    save: (text: string, task: string) => Promise<void>; openProject: (id: string) => void;
}) {
    const [editing, setEditing] = useState(false);
    const start = pick ? Math.max(0, choices.findIndex(c => c.text === pick.text)) : 0;
    const [sel, setSel] = useState<number | 'other'>(pick && !choices.some(c => c.text === pick.text) ? 'other' : start);
    const [other, setOther] = useState(pick && !choices.some(c => c.text === pick.text) ? pick.text : '');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const head = useId();
    const otherInput = useRef<HTMLInputElement>(null);
    useEffect(() => { if (sel === 'other') otherInput.current?.focus(); }, [sel]);
    // What is not committed or pushed stays in view after the pick is saved: it still needs doing before bed.
    const notSaved = unsaved.length > 0 && <><h4>Not saved yet</h4><div className="h-unsaved">{unsaved.map(u => <button type="button" key={u.project} className="h-warn" onClick={() => openProject(u.project)}>
        <span><b>{u.name}</b> · {u.line}</span><ChevronRight size={16} aria-hidden="true" /></button>)}</div></>;
    if (pick && !editing) return <section className="h-card h-close saved" aria-label="Close the day">
        <div className="h-card-h"><span className="h-ic" aria-hidden="true"><Moon size={18} /></span>
            <div><b>For tomorrow</b><small>You start with this</small></div>
            <button type="button" className="h-pill" onClick={() => setEditing(true)}>Change</button></div>
        <p className="h-pick">{pick.text}</p>
        {notSaved}
    </section>;
    const chosen = sel === 'other' ? { text: other.trim(), task: '' } : choices[sel] || { text: other.trim(), task: '' };
    const go = async () => {
        if (!chosen.text) return;
        setBusy(true); setError('');
        try { await save(chosen.text, chosen.task); setEditing(false); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
    };
    return <section className="h-card h-close" aria-label="Close the day">
        <div className="h-card-h"><span className="h-ic" aria-hidden="true"><Moon size={18} /></span><div><b>Close the day</b><small>Before you stop</small></div></div>
        {done.length > 0 && <><h4>Done today</h4><ul className="h-done">{done.map(d => <li key={d}>{d}</li>)}</ul></>}
        {notSaved}
        <h4 id={head}>Tomorrow, start with</h4>
        <div className="h-choices" role="group" aria-labelledby={head}>
            {choices.map((c, i) => <button type="button" key={c.task || c.text} aria-pressed={sel === i} onClick={() => setSel(i)}>{c.text}</button>)}
            <button type="button" aria-pressed={sel === 'other' || !choices.length} onClick={() => setSel('other')}>Something else</button>
        </div>
        {(sel === 'other' || !choices.length) && <input ref={otherInput} className="h-other" value={other} maxLength={200} onChange={e => setOther(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') void go(); }} placeholder="What will you start with?" aria-label="What will you start with tomorrow?" />}
        <button type="button" className="h-save" disabled={busy || !chosen.text} onClick={() => void go()}>{busy ? 'Saving…' : 'Save for tomorrow'}</button>
        {editing && <button type="button" className="h-link" onClick={() => setEditing(false)}>Keep “{pick!.text}”</button>}
        {error && <p className="h-err" role="alert">{error}</p>}
    </section>;
}

export function StartWith({ pick, task, projectName, now, start, finish, skip }: {
    pick: Pick; task: Task | null; projectName: string; now: Date;
    start: () => Promise<void>; finish: () => Promise<void>; skip: () => Promise<void>;
}) {
    const [busy, setBusy] = useState(false);
    const run = (f: () => Promise<void>) => async () => { setBusy(true); try { await f(); } finally { setBusy(false); } };
    const at = new Date(pick.at), when = at.toDateString() === now.toDateString() ? `at ${clock(pick.at)}` : at.getHours() >= 17 || at.getHours() < 5 ? `last night at ${clock(pick.at)}` : `on ${at.toLocaleDateString(undefined, { weekday: 'long' })}`;
    const going = task?.status === 'In progress';
    return <section className="h-card h-start" aria-label="Start with">
        <span className="h-when"><Flag size={14} aria-hidden="true" />{going ? 'Started' : 'Start with'} · you picked this {when}</span>
        <b className="h-start-t">{pick.text}</b>
        {task && projectName && <p className="h-start-p">{projectName} · {task.status}</p>}
        <div className="h-acts">
            {task && !going && <button type="button" className="h-pill primary" disabled={busy} onClick={run(start)}>Start</button>}
            {(going || !task) && <button type="button" className="h-pill primary" disabled={busy} onClick={run(finish)}>Done</button>}
            <button type="button" className="h-pill" disabled={busy} onClick={run(skip)}>Not today</button>
        </div>
    </section>;
}

/* ---------- Rule I learned, and One memory a day (daytime) ---------- */
const ago2 = (iso: string, now: Date) => { const d = new Date(iso); if (d.toDateString() === now.toDateString()) return 'today'; const y = addDays(now, -1); return d.toDateString() === y.toDateString() ? 'yesterday' : d.toLocaleDateString(undefined, { weekday: 'long' }); };
export type Rule = { id: string; said: string; text: string; words: string; project: string; projectName: string; created: string };
const SAID: Record<string, string> = { approved: 'A choice you made', rejected: 'Something you said no to', correction: 'A correction you gave', preference: 'How you like it' };
/** The newest rule an agent learned from your own words and you have not checked yet: Keep, Change (or remove) it. */
export function RuleCard({ rule, now, answer }: { rule: Rule; now: Date; answer: (action: 'keep' | 'change' | 'remove', text?: string) => Promise<void> }) {
    const [editing, setEditing] = useState(false), [text, setText] = useState(rule.text), [busy, setBusy] = useState(false), [error, setError] = useState('');
    useEffect(() => { setEditing(false); setText(rule.text); setError(''); }, [rule.id]);
    const run = async (action: 'keep' | 'change' | 'remove') => { setBusy(true); setError(''); try { await answer(action, text); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
    return <section className="h-card h-rule" aria-label="Rule I learned">
        <span className="h-when"><Quote size={14} aria-hidden="true" />{SAID[rule.said] || 'A rule you gave'} · {ago2(rule.created, now)}</span>
        {editing
            ? <textarea className="h-edit" value={text} maxLength={380} rows={4} onChange={e => setText(e.target.value)} aria-label="The rule, in your words" />
            : <p className="h-rule-t">{rule.text}</p>}
        {!editing && rule.words && <p className="h-rule-said">You said “{rule.words}”</p>}
        {!editing && <p className="h-rule-p">Agents working in {rule.projectName || 'this workspace'} get this before they start.</p>}
        <div className="h-acts">
            {editing ? <>
                <button type="button" className="h-pill primary" disabled={busy || text.trim().length < 3} onClick={() => void run('change')}>Save</button>
                <button type="button" className="h-pill" disabled={busy} onClick={() => { setEditing(false); setText(rule.text); }}>Cancel</button>
                <button type="button" className="h-pill quiet" disabled={busy} onClick={() => void run('remove')}>Remove this rule</button>
            </> : <>
                <button type="button" className="h-pill solid" disabled={busy} onClick={() => void run('keep')}>Keep</button>
                <button type="button" className="h-pill" disabled={busy} onClick={() => setEditing(true)}>Change</button>
            </>}
        </div>
        {error && <p className="h-err" role="alert">{error}</p>}
    </section>;
}

export type MemoryItem = { id: string; kind: string; text: string; project: string; projectName: string; source: string; created: string; status: string };
export type MemoryToday = { answered: { decision: string; memory: MemoryItem } | null; memory: MemoryItem | null };
const FROM: Record<string, string> = { 'claude-note': 'Claude’s notes', handoff: 'a handoff note', agent: 'a session', typed: 'you' };
const DONE: Record<string, string> = { keep: 'Kept', drop: 'Dropped', later: 'Left for later' };
/** One waiting memory suggestion a day: Keep, Not true or Later. After that, Undo, One more or the full list. */
export function MemoryCard({ today, answer, more, openAll }: { today: MemoryToday; answer: (id: string, decision: 'keep' | 'drop' | 'later' | 'undo') => Promise<void>; more: () => Promise<void>; openAll: () => void }) {
    const [busy, setBusy] = useState(false), [error, setError] = useState('');
    const run = (f: () => Promise<void>) => async () => { setBusy(true); setError(''); try { await f(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
    const m = today.memory, a = today.answered;
    if (!m && !a) return null;
    const from = (x: MemoryItem) => `from ${FROM[x.source] || 'your notes'}${x.projectName ? ' in ' + x.projectName : ''}`;
    return <div className="h-memw"><section className="h-card h-mem" aria-label="Today’s memory">
        <span className="h-when"><Lightbulb size={14} aria-hidden="true" />{m ? `Today’s memory · ${from(m)}` : a!.decision === 'later' ? 'Left for later · it comes back tomorrow' : `${DONE[a!.decision] || 'Done'} · the next one comes tomorrow`}</span>
        <p className={'h-mem-t' + (m ? '' : ' done')}>{(m || a!.memory).text}</p>
        <div className="h-acts">
            {m ? <>
                <button type="button" className="h-pill solid" disabled={busy} onClick={run(() => answer(m.id, 'keep'))}>Keep</button>
                <button type="button" className="h-pill" disabled={busy} onClick={run(() => answer(m.id, 'drop'))}>Not true</button>
                <button type="button" className="h-pill" disabled={busy} onClick={run(() => answer(m.id, 'later'))}>Later</button>
            </> : <>
                <button type="button" className="h-pill" disabled={busy} onClick={run(() => answer(a!.memory.id, 'undo'))}>Undo</button>
                <button type="button" className="h-pill" disabled={busy} onClick={run(more)}>One more</button>
            </>}
            <button type="button" className="h-link" onClick={openAll}>See all <ChevronRight size={15} aria-hidden="true" /></button>
        </div>
        {error && <p className="h-err" role="alert">{error}</p>}
    </section></div>;
}

/* ---------- Your days: one folder per day, its screenshots peeking out ---------- */
export type DaySummary = { day: string; first: string; last: string; reports: number; headline: string; shots: string[] };
export function DayShelf({ workspace, days, now, open, openAll }: { workspace: string; days: DaySummary[]; now: Date; open: (day: string) => void; openAll: () => void }) {
    if (!days.length) return null;
    const today = ymd(workDay(now));
    return <section className="h-sec h-days" aria-label="Your days">
        <div className="h-cap">Your days <button type="button" className="h-link sm" onClick={openAll}>Replay <ChevronRight size={15} /></button></div>
        <div className="h-shelf">
            {days.map(d => {
                const label = dayLabel(d.day, now);
                return <button type="button" key={d.day} className={'h-fold' + (d.day === today ? ' today' : '')} onClick={() => open(d.day)} aria-label={`${label}: ${d.headline || 'reports'}. Open in Replay`}>
                    <span className="h-fold-bk" aria-hidden="true" />
                    {d.shots.length > 0 && <span className="h-fold-pk" aria-hidden="true">{d.shots.map((s, i) => <img key={s} src={asset(workspace, s)} alt="" loading="lazy" style={{ '--i': i } as CSSProperties} />)}</span>}
                    <span className="h-fold-fr"><b>{label}</b><small>{d.headline || (d.reports === 1 ? '1 report' : `${d.reports} reports`)}</small></span>
                </button>;
            })}
        </div>
    </section>;
}

/* ---------- The reader: a day's reports, to read or to hear (your first picture) ---------- */
export type DayReport = { created: string; project: string; summary: string; screenshot: string };
type Para = { label: string; sentences: string[] };
const READ_WPM = 230, SPEAK_CPS = 14.5, VOICE_MAX = 3900;
export function Reader({ workspace, day, reports, name, onClose, openVoices }: {
    workspace: string; day: string; reports: DayReport[] | null; name: (id: string) => string; onClose: () => void; openVoices?: () => void;
}) {
    const key = 'home-reader';
    const paras: Para[] = useMemo(() => (reports || []).map(r => {
        const text = speakable(r.summary);
        return { label: [name(r.project), clock(r.created)].filter(Boolean).join(' · '), sentences: sentences(/[.!?…]["”’)\]]*$/.test(text) ? text : text + '.') };
    }).filter(p => p.sentences.length), [reports, name]);
    const flat = paras.flatMap(p => p.sentences);
    // The voice reads at most about 4,000 characters at once: whole sentences up to that.
    let room = 0, spoken = 0;
    for (const s of flat) { if (room + s.length + 1 > VOICE_MAX) break; room += s.length + 1; spoken++; }
    const p = usePlay(), vs = useVoiceStatus(), canSpeak = voiceReady(vs);
    const mine = p?.key === key, listening = mine && (p!.phase === 'preparing' || p!.phase === 'speaking');
    const at = mine && p!.phase === 'speaking' ? p!.index ?? 0 : -1;
    const [look, setLook] = useState<'paper' | 'dark'>(() => (localStorage.getItem('studio:reader:look') as 'paper' | 'dark') || (document.documentElement.dataset.theme === 'light' ? 'paper' : 'dark'));
    const [size, setSize] = useState(() => Number(localStorage.getItem('studio:reader:size')) || 0);
    useEffect(() => { localStorage.setItem('studio:reader:look', look); }, [look]);
    useEffect(() => { localStorage.setItem('studio:reader:size', String(size)); }, [size]);
    const text = useRef<HTMLDivElement>(null), closeBtn = useRef<HTMLButtonElement>(null);
    // Closing stops the reader's own voice only; a Listen elsewhere keeps playing.
    const mineRef = useRef(mine), closeRef = useRef(onClose);
    mineRef.current = mine; closeRef.current = onClose;
    const close = () => { if (mineRef.current) stopVoice(); closeRef.current(); };
    useEffect(() => {
        const back = document.activeElement as HTMLElement | null;
        closeBtn.current?.focus();
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
        addEventListener('keydown', onKey);
        return () => { removeEventListener('keydown', onKey); if (mineRef.current) stopVoice(); back?.focus?.(); };
    }, []);
    useEffect(() => {
        if (at < 0) return;
        const el = text.current?.querySelector<HTMLElement>(`[data-s="${at}"]`);
        if (el && text.current) text.current.scrollTo({ top: Math.max(0, el.offsetTop - 120), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }, [at]);
    const words = flat.join(' ').split(/\s+/).filter(Boolean).length;
    const left = at >= 0 ? Math.round(flat.slice(at, spoken).join(' ').length / SPEAK_CPS) : Math.round(flat.slice(0, spoken).join(' ').length / SPEAK_CPS);
    const pill = listening ? (p!.phase === 'preparing' ? 'Getting ready' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left`) : `${Math.max(1, Math.round(words / READ_WPM))} min`;
    const listen = () => {
        if (!canSpeak) { if (openVoices) { close(); openVoices(); } return; }
        if (listening) return;
        void speak(key, workspace, { who: 'kairo', text: flat.slice(0, spoken).join(' ') });
    };
    const title = atNoon(day).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    let n = -1;
    return createPortal(<div className={`h-reader ${look} s${size}${listening ? ' listening' : ''}`} role="dialog" aria-modal="true" aria-label={`${title}: the day’s reports`}>
        <div className="h-rd-top"><b>{title}</b><small>{reports === null ? '' : `From the day’s reports${spoken < flat.length && listening ? ' · KAIRO reads the first part' : ''}`}</small></div>
        <div className="h-rd-text" ref={text}>
            {reports !== null && !paras.length && <p className="h-rd-empty">Nothing was reported on this day.</p>}
            {paras.map((para, i) => <section key={i}><h3>{para.label}</h3><p>{para.sentences.map(s => { n++; return <span key={n} data-s={n} className={'h-rd-s' + (n === at ? ' now' : n < at ? ' read' : '')}>{s} </span>; })}</p></section>)}
        </div>
        <div className="h-rd-blur" aria-hidden="true" />
        <div className="h-rd-bar">
            <span className="h-rd-pill" aria-live="polite"><Clock size={18} aria-hidden="true" />{pill}</span>
            <div className="h-rd-seg" role="group" aria-label="Read or listen">
                <button type="button" aria-pressed={!listening} onClick={() => { if (listening) stopVoice(); }}>Read</button>
                <button type="button" aria-pressed={listening} onClick={listen} title={canSpeak ? 'KAIRO reads it aloud' : 'Set up voices first'} disabled={!flat.length}>Listen</button>
            </div>
            <button type="button" className="h-rd-round" onClick={() => setLook(l => l === 'paper' ? 'dark' : 'paper')} aria-label={look === 'paper' ? 'Dark page' : 'Paper page'}>{look === 'paper' ? <Moon size={20} /> : <Sun size={20} />}</button>
            <button type="button" className="h-rd-round tt" onClick={() => setSize(s => (s + 1) % 3)} aria-label="Text size">Tt</button>
        </div>
        <button type="button" className="h-rd-close" ref={closeBtn} onClick={close} aria-label="Close the reader"><ChevronDown size={26} /></button>
    </div>, document.body);
}
