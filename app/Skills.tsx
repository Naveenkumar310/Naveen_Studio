import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { SkillProposals } from './Proposals';
import { ArrowLeft, ChevronDown, ChevronRight, Copy, File, FileCode, FileImage, FileText, Folder, FolderOpen, Globe, Library, RefreshCw, Search } from 'lucide-react';
import SafeMarkdown from './SafeMarkdown';
import { api, message, ago } from './model';
import { SkillIcon, FolderArt, skillArt, kinds } from './skillArt';

export type Skill = {
    id: string; name: string; description: string; scope: 'global' | 'project' | 'personal' | 'claude.ai' | 'plugin'; group: string; where: string;
    project: string; folder: string; path: string; rel: string; target: string; agent: 'claude' | 'agents';
    hash: string; files: number; tree: { path: string; size: number }[]; updated: string; copies: number; size: number;
};
type SkillsData = { skills: Skill[]; folders: { linked: number; withSkills: number; missing: number }; claudeDir: string; checked: string };
/** All copies of one skill name. `versions` are the distinct SKILL.md texts, most recently changed first. */
type Group = { key: string; name: string; description: string; items: Skill[]; versions: string[] };
type Node = { id: string; label: string; groups: Group[]; children: Node[]; hint?: string };

const scopeOrder = ['global', 'project', 'personal', 'claude.ai', 'plugin'];
/** Studio's own skill library, linked into every linked folder (server/globalskills.js). */
type GlobalData = {
    enabled: boolean; last: string | null; skills: { name: string }[];
    folders: { total: number; linked: number; missing: number };
    own: { folder: string; project: string; skills: string[] }[]; notLinked: { folder: string; project: string; skills: string[] }[];
};
const folderWord = (n: number) => `${n} ${n === 1 ? 'folder' : 'folders'}`;
const FRONT = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const TEXT = /\.(md|markdown|mdx|txt|json|jsonc|ya?ml|toml|ini|cfg|csv|tsv|xml|svg|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|swift|kt|java|sh|bash|zsh|sql|lua|php)$|(^|\/)(LICENSE|NOTICE|README|Makefile|Dockerfile)$/i;
const fileCount = (n: number) => `${n >= 500 ? '500+' : n} ${n === 1 ? 'file' : 'files'}`;
const bytes = (n: number) => n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
const count = (n: number) => `${n} ${n === 1 ? 'skill' : 'skills'}`;

function groupSkills(skills: Skill[]): Group[] {
    const byName = new Map<string, Skill[]>();
    for (const s of skills) { const key = s.name.toLowerCase(); byName.set(key, [...(byName.get(key) || []), s]); }
    return [...byName.entries()].map(([key, list]) => {
        const items = [...list].sort((a, b) => scopeOrder.indexOf(a.scope) - scopeOrder.indexOf(b.scope) || a.where.localeCompare(b.where));
        const versions = [...new Set([...items].sort((a, b) => b.updated.localeCompare(a.updated)).map(s => s.hash))];
        const lead = items.find(s => s.hash === versions[0]) || items[0];
        return { key, name: lead.name, description: lead.description, items, versions };
    }).sort((a, b) => a.name.localeCompare(b.name));
}

/** The library tree: where skills live (Sources) or what they do (Kinds). */
function buildTree(groups: Group[], mode: 'Sources' | 'Kinds'): Node {
    const node = (id: string, label: string, test: (s: Skill) => boolean, children: Node[] = [], hint?: string): Node =>
        ({ id, label, groups: groups.filter(g => g.items.some(test)), children: children.filter(c => c.groups.length), hint });
    if (mode === 'Kinds') return node('all', 'All skills', () => true, kinds.map(k => node('k:' + k, k, s => skillArt(s.name, s.description).kind === k)));
    const projects = [...new Set(groups.flatMap(g => g.items.filter(s => s.scope === 'project').map(s => s.where)))].sort();
    const plugins = [...new Set(groups.flatMap(g => g.items.filter(s => s.scope === 'plugin').map(s => s.group)))].sort();
    return node('all', 'All skills', () => true, [
        node('global', 'Global', s => s.scope === 'global', [], 'In Naveen Studio’s library, linked into every project folder'),
        node('projects', 'Projects', s => s.scope === 'project', projects.map(p => node('p:' + p, p, s => s.scope === 'project' && s.where === p, [], 'In this project’s folder')), 'In this workspace’s linked folders'),
        node('mac', 'On this Mac', s => s.scope !== 'project', [
            node('personal', 'Personal', s => s.scope === 'personal', [], 'Your own skills in ~/.claude/skills'),
            node('claude.ai', 'Claude.ai', s => s.scope === 'claude.ai', [], 'Synced from your claude.ai account'),
            node('plugin', 'Plugins', s => s.scope === 'plugin', plugins.length > 1 ? plugins.map(p => node('g:' + p, p, s => s.scope === 'plugin' && s.group === p)) : [], 'Installed with Claude Code plugins')
        ], 'Usable in every project')
    ]);
}
/** The folders from "All skills" down to `id`. */
const pathTo = (n: Node, id: string): Node[] => {
    if (n.id === id) return [n];
    for (const c of n.children) { const p = pathTo(c, id); if (p.length) return [n, ...p]; }
    return [];
};
/** Folder cards under a node: its children, or for "All skills" every source folder one level down. */
const folderCards = (n: Node, mode: string) => n.id === 'all' && mode === 'Sources' ? n.children.flatMap(c => c.children.length ? c.children : [c]) : n.children;

export function SkillsPage({ workspace, workspaceName, openProject, notify }: {
    workspace: string; workspaceName: string; openProject: (id: string) => void; notify: (s: string) => void;
}) {
    const [data, setData] = useState<SkillsData | null>(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [mode, setMode] = useState<'Sources' | 'Kinds'>('Sources');
    const [selected, setSelected] = useState('all');
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState<string | null>(null);
    const request = useRef(0);
    // How often each skill was used in connected Claude Code sessions (last 30 days).
    const [usage, setUsage] = useState<Record<string, number>>({});
    useEffect(() => { fetch(`/api/w/${workspace}/skills/usage`).then(r => r.ok ? r.json() : {}).then(setUsage).catch(() => { }); }, [workspace]);
    const load = () => {
        const n = ++request.current;
        setBusy(true);
        api(`/w/${workspace}/skills`)
            .then(d => { if (n === request.current) { setData(d); setError(''); } })
            .catch(e => { if (n === request.current) setError(message(e)); })
            .finally(() => { if (n === request.current) setBusy(false); });
    };
    useEffect(load, [workspace]);
    const groups = useMemo(() => data ? groupSkills(data.skills) : [], [data]);
    const tree = useMemo(() => buildTree(groups, mode), [groups, mode]);
    const trail = pathTo(tree, selected);
    const path = trail.length ? trail : [tree];
    const node = path[path.length - 1];
    const current = open ? groups.find(g => g.key === open) : undefined;
    const pick = (id: string) => { setSelected(id); setQuery(''); };
    if (current) return <SkillPage key={current.key} workspace={workspace} group={current} crumb={node.id === 'all' ? 'Skills' : node.label} back={() => setOpen(null)} openProject={openProject} notify={notify} changed={load} />;

    const q = query.trim().toLowerCase();
    const shown = node.groups.filter(g => !q || `${g.name} ${g.description} ${g.items.map(s => s.where).join(' ')}`.toLowerCase().includes(q));
    const folders = q ? [] : folderCards(node, mode);
    const inProjects = data?.skills.filter(s => s.scope === 'project').length || 0;
    const global = data?.skills.filter(s => s.scope === 'global').length || 0;
    const quick = folderCards(tree, mode); // every folder one click away, once inside one
    return <>
        <section className="kb-head">
            <div><h1>Skills</h1><p>What Claude can do for you, from your projects and from this Mac.</p></div>
            <div className="toolbar-end">
                <div className="segmented" role="group" aria-label="Group skills by">{(['Sources', 'Kinds'] as const).map(m => <button key={m} className={mode === m ? 'active' : ''} onClick={() => { setMode(m); pick('all'); }}>{m}</button>)}</div>
                <label className="search-field"><Search size={16} /><input aria-label="Find a skill" placeholder="Find a skill" value={query} onChange={e => setQuery(e.target.value)} /></label>
                <button className="g-circle sm" onClick={load} disabled={busy} aria-label="Check again" title="Check again"><RefreshCw size={17} className={busy ? 'spin' : ''} /></button>
            </div>
        </section>
        <SkillProposals workspace={workspace} notify={notify} />
        {(node.id === 'all' || node.id === 'global') && !q && <GlobalSkills notify={notify} changed={load} />}
        {path.length > 1 && <nav className="path-bar" aria-label="Skill folders">{path.map((n, i) => <span key={n.id} className="path-step">
            {i > 0 && <ChevronRight size={16} className="path-sep" />}
            <button className={i === path.length - 1 ? 'current' : ''} aria-current={i === path.length - 1 ? 'location' : undefined} onClick={() => pick(n.id)}>
                {i === 0 ? <Library size={16} /> : i === path.length - 1 ? <FolderOpen size={16} /> : <Folder size={16} />}{n.label}<span className="tree-count">{n.groups.length}</span>
            </button>
        </span>)}</nav>}
        {node.id !== 'all' && quick.length > 1 && <div className="folder-chips" role="group" aria-label="Switch folder">{quick.map(f => {
            const on = path.some(n => n.id === f.id);
            return <button key={f.id} className={on ? 'on' : ''} aria-pressed={on} onClick={() => pick(f.id)}>
                <SkillIcon name={f.groups[0]?.name || f.label} description={f.groups[0]?.description} size={20} />{f.label}<span>{f.groups.length}</span>
            </button>;
        })}</div>}
        {error && <div className="page-error" role="alert"><p>Couldn’t read the skill folders. {error}</p><button className="button" onClick={load}>Retry</button></div>}
        {!data && !error && <p className="muted">Reading skill folders…</p>}
        {data && <div className="kb-stage" key={`${mode}|${node.id}|${q ? 'q' : ''}`}>
            <p className="skills-note muted">
                {node.id === 'all' ? <>{data.skills.length} {data.skills.length === 1 ? 'skill' : 'skills'}: {global} global, {inProjects} in your projects, {data.skills.length - inProjects - global} installed on this Mac. Checked {ago(data.checked)}; nothing is changed.</> : <>{node.hint || `${node.label} skills`} · read {ago(data.checked)}</>}
                {data.folders.missing > 0 && <span className="warn"> {data.folders.missing} linked {data.folders.missing === 1 ? 'folder was' : 'folders were'} not found on this Mac.</span>}
            </p>
            {folders.length > 0 && <>
                <h2 className="kb-section">Folders <span>{folders.length}</span></h2>
                <div className="folder-grid">{folders.map((f, i) => <button key={f.id} className="folder-card rise" style={{ '--i': i } as CSSProperties} onClick={() => pick(f.id)}>
                    <FolderArt skills={f.groups} label={f.label} />
                    <b>{f.label}</b><small>{count(f.groups.length)}</small>
                </button>)}</div>
            </>}
            <h2 className="kb-section">{q ? `Matching “${query.trim()}”` : node.id === 'all' ? 'All skills' : `Skills in ${node.label}`} <span>{shown.length}</span></h2>
            {shown.length ? <div className="skill-grid">{shown.map((g, i) => {
                const places = [...new Set(g.items.map(s => s.where))];
                const art = skillArt(g.name, g.description);
                return <button key={g.key} className="skill-card rise" style={{ '--i': Math.min(i, 14) } as CSSProperties} onClick={() => { setOpen(g.key); window.scrollTo({ top: 0 }); }}>
                    <span className="skill-card-top"><SkillIcon name={g.name} description={g.description} size={52} />
                        {g.versions.length > 1 ? <span className="chip warn-chip">{g.versions.length} versions</span> : <span className="chip">{art.kind}</span>}</span>
                    <b>{g.name}</b>
                    <span className="skill-desc">{g.description || 'No description in its SKILL.md.'}</span>
                    <span className="skill-card-foot"><span className="chips">{places.slice(0, 2).map(w => <span className="chip" key={w}>{w}</span>)}{places.length > 2 && <span className="chip">+{places.length - 2}</span>}</span><small>{usage[g.name] ? `used ${usage[g.name]}× this month` : fileCount(g.items[0].files)}</small></span>
                </button>;
            })}</div> : <div className="empty-state"><h2>{q ? 'No skill matches' : 'No skills here'}</h2><p>{q ? `Nothing in ${node.label} matches “${query.trim()}”.` : 'Skills are folders with a SKILL.md in a project’s .claude/skills or .agents/skills, or in ~/.claude/skills.'}</p></div>}
        </div>}
    </>;
}

/** The global library: how far its links reach, and the two switches. Changes folders on the Mac only. */
function GlobalSkills({ notify, changed }: { notify: (s: string) => void; changed: () => void }) {
    const [g, setG] = useState<GlobalData | null>(null);
    const [working, setWorking] = useState(false);
    const load = () => { api('/skills/global').then(setG).catch(() => { }); };
    useEffect(load, []);
    if (!g) return null;
    const act = (url: string, done: (o: GlobalData & { removed?: number }) => string) => {
        setWorking(true);
        api(url, {}).then(o => { setG(o); notify(done(o)); changed(); }, e => notify(message(e))).finally(() => setWorking(false));
    };
    const link = () => act('/skills/global/sync', o => `Linked ${count(o.skills.length)} into ${o.folders.linked} of ${folderWord(o.folders.total)}.`);
    const unlink = () => {
        if (!window.confirm('Unlink the global skills from every project folder? The library stays in Naveen Studio; you can link it again.')) return;
        act('/skills/global/unlink', o => `Removed ${o.removed || 0} links. Global skills are off.`);
    };
    const n = g.skills.length, present = g.folders.total - g.folders.missing;
    return <section className="proposals" aria-label="Global skills">
        <div className="section-head"><h2>Global skills</h2><small>{count(n)} in Naveen Studio’s library · nothing goes into your Claude profiles</small></div>
        <article className="card proposal"><div className="proposal-body">
            {g.enabled
                ? <p>{n ? <>Linked into <b>{g.folders.linked} of {folderWord(present)}</b>, so Claude (every profile) and Codex find them in each project.</> : 'The library is empty. Open a skill and press Make global.'}
                    {g.folders.missing > 0 && <> {folderWord(g.folders.missing)} not found on this Mac.</>}</p>
                : <p>{count(n)} ready. Link them into all {folderWord(present)} linked to your projects, so Claude (every profile) and Codex find them everywhere. Each project gets a link, not a copy, hidden from git on this Mac only.</p>}
            {g.enabled && g.own.length > 0 && <p className="muted fine">Kept as they are (the folder has its own skill with that name): {g.own.map(o => `${o.skills.join(', ')} in ${o.project || o.folder}`).join('; ')}.</p>}
            {g.enabled && g.notLinked.length > 0 && <p className="muted fine">Not linked yet: {g.notLinked.map(o => o.project || o.folder).join(', ')}. Press Link again.</p>}
            <div className="button-row proposal-actions">
                <button className="button dark" disabled={working} onClick={link}><Globe size={16} /> {g.enabled ? 'Link again' : 'Link to all projects'}</button>
                {g.enabled && <button className="button ghost" disabled={working} onClick={unlink}>Unlink everywhere</button>}
            </div>
        </div></article>
    </section>;
}

type FileNode = { name: string; path: string; dir: boolean; size: number; files: number; children: FileNode[] };
function fileTree(files: { path: string; size: number }[]): FileNode {
    const root: FileNode = { name: '', path: '', dir: true, size: 0, files: 0, children: [] };
    for (const f of files) {
        let at = root;
        const parts = f.path.split('/');
        parts.forEach((part, i) => {
            const path = parts.slice(0, i + 1).join('/');
            at.files++;
            let next = at.children.find(c => c.name === part);
            if (!next) { next = { name: part, path, dir: i < parts.length - 1, size: i < parts.length - 1 ? 0 : f.size, files: 0, children: [] }; at.children.push(next); }
            at = next;
        });
    }
    return root;
}
/** What a skill is made of, by its top-level folders. */
function anatomy(files: { path: string }[], total: number) {
    const parts: Record<string, number> = { Instructions: 0, References: 0, Scripts: 0, Assets: 0, Other: 0 };
    for (const f of files) {
        const top = f.path.includes('/') ? f.path.split('/')[0].toLowerCase() : '';
        const part = f.path === 'SKILL.md' ? 'Instructions'
            : /^(references?|docs?|guides?|knowledge|rules|reference-docs)$/.test(top) || (!top && /\.(md|txt)$/i.test(f.path)) ? 'References'
                : /^(scripts?|bin|tools?|src|lib|code)$/.test(top) || /\.(py|sh|js|mjs|ts)$/i.test(f.path) ? 'Scripts'
                    : /^(assets?|templates?|examples?|resources?|images?|fonts?|static|public|media)$/.test(top) ? 'Assets' : 'Other';
        parts[part]++;
    }
    const listed = Object.values(parts).reduce((a, b) => a + b, 0);
    if (total > listed) parts.Other += total - listed;
    return Object.entries(parts).filter(([, n]) => n > 0);
}

function SkillPage({ workspace, group, crumb, back, openProject, notify, changed }: {
    workspace: string; group: Group; crumb: string; back: () => void; openProject: (id: string) => void; notify: (s: string) => void; changed: () => void;
}) {
    const [working, setWorking] = useState(false);
    const globalCopy = group.items.find(s => s.scope === 'global');
    const act = (run: () => Promise<unknown>, done: string) => { setWorking(true); run().then(() => { notify(done); changed(); }, e => notify(message(e))).finally(() => setWorking(false)); };
    const makeGlobal = () => act(() => api(`/w/${workspace}/skills/${item.id}/global`, {}), `${group.name} is global now: linked into every project folder.`);
    const removeGlobal = () => {
        if (!globalCopy || !window.confirm(`Take ${group.name} out of the global library? Its links leave every project folder. The library copy is moved aside, not deleted.`)) return;
        act(() => api(`/skills/global/${encodeURIComponent(globalCopy.rel)}/remove`, {}), `${group.name} is no longer global.`);
    };
    const [pick, setPick] = useState(() => (group.items.find(s => s.hash === group.versions[0]) || group.items[0]).id);
    const item = group.items.find(s => s.id === pick) || group.items[0];
    const [file, setFile] = useState('SKILL.md');
    const [text, setText] = useState<{ key: string; content: string; size: number } | null>(null);
    const [fileError, setFileError] = useState('');
    const art = skillArt(group.name, item.description);
    const root = useMemo(() => fileTree(item.tree), [item]);
    const [expanded, setExpanded] = useState<Set<string>>(() => new Set(item.tree.length <= 40 ? root.children.filter(c => c.dir).map(c => c.path) : []));
    const key = `${item.id}:${file}`;
    const request = useRef(0);
    const loadFile = () => {
        const n = ++request.current;
        setFileError('');
        if (!TEXT.test(file)) { setText(null); setFileError('This is not a text file, so it isn’t shown here. Open it from the path above.'); return; }
        api(`/w/${workspace}/skills/${item.id}/file?path=${encodeURIComponent(file)}`)
            .then(r => { if (n === request.current) setText({ key, content: r.content, size: r.size }); })
            .catch(e => { if (n === request.current) setFileError(message(e)); });
    };
    useEffect(loadFile, [key]);
    const choose = (id: string) => { setPick(id); setFile('SKILL.md'); };
    const version = (s: Skill) => group.versions.indexOf(s.hash) + 1;
    const copy = (value: string) => navigator.clipboard.writeText(value).then(() => notify('Path copied.'), () => notify('Copy failed; select the path instead.'));
    const shown = text?.key === key ? text : null;
    const front = file === 'SKILL.md' && shown ? shown.content.match(FRONT) : null;
    const body = shown ? (front ? shown.content.slice(front[0].length) : shown.content) : '';
    const places = [...new Set(group.items.map(s => s.where))];
    return <>
        <button className="back-link" onClick={back}><ArrowLeft size={16} /> {crumb}</button>
        <section className="skill-hero">
            <SkillIcon name={group.name} description={item.description} size={104} />
            <div className="skill-hero-text">
                <h1>{group.name}</h1>
                <p>{item.description || 'No description in its SKILL.md.'}</p>
                <div className="chips"><span className="chip kind-chip">{art.kind}</span>{places.map(w => <span className="chip" key={w}>{w}</span>)}{group.versions.length > 1 && <span className="chip warn-chip">{group.versions.length} versions</span>}</div>
                <div className="button-row">
                    {globalCopy
                        ? <button className="button ghost" disabled={working} onClick={removeGlobal}>Remove from global</button>
                        : <button className="button dark" disabled={working} onClick={makeGlobal} title={`Copies the selected copy (${item.where}) into Naveen Studio’s library and links it into every project folder`}><Globe size={16} /> Make global</button>}
                </div>
            </div>
        </section>
        {group.versions.length > 1 && <p className="warn skill-warning">These copies are not the same: there are {group.versions.length} different versions. Version 1 is the most recently changed.</p>}
        <div className="anatomy" aria-label="What this skill is made of">
            {anatomy(item.tree, item.files).map(([label, n]) => <div key={label}><small>{label}</small><b>{n >= 500 ? '500+' : n}</b></div>)}
            <div><small>Copies</small><b>{group.items.length}</b></div>
        </div>
        <section className="card">
            <h3>Where it is</h3>
            <div className="skill-places">{group.items.map(s => <div key={s.id} className={'skill-place' + (s.id === item.id ? ' active' : '')}>
                <button className="skill-place-main" onClick={() => choose(s.id)} aria-pressed={s.id === item.id}>
                    <span className="skill-place-text"><b>{s.where}</b><small>{s.path}{s.target ? ` → ${s.target}` : ''}</small></span>
                    <span className="chips">
                        {group.versions.length > 1 && <span className={'chip' + (version(s) > 1 ? ' warn-chip' : '')}>Version {version(s)}</span>}
                        {s.agent === 'agents' && <span className="chip" title="Only in .agents/skills, not in .claude/skills">Other agents only</span>}
                        {s.copies > 1 && <span className="chip" title="The same text is synced or installed more than once">{s.copies} copies</span>}
                        <span className="chip">{fileCount(s.files)}</span>
                        <span className="chip">Changed {ago(s.updated)}</span>
                    </span>
                </button>
                <span className="skill-place-tools">
                    {s.project && <button className="icon" aria-label={`Open project ${s.where}`} title="Open project" onClick={() => openProject(s.project)}><FolderOpen size={16} /></button>}
                    <button className="icon" aria-label={`Copy path of ${s.where}`} title="Copy path" onClick={() => copy(s.path)}><Copy size={16} /></button>
                </span>
            </div>)}</div>
        </section>
        <div className="skill-body">
            <nav className="card skill-structure" aria-label="Skill files">
                <h3>Structure <span className="tree-count">{fileCount(item.files)}</span></h3>
                <ul className="file-tree"><FileItems nodes={root.children} file={file} setFile={setFile} expanded={expanded} toggle={p => setExpanded(prev => { const next = new Set(prev); next.has(p) ? next.delete(p) : next.add(p); return next; })} /></ul>
                {item.files > item.tree.length && <small>Showing the first {item.tree.length} files.</small>}
            </nav>
            <article className="card doc-view skill-doc">
                <div className="viewer-head"><span><FileIcon name={file} /><b>{file}</b></span>{shown && <small>{bytes(shown.size)}</small>}</div>
                <p className="muted doc-source">From <b>{item.where}</b>. Shown as text; Naveen Studio never runs it.</p>
                {fileError && <p className="muted">{fileError}</p>}
                {!shown && !fileError && <p className="muted">Loading…</p>}
                {shown && <>
                    {front && <details className="skill-front"><summary>Front matter</summary><pre>{front[1]}</pre></details>}
                    {/\.(md|markdown|mdx)$/i.test(file) ? <SafeMarkdown>{body}</SafeMarkdown> : <pre className="code-view"><code>{shown.content}</code></pre>}
                </>}
            </article>
        </div>
    </>;
}

function FileIcon({ name, dir, open }: { name: string; dir?: boolean; open?: boolean }) {
    if (dir) return open ? <FolderOpen size={16} /> : <Folder size={16} />;
    if (/\.(png|jpe?g|gif|webp|svg|ico)$/i.test(name)) return <FileImage size={16} />;
    if (/\.(md|markdown|mdx|txt)$/i.test(name)) return <FileText size={16} />;
    if (/\.(js|mjs|cjs|ts|tsx|jsx|py|sh|json|ya?ml|html?|css|rb|go|rs|swift)$/i.test(name)) return <FileCode size={16} />;
    return <File size={16} />;
}

function FileItems({ nodes, file, setFile, expanded, toggle }: { nodes: FileNode[]; file: string; setFile: (p: string) => void; expanded: Set<string>; toggle: (p: string) => void }): ReactNode {
    return nodes.map(n => {
        const isOpen = expanded.has(n.path);
        return <li key={n.path}>
            <button className={'tree-row' + (!n.dir && file === n.path ? ' active' : '')} onClick={() => n.dir ? toggle(n.path) : setFile(n.path)} aria-expanded={n.dir ? isOpen : undefined}>
                {n.dir ? (isOpen ? <ChevronDown size={14} className="tree-caret" /> : <ChevronRight size={14} className="tree-caret" />) : <span className="tree-caret" />}
                <FileIcon name={n.name} dir={n.dir} open={isOpen} /><span>{n.name}</span>
                {n.dir ? <span className="tree-count">{n.files}</span> : <small>{bytes(n.size)}</small>}
            </button>
            {n.dir && isOpen && <ul className="tree-sub"><FileItems nodes={n.children} file={file} setFile={setFile} expanded={expanded} toggle={toggle} /></ul>}
        </li>;
    });
}
