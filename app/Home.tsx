import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { Glow } from './glow/parts';
import { api, asset, overdue, type MorningStatus, type StudioState } from './model';
import type { Activity } from './Overview';
import { Listen, useAutoRead } from './Voice';

// Home (studio-os Phase 2): variation 1 "Briefing", chosen by the owner on 6 Dec (docs/concepts/home-os.html).
// One sentence leads, then what needs you, unfinished work, the project that moved last, and the day on a line
// you can scrub. Everything comes from this workspace's data and event log; a part with nothing to show is left
// out, never shown empty. The sentence is put together from the data, not written by a model (that is Phase 5).

export type StudioEvent = { id: number; kind: string; at: string; actor: string; subject: string; project: string; payload: Record<string, string | number> };

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const count = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const clean = (s: string) => s.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();
const firstSentence = (s: string, max = 90) => { const t = clean(s); const m = t.match(/^[^.!?]+[.!?]?/); const one = (m ? m[0] : t).trim(); return one.length > max ? one.slice(0, max - 1).trimEnd() + '…' : one; };
const clock = (iso: string | Date) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const HOUR = 3600e3, DAY = 24 * HOUR;
function greeting() { const h = new Date().getHours(); return h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; }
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
export const shown = (e: StudioEvent) => !INTERNAL.has(e.kind);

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

export function Home({ workspace, data, openProject, openInbox, openTasks, openMorning, openGuide, openReplay, openAutomations, openMemory, openSkills, openVoices }: {
    workspace: string; data: StudioState; openAutomations: () => void; openMemory: () => void; openSkills: () => void; openVoices?: () => void;
    openProject: (id: string) => void; openInbox: () => void; openTasks: () => void; openMorning: () => void; openGuide: () => void; openReplay: () => void;
}) {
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
        stream?.addEventListener('studio', ev => { const e: StudioEvent = JSON.parse((ev as MessageEvent).data); if (e.kind === 'briefing.created') loadBrief(); setEvents(list => [e, ...list.filter(x => x.id !== e.id)]); });
        return () => { alive = false; stream?.close(); };
    }, [workspace]);
    const stamp = data.drawer.map(s => s.reported).sort().at(-1) || '';
    useEffect(() => { let alive = true; api(`/w/${workspace}/activity?days=30`).then(a => alive && setActivity(a)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    useEffect(() => { let alive = true; api('/morning').then(m => alive && setMorning(m)).catch(() => { }); return () => { alive = false; }; }, [stamp]);
    // Things the engine is waiting on you for (a job that stopped after three failures).
    const [asks, setAsks] = useState<{ id: string; subject: string; payload: { error?: string } }[]>([]);
    useEffect(() => { let alive = true; api(`/approvals?workspace=${workspace}`).then(a => alive && setAsks(a)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    // The sentence written by the local model, when there is one for today's facts (Phase 5); otherwise the plain one.
    const [brief, setBrief] = useState<{ text: string; pending: boolean; skipped: string } | null>(null);
    const loadBrief = () => api(`/w/${workspace}/briefing`).then(setBrief).catch(() => { });
    // Skill proposals waiting for your tests and yes (Phase 7).
    const [proposals, setProposals] = useState(0);
    useEffect(() => { let alive = true; api(`/w/${workspace}/proposals/summary`).then(s => alive && setProposals(s.open)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    // Memory suggestions waiting for your yes (Phase 4).
    const [waiting, setWaiting] = useState(0);
    useEffect(() => { let alive = true; api(`/w/${workspace}/memory/summary`).then(s => alive && setWaiting(s.waiting)).catch(() => { }); return () => { alive = false; }; }, [workspace, stamp]);
    const name = useMemo(() => { const m = new Map(data.projects.map(p => [p.id, p.name])); return (id: string) => m.get(id) || ''; }, [data.projects]);

    // Needs you: things only the owner can do, most time-sensitive first; each row has one action.
    const needs = useMemo(() => {
        const rows: { key: string; ini: string; title: string; line: string; action: string; run: () => void }[] = [];
        for (const a of asks) rows.push({ key: 'ask' + a.id, ini: '!', title: a.subject, line: a.payload.error || 'Waiting for you in Automations', action: 'Open', run: openAutomations });
        if (morning && morning.pending > 0) rows.push({ key: 'morning', ini: '↓', title: `Decide on ${count(morning.pending, 'folder')}`, line: 'GitHub has new work · nothing changes until you choose', action: 'Decide', run: openMorning });
        for (const s of [...data.drawer].sort((a, b) => (b.unpushed ?? 0) - (a.unpushed ?? 0) || b.dirty - a.dirty)) {
            const n = name(s.project); if (!n) continue;
            if ((s.unpushed ?? 0) > 0) rows.push({ key: 'push' + s.project, ini: n[0], title: `Push ${count(s.unpushed!, 'commit')}`, line: `${n} · not on GitHub yet${s.dirty ? ` · ${count(s.dirty, 'file')} not committed` : ''}`, action: 'Open', run: () => openProject(s.project) });
            else if (s.dirty > 0) rows.push({ key: 'dirty' + s.project, ini: n[0], title: `Commit ${count(s.dirty, 'file')}`, line: `${n} · changed but not committed`, action: 'Open', run: () => openProject(s.project) });
        }
        if (data.inbox.length) rows.push({ key: 'inbox', ini: data.inbox.length > 9 ? '9+' : String(data.inbox.length), title: data.inbox.length === 1 ? 'File a new folder' : `File ${data.inbox.length} new folders`, line: data.inbox.slice(0, 3).map(i => i.name).join(', ') + ' · waiting in the Inbox', action: 'Inbox', run: openInbox });
        if (waiting > 0) rows.push({ key: 'memory', ini: waiting > 9 ? '9+' : String(waiting), title: `Review ${count(waiting, 'memory suggestion')}`, line: 'From Claude’s notes and handoff notes · nothing is kept without your yes', action: 'Review', run: openMemory });
        if (proposals > 0) rows.push({ key: 'proposals', ini: String(proposals), title: proposals === 1 ? 'A skill change to test' : `${proposals} skill changes to test`, line: 'From corrections you made again and again · nothing changes without your yes', action: 'Review', run: openSkills });
        const late = data.tasks.filter(t => overdue(t.due, t.status));
        if (late.length) rows.push({ key: 'late', ini: '!', title: late.length === 1 ? 'One task is overdue' : `${late.length} tasks are overdue`, line: late.slice(0, 2).map(t => t.title).join(' · '), action: 'Tasks', run: openTasks });
        return rows;
    }, [data, morning, name, asks, waiting, proposals]);
    // The sentence is asked for again whenever a row above changes, so its count and numbers follow the list.
    const needsKey = needs.map(r => r.key + ':' + r.title).join('|');
    useEffect(() => { loadBrief(); }, [workspace, stamp, needsKey]);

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

    // The day to replay: today once something happened today, otherwise yesterday.
    const today = startOfDay(new Date()), yesterday = new Date(today.getTime() - DAY);
    const todays = events.filter(e => Date.parse(e.at) >= today.getTime());
    const replayDay = todays.some(shown) ? today : yesterday;
    const dayEvents = events.filter(e => Date.parse(e.at) >= replayDay.getTime() && Date.parse(e.at) < replayDay.getTime() + DAY);
    const dayTitle = replayDay === today ? 'Today' : 'Yesterday';

    // The sentence, from the data.
    const n = needs.length;
    const first = !data.projects.length;
    const moved = latest && Date.now() - Date.parse(latest.created) < 2 * DAY ? latest : null;
    const lead = n ? <><em>{n <= 10 ? `${NUM[n]} thing${n === 1 ? '' : 's'}` : `${n} things`}</em> need{n === 1 ? 's' : ''} you{moved ? <>, and {name(moved.project)} reported {when(moved.created)}</> : null}.</>
        : moved ? <>Nothing needs you. {name(moved.project)} reported {when(moved.created)}.</> : <>Nothing needs you.</>;
    const since = Date.now() - DAY;
    const reports24 = events.filter(e => e.kind === 'report.received' && Date.parse(e.at) >= since).length;
    const sessions24 = new Set(events.filter(e => e.actor in AGENT && Date.parse(e.at) >= since).map(e => e.actor + e.payload.session)).size;
    const checked = morning?.check && morning.check.day === morning.day;
    const sources = [reports24 ? count(reports24, 'report') : '', sessions24 ? count(sessions24, 'agent session') : '', checked ? 'this morning’s check' : ''].filter(Boolean);
    const list = sources.length > 1 ? sources.slice(0, -1).join(', ') + ' and ' + sources.at(-1) : sources[0];
    const written = !!brief?.text;
    // KAIRO reads the sentence exactly as it is on the screen (Phase 6a voices); by itself only if switched on in Settings.
    const statement = useRef<HTMLHeadingElement>(null);
    const spoken = () => [...(statement.current?.children || [])].map(c => c.textContent || '').join(' ').replace(/\s+/g, ' ').trim();
    useAutoRead(workspace, spoken, !first && !brief?.pending);
    const source = written ? `Written on this Mac by the local model${list ? ' from ' + list : ''}` : sources.length ? `From ${list}` : 'From your projects’ latest reports';
    const dateTag = new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + clock(new Date());

    const contRow = continues.length > 0 && <section className="h-sec" aria-label="Continue">
        <div className="h-cap">Continue <small>{count(continues.length, 'project')}</small></div>
        <div className="h-conts">{continues.map(c => <button key={c.id} className="h-cont" onClick={() => openProject(c.id)}>
            <span className="h-cont-h"><span className="h-av sm">{c.name[0]}</span>{c.name}</span>
            <span className="h-cont-p">{c.line}</span><small>{c.small}</small><span className="h-go">Resume <ArrowRight size={15} /></span>
        </button>)}</div>
    </section>;
    const showcase = latest && <button className="h-show" onClick={() => openProject(latest.project)} aria-label={`Open ${name(latest.project)}`}>
        <span className="h-shot">{latest.shot ? <img src={asset(workspace, latest.shot)} alt="" loading="lazy" /> : <span className="h-noshot">{name(latest.project)[0]}</span>}</span>
        <span className="h-show-t"><small>{name(latest.project)} · {when(latest.created)} {clock(latest.created)}</small><b>{latest.summary ? firstSentence(latest.summary) : 'New report'}</b>
            {latest.version && <span>{/^\d/.test(latest.version) ? 'v' + latest.version : latest.version}</span>}</span>
    </button>;
    const replay = events.length > 0 && <section className="h-sec" aria-label="Replay">
        {mode === 'day'
            ? <DayTrack day={replayDay} events={dayEvents} name={name} title={dayTitle} aside={<ReplayToggle mode={mode} setMode={setMode} />} />
            : <div className="h-rp"><div className="h-rp-top"><div className="h-rp-read"><b>This week</b><span>{count(events.filter(shown).length, 'event')} in {data.projects.length ? 'this workspace' : 'here'}</span></div><ReplayToggle mode={mode} setMode={setMode} /></div><WeekBars events={events} end={today} /></div>}
        <button className="h-link" onClick={openReplay}>The whole day <ChevronRight size={15} /></button>
    </section>;

    return <div className="h-home">
        <div className="h-light" aria-hidden="true"><Glow scene={0} /></div>
        <div className="h-wrap">
            <div className="h-grid">
                <div className="h-left">
                    <span className="g-tag">{dateTag}</span>
                    <h1 className="g-statement h-statement" ref={statement}><span className="l1">{greeting()}.</span><span className="l2" key={first ? 'first' : written ? 'ai' : 'lead'}>{first ? <>Link a project folder and your studio <em>fills itself</em>.</> : written ? brief!.text : lead}</span></h1>
                    {!first && <p className="h-src">{source}</p>}
                    {!first && <div className="h-voice"><Listen workspace={workspace} who="kairo" getText={spoken} tone="glow" onSetup={openVoices} /></div>}
                    {first && <><div className="h-first"><button className="h-pill white" onClick={openGuide}>See how</button></div>
                        <p className="h-hint">Run the end-of-day report in a project folder, then choose its project in the Inbox. Reports, agent sessions and the morning check then appear here by themselves.</p></>}
                    {n > 0 && <div className="h-rows" role="list" aria-label="Needs you">{needs.slice(0, 4).map((r, i) => <div className="h-row" role="listitem" key={r.key}>
                        <span className="h-av" aria-hidden="true">{r.ini}</span><span className="h-row-t"><b>{r.title}</b><span>{r.line}</span></span>
                        <button className={'h-pill' + (i === 0 ? ' primary' : '')} onClick={r.run} aria-label={`${r.action}: ${r.title}`}>{r.action}</button>
                    </div>)}{n > 4 && <p className="h-more">And {count(n - 4, 'more thing')} in Projects and Tasks.</p>}</div>}
                    <div className="h-only-phone">{contRow}</div>
                </div>
                {!first && <div className="h-right">
                    {showcase}
                    {replay}
                </div>}
            </div>
            <div className="h-only-wide">{contRow}</div>
        </div>
    </div>;
}

function ReplayToggle({ mode, setMode }: { mode: 'day' | 'week'; setMode: (m: 'day' | 'week') => void }) {
    return <div className="h-mini" role="group" aria-label="Replay range">
        <button aria-pressed={mode === 'day'} onClick={() => setMode('day')}>Day</button>
        <button aria-pressed={mode === 'week'} onClick={() => setMode('week')}>Week</button>
    </div>;
}

/** Replay page: any day on the line, the day's events in order, then the charts that used to be Overview. */
export function ReplayDay({ workspace, data }: { workspace: string; data: StudioState }) {
    const [day, setDay] = useState(() => startOfDay(new Date()));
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
