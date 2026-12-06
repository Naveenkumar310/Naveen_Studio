import { useEffect, useState } from 'react';
import { Check, ChevronDown, RotateCcw, X } from 'lucide-react';
import { api, ago, message } from './model';

// Skill proposals (studio-os Phase 7): changes drafted from corrections you made three or more times in 30 days.
// Each one shows its evidence and the change; you test it and record the results, approve it, then install it into
// one of your personal skills folders (the old file is kept first) — and can roll it back.

type Test = { prompt: string; result: '' | 'passed' | 'failed'; note: string };
type Proposal = { id: string; title: string; skillName: string; mode: 'new' | 'update'; target: string; draft: string; addition: string;
    evidence: { memory: string; text: string; source: string; at: string; kept: boolean }[]; tests: Test[]; status: string; created: string; installedAt: string; since: number };
const STEP: Record<string, string> = { draft: 'Test it', tested: 'Ready to approve', approved: 'Approved, ready to install', installed: 'Installed' };

export function SkillProposals({ workspace, notify }: { workspace: string; notify: (s: string) => void }) {
    const [list, setList] = useState<Proposal[]>([]);
    const [open, setOpen] = useState('');
    const [roots, setRoots] = useState<{ path: string; label: string }[]>([]);
    const [root, setRoot] = useState('');
    const base = `/w/${workspace}/proposals`;
    const load = () => api(base).then(setList).catch(() => { });
    useEffect(() => { load(); api('/skill-roots').then((r: { path: string; label: string }[]) => { setRoots(r); setRoot(r[0]?.path || ''); }).catch(() => { }); }, [workspace]);
    const act = async (fn: () => Promise<unknown>, done: string) => { try { await fn(); notify(done); load(); } catch (e) { notify(message(e)); } };
    if (!list.length) return null;
    return <section className="proposals" aria-label="From your corrections">
        <div className="section-head"><h2>From your corrections</h2><small>{list.length} proposal{list.length === 1 ? '' : 's'} · nothing changes without your tests and your yes</small></div>
        {list.map(p => <article key={p.id} className="card proposal">
            <button className="proposal-head" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? '' : p.id)}>
                <span><b>{p.title}</b><small>{p.mode === 'update' ? `Adds rules to your skill “${p.skillName}”` : `A new personal skill “${p.skillName}”`} · {p.evidence.length} corrections · {STEP[p.status] || p.status}{p.status === 'installed' ? ` ${ago(p.installedAt)} · ${p.since} similar corrections since` : ''}</small></span>
                <ChevronDown size={18} />
            </button>
            {open === p.id && <div className="proposal-body">
                <h3>Why</h3>
                <ul className="proposal-evidence">{p.evidence.map(e => <li key={e.memory}><b>{e.text}</b><small>{e.source} · {ago(e.at)}{e.kept ? ' · kept' : ''}</small></li>)}</ul>
                <h3>The change</h3>
                <pre className="proposal-draft">{p.mode === 'update' ? p.addition.trim() : p.draft}</pre>
                {p.mode === 'update' && <p className="muted fine">Added at the end of {p.target.replace(/^.*\/skills\//, 'skills/')}; nothing else in it changes.</p>}
                {(p.status === 'draft' || p.status === 'tested') && <><h3>Test it first</h3>
                    <ol className="proposal-tests">{p.tests.map((t, i) => <li key={i}><span>{t.prompt}</span>
                        <span className="button-row"><button className={'button sm' + (t.result === 'passed' ? ' dark' : '')} onClick={() => act(() => api(`${base}/${p.id}/test`, { index: i, result: 'passed' }), 'Recorded: passed.')}><Check size={14} /> Passed</button>
                            <button className={'button sm' + (t.result === 'failed' ? ' dark' : '')} onClick={() => act(() => api(`${base}/${p.id}/test`, { index: i, result: 'failed' }), 'Recorded: failed. It cannot be approved like this.')}><X size={14} /> Failed</button></span></li>)}</ol>
                    <p className="muted fine">To try it before installing, copy the change into the skill in a test session yourself; Naveen Studio never runs Claude.</p></>}
                <div className="button-row proposal-actions">
                    {p.status === 'tested' && <button className="button dark" onClick={() => act(() => api(`${base}/${p.id}/approve`, {}), 'Approved. Install it when you are ready.')}>Approve</button>}
                    {p.status === 'approved' && <>
                        {p.mode === 'new' && roots.length > 1 && <select value={root} onChange={e => setRoot(e.target.value)} aria-label="Install into">{roots.map(r => <option key={r.path} value={r.path}>{r.label}</option>)}</select>}
                        <button className="button dark" onClick={() => act(() => api(`${base}/${p.id}/install`, { root }), 'Installed. The old file was kept; you can roll it back.')}>Install{p.mode === 'new' ? ` into ${roots.find(r => r.path === root)?.label || 'your skills'}` : ''}</button></>}
                    {p.status === 'installed' && <button className="button" onClick={() => act(() => api(`${base}/${p.id}/rollback`, {}), 'Rolled back: the skill is as it was.')}><RotateCcw size={14} /> Roll back</button>}
                    {p.status !== 'installed' && <button className="button" onClick={() => act(() => api(`${base}/${p.id}/drop`, {}), 'Dropped. This theme will not be proposed again.')}>Drop</button>}
                </div>
                <p className="muted fine">Personal skills apply to every Claude Code session on this Mac. Project folders, CLAUDE.md and AGENTS.md are never changed.</p>
            </div>}
        </article>)}
    </section>;
}
