import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDownToLine, Check, CircleX, Copy, Eye, GitBranch, GitMerge, MessageCircle, RefreshCw, Settings as SettingsIcon, Sun, TriangleAlert, Upload } from 'lucide-react';
import { api, message, initials, type MorningFolder, type MorningHint, type MorningStatus } from './model';
import { DotMatrix, DotSphere, Slider } from './glow/parts';
import { Listen } from './Voice';
import { Pending } from './Pending';

// Morning Pull, one project at a time (idea B in docs/concepts/morning-pull.html): Studio asks about each
// folder with new changes on GitHub — Pull, Merge for me, Check again, Show me, Skip — then shows a summary.

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const names = (a: string[]) => a.length <= 1 ? (a[0] || 'Someone') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function when(iso: string) {
    const d = new Date(iso), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
    if (d.toDateString() === now.toDateString()) return clock(iso);
    if (d.toDateString() === y.toDateString()) return 'Yesterday ' + clock(iso);
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
const tones = ['#2563eb', '#d0367a', '#0f8a63', '#7c3aed', '#c2620a', '#0e7490', '#b91c1c'];
const tone = (name: string) => tones[[...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % tones.length];
const copy = (text: string, done: (s: string) => void) => navigator.clipboard.writeText(text).then(() => done('Copied: ' + text), () => done('Copy failed — select the command instead.'));

export function MorningPage({ workspace, openSettings, openVoices, onPending }: { workspace: string; openSettings: () => void; openVoices?: () => void; onPending?: (n: number) => void }) {
    const [m, setM] = useState<MorningStatus | null>(null);
    const [error, setError] = useState('');
    const [all, setAll] = useState(false);
    const [busy, setBusy] = useState('');
    const [toast, setToast] = useState('');
    const [enter, setEnter] = useState(0);
    const toastTimer = useRef(0);
    const show = (text: string) => { setToast(text); clearTimeout(toastTimer.current); toastTimer.current = window.setTimeout(() => setToast(''), 3600); };
    const load = async () => { try { setM(await api('/morning')); setError(''); } catch (e) { setError(message(e)); } };
    useEffect(() => { load(); return () => clearTimeout(toastTimer.current); }, []);
    useEffect(() => { const t = setTimeout(load, m?.checking ? 1500 : 30000); return () => clearTimeout(t); }, [m]);
    useEffect(() => { if (m) onPending?.(m.pending); }, [m?.pending]);

    const folders = m?.check?.folders || [];
    const decision = (f: MorningFolder) => m?.decisions[f.id];
    const decided = (f: MorningFolder) => !!decision(f) && decision(f)!.upstreamHead === f.upstreamHead;
    const queue = folders.filter(f => f.status === 'ok' && (f.behind || 0) > 0 && !decided(f) && f.state !== 'no-upstream');
    const handled = folders.filter(f => decision(f) && !queue.includes(f));
    const current = queue[0];
    const counts = new Map<string, number>();
    folders.forEach(f => counts.set(f.projectName, (counts.get(f.projectName) || 0) + 1));
    const title = (f: MorningFolder) => (counts.get(f.projectName) || 0) > 1 ? `${f.projectName} · ${f.folder}` : f.projectName;

    async function act(f: MorningFolder, action: string) {
        if (busy) return;
        setBusy(f.id + ':' + action);
        try {
            const r = await api(`/morning/folders/${f.id}/${action}`, {});
            const before = f.state;
            setM(r.status); setAll(false);
            if (action === 'skip') show(`Skipped ${title(f)} — it will be in tomorrow’s check.`);
            else if (action === 'recheck') { const now = r.status.check?.folders.find((x: MorningFolder) => x.id === f.id); show(now?.state === before ? 'Checked again: still the same.' : 'Checked again — updated.'); }
            else if (action !== 'undo') show(`${title(f)}: ${r.result.message}`);
            if (action !== 'undo' && action !== 'recheck') setEnter(e => e + 1);
        } catch (e) { show(message(e)); }
        finally { setBusy(''); }
    }
    const check = async () => { try { setM(await api('/morning/check', {})); } catch (e) { show(message(e)); } };

    useEffect(() => {
        const key = (e: KeyboardEvent) => {
            if (!current || busy || e.metaKey || e.ctrlKey || e.altKey) return;
            if ((e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return;
            const k = e.key.toLowerCase();
            const action = k === 'p' && current.state === 'safe' ? 'pull' : k === 'm' && current.state === 'diverged' ? 'merge'
                : k === 'c' && (current.state === 'clash' || current.state === 'diverged-dirty') ? 'recheck' : k === 's' ? 'skip' : '';
            if (k === 'v') { e.preventDefault(); setAll(a => !a); }
            else if (action) { e.preventDefault(); act(current, action); }
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    });

    if (!m) return error ? <div className="page-error" role="alert"><h2>Morning Pull couldn’t be loaded</h2><p className="muted">{error}</p><button className="button dark" onClick={load}>Try again</button></div>
        : <Pending />;
    const hour = new Date().getHours();
    const segments = [...handled, ...queue];

    const pull = folders.filter(f => f.status === 'ok' && (f.behind || 0) > 0).length, push = folders.filter(f => f.status === 'ok' && (f.ahead || 0) > 0).length;
    const fresh = folders.filter(f => f.status === 'ok' && f.state === 'up-to-date').length;
    const value = m.checking ? (m.progress?.done ?? 0) : queue.length ? queue.length : folders.length;
    const label = m.checking ? 'checking GitHub…' : queue.length ? (queue.length === 1 ? 'project to decide' : 'projects to decide') : (folders.length === 1 ? 'folder checked' : 'folders checked');
    const checkedAt = m.check ? (m.check.day === m.day ? `Checked at ${clock(m.check.at)}` : `Last check · ${new Date(m.check.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${clock(m.check.at)}`) : 'Not checked yet today';
    // ATLAS (Engineering & Execution) reads the check aloud: only what this page shows, project names and counts.
    const spoken = () => !m.check ? '' : [
        checkedAt + '.',
        queue.length ? `${queue.length} ${queue.length === 1 ? 'project has' : 'projects have'} new changes on GitHub for you to decide: ${queue.slice(0, 6).map(title).join(', ')}${queue.length > 6 ? `, and ${queue.length - 6} more` : ''}.` : 'Nothing new on GitHub for you to decide.',
        `${fresh} up to date, ${push} to push, ${pull} to pull.`,
    ].join(' ');

    return <>
    <section className="g-mhero" aria-label="Morning Pull">
        <div className="g-dotgrid" aria-hidden="true" />
        <div className="g-phero-top">
            <span className="g-circle-spacer" />
            <h1 className="g-ttl">Morning Pull</h1>
            <button className="g-circle" onClick={openSettings} aria-label="Morning Pull settings" title="Morning Pull settings"><SettingsIcon size={20} /></button>
        </div>
        <p className="g-when top">{m.checking ? `Checking GitHub… ${m.progress ? `${m.progress.done} of ${m.progress.total} folders` : ''}` : checkedAt}</p>
        <div className="g-orbit"><div className="g-orbit-in"><DotSphere scanning={m.checking} /><div className="g-readout"><DotMatrix value={value} animate={!m.checking} label={`${value} ${label}`} /><span className="g-lbl">{label}</span></div></div></div>
        {!!folders.length && <div className="g-chips"><span className="g-chip">{fresh} up to date</span><span className="g-chip">{push > 0 && <i className="g-blue-dot" />}{push} to push</span><span className="g-chip">{pull > 0 && <i className="g-blue-dot" />}{pull} to pull</span></div>}
        {!!m.check && !m.checking && <div className="g-mvoice"><Listen workspace={workspace} who="atlas" getText={spoken} tone="glow" onSetup={openVoices} /></div>}
        <div className="g-mslide"><Slider label={m.checking ? 'Checking…' : 'Slide to check now'} onCommit={check} disabled={m.checking} hold={600} /></div>
    </section>
    <div className="mp">
        {!m.settings.enabled && <div className="notice"><span>Morning Pull is off. Switch it on to get a text every morning at {m.settings.time.replace(/^0/, '')}.</span><button className="button" onClick={openSettings}>Open settings</button></div>}
        {m.checkError && <div className="notice" role="alert"><span>The check didn’t finish: {m.checkError}</span></div>}

        {!m.check ? <section className="mp-card mp-empty">
            <span className="mp-sun"><Sun size={26} /></span>
            <h2 className="mp-say">{m.checking ? 'Looking at GitHub…' : 'Studio hasn’t checked GitHub today.'}</h2>
            <p className="muted">{m.checking ? 'This takes up to a minute. Nothing in your folders changes.' : 'Check now to see what your teammates pushed. Nothing in your folders changes until you press Pull.'}</p>
            {!m.checking && <div><button className="button dark" onClick={check}><RefreshCw size={16} /> Check now</button></div>}
        </section> : current ? <>
            <div className="mp-progress" aria-label={`${handled.length + 1} of ${segments.length}`}>{segments.map(f => <span key={f.id} className={f === current ? 'now' : decision(f) && !queue.includes(f) ? 'on' : ''} />)}</div>
            <Card key={current.id + enter} f={current} title={title(current)} all={all} setAll={setAll} busy={busy} act={act} show={show} />
            <p className="mp-keys">{handled.length + 1} of {segments.length} · Studio asks about one project at a time</p>
        </> : <Done m={m} folders={folders} handled={handled} title={title} act={act} show={show} />}
        {toast && <div className="mp-toast" role="status">{toast}</div>}
    </div></>;
}

function Card({ f, title, all, setAll, busy, act, show }: { f: MorningFolder; title: string; all: boolean; setAll: (fn: (a: boolean) => boolean) => void; busy: string; act: (f: MorningFolder, a: string) => void; show: (s: string) => void }) {
    const behind = f.behind || 0, ahead = f.ahead || 0;
    const authors = (f.authors || []).map(a => a.name);
    const people = names(authors.length > 3 ? [...authors.slice(0, 2), `${authors.length - 2} others`] : authors);
    const where = f.areas?.length ? <> — mostly in <code>{f.areas[0]}</code>{f.areas[1] && <> and <code>{f.areas[1]}</code></>}</> : null;
    const say: ReactNode = f.state === 'safe' ? <>{people} made <b>{plural(behind, 'change')}</b>{where}. <span className="q">Pull them?</span></>
        : f.state === 'clash' ? <>{people} made <b>{plural(behind, 'change')}</b>{where} — <span className="q">some touch files you’re still editing.</span></>
        : <>{people} made <b>{plural(behind, 'change')}</b>, and you have <b>{plural(ahead, 'commit')}</b> of your own. <span className="q">Combine them?</span></>;
    const spinning = (a: string) => busy === f.id + ':' + a;
    const commits = (f.commits || []).slice(0, all ? undefined : 3);
    const more = behind - commits.length;
    const primary = f.state === 'safe'
        ? <button className="button dark lg" onClick={() => act(f, 'pull')} disabled={!!busy}>{spinning('pull') ? <><RefreshCw size={16} className="spin" /> Pulling…</> : <><ArrowDownToLine size={16} /> Pull <kbd>P</kbd></>}</button>
        : f.state === 'diverged'
            ? <button className="button dark lg" onClick={() => act(f, 'merge')} disabled={!!busy}>{spinning('merge') ? <><RefreshCw size={16} className="spin" /> Merging…</> : <><GitMerge size={16} /> Merge for me <kbd>M</kbd></>}</button>
            : <button className="button lg" onClick={() => act(f, 'recheck')} disabled={!!busy}>{spinning('recheck') ? <><RefreshCw size={16} className="spin" /> Checking…</> : <><RefreshCw size={16} /> Check again <kbd>C</kbd></>}</button>;
    return <section className="mp-card mp-enter" aria-live="polite">
        <div className="mp-label">
            <span className={`app-icon large cover-${f.color || 'lilac'}`} aria-hidden="true">{initials(f.projectName)}</span>
            <span className="mp-title"><b>{title}</b>{f.remoteUrl && <small>{f.remoteUrl}</small>}</span>
            <span className="chip mono"><GitBranch size={13} />{f.branch}</span>
            <Status f={f} />
        </div>
        <h2 className="mp-say">{say}</h2>
        {f.state === 'safe' ? <p className="mp-ok"><Check size={18} /> {f.editingOthers ? 'Safe — your unfinished work in other files stays as it is.' : 'Safe — your own work is committed and nothing clashes.'}</p>
            : f.state === 'clash' ? <Reason title={`You’re still editing ${plural(f.clash?.length || 0, 'file')} that also changed on GitHub.`} files={f.clash}>
                Pulling now would overwrite your work, so Studio won’t. Finish and commit {f.clash?.length === 1 ? 'that file' : 'those files'}, then press Check again.</Reason>
            : <Reason title={`You have ${plural(ahead, 'commit')} GitHub doesn’t have, and GitHub has ${behind} you don’t.`}>
                {f.state === 'diverged' ? '“Merge for me” combines them on your Mac. If anything clashes, it undoes everything and tells you. Nothing is pushed.'
                    : 'You also have unfinished changes. Commit them first, then press Check again and Merge for me.'}</Reason>}
        <ul className="mp-commits">{commits.map(c => <li key={c.sha}>
            <span className="mp-av" style={{ background: tone(c.author) }} aria-hidden="true">{c.self ? 'Y' : initials(c.author)}</span>
            <span className="mp-subject">{c.subject}</span><span className="mp-meta">{c.self ? 'You' : c.author} · {when(c.when)}</span><span className="mp-files">{plural(c.files, 'file')}</span>
        </li>)}{more > 0 && <li className="mp-more">and {plural(more, 'more change')}</li>}</ul>
        <Hints hints={f.hints || []} after show={show} />
        <div className="button-row mp-actions">
            {primary}
            <button className="button lg" onClick={() => setAll(a => !a)} aria-expanded={all}><Eye size={16} /> {all ? 'Show less' : 'Show me everything'} <kbd>V</kbd></button>
            <button className="button ghost lg" onClick={() => act(f, 'skip')} disabled={!!busy}>Skip today <kbd>S</kbd></button>
        </div>
    </section>;
}

function Status({ f }: { f: MorningFolder }) {
    if (f.state === 'safe') return <span className="mp-status safe"><Check size={14} /> Safe to pull</span>;
    if (f.state === 'clash') return <span className="mp-status need"><TriangleAlert size={14} /> Clashes with your work</span>;
    return <span className="mp-status need"><TriangleAlert size={14} /> Needs a merge</span>;
}
function Reason({ title, files, children }: { title: string; files?: string[]; children: ReactNode }) {
    return <div className="mp-reason"><TriangleAlert size={18} /><div><b>{title}</b>
        {!!files?.length && <div className="mp-reason-files">{files.slice(0, 8).map(x => <code key={x}>{x}</code>)}{files.length > 8 && <span>+{files.length - 8} more</span>}</div>}
        <span>{children}</span></div></div>;
}
function Hints({ hints, after, show }: { hints: MorningHint[]; after?: boolean; show: (s: string) => void }) {
    if (!hints.length) return null;
    return <div className="mp-hints">{hints.map(h => <span key={h.text} className="mp-hint"><b>{h.text}</b>{h.cmd && <> {after ? '— after pulling, run' : '— now run'} <code>{h.cmd}</code>
        {!after && <button className="mp-mini" onClick={() => copy(h.cmd, show)}><Copy size={13} /> Copy</button>}</>}</span>)}</div>;
}

function Done({ m, folders, handled, title, act, show }: { m: MorningStatus; folders: MorningFolder[]; handled: MorningFolder[]; title: (f: MorningFolder) => string; act: (f: MorningFolder, a: string) => void; show: (s: string) => void }) {
    const d = (f: MorningFolder) => m.decisions[f.id];
    const pulled = handled.filter(f => d(f)?.action !== 'skip'), skipped = handled.filter(f => d(f)?.action === 'skip');
    const next = pulled.flatMap(f => (d(f)?.hints || []).filter(h => h.cmd).map(h => ({ f, h })));
    const seen = new Set<string>();
    const branches = folders.filter(f => f.branches?.length && !seen.has(f.repoKey || f.id) && seen.add(f.repoKey || f.id)).flatMap(f => f.branches!.map(b => ({ b, f })));
    const ahead = folders.filter(f => f.status === 'ok' && f.state === 'ahead');
    const trouble = folders.filter(f => ['no-access', 'offline', 'slow', 'fetch-failed', 'missing'].includes(f.status));
    const quiet = folders.filter(f => f.status === 'ok' && f.state === 'up-to-date' && !d(f));
    const loose = folders.filter(f => f.status === 'no-remote' || f.state === 'no-upstream' || f.state === 'detached');
    const digits = /^\+?\d+$/.test(m.settings.phone) ? m.settings.phone.replace('+', '') : '';
    // After deciding, the WhatsApp message is the morning's outcome — counts only, like the text.
    const summary = handled.length ? `☀️ Morning Pull: pulled ${pulled.length}, skipped ${skipped.length}${trouble.length ? `, ${trouble.length} couldn’t be checked` : ''}.` : m.message;
    const query = `${digits ? `phone=${digits}&` : ''}text=${encodeURIComponent(summary)}`;
    const wa = m.whatsappApp ? `whatsapp://send?${query}` : `https://web.whatsapp.com/send?${query}`;
    return <>
        <section className="mp-card mp-enter">
            <span className="mp-sun"><Sun size={26} /></span>
            <h2 className="mp-say">{handled.length ? 'That’s everything for this morning.' : 'Nothing new on GitHub today.'}</h2>
            <div className="mp-stats"><div><b>{pulled.length}</b>Pulled</div><div><b>{skipped.length}</b>Skipped</div><div><b>{branches.length}</b>Teammates’ branches</div></div>
            {!!next.length && <div className="mp-list"><h3>Run these next</h3>{next.map(({ f, h }) => <div className="mp-row" key={f.id + h.cmd}>
                <span className={`app-icon cover-${f.color || 'lilac'}`} aria-hidden="true">{initials(f.projectName)}</span>
                <span className="mp-row-main"><b>{title(f)}</b><small>{h.text}</small></span><code>{h.cmd}</code>
                <button className="mp-mini" onClick={() => copy(h.cmd, show)}><Copy size={13} /> Copy</button></div>)}</div>}
            {!!skipped.length && <div className="mp-list"><h3>Skipped today</h3>{skipped.map(f => <div className="mp-row" key={f.id}>
                <span className={`app-icon cover-${f.color || 'lilac'}`} aria-hidden="true">{initials(f.projectName)}</span>
                <span className="mp-row-main"><b>{title(f)}</b><small>{plural(f.behind || 0, 'change')} waiting</small></span>
                <button className="button slim" onClick={() => act(f, 'undo')}>Undo</button></div>)}</div>}
            <div className="button-row"><a className="button dark" href={wa} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} /> Send to WhatsApp</a></div>
            <details className="fine muted"><summary>What the message says</summary><p style={{ whiteSpace: 'pre-wrap' }}>{summary}</p></details>
        </section>
        {!!branches.length && <section className="mp-section"><h3>Teammates’ branches</h3><p className="muted">New work on GitHub that isn’t on your branch. Nothing to decide.</p>
            <div className="mp-rows">{branches.map(({ b, f }) => <div className="mp-row" key={f.id + b.name}>
                <span className="mp-av" style={{ background: tone(b.author) }} aria-hidden="true">{initials(b.author)}</span>
                <span className="mp-row-main"><span className="mono">{b.name} <span className={'mp-tag' + (b.kind === 'new' ? ' new' : '')}>{b.kind === 'new' ? 'New branch' : b.kind === 'moved' ? (b.newCommits ? `${plural(b.newCommits, 'new commit')}` : 'Updated') : 'Updated today'}</span></span>
                    <small>{b.author} · {f.projectName} · {when(b.when)}</small></span></div>)}</div></section>}
        {!!ahead.length && <section className="mp-section"><h3><Upload size={16} /> Your work not on GitHub yet</h3>
            <div className="mp-rows">{ahead.map(f => <div className="mp-row" key={f.id}><span className={`app-icon cover-${f.color || 'lilac'}`} aria-hidden="true">{initials(f.projectName)}</span>
                <span className="mp-row-main"><b>{title(f)}</b><small>{f.branch} · {plural(f.ahead || 0, 'commit')} to push</small></span></div>)}</div></section>}
        {!!trouble.length && <section className="mp-section"><h3><CircleX size={16} /> Couldn’t check</h3>
            <div className="mp-rows">{trouble.map(f => <div className="mp-row" key={f.id}><span className={`app-icon cover-${f.color || 'lilac'}`} aria-hidden="true">{initials(f.projectName)}</span>
                <span className="mp-row-main"><b>{title(f)}</b><small>{f.status === 'no-access' ? 'Your GitHub account can’t read this repository — ask to be added' : f.status === 'missing' ? 'This folder is no longer on your Mac — unlink it in Settings' : f.error}</small></span></div>)}</div></section>}
        {(!!quiet.length || !!loose.length) && <section className="mp-quiet">
            {!!quiet.length && <div><b><Check size={16} /> No changes</b><span>{quiet.map(title).join(' · ')}</span></div>}
            {!!loose.length && <div><b><GitBranch size={16} /> Not followed on GitHub</b><span>{loose.map(title).join(' · ')}</span></div>}
        </section>}
        <p className="mp-keys">Checked at {clock(m.check!.at)}{m.settings.enabled ? ` · next check tomorrow at ${m.settings.time.replace(/^0/, '')}` : ''}</p>
    </>;
}
