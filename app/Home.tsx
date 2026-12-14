import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Glow } from './glow/parts';
import { api, overdue, type MorningStatus, type StudioState, type Task } from './model';
import type { Activity } from './Overview';
import { LivingHome } from './LivingHome';
import { useAutoRead } from './Voice';
import { NextDate, nextDate, nextStep } from './Dates';
import { addDays, choicesFrom, CloseDay, DayShelf, LiveBar, liveSession, MemoryCard, partOf, pickFor, Reader, RuleCard, StartWith, useNow, workDay, ymd, headline, unsavedLine, type DayReport, type DaySummary, type MemoryToday, type Rule, type Unsaved } from './HomeParts';

// Home (studio-os Phase 2): variation 1 "Briefing", chosen by the owner on 6 Dec (docs/concepts/home-os.html), grown
// into direction A "Today, by the clock" on 8 Dec (docs/concepts/home-features.html): below the sentence, Home changes
// with the time of day (morning: Start with; evening: Close the day), with the live session bar and the day folders.
// One sentence leads, then what needs you, unfinished work, the project that moved last, and the day on a line
// you can scrub. Everything comes from this workspace's data and event log; a part with nothing to show is left
// out, never shown empty. The sentence is put together from the data by the Studio itself, never by a model: on 8 Dec the
// local model's version added words that were not true ("critical work"), and the owner chose the plain one.

export type StudioEvent = { id: number; kind: string; at: string; actor: string; subject: string; project: string; payload: Record<string, string | number> };

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const words = (n: number) => n <= 10 ? NUM[n].toLowerCase() : String(n);
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clean = (s: string) => s.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();
const firstSentence = (s: string, max = 90) => { const t = clean(s); const m = t.match(/^[^.!?]+[.!?]?/); const one = (m ? m[0] : t).trim(); return one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one; };
const clock = (iso: string | Date) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const HOUR = 3600e3, DAY = 24 * HOUR;
function greeting() { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function when(iso: string) {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return d.getHours() < 12 ? 'this morning' : d.getHours() < 17 ? 'this afternoon' : 'this evening';
    if (d.toDateString() === y.toDateString()) return 'yesterday';
    return 'on ' + d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}
const startOfDay = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const AGENT: Record<string, string> = { 'claude-code': 'Claude', codex: 'Codex' };

/** Entries Naveen Studio writes for itself (the local model's own answers and briefings, every tool call) stay out of the day's story. */
const INTERNAL = new Set(['tool.used', 'ai.answer', 'briefing.created', 'voice.spoken']);
export const shown = (e: StudioEvent) => !INTERNAL.has(e.kind) && !(e.kind === 'day.pick' && e.payload.cleared) && !(e.kind === 'memory.daily' && e.payload.decision === 'undo');

/** What one event says, in words, for the replay line. */
export function eventWords(e: StudioEvent, name: (id: string) => string) {
    const who = name(e.project);
    if (e.kind === 'session.start') return { title: `${AGENT[e.actor] || 'Agent'} session started`, line: who };
    if (e.kind === 'session.end') return { title: 'Session ended', line: who };
    if (e.kind === 'turn.end') return { title: `${AGENT[e.actor] || 'Agent'} finished a reply`, line: who };
    if (e.kind === 'tool.used') return { title: e.payload.skill ? `Used the ${e.payload.skill} skill` : `Used ${e.payload.tool || 'a tool'}`, line: who };
    if (e.kind === 'report.received') return { title: 'Report', line: [who, e.subject && `“${firstSentence(e.subject, 70)}”`].filter(Boolean).join(' · ') };
    if (e.kind === 'morning.pull') return { title: 'Pulled from GitHub', line: [who, e.subject].filter(Boolean).join(' · ') };
    if (e.kind === 'morning.merge') return { title: 'Merged from GitHub', line: [who, e.subject].filter(Boolean).join(' · ') };
    if (e.kind === 'morning.skip') return { title: 'Skipped today', line: who };
    if (e.kind === 'day.summary') return { title: 'Day summary', line: e.subject || '' };
    if (e.kind === 'memory.daily') return { title: ({ keep: 'Kept a memory', drop: 'Dropped a memory', later: 'Left a memory for later' } as Record<string, string>)[String(e.payload.decision)] || 'Memory', line: e.subject ? `“${firstSentence(e.subject, 70)}”` : who };
    if (e.kind.startsWith('learning.')) return { title: ({ active: 'Learned a rule', repeat: 'Heard a rule again', waiting: 'A rule waits for you', kept: 'Kept a rule', changed: 'Changed a rule', archived: 'Removed a rule' } as Record<string, string>)[e.kind.slice(9)] || 'Rule', line: [e.subject && `“${firstSentence(e.subject.replace(/^(Approved|Rejected):\s*/, ''), 70)}”`, who].filter(Boolean).join(' · ') };
    if (e.kind === 'day.pick') return { title: 'Chose what to start with', line: [e.subject && `“${e.subject}”`, who].filter(Boolean).join(' · ') };
    return { title: e.subject || e.kind, line: who };
}

type Mark = { at: number; to?: number; kind: 's' | 'r' | 'm' | 'a'; title: string; line: string };
/** The day's events as marks: agent sessions become bars from first to last event; tool use counts into them. */
function marks(events: StudioEvent[], name: (id: string) => string): Mark[] {
    const sessions = new Map<string, StudioEvent[]>(), out: Mark[] = [];
    for (const e of events) {
        const sid = typeof e.payload.session === 'string' && e.actor in AGENT ? e.actor + ':' + e.payload.session : '';
        if (sid) { (sessions.get(sid) || sessions.set(sid, []).get(sid)!).push(e); continue; }
        if (!shown(e)) continue;
        const w = eventWords(e, name);
        out.push({ at: Date.parse(e.at), kind: e.kind === 'report.received' ? 'r' : e.kind.startsWith('morning.') ? 'm' : 'a', title: w.title, line: w.line });
    }
    for (const list of sessions.values()) {
        const times = list.map(e => Date.parse(e.at)).sort((a, b) => a - b), first = list.find(e => Date.parse(e.at) === times[0])!;
        const skills = new Set(list.filter(e => e.payload.skill).map(e => e.payload.skill)), mins = Math.max(1, Math.round((times.at(-1)! - times[0]) / 60000));
        out.push({ at: times[0], to: times.at(-1), kind: 's', title: `${clock(new Date(times[0]))} · ${AGENT[first.actor] || 'Agent'} session`, line: [name(first.project), `${mins} min`, skills.size ? count(skills.size, 'skill') : ''].filter(Boolean).join(' · ') });
    }
    return out.sort((a, b) => a.at - b.at);
}

/** One day on a line you can drag, click or step through with the arrow keys. */
export function DayTrack({ day, events, name, title, aside }: { day: Date; events: StudioEvent[]; name: (id: string) => string; title: string; aside?: ReactNode }) {
    const list = useMemo(() => marks(events, name), [events, name]);
    const start = day.getTime();
    const hours = list.length ? [Math.min(8, Math.floor((list[0].at - start) / HOUR)), Math.max(20, Math.ceil(((list.at(-1)!.to || list.at(-1)!.at) - start) / HOUR))] : [8, 20];
    const [from, to] = [Math.max(0, hours[0]), Math.min(24, hours[1])];
    const pct = (t: number) => Math.max(0, Math.min(100, ((t - start) / HOUR - from) / (to - from) * 100));
    const [at, setAt] = useState<number | null>(null);
    useEffect(() => { setAt(null); }, [day.getTime()]);
    const head = at ?? (list.length ? list.at(-1)!.at : start + from * HOUR);
    const near = list.length ? list.reduce((a, m) => Math.abs((m.to ? (m.at + m.to) / 2 : m.at) - head) < Math.abs((a.to ? (a.at + a.to) / 2 : a.at) - head) ? m : a) : null;
    const track = useRef<HTMLDivElement>(null);
    const fromX = (x: number) => { const r = track.current!.getBoundingClientRect(); return start + (from + (x - r.left) / r.width * (to - from)) * HOUR; };
    const key = (e: ReactKeyboardEvent) => {
        if (!list.length || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
        e.preventDefault(); e.stopPropagation();
        const i = near ? list.indexOf(near) : 0, next = list[Math.max(0, Math.min(list.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))];
        setAt(next.to ? (next.at + next.to) / 2 : next.at);
    };
    const ticks = [from, from + (to - from) / 4, from + (to - from) / 2, from + 3 * (to - from) / 4, to].map(h => Math.round(h));
    return <div className="h-rp">
        <div className="h-rp-top">
            <div className="h-rp-read" aria-live="polite">{near ? <><b>{near.kind === 's' ? near.title : `${clock(new Date(near.at))} · ${near.title}`}</b><span>{near.line}</span></> : <><b>{title}</b><span>Nothing happened.</span></>}</div>
            {aside}
        </div>
        <div className={'h-track' + (at !== null ? ' moved' : '')} ref={track} role="slider" tabIndex={0} aria-label={`${title}: step through what happened`}
            aria-valuemin={from} aria-valuemax={to} aria-valuenow={Math.round((head - start) / HOUR * 10) / 10} aria-valuetext={near ? near.title : 'Nothing happened'}
            onKeyDown={key}
            onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.classList.add('drag'); setAt(fromX(e.clientX)); }}
            onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setAt(fromX(e.clientX)); }}
            onPointerUp={e => e.currentTarget.classList.remove('drag')}>
            {list.map((m, i) => m.kind === 's'
                ? <i key={i} className="h-ev s" style={{ left: pct(m.at) + '%', width: Math.max(1.2, pct(m.to!) - pct(m.at)) + '%' }} />
                : <i key={i} className={'h-ev ' + m.kind} style={{ left: pct(m.at) + '%' }} />)}
            <i className="h-ph" style={{ left: pct(head) + '%' }} />
            <div className="h-ticks">{ticks.map((h, i) => <span key={i}>{h}</span>)}</div>
        </div>
    </div>;
}

function WeekBars({ events, end }: { events: StudioEvent[]; end: Date }) {
    const days = [...Array(7)].map((_, i) => { const d = startOfDay(end); d.setDate(d.getDate() - 6 + i); return d; });
    const n = days.map(d => events.filter(e => shown(e) && Date.parse(e.at) >= d.getTime() && Date.parse(e.at) < d.getTime() + DAY).length);
    const max = Math.max(1, ...n);
    return <div className="h-week" role="img" aria-label={`This week: ${n.reduce((a, b) => a + b, 0)} events`}>{days.map((d, i) => <div key={i} className={i === 6 ? 'on' : ''}>
        <i style={{ height: 6 + n[i] / max * 52 }} /><span>{d.toLocaleDateString(undefined, { weekday: 'narrow' })}</span></div>)}</div>;
}

export function Home({ ask, workspace, data, openProject, openInbox, openTasks, openMorning, openGuide, openReplay, openAutomations, openMemory, openSkills, openVoices, refresh }: {
    ask: () => void; workspace: string; data: StudioState; openAutomations: () => void; openMemory: () => void; openSkills: () => void; openVoices?: () => void;
    openProject: (id: string) => void; openInbox: () => void; openTasks: () => void; openMorning: () => void; openGuide: () => void; openReplay: (day?: string) => void;
    refresh?: () => Promise<void> | void;
}) {
    // Direction A: the clock decides the part of the day; until 5 am it is still the evening before.
    const now = useNow();
    const part = partOf(now), wd = workDay(now), wdKey = ymd(wd), nextKey = ymd(addDays(wd, 1));
    const [activity, setActivity] = useState<Activity | null>(null);
    const [morning, setMorning] = useState<MorningStatus | null>(null);
    const [mode, setMode] = useState<'day' | 'week'>('day');
    // This week's events, then new ones as they happen (server-sent, this workspace only).
    const [events, setEvents] = useState<StudioEvent[]>([]);
    useEffect(() => {
        let alive = true;
        const since = startOfDay(new Date(Date.now() - 6 * DAY)).toISOString();
        api(`/w/${workspace}/events?limit=1000&since=${encodeURIComponent(since)}`).then((list: StudioEvent[]) => alive && setEvents(list)).catch(() => { });
        const stream = typeof EventSource === 'function' ? new EventSource(`/api/w/${workspace}/events/stream`) : null;
        stream?.addEventListener('studio', ev => { const e: StudioEvent = JSON.parse((ev as MessageEvent).data); setEvents(list => [e, ...list.filter(x => x.id !== e.id)]); });
        return () => { alive = false; stream?.close(); };
    }, [workspace]);
    const stamp = data.drawer.map(s => s.reported).sort().at(-1) || '';
    useEffect(() => { let alive = true; api(`/w/${workspace}/activity?days=30`).then(a => alive && setActivity(a)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    useEffect(() => { let alive = true; api('/morning').then(m => alive && setMorning(m)).catch(() => { }); return () => { alive = false; }; }, [stamp]);
    // Things the engine is waiting on you for (a job that stopped after three failures).
    const [asks, setAsks] = useState<{ id: string; subject: string; payload: { error?: string } }[]>([]);
    useEffect(() => { let alive = true; api(`/approvals?workspace=${workspace}`).then(a => alive && setAsks(a)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    // Skill proposals waiting for your tests and yes (Phase 7).
    const [proposals, setProposals] = useState(0);
    useEffect(() => { let alive = true; api(`/w/${workspace}/proposals/summary`).then(s => alive && setProposals(s.open)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    // Memory suggestions waiting for your yes (Phase 4).
    const [waiting, setWaiting] = useState(0);
    useEffect(() => { let alive = true; api(`/w/${workspace}/memory/summary`).then(s => alive && setWaiting(s.waiting)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    const name = useMemo(() => { const m = new Map(data.projects.map(p => [p.id, p.name])); return (id: string) => m.get(id) || ''; }, [data.projects]);

    // Needs you: things only the owner can do, most time-sensitive first; each row has one action.
    // `say` is the same thing in words for the sentence on top ("First: …"); `unsaved` rows (not committed or not pushed)
    // move into Close the day in the evening, but they still count in the sentence.
    const scopedFolders = morning?.check?.folders.filter(f => f.project && name(f.project)) || [];
    const pendingFolders = scopedFolders.filter(f => f.status === 'ok' && (f.behind || 0) > 0 &&
        (!morning?.decisions[f.id] || morning.decisions[f.id].upstreamHead !== f.upstreamHead)).length;
    const needs = useMemo(() => {
        const rows: { key: string; ini: string; title: string; line: string; say: string; action: string; run: () => void; unsaved?: boolean }[] = [];
        for (const a of asks) rows.push({ key: 'ask' + a.id, ini: '!', title: a.subject, line: a.payload.error || 'Waiting for you in Automations', say: `${clean(a.subject).replace(/[.!?]+$/, '')} is waiting for you in Automations`, action: 'Open', run: openAutomations });
        if (morning && pendingFolders > 0) rows.push({ key: 'morning', ini: '↓', title: `Decide on ${count(pendingFolders, 'folder')}`, line: 'GitHub has new work · nothing changes until you choose', say: pendingFolders === 1 ? 'one GitHub folder has new work to decide on in Morning Pull' : `${words(pendingFolders)} GitHub folders have new work to decide on in Morning Pull`, action: 'Decide', run: openMorning });
        for (const s of [...data.drawer].sort((a, b) => (b.unpushed ?? 0) - (a.unpushed ?? 0) || b.dirty - a.dirty)) {
            const n = name(s.project); if (!n) continue;
            if ((s.unpushed ?? 0) > 0) rows.push({ key: 'push' + s.project, ini: n[0], title: `Push ${count(s.unpushed!, 'commit')}`, line: `${n} · not on GitHub yet${s.dirty ? ` · ${count(s.dirty, 'file')} not committed` : ''}`, say: `${n} has ${words(s.unpushed!)} commit${s.unpushed === 1 ? '' : 's'} not on GitHub`, action: 'Open', run: () => openProject(s.project), unsaved: true });
            else if (s.dirty > 0) rows.push({ key: 'dirty' + s.project, ini: n[0], title: `Commit ${count(s.dirty, 'file')}`, line: `${n} · changed but not committed`, say: `${n} has ${words(s.dirty)} file${s.dirty === 1 ? '' : 's'} not committed`, action: 'Open', run: () => openProject(s.project), unsaved: true });
        }
        if (data.inbox.length) rows.push({ key: 'inbox', ini: data.inbox.length > 9 ? '9+' : String(data.inbox.length), title: data.inbox.length === 1 ? 'File a new folder' : `File ${data.inbox.length} new folders`, line: data.inbox.slice(0, 3).map(i => i.name).join(', ') + ' · waiting in the Inbox', say: data.inbox.length === 1 ? 'one new folder waits in the Inbox' : `${words(data.inbox.length)} new folders wait in the Inbox`, action: 'Inbox', run: openInbox });
        if (waiting > 0) rows.push({ key: 'memory', ini: waiting > 9 ? '9+' : String(waiting), title: `Review ${count(waiting, 'memory suggestion')}`, line: 'From Claude’s notes and handoff notes · nothing is kept without your yes', say: waiting === 1 ? 'one memory suggestion waits for your yes or no' : `${words(waiting)} memory suggestions wait for your yes or no`, action: 'Review', run: openMemory });
        if (proposals > 0) rows.push({ key: 'proposals', ini: String(proposals), title: proposals === 1 ? 'A skill change to test' : `${proposals} skill changes to test`, line: 'From corrections you made again and again · nothing changes without your yes', say: proposals === 1 ? 'one skill change waits to be tested' : `${words(proposals)} skill changes wait to be tested`, action: 'Review', run: openSkills });
        const late = data.tasks.filter(t => overdue(t.due, t.status));
        if (late.length) rows.push({ key: 'late', ini: '!', title: late.length === 1 ? 'One task is overdue' : `${late.length} tasks are overdue`, line: late.slice(0, 2).map(t => t.title).join(' · '), say: late.length === 1 ? `the task “${clean(late[0].title)}” is overdue` : `${words(late.length)} tasks are overdue`, action: 'Tasks', run: openTasks });
        return rows;
    }, [data, pendingFolders, name, asks, waiting, proposals, wdKey]);


    // The project that moved last, with its real screenshot when it has one.
    const latest = useMemo(() => {
        const recent = (activity?.recent || []).filter(r => name(r.project));
        const r = recent.find(x => data.drawer.find(s => s.project === x.project)?.screenshot) || recent[0];
        if (!r) return null;
        return { ...r, shot: data.drawer.find(s => s.project === r.project)?.screenshot || r.screenshot || '' };
    }, [activity, data.drawer, name]);

    // Unfinished work: where the owner last worked (agent sessions, reports) or left changes, newest first.
    const continues = useMemo(() => {
        const lastAgent = new Map<string, StudioEvent>();
        for (const e of events) if (e.actor in AGENT && e.project && (!lastAgent.has(e.project) || e.at > lastAgent.get(e.project)!.at)) lastAgent.set(e.project, e);
        return data.projects.map(p => {
            const s = data.drawer.find(x => x.project === p.id), agent = lastAgent.get(p.id);
            const last = [agent?.at || '', s?.reported || ''].sort().at(-1) || '';
            const line = s && s.dirty > 0 ? `${count(s.dirty, 'file')} not committed` : s && (s.unpushed ?? 0) > 0 ? `${count(s.unpushed!, 'commit')} to push` : 'Everything committed';
            const small = agent ? `${AGENT[agent.actor]} session ${clock(agent.at)} ${when(agent.at)}` : last ? `Reported ${when(last)}` : '';
            return { id: p.id, name: p.name, last, line, small, dirty: s?.dirty || 0 };
        }).filter(c => c.last && (Date.now() - Date.parse(c.last) < 3 * DAY || c.dirty > 0)).sort((a, b) => b.last.localeCompare(a.last)).slice(0, 3);
    }, [data, events]);

    // Your days: one folder per day with reports; the reader opens one day's reports in full.
    const [days, setDays] = useState<DaySummary[]>([]);
    useEffect(() => { let alive = true; api(`/w/${workspace}/days?n=8`).then(d => alive && setDays(d)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    const readDay = part === 'morning' ? ymd(addDays(wd, -1)) : wdKey;
    const [edition, setEdition] = useState<{ day: string; reports: DayReport[]; failed: boolean } | null>(null);
    useEffect(() => {
        let alive = true;
        api(`/w/${workspace}/days/${readDay}`).then(reports => {
            if (alive) setEdition({ day: readDay, reports, failed: false });
        }).catch(() => { if (alive) setEdition({ day: readDay, reports: [], failed: true }); });
        return () => { alive = false; };
    }, [workspace, stamp, readDay]);
    const workReports = edition?.day === readDay ? edition.reports : null;
    const [reader, setReader] = useState<{ day: string; reports: DayReport[] | null } | null>(null);
    const openReader = (day: string) => {
        setReader({ day, reports: null });
        api(`/w/${workspace}/days/${day}`).then((r: DayReport[]) => setReader(x => x && x.day === day ? { day, reports: r } : x)).catch(() => setReader(x => x && x.day === day ? { day, reports: [] } : x));
    };
    // Live now: a Claude or Codex session running in this workspace, or one that ended a moment ago.
    const live = useMemo(() => liveSession(events, now.getTime()), [events, now]);

    // Close the day (evening) saves one thing for the next day; Start with shows it until it is done or skipped.
    const tonight = pickFor(events, nextKey), todays = pickFor(events, wdKey);
    const record = async (text: string, task: string, day: string) => {
        const e: StudioEvent = await api(`/w/${workspace}/tomorrow`, { text, task, day });
        setEvents(list => [e, ...list.filter(x => x.id !== e.id)]);
    };
    const pickTask = todays?.task ? data.tasks.find(t => t.id === todays.task) || null : null;
    const setTask = async (t: Task, status: string) => { await api(`/w/${workspace}/projects/${t.project}/tasks/${t.id}`, { status }, 'PATCH'); await refresh?.(); };
    const unsaved: Unsaved[] = data.drawer.filter(s => name(s.project) && (s.dirty > 0 || (s.unpushed ?? 0) > 0)).map(s => ({
        project: s.project, name: name(s.project),
        line: unsavedLine(s.dirty, s.unpushed ?? 0)
    }));
    const doneToday = [...new Set((workReports || []).map(r => headline(r.summary)).filter(Boolean))].slice(-4);

    // Daytime (12–18): the newest rule learned from your words, and one waiting memory a day.
    const [rule, setRule] = useState<Rule | null>(null);
    const [memToday, setMemToday] = useState<MemoryToday | null>(null);
    useEffect(() => {
        if (part !== 'day') return;
        let alive = true;
        api(`/w/${workspace}/home/rule`).then(r => alive && setRule(r.rule)).catch(() => { });
        api(`/w/${workspace}/home/memory`).then(m => alive && setMemToday(m)).catch(() => { });
        return () => { alive = false; };
    }, [workspace, stamp, part]);
    const answerRule = async (action: string, text?: string) => { const r = await api(`/w/${workspace}/home/rule`, { id: rule!.id, action, text }); setRule(r.rule); };
    const answerMemory = async (id: string, decision: string) => { setMemToday(await api(`/w/${workspace}/home/memory`, { id, decision })); api(`/w/${workspace}/memory/summary`).then(s => setWaiting(s.waiting)).catch(() => { }); };
    const oneMore = async () => setMemToday(await api(`/w/${workspace}/home/memory?more=1`));
    const memoryCard = part === 'day' && !!memToday && !!(memToday.memory || memToday.answered);

    // Next date: the nearest date on a project or task in the next two weeks, all day long. Counted on the calendar
    // (not the work day), the same way a task becomes overdue.
    const calKey = ymd(now);
    const nd = useMemo(() => nextDate(data.projects, data.tasks, calKey), [data.projects, data.tasks, calKey]);
    const ndTask = nd?.kind === 'task' ? data.tasks.find(t => t.id === nd.id) || null : null;
    const ndSetDue = async (due: string) => {
        if (!nd) return;
        await api(nd.kind === 'project' ? `/w/${workspace}/projects/${nd.id}` : `/w/${workspace}/projects/${nd.project}/tasks/${nd.id}`, { due }, 'PATCH');
        await refresh?.();
    };

    // The day to replay: today once something happened today, otherwise yesterday.
    const today = startOfDay(new Date()), yesterday = new Date(today.getTime() - DAY);
    const replayDay = events.some(e => Date.parse(e.at) >= today.getTime() && shown(e)) ? today : yesterday;
    const dayEvents = events.filter(e => Date.parse(e.at) >= replayDay.getTime() && Date.parse(e.at) < replayDay.getTime() + DAY);
    const dayTitle = replayDay === today ? 'Today' : 'Yesterday';

    // The sentence, from the data.
    const n = needs.length;
    // In the evening the not committed or pushed rows are in Close the day; in the daytime the memory card replaces its row.
    const rowsShown = needs.filter(r => !(part === 'evening' && r.unsaved) && !(memoryCard && r.key === 'memory'));
    const first = !data.projects.length;
    const moved = latest && Date.now() - Date.parse(latest.created) < 2 * DAY ? latest : null;
    // One plain sentence from the same list as the rows: how many, then the first one in words. Nothing is made up.
    const lead = n === 1 ? <><em>One thing</em> needs you: {needs[0].say}.</>
        : n > 1 ? <><em>{n <= 10 ? `${NUM[n]} things` : `${n} things`}</em> need you. First: {needs[0].say}.</>
        : moved ? <>Nothing needs you. {name(moved.project)} reported {when(moved.created)}.</> : <>Nothing needs you.</>;
    const since = Date.now() - DAY;
    const reports24 = events.filter(e => e.kind === 'report.received' && Date.parse(e.at) >= since).length;
    const sessions24 = new Set(events.filter(e => e.actor in AGENT && Date.parse(e.at) >= since).map(e => e.actor + e.payload.session)).size;
    const checked = scopedFolders.length && morning?.check && morning.check.day === morning.day;
    const sources = [reports24 ? count(reports24, 'report') : '', sessions24 ? count(sessions24, 'agent session') : '', checked ? 'this morning’s check' : ''].filter(Boolean);
    const list = sources.length > 1 ? sources.slice(0, -1).join(', ') + ' and ' + sources.at(-1) : sources[0];
    // KAIRO reads the sentence exactly as it is on the screen (Phase 6a voices); by itself only if switched on in Settings.
    const statement = useRef<HTMLHeadingElement>(null);
    const spoken = () => [...(statement.current?.children || [])].map(c => c.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
    useAutoRead(workspace, spoken, !first);
    const source = sources.length ? `From ${list}` : 'From this workspace’s projects and tasks';
    const dateTag = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + clock(new Date());

    const contRow = continues.length > 0 && <section className="h-sec" aria-label="Continue">
        <div className="h-cap">Continue <small>{count(continues.length, 'project')}</small></div>
        <div className="h-conts">{continues.map(c => <button key={c.id} className="h-cont" onClick={() => openProject(c.id)}>
            <span className="h-cont-h"><span className="h-av sm">{c.name[0]}</span>{c.name}</span>
            <span className="h-cont-p">{c.line}</span><small>{c.small}</small><span className="h-go">Resume <ArrowRight size={15} /></span>
        </button>)}</div>
    </section>;
    const replay = events.length > 0 && <section className="h-sec" aria-label="Replay">
        {mode === 'day'
            ? <DayTrack day={replayDay} events={dayEvents} name={name} title={dayTitle} aside={<ReplayToggle mode={mode} setMode={setMode} />} />
            : <div className="h-rp"><div className="h-rp-top"><div className="h-rp-read"><b>This week</b><span>{count(events.filter(shown).length, 'event')} in {data.projects.length ? 'this workspace' : 'here'}</span></div><ReplayToggle mode={mode} setMode={setMode} /></div><WeekBars events={events} end={today} /></div>}
        <button className="h-link" onClick={() => openReplay(ymd(replayDay))}>The whole day <ChevronRight size={15} /></button>
    </section>;

    return <div className="h-home">
        <div className="h-light" aria-hidden="true"><Glow scene={first || part === 'morning' ? 0 : part === 'day' ? 2 : 3} /></div>
        <div className="h-wrap">
            {live && <LiveBar live={live} now={now} name={name} openProject={openProject} />}
            {!first && <LivingHome part={part} data={data} workspace={workspace} today={calKey} date={dateTag} greeting={greeting()}
                fallback={lead} source={source} statement={statement} spoken={spoken} reports={workReports} reportDay={readDay} filed={days.find(d => d.day === readDay)?.reports || 0}
                failed={edition?.day === readDay && edition.failed} ask={ask} project={openProject} voices={openVoices}
                read={() => openReader(readDay)} pick={part === 'evening' ? tonight?.text : pickTask?.status !== 'Done' ? todays?.text : undefined} />}
            <div className="h-grid">
                <div className="h-left">
                    {first && <><span className="g-tag">{dateTag}</span>
                        <h1 className="g-statement h-statement" ref={statement}><span className="l1">{greeting()}.</span><span className="l2">Link a project folder and your studio <em>fills itself</em>.</span></h1></>}
                    {!first && part !== 'evening' && todays && pickTask?.status !== 'Done' && <StartWith pick={todays} task={pickTask} projectName={pickTask ? name(pickTask.project) : ''} now={now}
                        start={async () => { if (pickTask) { await setTask(pickTask, 'In progress'); openProject(pickTask.project); } }}
                        finish={async () => { if (pickTask) await setTask(pickTask, 'Done'); await record('', '', wdKey); }}
                        skip={() => record('', '', wdKey)} />}
                    {!first && part === 'evening' && <CloseDay key={tonight ? 'saved' : 'open'} done={doneToday} unsaved={unsaved} choices={choicesFrom(data.tasks)} pick={tonight}
                        save={(text, task) => record(text, task, nextKey)} openProject={openProject} />}
                    {first && <><div className="h-first"><button className="h-pill white" onClick={openGuide}>See how</button></div>
                        <p className="h-hint">Run the end-of-day report in a project folder, then choose its project in the Inbox. Reports, agent sessions and the morning check then appear here by themselves.</p></>}
                    {rowsShown.length > 0 && <div className="h-rows" role="list" aria-label="Needs you">{rowsShown.slice(0, 4).map((r, i) => <div className="h-row" role="listitem" key={r.key}>
                        <span className="h-av" aria-hidden="true">{r.ini}</span><span className="h-row-t"><b>{r.title}</b><span>{r.line}</span></span>
                        <button className={'h-pill' + (i === 0 ? ' primary' : '')} onClick={r.run} aria-label={`${r.action}: ${r.title}`}>{r.action}</button>
                    </div>)}{rowsShown.length > 4 && <p className="h-more">And {count(rowsShown.length - 4, 'more thing')} in Projects and Tasks.</p>}</div>}
                    {!first && nd && <NextDate key={nd.kind + nd.id} workspace={workspace} item={nd} from={calKey} projectName={name(nd.project)} step={nd.kind === 'project' ? nextStep(data.tasks, nd.id) : null}
                        summary={data.drawer.find(s => s.project === nd.project)} setDue={ndSetDue} setStatus={async st => { if (ndTask) await setTask(ndTask, st); }} openProject={() => openProject(nd.project)} />}
                    {!first && part === 'day' && rule && <RuleCard rule={rule} now={now} answer={answerRule} />}
                    {!first && memoryCard && <MemoryCard today={memToday!} answer={answerMemory} more={oneMore} openAll={openMemory} />}
                    <div className="h-only-phone">{contRow}</div>
                </div>
                {!first && <div className="h-right">
                    <DayShelf workspace={workspace} days={days} now={now} open={day => openReplay(day)} openAll={() => openReplay()} />
                    {replay}
                </div>}
            </div>
            <div className="h-only-wide">{contRow}</div>
        </div>
        {reader && <Reader workspace={workspace} day={reader.day} reports={reader.reports} name={name} onClose={() => setReader(null)} openVoices={openVoices} />}
    </div>;
}

function ReplayToggle({ mode, setMode }: { mode: 'day' | 'week'; setMode: (m: 'day' | 'week') => void }) {
    return <div className="h-mini" role="group" aria-label="Replay range">
        <button aria-pressed={mode === 'day'} onClick={() => setMode('day')}>Day</button>
        <button aria-pressed={mode === 'week'} onClick={() => setMode('week')}>Week</button>
    </div>;
}

/** Replay page: any day on the line, the day's events in order, then the charts that used to be Overview. */
export function ReplayDay({ workspace, data, start }: { workspace: string; data: StudioState; start?: string }) {
    // `start` (YYYY-MM-DD) opens the day a Home folder was pressed on; otherwise today.
    const [day, setDay] = useState(() => start && /^\d{4}-\d{2}-\d{2}$/.test(start) ? startOfDay(new Date(start + 'T12:00:00')) : startOfDay(new Date()));
    const [events, setEvents] = useState<StudioEvent[]>([]);
    const name = useMemo(() => { const m = new Map(data.projects.map(p => [p.id, p.name])); return (id: string) => m.get(id) || ''; }, [data.projects]);
    useEffect(() => {
        let alive = true;
        api(`/w/${workspace}/events?limit=1000&since=${encodeURIComponent(day.toISOString())}&until=${encodeURIComponent(new Date(day.getTime() + DAY).toISOString())}`).then(e => alive && setEvents(e)).catch(() => { });
        return () => { alive = false; };
    }, [workspace, day.getTime(), data.drawer.length]);
    const isToday = day.getTime() === startOfDay(new Date()).getTime();
    const title = isToday ? 'Today' : day.getTime() === startOfDay(new Date()).getTime() - DAY ? 'Yesterday' : day.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
    const list = events.filter(shown).slice().reverse();
    const [story, setStory] = useState<{ text: string; day: number; busy?: boolean } | null>(null);
    const tell = () => { setStory({ text: '', day: day.getTime(), busy: true }); api(`/w/${workspace}/replay/story`, { day: day.toISOString() }).then(r => setStory({ text: r.text, day: day.getTime() })).catch(e => setStory({ text: String(e.message || e), day: day.getTime() })); };
    const step = (d: number) => setDay(x => { const y = new Date(x); y.setDate(y.getDate() + d); return startOfDay(y); });
    return <section className="h-replay-page">
        <div className="h-day-nav">
            <button className="g-circle" onClick={() => step(-1)} aria-label="Previous day"><ChevronLeft size={20} /></button>
            <h2>{title}</h2>
            <button className="g-circle" onClick={() => step(1)} disabled={isToday} aria-label="Next day"><ChevronRight size={20} /></button>
        </div>
        <DayTrack day={day} events={events} name={name} title={title} />
        {list.length > 0 && <div className="h-story">{story?.day === day.getTime() ? <p aria-live="polite">{story.busy ? 'Writing the day on this Mac…' : story.text}</p> : null}
            {(!story || story.day !== day.getTime()) && <button className="h-link" onClick={tell}>Tell the day <ChevronRight size={15} /></button>}</div>}
        {list.length > 0 ? <ul className="h-day-list">{list.map(e => { const w = eventWords(e, name); return <li key={e.id}><span>{clock(e.at)}</span><b>{w.title}</b><small>{w.line}</small></li>; })}</ul>
            : <p className="muted">Nothing was recorded on this day.</p>}
    </section>;
}
