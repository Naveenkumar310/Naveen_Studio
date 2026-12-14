import { useEffect, useRef, useState } from 'react';
import { api, dateLabel, message, today, type StudioState } from './model';
import { prepareVoice, refreshVoice, speak, stopVoice, usePlay, useVoiceStatus, voiceReady } from './Voice';
import { canRecord, record, type Recording } from './Hear';

const skills = [
    ['Morning brief', /^(morning brief(ing)?|give me my morning (brief|report)|what should i do first)$/],
    ['Due today', /^(due today|what( is|s) due today|today(s)? tasks)$/],
    ['Overdue tasks', /^(overdue( tasks)?|what( is|s) overdue)$/],
    ['In progress', /^(in progress|what am i working on|what( is|s) in progress)$/],
    ['Project deadlines', /^(project deadlines|upcoming deadlines|when are my projects due)$/],
    ['Git changes', /^(git changes|check git|what( is|s) uncommitted|unpushed commits)$/],
] as const;

export function KairoSkills({ open }: { open: (name: string) => void }) {
    return <section className="card wide"><h3>KAIRO · Local skills</h3>
        <p className="muted">Choose a skill to ask about this workspace, or say its name after tapping Talk to KAIRO.</p>
        <div className="button-row" style={{ flexWrap: 'wrap' }}>
            {skills.map(([name]) => <button className="button sm" key={name} onClick={() => open(name)}>{name}</button>)}
            <button className="button dark sm" onClick={() => open('')}>Ask KAIRO</button>
        </div></section>;
}

function summary(index: number, state: StudioState) {
    const day = today();
    const tasks = state.tasks.filter(t => !['Done', 'Complete'].includes(t.status));
    const late = tasks.filter(t => t.due && t.due < day);
    const due = tasks.filter(t => t.due === day);
    const name = (id: string) => state.projects.find(p => p.id === id)?.name;
    const byDate = (a: {due:string}, b: {due:string}) => (a.due || '9999').localeCompare(b.due || '9999');
    if (index === 4) {
        const projects = state.projects.filter(p => p.due && p.status !== 'Complete').sort(byDate);
        return projects.slice(0, 5).map(p => p.name + ' due ' + dateLabel(p.due)).join('. ') || 'No open projects have a due date.';
    }
    if (index === 5) {
        const rows = state.drawer.filter(r => name(r.project) && r.reported).sort((a,b) => b.reported.localeCompare(a.reported));
        return rows.slice(0, 5).map(r => name(r.project) + ' as of ' + new Date(r.reported).toLocaleString() +
            '. Uncommitted files ' + (r.dirty ?? 'unknown') + '. Unpushed commits ' + (r.unpushed ?? 'unknown')).join('. ') || 'No Git reports are available here.';
    }
    const list = index === 1 ? due : index === 2 ? late : index === 3 ? tasks.filter(t => t.status === 'In progress') : tasks;
    const n = (k: number, one: string, many = one + 's') => k + ' ' + (k === 1 ? one : many);
    const intro = index === 0 ? n(tasks.length, 'open task') + '. ' + late.length + ' overdue and ' + due.length + ' due today.'
        : index === 1 ? (list.length ? n(list.length, 'task') + ' due today.' : 'Nothing is due today.')
        : index === 2 ? (list.length ? n(list.length, 'task') + ' overdue.' : 'No task is overdue.')
        : index === 3 ? (list.length ? n(list.length, 'task') + ' in progress.' : 'Nothing is in progress.') : '';
    const rank = (p: string) => ['Urgent', 'High', 'Medium', 'Low'].indexOf(p);
    return [intro, ...list.sort((a,b) => byDate(a,b) || rank(a.priority)-rank(b.priority)).slice(0, 4)
        .map(t => [t.title, name(t.project), t.due && 'due ' + dateLabel(t.due)].filter(Boolean).join(', ') + '.')].join(' ');
}

type Recognition = {
    processLocally: boolean; lang: string; start(): void; abort(): void;
    onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
    onend: () => void; onerror: (e: { error: string }) => void;
};
type Engine = new () => Recognition;
const browser = window as Window & { SpeechRecognition?: Engine; webkitSpeechRecognition?: Engine };
const Engine = browser.SpeechRecognition || browser.webkitSpeechRecognition;
const policy = (document as Document & { featurePolicy?: { allowsFeature: (key: string) => boolean } }).featurePolicy;
const micAllowed = policy?.allowsFeature('microphone') !== false;
// The browser's own recognition is used only where it stays on the device (recent Chrome on this Mac).
const local = micAllowed && Engine && 'processLocally' in Engine.prototype && ['localhost','127.0.0.1'].includes(location.hostname);

/** Sends a recording to the Mac (server/hearing.js) and gets the words back. */
async function hearOnMac(workspace: string, pcm: Float32Array): Promise<string> {
    const r = await fetch('/api/w/' + encodeURIComponent(workspace) + '/voice/hear', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pcm.slice().buffer });
    const out = await r.json().catch(() => ({ error: 'The Mac did not answer' }));
    if (r.status === 401 && out?.locked) window.dispatchEvent(new Event('studio-locked'));
    if (!r.ok) throw new Error(out?.error || 'Listening failed');
    return String(out.text || '');
}

export function KairoAsk({ workspace, initial, talk: listenNow = false, show }: { workspace: string; initial: string; talk?: boolean; show: (answer: any) => void }) {
    const [question, setQuestion] = useState(initial);
    const [busy, setBusy] = useState(false);
    const [listening, setListening] = useState(false);
    const [writing, setWriting] = useState(false);
    const [, setLevel] = useState(0);
    // The last 24 microphone levels, newest on the right: the wave on the Talk button follows the real sound.
    const levels = useRef<number[]>(Array(24).fill(0));
    const [hint, setHint] = useState('');
    const mic = useRef<Recognition | null>(null);
    const rec = useRef<Recording | null>(null);
    const active = useRef(true);
    const status = useVoiceStatus();
    const ready = voiceReady(status);
    const play = usePlay();
    const key = 'ask-' + workspace;
    const macEars = status?.hearing?.model.state === 'ready' && micAllowed && canRecord();
    const canTalk = macEars || !!local;
    const cancel = () => { const r = mic.current; mic.current = null; r?.abort(); const m = rec.current; rec.current = null; m?.cancel(); setListening(false); setLevel(0); };
    async function ask(text: string, spoken = false) {
        const q = text.trim().replace(/^(?:hey\s+)?(?:kairo|cairo|kyro)\b[,!:.\s-]*/i, '');
        if (!q) { setHint('Say a question after KAIRO.'); return; }
        setBusy(true); setHint(''); show(null);
        const aloud = spoken || q !== text.trim();
        try {
            if (aloud && (ready || !status)) prepareVoice();
            const canSpeak = aloud && (ready || (!status && voiceReady(await refreshVoice())));
            if (!active.current) return;
            const words = q.toLowerCase().replace(/^please /, '').replace(/^(run|activate|start) (the )?/, '').replace(/ skill[.!?]?$/, '').replace(/[’'?.!,]/g, '');
            const index = skills.findIndex(([,pattern]) => pattern.test(words));
            const path = '/w/' + workspace;
            const result = index < 0 ? await api(path + '/ask', { question: q }) : {
                answer: summary(index, await api(path + '/state')),
                sources: [{ kind:'studio', id:'today', title: skills[index][0], excerpt:'Current workspace · Open Today' }]
            };
            if (!active.current) return;
            show(result);
            if (canSpeak) void speak(key, workspace, { who:'kairo', text:result.answer });
            else if (aloud) setHint('Enable voices and finish setup in Settings to hear replies.');
        } catch (e) { if (active.current) setHint(message(e)); }
        finally { if (active.current) setBusy(false); }
    }
    function talk() {
        if (macEars) return listenOnMac();
        if (!local || !Engine) return;
        stopVoice(); setHint('');
        try {
            if (ready) prepareVoice();
            const r = new Engine();
            r.processLocally = true;
            if (!r.processLocally) throw Error('On-device recognition unavailable.');
            r.lang = 'en-US';
            r.onresult = e => {
                if (mic.current !== r) return;
                const text = e.results[0][0].transcript;
                cancel(); setQuestion(text); void ask(text, true);
            };
            r.onerror = e => { if (mic.current === r) { setHint('Microphone unavailable (' + e.error + '). Check permission and the on-device English language pack, or type your question.'); cancel(); } };
            r.onend = () => { if (mic.current === r) { mic.current = null; setListening(false); } };
            mic.current = r; setListening(true); r.start();
        } catch (e) { cancel(); setHint(message(e)); }
    }
    async function listenOnMac() {
        stopVoice(); setHint('');
        if (ready) prepareVoice();
        levels.current = Array(24).fill(0);
        const r = record({ onLevel: v => { if (rec.current === r) { levels.current = [...levels.current.slice(1), v]; setLevel(v); } } });
        rec.current = r; setListening(true);
        let pcm: Float32Array;
        try { pcm = await r.done; }
        catch (e) { if (rec.current === r && active.current) { setHint(message(e)); } if (rec.current === r) { rec.current = null; setListening(false); } return; }
        if (rec.current !== r || !active.current) return;
        rec.current = null; setListening(false); setLevel(0);
        if (!pcm.length) { setHint('KAIRO didn’t hear anything. Tap Talk and speak after it starts listening.'); return; }
        setWriting(true);
        try {
            const text = await hearOnMac(workspace, pcm);
            if (!active.current) return;
            if (!text) { setHint('KAIRO couldn’t make out the words. Try again a little closer to the microphone.'); return; }
            const said = text.replace(/^(hey\s+)?(?:kairo|cairo|kyro)\b/i, (_, hey) => (hey || '') + 'KAIRO');
            setQuestion(said); void ask(said, true);
        } catch (e) { if (active.current) setHint(message(e)); }
        finally { if (active.current) setWriting(false); }
    }
    // Opened from the ask bar's mic: start listening once the microphone is known to work here.
    const started = useRef(false);
    useEffect(() => { if (listenNow && canTalk && !started.current && !initial) { started.current = true; talk(); } }, [listenNow, canTalk]);
    useEffect(() => {
        active.current = true;
        if (initial) void ask(initial, true);
        return () => { active.current = false; cancel(); stopVoice(); };
    }, []);
    return <form className="ask-form" onSubmit={e => { e.preventDefault(); void ask(question); }}>
        {canTalk ? <div className="k-talk">
                <button type="button" className={'button' + (listening ? ' on' : '')} disabled={busy || writing} onClick={listening ? () => (rec.current ? rec.current.stop() : cancel()) : talk}
                    aria-label={writing ? 'Writing it down' : listening ? 'Listening, tap when done' : 'Talk to KAIRO'}>
                    {(listening || writing) && <span className={'k-wave' + (writing ? ' still' : '')} aria-hidden="true">
                        {levels.current.map((v, i) => <i key={i} style={{ transform: `scaleY(${(0.14 + Math.min(1, Math.sqrt(v)) * 0.86).toFixed(3)})` }} />)}</span>}
                    {writing ? 'Writing it down…' : listening ? 'Done' : 'Talk to KAIRO'}</button>
                {listening && <button type="button" className="button" onClick={cancel}>Cancel</button>}
            </div>
            : <small>{status?.hearing && status.hearing.model.state !== 'ready' && micAllowed && canRecord()
                ? 'To talk to KAIRO, download Listening in Settings → Voices (one time, on the Mac). Or type “KAIRO, morning brief” for a spoken reply.'
                : 'The microphone is not available here. Type “KAIRO, morning brief” for a spoken reply.'}</small>}
        {play?.key === key && (play.phase === 'error' ? <small role="alert">{play.error}</small> :
            <button type="button" className="button" onClick={stopVoice}>Stop KAIRO</button>)}
        <small role="status">{hint}</small>
        <textarea aria-label="Ask Studio Agent" disabled={listening || writing} value={question} onChange={e => setQuestion(e.target.value)} placeholder="KAIRO, what’s due today?" />
        <button className="button dark" disabled={busy || listening || writing || !question.trim()}>{busy ? 'Thinking…' : 'Ask'}</button>
    </form>;
}
