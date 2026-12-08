import { useEffect, useState } from 'react';
import { RotateCw, Bot } from 'lucide-react';
import { api, message, ago, type Project } from './model';

// Settings cards for Phase 1 of the studio-os plan: Start at login (Naveen Studio as a LaunchAgent) and connecting
// Claude Code profiles and Codex, with the latest session events of this workspace as they arrive.

export function StartAtLogin({ notify }: { notify: (s: string) => void }) {
    const [s, setS] = useState<{ installed: boolean; managed: boolean } | null>(null);
    const [confirmOff, setConfirmOff] = useState(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => { fetch('/api/service').then(r => r.ok ? r.json() : null).then(setS).catch(() => { }); }, []);
    if (!s) return null;
    const set = async (enabled: boolean) => {
        if (!enabled && s.managed && !confirmOff) return setConfirmOff(true);
        setBusy(true); setConfirmOff(false);
        try {
            const r = await api('/service', { enabled });
            setS(r);
            notify(enabled ? 'Start at login is on. Naveen Studio now runs by itself.' : r.stopping ? 'Start at login is off. Naveen Studio stops now; open it again with Start Naveen Studio.command.' : 'Start at login is off.');
        } catch (e) { notify(message(e)); } finally { setBusy(false); }
    };
    const restart = async () => { try { await api('/service/restart', {}); notify('Restarting. Naveen Studio opens again in a few seconds.'); } catch (e) { notify(message(e)); } };
    return <section className="card"><h3>Start at login</h3>
        <p className="muted">Naveen Studio runs by itself from the moment you log in and starts again if it stops, so the morning check and the evening update happen without a Terminal window.</p>
        <div className="button-row">
            <label className="switch"><input type="checkbox" checked={s.installed} disabled={busy} onChange={e => set(e.target.checked)} /><span />{s.installed ? 'On' : 'Off'}</label>
            {s.managed && s.installed && <button className="button" onClick={restart}><RotateCw size={15} /> Restart</button>}
        </div>
        <p className="muted fine">{s.installed ? s.managed ? 'Running by itself now.' : 'On. It takes over a few seconds after the copy in your Terminal window stops.' : 'Off. Naveen Studio runs only while its Terminal window is open.'}</p>
        {confirmOff && <p className="warn">Turning this off stops Naveen Studio now. <button className="link-button" onClick={() => set(false)}>Turn off and stop</button> · <button className="link-button" onClick={() => setConfirmOff(false)}>Keep it on</button></p>}
    </section>;
}

type Source = { id: string; kind: 'claude-profile' | 'codex'; label: string; who?: string; forAccount?: boolean; connected: boolean; source: string; lastEvent: string; hooked: boolean; grants: string[] };
type StudioEvent = { id: number; kind: string; at: string; actor: string; subject: string; project: string; payload: Record<string, string> };
const AGENT = { 'claude-code': 'Claude Code', codex: 'Codex' } as Record<string, string>;
function describe(e: StudioEvent) {
    if (e.kind === 'session.start') return 'Session started';
    if (e.kind === 'session.end') return 'Session ended';
    if (e.kind === 'turn.end') return 'Finished a reply';
    if (e.kind === 'tool.used') return e.payload.skill ? `Used the ${e.payload.skill} skill` : `Used ${e.payload.tool || 'a tool'}`;
    return e.subject || e.kind;
}

export function AgentSources({ workspace, projects, notify }: { workspace: string; projects: Project[]; notify: (s: string) => void }) {
    const [o, setO] = useState<{ sources: Source[]; unfiled: number } | null>(null);
    const [events, setEvents] = useState<StudioEvent[]>([]);
    const [busy, setBusy] = useState('');
    const isAgent = (e: StudioEvent) => e.actor in AGENT;
    useEffect(() => {
        fetch('/api/sources').then(r => r.ok ? r.json() : null).then(setO).catch(() => { });
        fetch(`/api/w/${workspace}/events?limit=60`).then(r => r.ok ? r.json() : []).then((list: StudioEvent[]) => setEvents(list.filter(isAgent).slice(0, 8))).catch(() => { });
        const stream = new EventSource(`/api/w/${workspace}/events/stream`);
        stream.addEventListener('studio', ev => {
            const e: StudioEvent = JSON.parse((ev as MessageEvent).data);
            if (isAgent(e)) setEvents(list => [e, ...list.filter(x => x.id !== e.id)].slice(0, 8));
        });
        return () => stream.close();
    }, [workspace]);
    if (!o) return null;
    const act = async (s: Source) => {
        setBusy(s.id);
        try {
            setO(s.connected ? await api(`/sources/${s.source}/disconnect`, {}) : await api(`/sources/${s.id}/connect`, {}));
            notify(s.connected ? `Disconnected ${s.label}. Its settings are back as they were.` : `Connected ${s.label}. New sessions are noted from now on.`);
        } catch (e) { notify(message(e)); } finally { setBusy(''); }
    };
    const share = async (s: Source, on: boolean) => {
        setBusy(s.id);
        try {
            setO(await api(`/sources/${s.source}/grants`, { workspace, on }));
            notify(on ? `${s.label} now gets this workspace’s project knowledge at the start of each session.` : `${s.label} no longer gets this workspace’s knowledge.`);
        } catch (e) { notify(message(e)); } finally { setBusy(''); }
    };
    const name = (id: string) => projects.find(p => p.id === id)?.name || '';
    return <section className="card wide"><h3>Claude Code and Codex</h3>
        <p className="muted">Connect one and Naveen Studio notes its sessions by itself: when a session starts and ends, which project folder, and which tools and skills were used. Never your prompts, code or answers. Connecting adds a small entry to that tool’s own settings; disconnecting puts them back.</p>
        <div className="source-list">{o.sources.map(s => <div className="source-row" key={s.id}>
            <div><b>{s.kind === 'codex' ? 'Codex' : 'Claude Code'}</b><small>{s.label}{s.who ? s.forAccount ? ` · for ${s.who}’s account` : ` · signed in: ${s.who}` : ''}{s.connected ? s.lastEvent ? ` · last session event ${ago(s.lastEvent)}` : ' · connected, waiting for a new session' : ''}</small></div>
            <div className="button-row">
                {s.connected && <label className="switch" title="Give this profile what Naveen Studio knows about this workspace’s projects, and let it report back what it learns"><input type="checkbox" checked={s.grants.includes(workspace)} disabled={!!busy} onChange={e => share(s, e.target.checked)} aria-label={`Share this workspace’s knowledge with ${s.label}`} /><span />{s.grants.includes(workspace) ? 'Shares this workspace' : 'Share this workspace'}</label>}
                <button className={'button' + (s.connected ? '' : ' dark')} disabled={!!busy} onClick={() => act(s)} aria-label={`${s.connected ? 'Disconnect' : 'Connect'} ${s.label}`}>{busy === s.id ? '…' : s.connected ? 'Disconnect' : 'Connect'}</button>
            </div>
        </div>)}
            {!o.sources.length && <p className="muted">Neither Claude Code nor Codex was found on this Mac.</p>}</div>
        <p className="muted fine">Sharing a workspace gives that profile’s new sessions the project’s map, the rules you taught, and where the last session stopped, from this workspace only. It can report back what it learns. Nothing is shared until you switch it on.</p>
        {o.unfiled > 0 && <p className="muted fine">{o.unfiled} event{o.unfiled === 1 ? '' : 's'} came from folders that are not linked to a project; they wait until you link the folder in the Inbox.</p>}
        {events.length > 0 && <ul className="event-list" aria-label="Latest session events in this workspace">{events.map(e => <li key={e.id}>
            <span>{new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span><b>{describe(e)}</b><small>{[AGENT[e.actor], name(e.project)].filter(Boolean).join(' · ')}</small></li>)}</ul>}
    </section>;
}

type AI = { model: string; health: { ok: boolean; running: boolean; detail: string }; loaded: { name: string; sizeMB: number; until: string }[];
    machine: { pressure: 'normal' | 'warn' | 'critical'; swapMB: number | null; onBattery: boolean; battery: number }; workspaces: { id: string; name: string; enabled: boolean }[] };
const PRESSURE = { normal: 'normal', warn: 'tight (macOS warning level)', critical: 'very tight' };

/** Settings → Local AI: the model on this Mac, how the Mac is doing, and on or off per workspace. */
export function LocalAI({ notify }: { notify: (s: string) => void }) {
    const [s, setS] = useState<AI | null>(null);
    const load = () => fetch('/api/ai').then(r => r.ok ? r.json() : null).then(setS).catch(() => { });
    useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);
    if (!s) return null;
    const set = async (w: { id: string; name: string }, on: boolean) => { try { await api('/ai', { workspace: w.id, enabled: on }); notify(on ? `The local model is on for ${w.name}.` : `The local model is off for ${w.name}.`); load(); } catch (e) { notify(message(e)); } };
    const loaded = s.loaded.find(m => m.name === s.model);
    return <section className="card"><h3>Local AI</h3>
        <p className="muted">Answers, the morning sentence, day stories and the weekly summary use {s.model} through Ollama on this Mac. Nothing leaves the Mac. Only memory you kept is used.</p>
        <p className="fine">{!s.health.ok ? s.health.detail : loaded ? `Loaded now (${Math.round(loaded.sizeMB / 100) / 10} GB); it is let go 2 minutes after the last use.` : 'Ready, not loaded.'}</p>
        <p className={'fine' + (s.machine.pressure !== 'normal' ? ' warn' : '')}>Memory is {PRESSURE[s.machine.pressure]}{s.machine.swapMB !== null ? `, ${Math.round(s.machine.swapMB / 100) / 10} GB in swap` : ''}. {s.machine.pressure === 'normal' ? 'Background writing can run.' : 'Background writing waits until there is room; questions you ask still run.'}</p>
        <div className="source-list">{s.workspaces.map(w => <div className="source-row" key={w.id}><div><b>{w.name}</b></div>
            <label className="switch"><input type="checkbox" checked={w.enabled} onChange={e => set(w, e.target.checked)} aria-label={`Local model for ${w.name}`} /><span />{w.enabled ? 'On' : 'Off'}</label></div>)}</div>
        {loaded && <div className="button-row"><button className="button" onClick={async () => { await api('/ai/unload', {}); notify('Let go of the model.'); setTimeout(load, 800); }}>Let go now</button></div>}
    </section>;
}

/** AI Agents: what is really connected, from the same checks Settings uses (sources and the local model). */
export function AgentsPage({ openSettings }: { openSettings: () => void }) {
    const [src, setSrc] = useState<{ sources: Source[] } | null>(null);
    const [ai, setAi] = useState<AI | null>(null);
    useEffect(() => {
        fetch('/api/sources').then(r => r.ok ? r.json() : null).then(setSrc).catch(() => { });
        fetch('/api/ai').then(r => r.ok ? r.json() : null).then(setAi).catch(() => { });
    }, []);
    const claude = (src?.sources || []).filter(s => s.kind === 'claude-profile'), codex = (src?.sources || []).filter(s => s.kind === 'codex');
    const on = (list: Source[]) => list.filter(s => s.connected).length;
    const cards: { name: string; state: string; live: boolean; text: string }[] = [
        { name: 'Claude Code', live: on(claude) > 0, state: on(claude) ? `${on(claude)} connected` : 'Not connected',
            text: on(claude) ? 'Sends session details (start, end, tools and skills used) and end-of-day reports. Naveen Studio never starts Claude Code.' : 'Close-session sends end-of-day reports. Connect a profile in Settings to see sessions as they happen. Naveen Studio never starts Claude Code.' },
        { name: 'OpenAI Codex', live: on(codex) > 0, state: on(codex) ? 'Connected' : codex.length ? 'Not connected' : 'Not on this Mac',
            text: on(codex) ? 'Sends the end of each turn (session details only). Naveen Studio never starts Codex.' : codex.length ? 'Found on this Mac. Connect it in Settings to see its sessions.' : 'Not installed on this Mac.' },
        { name: 'Ollama', live: !!ai?.health.ok, state: ai?.health.ok ? 'Ready' : 'Not ready',
            text: ai?.health.ok ? `The local model ${ai.model} answers questions and writes the morning sentence, on this Mac only.` : ai?.health.detail || 'Checking…' },
        { name: 'Google Antigravity', live: false, state: 'Not set up', text: 'No supported connection yet.' },
        { name: 'Custom agent', live: false, state: 'Not set up', text: 'Needs a supported connection and your permission for each workspace.' },
    ];
    return <div className="note-grid">{cards.map(c => <article key={c.name} className="note-card">
        <div className="note-card-top"><span className="app-icon large cover-blue"><Bot size={22} /></span><span className={'chip' + (c.live ? ' live' : '')}>{c.state}</span></div>
        <h3>{c.name}</h3><p>{c.text}</p>
        {!c.live && (c.name === 'Claude Code' || (c.name === 'OpenAI Codex' && codex.length > 0)) && <button className="link-button agent-link" onClick={openSettings}>Connect in Settings</button>}
    </article>)}</div>;
}
