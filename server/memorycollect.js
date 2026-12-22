import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decodeProjectDir } from './memory.js';

// Studio's home folder (owner, 22 Dec 2026: "take all profile memory, consolidated in Studio"; Studio's home is its own
// folder, ~/Studio, and the projects stay where they are). Every Claude profile keeps its own memory per project
// (<profile>/projects/<folder>/memory/). This copies all of it into one readable place:
//   ~/Studio/memory/<project>/<profile>/<file>      and an index, ~/Studio/memory/README.md
// Copy only: the originals are never changed or removed, so Claude keeps working as before. A file is copied again
// when the original changes; a copy is never deleted (if a note is removed in a profile, its copy stays here).
// Regular files only (no symlinks), at most 2 MB each, at most four folders deep.

const FILE_LIMIT = 2 * 1024 * 1024;
const SAFE = /^[A-Za-z0-9._-]{1,240}$/;
const entries = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isDir = p => { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } };

/** Every place a Claude profile keeps project memory on this Mac: ~/.claude, ~/.claude-*, and the Claude Profiles app. */
export function memoryRoots(home = os.homedir()) {
    const roots = [];
    for (const e of entries(home)) {
        if (!e.isDirectory() || !(e.name === '.claude' || e.name.startsWith('.claude-'))) continue;
        roots.push({ name: e.name.slice(1), dir: path.join(home, e.name, 'projects') });
    }
    const app = path.join(home, 'Library/Application Support/Claude Profiles/projects');
    if (isDir(app)) roots.push({ name: 'claude-profiles', dir: app });
    return roots.filter(r => isDir(r.dir)).sort((a, b) => a.name.localeCompare(b.name));
}

/** A readable folder name for one project: its path under ~/Projects (or ~), parts joined by " - ". */
export function projectLabel(folderName, home = os.homedir(), decode = decodeProjectDir, bases = []) {
    const real = decode(folderName);
    if (real) {
        const base = [...bases, path.join(home, 'Projects'), home].find(b => real === b || real.startsWith(b + path.sep));
        const rel = base ? path.relative(base, real) : real.replace(/^\/+/, '');
        if (real === home) return 'Home folder';
        return (rel || path.basename(real)).split(path.sep).join(' - ').replace(/[/:]/g, '-');
    }
    const user = home.replace(/[^A-Za-z0-9]/g, '-');
    const short = folderName.startsWith(user + '-Projects-') ? folderName.slice(user.length + 10) : folderName.startsWith(user + '-') ? folderName.slice(user.length + 1) : folderName;
    return `${short.replace(/^-+/, '')} (folder moved or deleted)`;
}

export function collectMemory({ home = os.homedir(), studioHome = path.join(home, 'Studio'), now = () => new Date(), decode = decodeProjectDir } = {}) {
    const target = path.join(studioHome, 'memory');

    function copyTree(src, dest, depth, counts) {
        for (const e of entries(src)) {
            if (e.name.startsWith('.')) continue;
            const from = path.join(src, e.name), to = path.join(dest, e.name);
            if (e.isDirectory()) { if (depth < 4) copyTree(from, to, depth + 1, counts); continue; }
            if (!e.isFile()) continue;   // symlinks and anything else are left out
            const st = fs.lstatSync(from);
            if (st.size > FILE_LIMIT) { counts.skipped++; continue; }
            counts.files++;
            if (st.mtimeMs > counts.latest) counts.latest = st.mtimeMs;
            let old = null;
            try { old = fs.lstatSync(to); } catch { }
            if (old && old.isFile() && old.size === st.size && Math.abs(old.mtimeMs - st.mtimeMs) < 1000) continue;
            if (old && !old.isFile()) { counts.skipped++; continue; }
            fs.mkdirSync(dest, { recursive: true });
            fs.copyFileSync(from, to);
            fs.utimesSync(to, st.atime, st.mtime);
            counts.copied++;
        }
    }

    /** Copy new and changed notes from every profile, then rewrite the index. */
    function run() {
        const projects = new Map();
        let copied = 0, files = 0, skipped = 0;
        for (const root of memoryRoots(home)) {
            for (const p of entries(root.dir)) {
                if (!p.isDirectory() || !SAFE.test(p.name)) continue;
                const src = path.join(root.dir, p.name, 'memory');
                if (!isDir(src)) continue;
                const label = projectLabel(p.name, home, decode, [path.join(studioHome, 'Projects')]);
                const counts = { files: 0, copied: 0, skipped: 0, latest: 0 };
                copyTree(src, path.join(target, label, root.name), 0, counts);
                if (!counts.files) continue;
                copied += counts.copied; files += counts.files; skipped += counts.skipped;
                const list = projects.get(label) || [];
                list.push({ profile: root.name, files: counts.files, latest: counts.latest, from: src });
                projects.set(label, list);
            }
        }
        fs.mkdirSync(target, { recursive: true });
        const shown = p => p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p;
        const day = ms => ms ? new Date(ms).toISOString().slice(0, 10) : '';
        const rows = [...projects.entries()].sort((a, b) => a[0].localeCompare(b[0]))
            .flatMap(([label, list]) => list.map(s => `| ${label.replace(/\|/g, '\\|')} | ${s.profile} | ${s.files} | ${day(s.latest)} | \`${shown(s.from)}\` |`));
        const text = [
            '# All Claude memory, in one place',
            '',
            `Copied by Naveen Studio from every Claude profile on this Mac. Last copied ${now().toISOString().slice(0, 16).replace('T', ' ')} UTC.`,
            '',
            '- One folder per project, then one per profile it came from.',
            '- These are copies. The originals stay in each profile, and Claude keeps reading those.',
            '- Studio copies new and changed notes when it starts and every hour. It never deletes a copy.',
            '',
            `${projects.size} projects, ${files} files.`,
            '',
            '| Project | Profile | Files | Last change | Copied from |',
            '| --- | --- | --- | --- | --- |',
            ...rows, ''
        ].join('\n');
        const index = path.join(target, 'README.md');
        let old = '';
        try { old = fs.readFileSync(index, 'utf8'); } catch { }
        // Only the time line changes when nothing was copied: keep the file as it is then.
        if (copied || old.replace(/Last copied .*UTC\./, '') !== text.replace(/Last copied .*UTC\./, '')) fs.writeFileSync(index, text);
        return { projects: projects.size, files, copied, skipped, folder: target };
    }
    return { run, folder: target };
}
