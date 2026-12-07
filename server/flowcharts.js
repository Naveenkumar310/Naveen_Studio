import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

// Flowcharts and diagrams in linked project folders, read live and read-only (like the Skills page).
// A file counts when its name has a word such as flow, flowchart, workflow or diagram and it is a page or a
// picture (HTML, SVG, PNG, JPG, WebP, PDF). Files are served under /api/files/<workspace>/<folder>/<token>/…
// with a sandbox Content-Security-Policy, so a project's page can run its own scripts but never reaches
// Naveen Studio: it gets an opaque origin, no cookies and no API. The token (HMAC, valid about an hour, new on
// every restart) lets the page load its own pictures and styles by relative links.

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'out', 'coverage', 'vendor', '__pycache__', '.venv', 'venv', 'target', '.turbo', '.cache', '.worktrees', 'Pods', 'DerivedData', '.expo', '.vscode', '.idea', '.gradle', '.svelte-kit', '.parcel-cache', '.wrangler', '.vercel', '.output']);
const WORDS = new Set(['flow', 'flows', 'flowchart', 'flowcharts', 'flowmap', 'flowmaps', 'workflow', 'workflows', 'diagram', 'diagrams', 'swimlane', 'swimlanes']);
const SHOW = new Set(['.html', '.htm', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.pdf']);
const TYPES = {
    '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.pdf': 'application/pdf', '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.woff': 'font/woff', '.woff2': 'font/woff2',
    '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp4': 'video/mp4', '.webm': 'video/webm',
};
const MAX_DEPTH = 8, MAX_VISITS = 6000, MAX_ITEMS = 200, MAX_BYTES = 25 * 1024 * 1024, TTL = 60000, HOUR = 3600000;

export function isFlowchart(name) {
    const ext = path.extname(name).toLowerCase();
    if (!SHOW.has(ext)) return false;
    const words = path.basename(name, path.extname(name)).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/);
    return words.some(w => WORDS.has(w));
}

// Folders that hold older copies: a file inside one is a version of the flow, not a flow of its own.
const COPY_DIRS = new Set(['backup', 'backups', 'archive', 'archives', 'archived', 'old', 'versions', 'history', 'bak']);
const COPY_WORDS = new Set(['copy', 'final', 'old', 'backup', 'bak', 'draft', 'latest']);

/**
 * Which flow a file is a version of: its folder (backup folders left out) and its name without version marks,
 * so flowchart.html, flowchart-v2.html, flowchart copy 2.html and backups/2026-10-26/flowchart.html are one flow.
 */
export function flowKey(rel) {
    const parts = String(rel).split(/[\\/]/), file = parts.pop() || '';
    const cut = parts.findIndex(p => COPY_DIRS.has(p.toLowerCase().replace(/^[._-]+/, '')));
    const dir = (cut === -1 ? parts : parts.slice(0, cut)).join('/').toLowerCase();
    const t = path.basename(file, path.extname(file)).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/\(\d+\)/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
    const out = [];
    let afterMark = false;
    for (let i = 0; i < t.length; i++) {
        const w = t[i];
        if (/^(19|20)\d\d$/.test(w) && /^\d{1,2}$/.test(t[i + 1] || '') && /^\d{1,2}$/.test(t[i + 2] || '')) { i += 2; afterMark = true; continue; }
        if (/^(19|20)\d{6}$/.test(w) || /^(v|ver|version|rev)\d+$/.test(w) || COPY_WORDS.has(w)) { afterMark = true; continue; }
        if (/^(v|ver|version|rev)$/.test(w) && /^\d+$/.test(t[i + 1] || '')) { i++; afterMark = true; continue; }
        if (afterMark && /^\d+$/.test(w)) continue;
        afterMark = false; out.push(w);
    }
    return `${dir}/${(out.length ? out : t).join('-')}`;
}

/** One entry per flow: the newest file, with every file of that flow (newest first) in `versions`. */
export function groupVersions(items) {
    const groups = new Map();
    for (const f of items) {
        const key = `${f.project}\0${flowKey(f.rel)}`;
        groups.set(key, [...(groups.get(key) || []), f]);
    }
    return [...groups.values()].map(list => {
        list.sort((a, b) => b.modified.localeCompare(a.modified));
        return { ...list[0], versions: list.map(({ id, name, rel, folder, ext, size, modified, url }) => ({ id, name, rel, folder, ext, size, modified, url })) };
    }).sort((a, b) => b.modified.localeCompare(a.modified));
}

/**
 * Every flowchart under one folder, newest first. Hidden folders, packages, build output and symlinks are skipped,
 * and so are the folders in `skip`: sub-folders linked on their own, which list their own flowcharts.
 */
export function scanFolder(dir, skip = new Set()) {
    const items = [];
    let visits = 0;
    const walk = (d, depth) => {
        let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
        for (const e of entries) {
            if (++visits > MAX_VISITS || items.length >= MAX_ITEMS) return;
            if (e.isSymbolicLink()) continue;
            const full = path.join(d, e.name);
            if (e.isDirectory()) { if (depth < MAX_DEPTH && !e.name.startsWith('.') && !SKIP_DIRS.has(e.name) && !skip.has(full)) walk(full, depth + 1); }
            else if (e.isFile() && isFlowchart(e.name)) {
                try { const s = fs.statSync(full); if (s.size <= MAX_BYTES) items.push({ rel: path.relative(dir, full), name: e.name, ext: path.extname(e.name).slice(1).toLowerCase(), size: s.size, modified: s.mtime.toISOString() }); } catch { }
            }
        }
    };
    walk(dir, 0);
    return items.sort((a, b) => b.modified.localeCompare(a.modified));
}

export function flowcharts({ db, ttl = TTL }) {
    const secret = crypto.randomBytes(32);
    const cache = new Map();
    const sign = (w, repo, bucket) => crypto.createHmac('sha256', secret).update(`${w}\0${repo}\0${bucket}`).digest('hex').slice(0, 32);
    const token = (w, repo) => sign(w, repo, Math.floor(Date.now() / HOUR));
    const encode = rel => rel.split(path.sep).map(encodeURIComponent).join('/');
    // A folder is read once; after that its last list answers at once, and a list older than a minute is read
    // again just after the answer is sent, so pages never wait for a scan (about half a second for every folder).
    const read = (key, dir, skip) => { const items = fs.existsSync(dir) ? scanFolder(dir, skip) : []; cache.set(key, { at: Date.now(), items }); return items; };
    const scan = (dir, skip) => {
        const key = [dir, ...skip].join('\0'), hit = cache.get(key);
        if (!hit) return read(key, dir, skip);
        if (Date.now() - hit.at >= ttl && !hit.refreshing) { hit.refreshing = true; setTimeout(() => { try { read(key, dir, skip); } catch { hit.refreshing = false; } }, 0); }
        return hit.items;
    };
    // A file is listed once: under the most specific linked folder. A parent folder leaves out its linked
    // sub-folders (in any workspace), which are listed under their own link.
    const linkedInside = dir => {
        const base = path.resolve(dir);
        return new Set(db.prepare('SELECT path FROM repo_links').all().map(r => path.resolve(r.path)).filter(p => p.startsWith(base + path.sep)));
    };

    function list(w, project) {
        if (!db.prepare('SELECT 1 FROM workspaces WHERE id=?').get(w)) throw Object.assign(new Error('Workspace not found'), { status: 404 });
        const links = project
            ? db.prepare('SELECT * FROM repo_links WHERE workspace=? AND project=? ORDER BY name').all(w, project)
            : db.prepare('SELECT * FROM repo_links WHERE workspace=? ORDER BY name').all(w);
        return groupVersions(links.flatMap(link => {
            const t = token(w, link.id);
            return scan(path.resolve(link.path), linkedInside(link.path)).map(f => ({
                id: crypto.createHash('sha1').update(link.id + '\0' + f.rel).digest('hex').slice(0, 16),
                workspace: w, project: link.project, repo: link.id, folder: link.name, ...f,
                url: `/api/files/${encodeURIComponent(w)}/${link.id}/${t}/${encode(f.rel)}`,
            }));
        }));
    }
    const listAll = () => db.prepare('SELECT id FROM workspaces').all().flatMap(w => list(w.id));

    /** Resolve a file for /api/files: the token must match, and the real path must stay inside the linked folder. */
    function file(w, repo, given, rel) {
        const now = Math.floor(Date.now() / HOUR), g = Buffer.from(String(given));
        const ok = [now, now - 1].some(b => { const e = Buffer.from(sign(w, repo, b)); return e.length === g.length && crypto.timingSafeEqual(e, g); });
        if (!ok) throw Object.assign(new Error('This link has expired. Open it again from Naveen Studio.'), { status: 403 });
        const link = db.prepare('SELECT * FROM repo_links WHERE id=? AND workspace=?').get(repo, w);
        if (!link) throw Object.assign(new Error('Not found'), { status: 404 });
        const ext = path.extname(String(rel)).toLowerCase();
        if (!TYPES[ext]) throw Object.assign(new Error('Not found'), { status: 404 });
        let base, full;
        try { base = fs.realpathSync(link.path); full = fs.realpathSync(path.resolve(base, String(rel))); }
        catch { throw Object.assign(new Error('Not found'), { status: 404 }); }
        if (!full.startsWith(base + path.sep)) throw Object.assign(new Error('Not found'), { status: 404 });
        const st = fs.statSync(full);
        if (!st.isFile() || st.size > MAX_BYTES) throw Object.assign(new Error('Not found'), { status: 404 });
        return { full, type: TYPES[ext], stat: st, limit: MAX_BYTES };
    }

    return { list, listAll, file };
}
