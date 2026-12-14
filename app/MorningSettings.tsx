import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { api, ago, message, type MorningStatus } from './model';

const fmt = (t: string) => new Date(`2000-01-01T${t}:00`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** Settings card for Morning Pull: on/off (installs or removes the Mac's timer), time, the number to text, a test text. */
export function MorningSettings({ notify }: { notify: (s: string) => void }) {
    const [m, setM] = useState<MorningStatus | null>(null);
    const [phone, setPhone] = useState('');
    const [busy, setBusy] = useState('');
    const [error, setError] = useState('');
    const [testSince, setTestSince] = useState('');
    useEffect(() => { api('/morning').then((r: MorningStatus) => { setM(r); setPhone(r.settings.phone); }).catch(e => setError(message(e))); }, []);
    // The test text is sent by the timer job; wait for it to report back (macOS may first ask to allow Messages).
    useEffect(() => {
        if (!testSince) return;
        const poll = setInterval(async () => {
            try {
                const r: MorningStatus = await api('/morning');
                setM(r);
                if (r.lastSend?.kind === 'test' && r.lastSend.at > testSince) {
                    setTestSince('');
                    notify(r.lastSend.ok ? 'Test text sent — check your iPhone.' : 'The test text failed: ' + r.lastSend.error);
                }
            } catch { }
        }, 2000);
        const stop = setTimeout(() => { setTestSince(''); notify('No answer from the morning job yet. If macOS asked about Messages, click OK and send the test again.'); }, 150000);
        return () => { clearInterval(poll); clearTimeout(stop); };
    }, [testSince]);
    if (!m) return error ? <section className="card wide"><h3>Morning Pull</h3><p className="form-error">{error}</p></section> : null;

    const save = async (key: string, patch: Record<string, unknown>) => {
        setBusy(key); setError('');
        try { const r: MorningStatus = await api('/morning/settings', patch); setM(r); setPhone(r.settings.phone); if (key === 'phone') notify('Number saved on this Mac.'); }
        catch (e) { setError(message(e)); } finally { setBusy(''); }
    };
    const test = async () => {
        setError('');
        try { const since = new Date(Date.now() - 1000).toISOString(); setM(await api('/morning/test', {})); setTestSince(since); notify('Sending a test text… If macOS asks whether “node” may control Messages, click OK.'); }
        catch (e) { setError(message(e)); }
    };
    const times = [...new Set([...Array.from({ length: 12 }, (_, i) => `${String(6 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`), m.settings.time])].sort();
    const s = m.settings;
    return <section className="card wide" id="morning-settings"><h3>Morning Pull</h3>
        <p className="muted">Every morning at the time below your Mac checks GitHub for every linked folder — even when Naveen Studio is closed, and if the Mac is asleep, as soon as it wakes. It only looks: files change only when you press Pull or Merge on the Morning page. Then it texts you how many projects changed. No project names or people are in the text.</p>
        <div className="button-row">
            <label className="switch"><input type="checkbox" checked={s.enabled} disabled={!!busy} onChange={e => save('enabled', { enabled: e.target.checked })} /><span />{s.enabled ? 'On' : 'Off'}</label>
            <label className="setting-select">at<select value={s.time} disabled={!!busy} onChange={e => save('time', { time: e.target.value })}>{times.map(t => <option key={t} value={t}>{fmt(t)}</option>)}</select></label>
        </div>
        <form className="mp-phone" onSubmit={e => { e.preventDefault(); save('phone', { phone }); }}>
            <label>Your number for the text<input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+91 98765 43210" inputMode="tel" autoComplete="off" spellCheck={false} /></label>
            <button className="button" disabled={busy === 'phone' || phone === s.phone}>Save number</button>
            <button type="button" className="button" onClick={test} disabled={!s.phone || !s.enabled || !!testSince}><MessageCircle size={15} /> {testSince ? 'Sending…' : 'Send test text'}</button>
        </form>
        <p className="muted fine">Saved only on this Mac. Use the number (with country code) or Apple ID email your iPhone uses for iMessage. {!s.enabled && 'Switch Morning Pull on to send a test.'}</p>
        {s.enabled && !s.phone && <p className="warn">Add your number to get the morning text.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <p className="muted">{m.lastRunDay === m.day ? 'Today’s check has run.' : s.enabled ? `Next check at ${fmt(s.time)}.` : 'Off — no morning check.'}
            {m.lastSend && <> Last {m.lastSend.kind === 'test' ? 'test ' : ''}text {ago(m.lastSend.at)}: {m.lastSend.ok ? 'sent' : <span className="warn">failed — {m.lastSend.error}</span>}.</>}</p>
        <FirstUnlock phone={s.phone} notify={notify} />
    </section>;
}

type Unlock = { enabled: boolean; phone: boolean; sentToday: boolean; last: { at: string; ok: boolean; error?: string } | null; preview: string };
/** The first unlock of the day texts a short summary (server/unlock-summary.js), with a link to the full report. */
function FirstUnlock({ phone, notify }: { phone: string; notify: (s: string) => void }) {
    const [u, setU] = useState<Unlock | null>(null);
    const [error, setError] = useState('');
    useEffect(() => { api('/unlock-summary').then(setU).catch(e => setError(message(e))); }, [phone]);
    if (!u) return error ? <p className="form-error">{error}</p> : null;
    const set = async (enabled: boolean) => {
        setError('');
        try { await api('/unlock-summary', { enabled }); setU(await api('/unlock-summary')); notify(enabled ? 'The first unlock of each day will text you a summary.' : 'First-unlock text is off.'); }
        catch (e) { setError(message(e)); }
    };
    return <div className="mp-unlock" id="first-unlock">
        <h4>First unlock of the day</h4>
        <p className="muted">When your PIN opens Naveen Studio for the first time each day, on the Mac or the phone, the Mac texts you a short summary for each workspace, with a link to the full report. Like the morning text, it has no project or task names.</p>
        <div className="button-row"><label className="switch"><input type="checkbox" checked={u.enabled} disabled={!u.phone && !u.enabled} onChange={e => set(e.target.checked)} /><span />{u.enabled ? 'On' : 'Off'}</label></div>
        {!u.phone && <p className="muted fine">Add your number above first.</p>}
        <pre className="mp-preview" aria-label="What the text says today">{u.preview}</pre>
        {u.last && <p className="muted fine">Last text {ago(u.last.at)}: {u.last.ok ? 'sent' : <span className="warn">not sent — {u.last.error}</span>}.{u.sentToday ? ' Today’s is sent.' : ''}</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
    </div>;
}
