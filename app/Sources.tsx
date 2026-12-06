import { useEffect, useState } from 'react';
import { RotateCw } from 'lucide-react';
import { api, message, ago, type Project } from './model';

// Settings cards for Phase 1 of the studio-os plan: Start at login (My Studio as a LaunchAgent) and connecting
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
            notify(enabled ? 'Start at login is on. My Studio now runs by itself.' : r.stopping ? 'Start at login is off. My Studio stops now; open it again with Start My Studio.command.' : 'Start at login is off.');
        } catch (e) { notify(message(e)); } finally { setBusy(false); }
    };
    const restart = async () => { try { await api('/service/restart', {}); notify('Restarting. My Studio opens again in a few seconds.'); } catch (e) { notify(message(e)); } };
    return <section className="card"><h3>Start at login</h3>
        <p className="muted">My Studio runs by itself from the moment you log in and starts again if it stops, so the morning check and the evening update happen without a Terminal window.</p>
        <div className="button-row">
            <label className="switch"><input type="checkbox" checked={s.installed} disabled={busy} onChange={e => set(e.target.checked)} /><span />{s.installed ? 'On' : 'Off'}</label>
            {s.managed && s.installed && <button className="button" onClick={restart}><RotateCw size={15} /> Restart</button>}
        </div>
        <p className="muted fine">{s.installed ? s.managed ? 'Running by itself now.' : 'On. It takes over a few seconds after the copy in your Terminal window stops.' : 'Off. My Studio runs only while its Terminal window is open.'}</p>
        {confirmOff && <p className="warn">Turning this off stops My Studio now. <button className="link-button" onClick={() => set(false)}>Turn off and stop</button> · <button className="link-button" onClick={() => setConfirmOff(false)}>Keep it on</button></p>}
    </section>;
}

type Source = { id: string; kind: 'claude-profile' | 'codex'; label: string; connected: boolean; source: string; lastEvent: string; hooked: boolean };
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
    const name = (id: string) => projects.find(p => p.id === id)?.name || '';
    return <section className="card wide"><h3>Claude Code and Codex</h3>
        <p className="muted">Connect one and My Studio notes its sessions by itself: when a session starts and ends, which project folder, and which tools and skills were used. Never your prompts, code or answers. Connecting adds a small entry to that tool’s own settings; disconnecting puts them back.</p>
        <div className="source-list">{o.sources.map(s => <div className="source-row" key={s.id}>
            <div><b>{s.kind === 'codex' ? 'Codex' : 'Claude Code'}</b><small>{s.label}{s.connected ? s.lastEvent ? ` · last session event ${ago(s.lastEvent)}` : ' · connected, waiting for a new session' : ''}</small></div>
            <button className={'button' + (s.connected ? '' : ' dark')} disabled={!!busy} onClick={() => act(s)} aria-label={`${s.connected ? 'Disconnect' : 'Connect'} ${s.label}`}>{busy === s.id ? '…' : s.connected ? 'Disconnect' : 'Connect'}</button>
        </div>)}
            {!o.sources.length && <p className="muted">Neither Claude Code nor Codex was found on this Mac.</p>}</div>
        {o.unfiled > 0 && <p className="muted fine">{o.unfiled} event{o.unfiled === 1 ? '' : 's'} came from folders that are not linked to a project; they wait until you link the folder in the Inbox.</p>}
        {events.length > 0 && <ul className="event-list" aria-label="Latest session events in this workspace">{events.map(e => <li key={e.id}>
            <span>{new Date(e.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}</span><b>{describe(e)}</b><small>{[AGENT[e.actor], name(e.project)].filter(Boolean).join(' · ')}</small></li>)}</ul>}
    </section>;
}
