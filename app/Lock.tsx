import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Delete, Lock } from 'lucide-react';
import { Face } from './glow/parts';
import { message, type LockStatus } from './model';
import { Entrance, entranceMode, type EntranceMode } from './Brand';
import { clearCache } from './cache';
import { Pending } from './Pending';
import { logoSoundOn, primeLogoSound, setLogoSound } from './logoSound';

// The PIN gate around the whole app. Until a PIN is set it asks for one; after that it asks for it on
// every open, and locks again after the chosen minutes without use. While locked the app is not mounted,
// so nothing from the workspace stays in the page.

async function post(url: string, body?: unknown) {
    const r = await fetch('/api' + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(data.error || 'Request failed'), { wait: data.wait || 0 });
    return data;
}

export function Gate({ children }: { children: ReactNode }) {
    const [s, setS] = useState<LockStatus | null>(null);
    const [offline, setOffline] = useState('');
    const [entrance, setEntrance] = useState<EntranceMode | null>(null);
    const load = async () => {
        try { const r = await fetch('/api/lock'); if (!r.ok) throw new Error(`The local service answered ${r.status}`); setS(await r.json()); setOffline(''); }
        catch (e) { setOffline(message(e)); }
    };
    useEffect(() => { load(); }, []);
    useEffect(() => { if (!offline) return; const t = setTimeout(load, 3000); return () => clearTimeout(t); }, [offline]);
    // Locked (by the button, the timer or the service): drop every answer kept in memory (app/cache.ts).
    useEffect(() => { if (s && !s.unlocked) clearCache(); }, [s?.unlocked]);
    useEffect(() => {
        const locked = () => setS(x => x && x.required && x.configured ? { ...x, unlocked: false } : x);
        // Settings changed "Lock after": use the new time now, not after the next unlock.
        const changed = (e: Event) => { const minutes = (e as CustomEvent<number>).detail; if (minutes > 0) setS(x => x ? { ...x, autoLock: minutes } : x); };
        window.addEventListener('studio-locked', locked);
        window.addEventListener('studio-autolock', changed);
        return () => { window.removeEventListener('studio-locked', locked); window.removeEventListener('studio-autolock', changed); };
    }, []);
    // Lock after the chosen minutes without a click, key or scroll (also counts while the tab is hidden).
    useEffect(() => {
        if (!s?.configured || !s.unlocked) return;
        let last = Date.now();
        const seen = () => { last = Date.now(); };
        const events = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
        events.forEach(e => window.addEventListener(e, seen, { passive: true }));
        const timer = setInterval(() => {
            if (Date.now() - last > s.autoLock * 60000) { post('/lock/lock').catch(() => { }); setS({ ...s, unlocked: false }); }
        }, 10000);
        return () => { events.forEach(e => window.removeEventListener(e, seen)); clearInterval(timer); };
    }, [s?.configured, s?.unlocked, s?.autoLock]);

    if (!s) return offline
        ? <LockStage mood="sad"><h1 className="g-statement sm"><span className="l2">Not answering<span className="dim">.</span></span></h1><p className="g-sub">Naveen Studio’s local service isn’t answering. Open <b>Start Naveen Studio.command</b> and keep its Terminal window open. Retrying every few seconds.</p></LockStage>
        : <div className="lock-screen"><Pending /></div>;
    if (s.required && !s.configured) return <SetPin done={() => { setEntrance(entranceMode()); setS({ ...s, configured: true, unlocked: true }); }} />;
    // The PIN was accepted: open the app now instead of asking the service again first (one round trip less,
    // which is seconds on the phone link); the status refreshes in the background.
    if (!s.unlocked) return <Unlock wait={s.wait} length={s.length || 0} done={() => { setEntrance(entranceMode()); setS(x => x && { ...x, unlocked: true, wait: 0 }); load(); }} />;
    // After the PIN: the logo writes itself and flies to the top bar over the opening app (app/Brand.tsx).
    return <>{children}{entrance && <Entrance mode={entrance} done={() => setEntrance(null)} />}</>;
}

function PinInput({ label, value, set, autoFocus }: { label: string; value: string; set: (v: string) => void; autoFocus?: boolean }) {
    return <label className="pin-field"><span>{label}</span>
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={value} autoFocus={autoFocus}
            onChange={e => set(e.target.value.replace(/\D/g, '').slice(0, 8))} aria-label={label} />
    </label>;
}

function LockStage({ mood = 'idle', look, children, side }: { mood?: 'idle' | 'happy' | 'sad'; look?: [number, number] | null; children: ReactNode; side?: ReactNode }) {
    return <div className="g-lock">
        <div className="g-lock-glow" aria-hidden="true" /><span className="g-grain" aria-hidden="true" />
        <div className="g-lock-wrap">
            <div className="g-lock-id">
                <div className={'g-mcard' + (mood === 'happy' ? ' go' : mood === 'sad' ? ' shake' : '')}>
                    <div className="g-mpanel"><Face mood={mood} look={look} /></div>
                </div>
                <span className="g-tag">Naveen Studio</span>
                {children}
            </div>
            {side}
        </div>
    </div>;
}

function SetPin({ done }: { done: () => void }) {
    const [pin, setPin] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault(); setError(''); primeLogoSound();
        if (pin.length < 4) return setError('Use 4 to 8 digits.');
        if (pin !== again) return setError('The two PINs are not the same.');
        setBusy(true);
        try { await post('/lock/setup', { pin }); done(); } catch (err) { setError(message(err)); setBusy(false); }
    };
    return <LockStage mood={error ? 'sad' : 'idle'}>
        <h1 className="g-statement sm"><span className="l2">Set a PIN<span className="dim">.</span></span></h1>
        <p className="g-sub">4 to 8 digits. Naveen Studio asks for it every time you open it. Only a scrambled copy is kept on this Mac; nobody, including Claude, can read it back.</p>
        <form className="g-pin-form" onSubmit={submit}>
            <PinInput label="New PIN" value={pin} set={setPin} autoFocus />
            <PinInput label="Type it again" value={again} set={setAgain} />
            {error && <p className="g-pin-error" role="alert">{error}</p>}
            <button className="g-cta" disabled={busy}>{busy ? 'Saving…' : 'Set PIN and open'}</button>
            <p className="g-fine">Forgot it later? Delete <code>system/configurations/lock.json</code> in the Naveen Studio folder and set a new one.</p>
        </form>
    </LockStage>;
}

const KEYS: [string, string][] = [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ']];

function Unlock({ wait: initialWait, length, done }: { wait: number; length: number; done: () => void }) {
    const [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [wait, setWait] = useState(initialWait);
    const [mood, setMood] = useState<'idle' | 'happy' | 'sad'>('idle');
    // PIN length: known from the server, else assume 4 like a phone. Only if a 4-digit try fails while the length
    // is unknown does the keypad allow up to 8 digits with an OK key (a PIN longer than 4, set before lengths were kept).
    const [longer, setLonger] = useState(false);
    const full = length || (longer ? 0 : 4);
    const [pressed, setPressed] = useState('');
    useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
    const pinRef = useRef(pin); pinRef.current = pin;
    const submit = async () => {
        const value = pinRef.current;
        if (value.length < 4 || wait > 0 || busy) return;
        setBusy(true); setError('');
        try { await post('/lock/unlock', { pin: value }); setMood('happy'); setTimeout(done, 480); }
        catch (err: any) { if (!length && value.length === 4) setLonger(true); setError(message(err)); setWait(err.wait || 0); setPin(''); setBusy(false); setMood('sad'); setTimeout(() => setMood('idle'), 650); }
    };
    const press = (k: string) => {
        if (busy) return;
        primeLogoSound();   // browsers allow sound only after a tap or key: this one lets the entrance after the PIN play its sound
        setPressed(k); setTimeout(() => setPressed(''), 110);
        if (k === 'del') setPin(v => v.slice(0, -1));
        else if (k === 'ok') submit();
        else { setError(''); setPin(v => (v + k).slice(0, full || 8)); }
    };
    // Like a phone: once the PIN's length is known, the last digit opens the studio without OK.
    useEffect(() => { if (full && pin.length === full && !busy && wait <= 0) submit(); }, [pin]);
    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (e.metaKey || e.ctrlKey || e.altKey) return;
            if (/^\d$/.test(e.key)) press(e.key);
            else if (e.key === 'Backspace') press('del');
            else if (e.key === 'Enter') { e.preventDefault(); press('ok'); }
        };
        window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
    });
    const dots = full || Math.max(4, pin.length);
    const look: [number, number] | null = pin.length ? [(pin.length - (dots + 1) / 2) * 2.5, 5] : null;
    const keypad = <div className="g-keypad" role="group" aria-label="PIN keypad">
        {KEYS.map(([d, l]) => <button key={d} type="button" className={'g-key' + (pressed === d ? ' press' : '')} onClick={() => press(d)} aria-label={d}><span className="d">{d}</span>{l && <small>{l}</small>}</button>)}
        {full ? <span aria-hidden="true" /> : <button type="button" className={'g-key plain ok' + (pin.length >= 4 && !wait ? ' ready' : '')} onClick={() => press('ok')} disabled={pin.length < 4 || wait > 0 || busy} aria-label="Unlock">OK</button>}
        <button type="button" className={'g-key' + (pressed === '0' ? ' press' : '')} onClick={() => press('0')} aria-label="0"><span className="d">0</span></button>
        <button type="button" className="g-key plain" onClick={() => press('del')} aria-label="Delete"><Delete size={24} /></button>
    </div>;
    return <LockStage mood={mood} look={look} side={keypad}>
        <h1 className="g-statement sm"><span className="l2">Welcome back<span className="dim">.</span></span></h1>
        <p className="g-sub">{busy ? 'Checking…' : 'Enter your PIN to open the studio.'}</p>
        <div className={'g-pdots' + (mood === 'sad' ? ' shake' : '')} aria-label={`${pin.length} digits entered`}>{Array.from({ length: dots }, (_, k) => <i key={k} className={k < pin.length ? 'on' : ''} />)}</div>
        <p className="g-pin-error" role="alert">{wait > 0 ? `Too many wrong tries. Try again in ${wait} s.` : error || '\u00a0'}</p>
    </LockStage>;
}

/** Settings card: auto-lock time, change PIN, lock now. */
export function LockSettings({ notify }: { notify: (s: string) => void }) {
    const [s, setS] = useState<LockStatus | null>(null);
    const [current, setCurrent] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState('');
    const [sound, setSound] = useState(logoSoundOn);
    useEffect(() => { fetch('/api/lock').then(r => r.json()).then(setS).catch(() => { }); }, []);
    if (!s || !s.required) return null;
    const change = async (e: FormEvent) => {
        e.preventDefault(); setError('');
        if (pin.length < 4) return setError('Use 4 to 8 digits.');
        if (pin !== again) return setError('The two new PINs are not the same.');
        try { await post('/lock/change', { current, pin }); setCurrent(''); setPin(''); setAgain(''); notify('PIN changed. Other open windows were locked.'); }
        catch (err) { setError(message(err)); }
    };
    return <section className="card wide"><h3>PIN lock</h3>
        <p className="muted">Naveen Studio asks for your PIN each time you open it, and locks again after the time below without use, when the tab is closed, or when the Mac sleeps.</p>
        <div className="button-row">
            <label className="setting-select">Lock after<select value={s.autoLock} onChange={async e => { try { const r = await fetch('/api/lock/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: Number(e.target.value) }) }); if (r.ok) { const next: LockStatus = await r.json(); setS(next); window.dispatchEvent(new CustomEvent('studio-autolock', { detail: next.autoLock })); } } catch { } }}>
                {[5, 15, 30, 60].map(n => <option key={n} value={n}>{n} minutes</option>)}</select></label>
            <button className="button" onClick={() => { post('/lock/lock').finally(() => window.dispatchEvent(new Event('studio-locked'))); }}><Lock size={15} /> Lock now</button>
        </div>
        <label className="switch"><input type="checkbox" checked={sound} onChange={e => { const on = e.target.checked; setLogoSound(on); setSound(on); notify(on ? 'The logo plays its sound after your PIN.' : 'The logo opens without sound.'); }} /><span />Sound with the logo after the PIN</label>
        <p className="muted fine">A short typewriter sound as the logo writes itself. Your iPhone's silent switch mutes it. This choice is kept on this device only.</p>
        <form className="pin-change" onSubmit={change}>
            <PinInput label="Current PIN" value={current} set={setCurrent} />
            <PinInput label="New PIN" value={pin} set={setPin} />
            <PinInput label="New PIN again" value={again} set={setAgain} />
            <button className="button" disabled={!current || !pin}>Change PIN</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
    </section>;
}

/** Lock right away (top bar button). */
export function lockNow() { post('/lock/lock').catch(() => { }).finally(() => window.dispatchEvent(new Event('studio-locked'))); }
