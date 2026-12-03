import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import { message, type LockStatus } from './model';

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
    const load = async () => {
        try { const r = await fetch('/api/lock'); if (!r.ok) throw new Error(`The local service answered ${r.status}`); setS(await r.json()); setOffline(''); }
        catch (e) { setOffline(message(e)); }
    };
    useEffect(() => { load(); }, []);
    useEffect(() => { if (!offline) return; const t = setTimeout(load, 3000); return () => clearTimeout(t); }, [offline]);
    useEffect(() => {
        const locked = () => setS(x => x ? { ...x, unlocked: false } : x);
        window.addEventListener('studio-locked', locked);
        return () => window.removeEventListener('studio-locked', locked);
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

    if (!s) return <div className="lock-screen">{offline
        ? <div className="lock-card"><h2>My Studio’s local service isn’t answering</h2><p className="muted">Open <b>Start My Studio.command</b> and keep its Terminal window open. Retrying every few seconds.</p></div>
        : <div className="loading"><RefreshCw size={20} /> Opening My Studio…</div>}</div>;
    if (s.required && !s.configured) return <SetPin done={() => setS({ ...s, configured: true, unlocked: true })} />;
    if (!s.unlocked) return <Unlock wait={s.wait} done={() => load()} />;
    return <>{children}</>;
}

function PinInput({ label, value, set, autoFocus }: { label: string; value: string; set: (v: string) => void; autoFocus?: boolean }) {
    return <label className="pin-field"><span>{label}</span>
        <input type="password" inputMode="numeric" autoComplete="off" maxLength={8} value={value} autoFocus={autoFocus}
            onChange={e => set(e.target.value.replace(/\D/g, '').slice(0, 8))} aria-label={label} />
    </label>;
}

function SetPin({ done }: { done: () => void }) {
    const [pin, setPin] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
    const submit = async (e: FormEvent) => {
        e.preventDefault(); setError('');
        if (pin.length < 4) return setError('Use 4 to 8 digits.');
        if (pin !== again) return setError('The two PINs are not the same.');
        setBusy(true);
        try { await post('/lock/setup', { pin }); done(); } catch (err) { setError(message(err)); setBusy(false); }
    };
    return <div className="lock-screen"><form className="lock-card" onSubmit={submit}>
        <span className="lock-mark"><Lock size={22} /></span>
        <h1>Set a PIN for My Studio</h1>
        <p className="muted">4 to 8 digits. My Studio will ask for it every time you open it. Only a scrambled copy is kept on this Mac — nobody, including Claude, can read the PIN back.</p>
        <PinInput label="New PIN" value={pin} set={setPin} autoFocus />
        <PinInput label="Type it again" value={again} set={setAgain} />
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button dark" disabled={busy}>{busy ? 'Saving…' : 'Set PIN and open'}</button>
        <p className="fine muted">Forgot it later? Delete <code>system/configurations/lock.json</code> in the My Studio folder and set a new one.</p>
    </form></div>;
}

function Unlock({ wait: initialWait, done }: { wait: number; done: () => void }) {
    const [pin, setPin] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false), [wait, setWait] = useState(initialWait);
    const input = useRef<HTMLDivElement>(null);
    useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
    const submit = async (e: FormEvent) => {
        e.preventDefault();
        if (!pin || wait > 0) return;
        setBusy(true); setError('');
        try { await post('/lock/unlock', { pin }); done(); }
        catch (err: any) { setError(message(err)); setWait(err.wait || 0); setPin(''); setBusy(false); input.current?.querySelector('input')?.focus(); }
    };
    return <div className="lock-screen"><form className="lock-card" onSubmit={submit}>
        <span className="lock-mark"><Lock size={22} /></span>
        <h1>My Studio is locked</h1>
        <p className="muted">Enter your PIN to open it.</p>
        <div ref={input}><PinInput label="PIN" value={pin} set={setPin} autoFocus /></div>
        {error && <p className="form-error" role="alert">{wait > 0 ? `Too many wrong tries. Try again in ${wait} s.` : error}</p>}
        <button className="button dark" disabled={busy || wait > 0 || !pin}>{busy ? 'Checking…' : 'Unlock'}</button>
    </form></div>;
}

/** Settings card: auto-lock time, change PIN, lock now. */
export function LockSettings({ notify }: { notify: (s: string) => void }) {
    const [s, setS] = useState<LockStatus | null>(null);
    const [current, setCurrent] = useState(''), [pin, setPin] = useState(''), [again, setAgain] = useState(''), [error, setError] = useState('');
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
        <p className="muted">My Studio asks for your PIN each time you open it, and locks again after the time below without use, when the tab is closed, or when the Mac sleeps.</p>
        <div className="button-row">
            <label className="setting-select">Lock after<select value={s.autoLock} onChange={async e => { try { const r = await fetch('/api/lock/auto', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ minutes: Number(e.target.value) }) }); if (r.ok) setS(await r.json()); } catch { } }}>
                {[5, 15, 30, 60].map(n => <option key={n} value={n}>{n} minutes</option>)}</select></label>
            <button className="button" onClick={() => { post('/lock/lock').finally(() => window.dispatchEvent(new Event('studio-locked'))); }}><Lock size={15} /> Lock now</button>
        </div>
        <form className="pin-change" onSubmit={change}>
            <PinInput label="Current PIN" value={current} set={setCurrent} />
            <PinInput label="New PIN" value={pin} set={setPin} />
            <PinInput label="New PIN again" value={again} set={setAgain} />
            <button className="button" disabled={!current || !pin}>Change PIN</button>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
    </section>;
}
