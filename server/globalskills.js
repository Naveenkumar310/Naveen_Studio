import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readSkill } from './skills.js';

// Global skills (owner, 22 Dec 2026: "I am working on different projects… it has to be global. Do not add in the
// Claude [profiles], it has to be Studio itself"). One library inside Studio, system/skills/library/<name>, holds the
// only copy of each skill. Studio links it into every folder linked to a project, in any workspace:
//   <folder>/.claude/skills/<name>  (Claude Code, every profile)   and   <folder>/.agents/skills/<name>  (Codex and others)
// (The library moves to <Studio home>/skills once a Studio home folder is set: system/configurations/studio-home.json.)
// Each one is a symlink to the library, so an edit in the library is seen everywhere at once. Nothing is copied into a
// project and nothing goes into ~/.claude*. This is the one change Studio makes in linked folders, by the owner's choice:
//   - a name the folder already has (its own skill, or a link somewhere else) is never touched: it is reported as "own";
//   - in a git repository the links are listed in .git/info/exclude (this Mac only), inside a marked block, so they never
//     show in git status or a commit and the team's .gitignore is not changed;
//   - a path that leads outside the folder through a symlink is never written to;
//   - "Unlink everywhere" removes only links that point into the library, the folders Studio made for them, and the block.
// Off until the owner presses "Link to all projects" (state in system/skills/global.json).

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const BASES = ['.claude/skills', '.agents/skills'];
const START = '# Naveen Studio global skills: links into its skill library (this Mac only). Managed by Naveen Studio.';
const END = '# End of Naveen Studio global skills.';
const BLOCK = new RegExp(`\\n?${escapeRe(START)}\\n[\\s\\S]*?${escapeRe(END)}\\n?`, 'g');

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
const entries = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const inside = (root, p) => { const r = path.relative(root, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const fail = (message, status) => Object.assign(Error(message), { status });
const lstat = p => { try { return fs.lstatSync(p); } catch { return null; } };
/** A pattern for .git/info/exclude that matches exactly this path from the repository's top. */
const pattern = rel => '/' + rel.split(path.sep).join('/').replace(/[\\*?[\]!#]/g, '\\$&').replace(/ $/, '\\ ');

/** The repository a folder is in: its top folder and the folder that holds info/exclude (shared by worktrees). */
function defaultGit(folder) {
    try {
        const out = execFileSync('git', ['-C', folder, 'rev-parse', '--path-format=absolute', '--show-toplevel', '--git-common-dir'],
            { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim().split('\n');
        if (out.length < 2) return null;
        return { top: fs.realpathSync(out[0]), common: fs.realpathSync(out[1]) };
    } catch { return null; }
}

export function globalSkills({ db, root, library = path.join(root, 'system/skills/library'), audit = () => { }, git = defaultGit, now = () => new Date() }) {
    const stateFile = path.join(root, 'system/skills/global.json');
    fs.mkdirSync(library, { recursive: true });
    const libraryReal = fs.realpathSync(library);

    const readState = () => { try { const s = JSON.parse(fs.readFileSync(stateFile, 'utf8')); return { enabled: s.enabled === true, repos: [].concat(s.repos || []).map(String), created: [].concat(s.created || []).map(String), last: s.last || null }; } catch { return { enabled: false, repos: [], created: [], last: null }; } };
    const writeState = s => fs.writeFileSync(stateFile, JSON.stringify(s, null, 2) + '\n');

    /** The library's skills: a folder with a SKILL.md, a plain name, and not a symlink. */
    function skills() {
        return entries(libraryReal).filter(e => e.isDirectory() && NAME.test(e.name))
            .map(e => { const s = readSkill(libraryReal, e.name); return s && { ...s, dir: e.name }; }).filter(Boolean)
            .sort((a, b) => a.dir.localeCompare(b.dir));
    }
    /** Every folder linked to a project, in any workspace, once. */
    function folders() {
        const rows = db.prepare(`SELECT l.path, l.name, p.name AS project FROM repo_links l
            LEFT JOIN projects p ON p.id=l.project AND p.workspace=l.workspace ORDER BY l.path`).all();
        const seen = new Map();
        for (const r of rows) if (!seen.has(r.path)) seen.set(r.path, r);
        return [...seen.values()];
    }
    /** True when `p` is a symlink that points into the library: only those are Studio's to change. */
    function ours(p) {
        const st = lstat(p);
        if (!st?.isSymbolicLink()) return false;
        let target;
        try { target = path.resolve(path.dirname(p), fs.readlinkSync(p)); } catch { return false; }
        return inside(library, target) || inside(libraryReal, target);
    }
    /** The real folders `<folder>/.claude/skills` and `.agents/skills`, made when asked, and never outside the folder. */
    function skillDirs(top, { make, created }) {
        const out = [];
        for (const base of BASES) {
            let at = top, ok = true;
            for (const part of base.split('/')) {
                const next = path.join(at, part);
                const st = lstat(next);
                if (!st) {
                    if (!make) { ok = false; break; }
                    try { fs.mkdirSync(next); created.push(next); } catch { ok = false; break; }
                } else {
                    let real;
                    try { real = fs.realpathSync(next); } catch { ok = false; break; }
                    if (!inside(top, real) || !fs.statSync(real).isDirectory()) { ok = false; break; }
                }
                at = next;
            }
            if (!ok) { out.push({ base, dir: null }); continue; }
            const real = fs.realpathSync(at);
            out.push({ base, dir: at, real, same: out.some(o => o.real === real) });
        }
        return out;
    }

    /** What is in one folder now, without changing anything. */
    function inspect(folder, names) {
        let top;
        try { top = fs.realpathSync(folder.path); if (!fs.statSync(top).isDirectory()) throw Error(); } catch { return { ...folder, state: 'missing', own: [], linked: 0 }; }
        const dirs = skillDirs(top, { make: false, created: [] }).find(d => d.base === '.claude/skills');
        const own = [], absent = [];
        for (const name of names) {
            const p = dirs?.dir ? path.join(dirs.dir, name) : null;
            if (p && ours(p)) continue;
            if (p && lstat(p)) own.push(name); else absent.push(name);
        }
        return { ...folder, top, state: absent.length ? 'not linked' : 'linked', own, absent };
    }

    /** Link every library skill into one folder; remove Studio's links whose skill left the library. */
    function linkFolder(folder, names, created) {
        let top;
        try { top = fs.realpathSync(folder.path); if (!fs.statSync(top).isDirectory()) throw Error(); } catch { return { ...folder, state: 'missing', own: [], links: [] }; }
        const own = new Set(), links = [];
        let blocked = false;
        for (const d of skillDirs(top, { make: names.length > 0, created })) {
            if (!d.dir) { if (names.length) blocked = true; continue; }
            if (d.same) continue;
            for (const e of entries(d.dir)) {
                const p = path.join(d.dir, e.name);
                if (!names.includes(e.name) && ours(p)) fs.unlinkSync(p);
            }
            for (const name of names) {
                const p = path.join(d.dir, name), want = path.join(library, name);
                if (ours(p)) { if (fs.readlinkSync(p) !== want) { fs.unlinkSync(p); fs.symlinkSync(want, p, 'dir'); } }
                else if (lstat(p)) { own.add(name); continue; }
                else fs.symlinkSync(want, p, 'dir');
                links.push(path.join(d.real, name));
            }
        }
        return { ...folder, top, state: blocked ? 'blocked' : own.size ? 'partly' : 'linked', own: [...own], links };
    }

    /** Studio's links in one folder, removed; then the folders Studio made for them, when they are empty. */
    function clearFolder(folderPath, created) {
        let top;
        try { top = fs.realpathSync(folderPath); } catch { return 0; }
        let removed = 0;
        for (const d of skillDirs(top, { make: false, created: [] })) {
            if (!d.dir) continue;
            for (const e of entries(d.dir)) { const p = path.join(d.dir, e.name); if (ours(p)) { fs.unlinkSync(p); removed++; } }
        }
        for (const dir of [...created].filter(c => inside(top, c) || inside(folderPath, c)).sort((a, b) => b.length - a.length)) {
            try { fs.rmdirSync(dir); created.splice(created.indexOf(dir), 1); } catch { /* not empty: something else lives there now */ }
        }
        return removed;
    }

    /** Write Studio's block in one repository's info/exclude: these lines, or none (the block goes). */
    function writeExclude(common, lines) {
        const file = path.join(common, 'info/exclude');
        let text = '';
        try { text = fs.readFileSync(file, 'utf8'); } catch { }
        // The block is always written as "\n" + block + "\n" after the owner's own lines, so taking it out gives them back exactly.
        const own = text.replace(BLOCK, '');
        const next = lines.length ? own + (own && !own.endsWith('\n') ? '\n' : '') + '\n' + [START, ...[...new Set(lines)].sort(), END].join('\n') + '\n' : own;
        if (next !== text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, next); }
    }

    /** Link the library into every linked folder, and keep each repository's exclude block exact. */
    function sync({ enable = false } = {}) {
        const state = readState();
        if (enable) state.enabled = true;
        if (!state.enabled) return status();
        const names = skills().map(s => s.dir);
        const created = state.created;
        const results = folders().map(f => linkFolder(f, names, created));
        const repos = new Map();
        for (const r of results) {
            if (!r.links?.length) continue;
            const g = git(r.top);
            if (!g) continue;
            const lines = repos.get(g.common) || [];
            for (const link of r.links) if (inside(g.top, link)) lines.push(pattern(path.relative(g.top, link)));
            repos.set(g.common, lines);
        }
        for (const common of state.repos) if (!repos.has(common)) repos.set(common, []);
        for (const [common, lines] of repos) { try { writeExclude(common, lines); } catch { } }
        state.repos = [...repos.entries()].filter(([, l]) => l.length).map(([c]) => c);
        state.last = now().toISOString();
        writeState(state);
        return status();
    }

    /** A folder was unlinked from its project: take Studio's links out of it (unless another project still links it). */
    function folderRemoved(folderPath) {
        const state = readState();
        if (!state.enabled) return;
        if (!db.prepare('SELECT 1 FROM repo_links WHERE path=?').get(folderPath)) {
            const created = state.created;
            clearFolder(folderPath, created);
            state.created = created;
            writeState(state);
        }
        sync();
    }

    /** Undo: every link Studio made, the folders it made for them, and every exclude block. Stays off until asked again. */
    function unlinkAll() {
        const state = readState();
        const created = state.created;
        let removed = 0;
        for (const f of folders()) removed += clearFolder(f.path, created);
        for (const common of state.repos) { try { writeExclude(common, []); } catch { } }
        writeState({ enabled: false, repos: [], created, last: now().toISOString() });
        audit('you', 'unlinked global skills', `${removed} links`, 'from every linked folder');
        return { ...status(), removed };
    }

    /** Copy a skill folder into the library (dot files, symlinks, node_modules and *.env files are left out), then link it. */
    function add(source, name = path.basename(source)) {
        if (!NAME.test(name)) throw fail('A skill name may use letters, numbers, dots, dashes and underscores only', 400);
        let real;
        try { real = fs.realpathSync(source); } catch { throw fail('Skill folder not found', 404); }
        if (!fs.existsSync(path.join(real, 'SKILL.md'))) throw fail('That folder has no SKILL.md', 400);
        if (inside(libraryReal, real)) throw fail('That skill is already global', 409);
        const dest = path.join(libraryReal, name);
        if (lstat(dest)) throw fail(`A global skill called ${name} already exists`, 409);
        fs.cpSync(real, dest, {
            recursive: true, dereference: false, errorOnExist: true,
            filter: src => { const b = path.basename(src); const st = lstat(src); return src === real || (!!st && !st.isSymbolicLink() && !b.startsWith('.') && b !== 'node_modules' && !/\.env$/i.test(b)); }
        });
        audit('you', 'made a skill global', name, 'copied into the Studio skill library');
        return sync();
    }

    /** Take a skill out of the library (moved aside, not deleted) and remove its links everywhere. */
    function remove(name) {
        if (!NAME.test(name) || !lstat(path.join(libraryReal, name))) throw fail('Global skill not found', 404);
        const aside = path.join(root, 'system/skills/removed', `${name}-${now().toISOString().replace(/[:.]/g, '-')}`);
        fs.mkdirSync(path.dirname(aside), { recursive: true });
        fs.renameSync(path.join(libraryReal, name), aside);
        audit('you', 'removed a global skill', name, 'moved to system/skills/removed');
        return sync();
    }

    /** What the Skills page shows: the library and, per linked folder, whether the skills are there. Changes nothing. */
    function status() {
        const state = readState();
        const list = skills();
        const names = list.map(s => s.dir);
        const per = folders().map(f => inspect(f, names));
        return {
            enabled: state.enabled, last: state.last, library: libraryReal,
            skills: list.map(s => ({ name: s.dir, description: s.description, files: s.files, updated: s.updated })),
            folders: { total: per.length, linked: per.filter(f => f.state === 'linked').length, missing: per.filter(f => f.state === 'missing').length },
            own: per.filter(f => f.own.length).map(f => ({ folder: f.name, project: f.project || '', skills: f.own })),
            notLinked: per.filter(f => f.state === 'not linked').map(f => ({ folder: f.name, project: f.project || '', skills: f.absent }))
        };
    }

    return { library: libraryReal, skills, status, sync, folderRemoved, unlinkAll, add, remove };
}
