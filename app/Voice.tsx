import { useEffect, useId, useRef, useState } from 'react';
import { api, message } from './model';
import './voice.css';

// Voices (Phase 6a, docs/VOICE_PLAN.md): KAIRO, ATLAS and LYRA read the briefing and answers aloud. The sound is made
// on this Mac by the local service (server/voice.js), one sentence at a time; this page only plays it, so the page
// security rules stay unchanged and a phone can listen too. Speech is always the words already on the screen.

export type Who = 'kairo' | 'atlas' | 'lyra';
type Person = { id: Who; name: string; role: string; about: string; voice: string; speed: number };
type VoiceInfo = { id: string; name: string; gender: string; accent: string; grade: string };
export type VoiceStatus = {
    enabled: boolean; autoRead: boolean; loaded: boolean; licence: string;
    model: { state: 'missing' | 'downloading' | 'ready'; loaded?: number; total: number; error?: string };
    people: Person[]; voices: VoiceInfo[];
    hearing?: { model: { state: 'missing' | 'downloading' | 'ready'; loaded?: number; total: number; error?: string }; loaded: boolean; maxSeconds: number; licence: string };
    machine?: { pressure: string; onBattery: boolean; battery: number };
};
type Source = { kind: string };

/* ---------- shared status ---------- */
let status: VoiceStatus | null = null;
const statusSubs = new Set<() => void>();
export async function refreshVoice() {
    try { status = await api('/voice'); } catch { status = null; }
    statusSubs.forEach(f => f());
    return status;
}
export function useVoiceStatus() {
    const [, force] = useState(0);
    useEffect(() => {
        const f = () => force(n => n + 1);
        statusSubs.add(f);
        if (!status) void refreshVoice();
        return () => { statusSubs.delete(f); };
    }, []);
    return status;
}
const ready = (s: VoiceStatus | null) => !!s && s.enabled && s.model.state === 'ready';
export const voiceReady = ready;

/* ---------- the player: one voice at a time ---------- */
// `index` is the sentence being spoken (of the service's sentences, in order), so a reader can light it up.
type Play = { key: string; who: Who | null; name: string; phase: 'preparing' | 'speaking' | 'error'; error?: string; index?: number } | null;
let play: Play = null;
const playSubs = new Set<() => void>();
const emit = () => playSubs.forEach(f => f());
let ctx: AudioContext | null = null, analyser: AnalyserNode | null = null, source: AudioBufferSourceNode | null = null;
let token = 0, waitingIds: string[] = [], waitingIn = '';
export function usePlay() {
    const [, force] = useState(0);
    useEffect(() => { const f = () => force(n => n + 1); playSubs.add(f); return () => { playSubs.delete(f); }; }, []);
    return play;
}
function audio() {
    if (!ctx) { ctx = new AudioContext(); analyser = ctx.createAnalyser(); analyser.fftSize = 64; analyser.smoothingTimeConstant = .55; analyser.connect(ctx.destination); }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
}
export function prepareVoice() { audio(); }
export function stopVoice() {
    token++;
    try { source?.stop(); } catch { /* already ended */ }
    source = null;
    if (waitingIds.length) void api(`/w/${waitingIn}/voice/stop`, { ids: waitingIds }).catch(() => { });
    waitingIds = [];
    if (play) { play = null; emit(); }
}
/** Reads `text` aloud: the service makes it sentence by sentence; the next sentence is fetched while one plays. */
export async function speak(key: string, workspace: string, body: { who: Who | 'auto'; text: string; question?: string; sources?: Source[] }) {
    stopVoice();
    const t = token, c = audio();
    play = { key, who: body.who === 'auto' ? null : body.who, name: '', phase: 'preparing' }; emit();
    try {
        const r: { who: Who; name: string; items: { id: string; text: string }[] } = await api(`/w/${workspace}/voice/say`, { ...body, sources: body.sources?.map(s => ({ kind: s.kind })) });
        if (t !== token) return;
        waitingIn = workspace; waitingIds = r.items.map(i => i.id);
        play = { key, who: r.who, name: r.name, phase: 'preparing' }; emit();
        const load = (id: string) => fetch(`/api/w/${workspace}/voice/audio/${id}`).then(async res => {
            if (!res.ok) { const j = await res.json().catch(() => null); throw new Error(j?.error || 'The voice could not be made'); }
            return c.decodeAudioData(await res.arrayBuffer());
        });
        let next = load(r.items[0].id);
        for (let i = 0; i < r.items.length; i++) {
            const buf = await next;
            if (t !== token) return;
            waitingIds = waitingIds.filter(x => x !== r.items[i].id);
            if (i + 1 < r.items.length) { next = load(r.items[i + 1].id); next.catch(() => { }); }
            play = { key, who: r.who, name: r.name, phase: 'speaking', index: i }; emit();
            await new Promise<void>(res => { const s = c.createBufferSource(); s.buffer = buf; s.connect(analyser!); source = s; s.onended = () => res(); s.start(); });
            if (t !== token) return;
        }
        source = null; play = null; emit();
    } catch (e) {
        if (t !== token) return;
        waitingIds = [];
        play = { key, who: play?.who ?? null, name: play?.name ?? '', phase: 'error', error: message(e) }; emit();
        void refreshVoice();
    }
}

/* ---------- the round waveform face (one blue; it follows the real sound) ---------- */
const IDLE = [6, 12, 18, 10, 24, 16, 26, 14, 20, 8, 16, 6];
export function VoiceOrb({ phase, size = 'md' }: { phase: 'preparing' | 'speaking' | 'error' | null; size?: 'sm' | 'md' }) {
    const wave = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        if (phase !== 'speaking' || !analyser || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const data = new Uint8Array(analyser.frequencyBinCount);
        let raf = 0;
        const tick = () => {
            analyser!.getByteFrequencyData(data);
            const bars = wave.current?.children;
            if (bars) for (let i = 0; i < bars.length; i++) {
                const d = Math.abs(i - (bars.length - 1) / 2) / (bars.length / 2);
                (bars[i] as HTMLElement).style.height = (3 + (data[1 + Math.floor(d * 14)] / 255) * 25).toFixed(1) + 'px';
            }
            raf = requestAnimationFrame(tick);
        };
        tick();
        return () => { cancelAnimationFrame(raf); [...(wave.current?.children || [])].forEach((b, i) => { (b as HTMLElement).style.height = IDLE[i] + 'px'; }); };
    }, [phase]);
    return <span className={`v-orb ${size}${phase ? ' ' + phase : ''}`} aria-hidden="true">
        <span className="v-wave" ref={wave}>{IDLE.map((h, i) => <i key={i} style={{ height: h }} />)}</span>
    </span>;
}

/** A Listen button for text already on the screen. Hidden while the voices are off. Before the one-time download it is
 *  a quiet "Set up voices" button that opens Settings → Voices (only where `onSetup` is given), so it never just vanishes. */
export function Listen({ workspace, who, getText, question, sources, label = 'Listen', tone = 'page', onSetup }: {
    workspace: string; who: Who | 'auto'; getText: () => string; question?: string; sources?: Source[]; label?: string; tone?: 'page' | 'glow'; onSetup?: () => void;
}) {
    const s = useVoiceStatus();
    const p = usePlay();
    const key = useId();
    useEffect(() => () => { if (play?.key === key) stopVoice(); }, [key]);
    if (!ready(s)) {
        if (!onSetup || !s?.enabled) return null;
        const downloading = s.model.state === 'downloading';
        return <span className={`v-listen-wrap ${tone}`}>
            <button type="button" className="v-listen setup" onClick={onSetup}
                aria-label={downloading ? 'The voices are downloading. Open Settings, Voices' : 'Set up voices: a one-time download in Settings'}>
                <VoiceOrb phase={null} size="sm" />
                <span className="v-listen-t">{downloading ? 'Voices downloading…' : 'Set up voices'}<small>{downloading ? 'Settings' : 'one-time download'}</small></span>
            </button>
        </span>;
    }
    const mine = p?.key === key;
    const phase = mine ? p!.phase : null;
    const fixed = who === 'auto' ? null : s!.people.find(x => x.id === who);
    const name = (mine && p!.name) || fixed?.name || '';
    const busy = phase === 'preparing' || phase === 'speaking';
    return <span className={`v-listen-wrap ${tone}`}>
        <button type="button" className={'v-listen' + (phase ? ' ' + phase : '')} aria-pressed={busy}
            aria-label={busy ? `Stop${name ? ' ' + name : ''}` : name ? `${label === 'Listen' ? 'Listen to' : label} ${name}` : label}
            onClick={() => busy ? stopVoice() : void speak(key, workspace, { who, text: getText(), question, sources })}>
            <VoiceOrb phase={phase} size="sm" />
            <span className="v-listen-t">{phase === 'preparing' ? 'Getting ready…' : phase === 'speaking' ? 'Stop' : label}{name && <small>{name}</small>}</span>
        </button>
        {phase === 'error' && <span className="v-error" role="status">{p!.error}</span>}
    </span>;
}

/** Reads `getText` aloud once a day per workspace when "Read the briefing when I open Studio" is on (off by default).
 *  Browsers allow sound only after a tap or key on the page, so it waits for the first one if needed. */
export function useAutoRead(workspace: string, getText: () => string, when: boolean) {
    const s = useVoiceStatus();
    useEffect(() => {
        if (!when || !ready(s) || !s!.autoRead) return;
        if (s!.machine?.onBattery && s!.machine.battery < 20) return;
        const mark = `studio:voice:read:${workspace}`, day = new Date().toDateString();
        if (localStorage.getItem(mark) === day) return;
        const go = () => { const text = getText(); if (!text) return; localStorage.setItem(mark, day); void speak('auto-read', workspace, { who: 'kairo', text }); off(); };
        const off = () => { removeEventListener('pointerdown', go); removeEventListener('keydown', go); };
        const t = setTimeout(() => {
            const c = audio();
            if (c.state === 'running') go(); else { addEventListener('pointerdown', go, { once: true }); addEventListener('keydown', go, { once: true }); }
        }, 600);
        return () => { clearTimeout(t); off(); };
    }, [workspace, when, s?.autoRead, s?.model.state, s?.enabled]);
}

/* ---------- Settings → Voices ---------- */
const SAMPLE: Record<Who, string> = {
    kairo: 'Good morning. Here is your briefing for today.',
    atlas: 'All builds passed. Two projects have changes you haven’t pulled.',
    lyra: 'I found three references in your Library for the new home screen.',
};
const mb = (n: number) => `${Math.round(n / 1e6)} MB`;
/** Talk to KAIRO: the speech recognition model (server/hearing.js), downloaded once on the Mac. */
function Listening({ h, notify }: { h: NonNullable<VoiceStatus['hearing']>; notify: (s: string) => void }) {
    const m = h.model, pct = Math.round((m.loaded || 0) / m.total * 100);
    const run = async (method: string, done: string) => { try { await api('/hearing/model', {}, method); await refreshVoice(); if (done) notify(done); } catch (e) { notify(message(e)); } };
    return <div className="v-listening" id="listening-settings"><h4>Listening</h4>
        <p className="fine">Tap Talk to KAIRO and ask out loud, on the Mac or the phone. Whisper, a free speech model, writes your words on this Mac; the sound is never saved and never leaves the Mac. English only.</p>
        {m.state === 'missing' && <><p className="fine">{m.error ? `The download did not finish: ${m.error}` : `Not downloaded yet: ${mb(m.total)}, from Hugging Face, one time.`}</p>
            <div className="button-row"><button className="button dark" onClick={() => run('POST', '')}>Download listening ({mb(m.total)})</button></div></>}
        {m.state === 'downloading' && <div className="v-progress" role="progressbar" aria-label="Downloading the speech model" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
            <span className="fine">Downloading… {pct}% of {mb(m.total)}</span><i style={{ width: `${pct}%` }} /></div>}
        {m.state === 'ready' && <><p className="fine">Ready. {h.loaded ? 'Loaded now; it is let go 2 minutes after the last question.' : 'It loads only while you talk.'} Up to {h.maxSeconds} seconds at a time.</p>
            <div className="button-row"><button className="button" onClick={() => { if (confirm('Remove the speech model from this Mac? You can download it again later.')) void run('DELETE', 'The speech model was removed.'); }}>Remove the speech model</button></div></>}
    </div>;
}
export function VoicesSettings({ workspace, notify }: { workspace: string; notify: (s: string) => void }) {
    const s = useVoiceStatus();
    const fetching = s?.model.state === 'downloading' || s?.hearing?.model.state === 'downloading';
    useEffect(() => {
        if (!fetching) return;
        const t = setInterval(() => void refreshVoice(), 1000);
        return () => clearInterval(t);
    }, [fetching]);
    if (!s) return null;
    const set = async (body: object, done?: string) => { try { await api('/voice', body); await refreshVoice(); if (done) notify(done); } catch (e) { notify(message(e)); } };
    const m = s.model;
    return <section className="card wide v-settings" id="voices-settings"><h3>Voices</h3>
        <p className="muted">KAIRO, ATLAS and LYRA read the briefing and answers aloud. The voices are made on this Mac by Kokoro, a free voice model. Nothing you hear is sent anywhere. English only for now.</p>
        {m.state === 'missing' && <><p className="fine">{m.error ? `The download did not finish: ${m.error}` : `The voice model is not downloaded yet. It is ${mb(m.total)}, from Hugging Face, one time.`}</p>
            <div className="button-row"><button className="button dark" onClick={async () => { try { await api('/voice/model', {}); await refreshVoice(); } catch (e) { notify(message(e)); } }}>Download voices ({mb(m.total)})</button></div></>}
        {m.state === 'downloading' && <div className="v-progress" role="progressbar" aria-label="Downloading the voice model" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((m.loaded || 0) / m.total * 100)}>
            <span className="fine">Downloading… {Math.round((m.loaded || 0) / m.total * 100)}% of {mb(m.total)}</span><i style={{ width: `${Math.round((m.loaded || 0) / m.total * 100)}%` }} /></div>}
        {m.state === 'ready' && <p className="fine">Ready on this Mac. {s.loaded ? 'Loaded now; it is let go 2 minutes after the last sentence.' : 'It loads only to speak.'}</p>}
        <div className="button-row">
            <label className="switch"><input type="checkbox" checked={s.enabled} onChange={e => set({ enabled: e.target.checked }, e.target.checked ? 'Voices are on.' : 'Voices are off.')} /><span />Voices {s.enabled ? 'on' : 'off'}</label>
            <label className="switch"><input type="checkbox" checked={s.autoRead} disabled={!s.enabled} onChange={e => set({ autoRead: e.target.checked })} /><span />Read the briefing when I open Studio</label>
        </div>
        <div className="v-people">{s.people.map(p => <div className="v-person" key={p.id}>
            <VoiceOrb phase={null} />
            <div className="v-person-t"><b>{p.name}</b><span>{p.role}</span><small>“{SAMPLE[p.id]}”</small></div>
            <label className="setting-select">Voice<select value={p.voice} onChange={e => set({ people: { [p.id]: { voice: e.target.value } } })}>
                <optgroup label="Female">{s.voices.filter(v => v.gender === 'female' && /^[ABC]/.test(v.grade)).map(v => <option key={v.id} value={v.id}>{v.name} · {v.accent} · {v.grade}</option>)}</optgroup>
                <optgroup label="Male">{s.voices.filter(v => v.gender === 'male' && /^[ABC]/.test(v.grade)).map(v => <option key={v.id} value={v.id}>{v.name} · {v.accent} · {v.grade}</option>)}</optgroup>
                <optgroup label="Lower quality">{s.voices.filter(v => !/^[ABC]/.test(v.grade)).map(v => <option key={v.id} value={v.id}>{v.name} · {v.gender} · {v.accent} · {v.grade}</option>)}</optgroup>
            </select></label>
            <label className="setting-select v-speed">Speed<input type="range" min={0.8} max={1.25} step={0.05} defaultValue={p.speed} onPointerUp={e => set({ people: { [p.id]: { speed: Number((e.target as HTMLInputElement).value) } } })} onKeyUp={e => set({ people: { [p.id]: { speed: Number((e.target as HTMLInputElement).value) } } })} aria-label={`Speed for ${p.name}`} /><output>{p.speed.toFixed(2)}</output></label>
            <Listen workspace={workspace} who={p.id} getText={() => SAMPLE[p.id]} label="Hear" />
        </div>)}</div>
        {m.state === 'ready' && <div className="button-row">
            {s.loaded && <button className="button" onClick={async () => { await api('/voice/unload', {}); await refreshVoice(); notify('Let go of the voice model.'); }}>Let go now</button>}
            <button className="button" onClick={async () => { if (!confirm('Remove the voice model from this Mac? You can download it again later.')) return; try { stopVoice(); await api('/voice/model', {}, 'DELETE'); await refreshVoice(); notify('The voice model was removed.'); } catch (e) { notify(message(e)); } }}>Remove the voice model</button>
        </div>}
        {s.hearing && <Listening h={s.hearing} notify={notify} />}
        <p className="fine">Voices: {s.licence}. Grades are Kokoro’s own, from A (best) to F.{s.hearing ? ` Listening: ${s.hearing.licence}.` : ''}</p>
    </section>;
}
