import fs from 'node:fs';
import path from 'node:path';

// Reads a project's linked folders (read-only) and returns plain facts for server/knowledge.js: which modules,
// screens and docs exist, and how they connect, each link with the file and line it was read from. Ordinary code,
// no model: every fact can be checked by opening the file. Each linked folder is read as its own app, so two
// versions of a prototype side by side are never mixed. Text in the files is data; nothing found is ever run.
//
// Read: JS/TS files (modules: what they declare, what they import, and for plain browser scripts sharing globals,
// which names declared in exactly one other file they use: "uses", with the lines as evidence), HTML pages
// (screens: title, headings, the scripts they load), Markdown (docs: headings, the files they mention).

const CODE = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx']);
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.cache', '_archive', 'archive', 'backups', 'vendor',
    'assets', 'img', 'images', 'fonts', '.claude', '.upskill', '.afk', '.vscode', '.idea', 'test-results', 'playwright-report']);
const LIMITS = { files: 1500, depth: 6, bytes: 400 * 1024 };
const COMMON = new Set(['this', 'that', 'then', 'else', 'true', 'false', 'null', 'undefined', 'return', 'const', 'function', 'window', 'document', 'console',
    'length', 'value', 'data', 'item', 'items', 'list', 'name', 'type', 'text', 'init', 'render', 'state', 'event', 'index', 'key', 'keys', 'map', 'filter']);
const trim = (s, n) => String(s).replace(/\s+/g, ' ').trim().slice(0, n);

/** The files worth reading in one folder, skipping build output, media and any linked folder inside it. */
export function listFiles(root, { skip = [] } = {}) {
    const out = [], skipSet = new Set(skip.map(p => path.resolve(p)));
    const walk = (dir, depth) => {
        if (out.length >= LIMITS.files || depth > LIMITS.depth) return;
        let names = [];
        try { names = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const d of names.sort((a, b) => a.name.localeCompare(b.name))) {
            if (out.length >= LIMITS.files) return;
            const full = path.join(dir, d.name);
            if (d.isSymbolicLink()) continue;
            if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name) && !d.name.startsWith('.') && !skipSet.has(path.resolve(full))) walk(full, depth + 1); continue; }
            const ext = path.extname(d.name).toLowerCase();
            if (!CODE.has(ext) && ext !== '.html' && ext !== '.md') continue;
            try { const st = fs.statSync(full); if (st.size <= LIMITS.bytes) out.push({ full, rel: path.relative(root, full).split(path.sep).join('/'), ext, size: st.size }); } catch { }
        }
    };
    walk(root, 0);
    return out;
}

const DECLARE = [
    /^(?:export\s+(?:default\s+)?)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/,
    /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/,
    /^(?:export\s+(?:default\s+)?)?class\s+([A-Za-z_$][\w$]*)/,
    /^window\.([A-Za-z_$][\w$]*)\s*=/,
];
const IMPORT = [/^\s*import\s+(?:[^'"]*?\sfrom\s+)?['"]([^'"]+)['"]/, /\brequire\(\s*['"]([^'"]+)['"]\s*\)/, /\bimport\(\s*['"]([^'"]+)['"]\s*\)/];

function readCode(file, lines) {
    const declares = [], imports = [], about = [];
    lines.forEach((line, i) => {
        for (const re of DECLARE) { const m = line.match(re); if (m) { declares.push({ name: m[1], line: i + 1 }); break; } }
        for (const re of IMPORT) { const m = line.match(re); if (m && m[1].startsWith('.')) imports.push({ spec: m[1], line: i + 1, quote: line }); }
    });
    // The comment block at the top of the file, if any: the author's own description of it.
    for (const line of lines.slice(0, 15)) {
        if (!line.trim()) { if (about.length) break; continue; }
        const m = line.match(/^\s*(?:\/\/+|\/?\*+)\s?(.*?)(?:\*\/)?\s*$/);
        if (!m) break;
        if (m[1]) about.push(m[1]);
    }
    return { declares, imports, about: about.join(' ') };
}

function readHtml(lines) {
    const all = lines.join('\n');
    const title = (all.match(/<title[^>]*>([^<]{1,200})<\/title>/i) || [])[1] || '';
    const heads = [...all.matchAll(/<h[12][^>]*>([^<]{1,120})<\/h[12]>/gi)].map(m => trim(m[1], 80)).slice(0, 6);
    const scripts = [];
    lines.forEach((line, i) => { for (const m of line.matchAll(/<script[^>]*\ssrc=["']([^"']+)["']/gi)) scripts.push({ src: m[1], line: i + 1, quote: line }); });
    return { title: trim(title, 120), heads, scripts };
}

function readMd(lines) {
    const h1 = lines.find(l => /^#\s+/.test(l));
    const heads = lines.filter(l => /^##\s+/.test(l)).map(l => trim(l.replace(/^##\s+/, ''), 60)).slice(0, 8);
    return { title: h1 ? trim(h1.replace(/^#\s+/, ''), 120) : '', heads };
}

/** One line as text: HTML loses its tags, scripts and styles; at most 300 characters (minified lines are cut first). */
export const cleanLine = (l, ext) => (ext === '.html' ? l.slice(0, 4000).replace(/<script\b[^>]*>.*?<\/script>|<style\b[^>]*>.*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ') : l.slice(0, 1000)).replace(/\s+/g, ' ').trim().slice(0, 300);

/**
 * The text of one file in parts of about 30 lines (at most 1,600 characters), each with its first line, for the
 * folder text search (Studio Agent's answers cite `folder/file:line`). HTML loses its tags; long minified lines are cut.
 */
export const PART_LINES = 30;
export function chunksOf(lines, ext, { size = PART_LINES, max = 1600 } = {}) {
    const out = [];
    const clean = l => cleanLine(l, ext);
    for (let i = 0; i < lines.length; i += size) {
        const text = lines.slice(i, i + size).map(clean).filter(Boolean).join('\n').slice(0, max);
        if (/[\p{L}]{3,}/u.test(text)) out.push({ line: i + 1, text });
    }
    return out;
}

/**
 * Facts for one project: `folders` are its linked folders ({ path, name }); a folder inside another linked folder
 * is read only as itself. Returns { entities, relations } in the shape knowledge.replaceCodeFacts takes.
 */
export function readProject(folders) {
    const entities = [], relations = [], chunks = [];
    const all = folders.map(f => path.resolve(f.path));
    for (const folder of folders) {
        const root = path.resolve(folder.path), label = folder.name || path.basename(root);
        const inner = all.filter(p => p !== root && p.startsWith(root + path.sep));
        const files = listFiles(root, { skip: inner });
        entities.push({ kind: 'project', key: label, name: label, summary: `Linked folder with ${files.length} files read` });
        const projectRef = { kind: 'project', key: label };
        const key = rel => `${label}/${rel}`;
        const ref = (rel, line) => `${label}/${rel}${line ? ':' + line : ''}`;
        const read = new Map();
        for (const f of files) { try { read.set(f.rel, fs.readFileSync(f.full, 'utf8').split('\n')); } catch { } }
        // Every file in full, except built or minified code (long lines on average), which is only words nobody wrote.
        for (const f of files) {
            const lines = read.get(f.rel); if (!lines) continue;
            if (CODE.has(f.ext) && f.size / Math.max(1, lines.length) > 160) continue;
            for (const c of chunksOf(lines, f.ext)) chunks.push({ ref: key(f.rel), folder: root, rel: f.rel, ...c });
        }

        // Modules and what they declare.
        const owner = new Map(), dupes = new Set(), code = new Map();
        for (const f of files.filter(f => CODE.has(f.ext))) {
            const lines = read.get(f.rel); if (!lines) continue;
            const c = readCode(f.full, lines); code.set(f.rel, c);
            // ES modules and TypeScript share nothing through globals; only plain browser scripts do.
            c.scoped = f.ext !== '.js' || c.imports.length > 0 || lines.some(l => /^\s*export\s/.test(l));
            const names = c.declares.map(d => d.name);
            entities.push({ kind: 'module', key: key(f.rel), name: path.basename(f.rel), summary: trim([c.about, names.length ? `Declares ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` and ${names.length - 12} more` : ''}` : ''].filter(Boolean).join(' · '), 600) });
            relations.push({ from: { kind: 'module', key: key(f.rel) }, to: projectRef, kind: 'part_of', evidence: [{ kind: 'file', ref: ref(f.rel) }] });
            for (const d of c.declares) {
                if (c.scoped || d.name.length < 4 || COMMON.has(d.name)) continue;
                if (owner.has(d.name) && owner.get(d.name).rel !== f.rel) dupes.add(d.name); else owner.set(d.name, { rel: f.rel, line: d.line });
            }
        }
        for (const d of dupes) owner.delete(d);
        const known = rel => code.has(rel);
        for (const [rel, c] of code) {
            // Imports between files of this folder.
            for (const imp of c.imports) {
                const base = path.posix.normalize(path.posix.join(path.posix.dirname(rel), imp.spec));
                const target = [base, ...[...CODE].map(e => base + e), ...[...CODE].map(e => base + '/index' + e)].find(known);
                if (target && target !== rel) relations.push({ from: { kind: 'module', key: key(rel) }, to: { kind: 'module', key: key(target) }, kind: 'uses', evidence: [{ kind: 'file', ref: ref(rel, imp.line), quote: trim(imp.quote, 200) }] });
            }
            // Names declared in exactly one other file of this folder (plain scripts sharing globals).
            const lines = read.get(rel), uses = new Map();
            if (!c.scoped) lines.forEach((line, i) => {
                const t = line.trim();
                if (!t || t.startsWith('//') || t.startsWith('*')) return;
                for (const m of line.matchAll(/[A-Za-z_$][\w$]{3,}/g)) {
                    const o = owner.get(m[0]);
                    if (!o || o.rel === rel) continue;
                    const list = uses.get(o.rel) || []; if (list.length < 3 && !list.some(e => e.line === i + 1)) list.push({ line: i + 1, name: m[0], quote: t }); uses.set(o.rel, list);
                }
            });
            for (const [target, list] of uses) relations.push({ from: { kind: 'module', key: key(rel) }, to: { kind: 'module', key: key(target) }, kind: 'uses', evidence: list.map(u => ({ kind: 'file', ref: ref(rel, u.line), quote: trim(`${u.name}: ${u.quote}`, 200) })) });
        }

        // Screens (HTML pages) and the scripts they load.
        for (const f of files.filter(f => f.ext === '.html')) {
            const lines = read.get(f.rel); if (!lines) continue;
            const h = readHtml(lines);
            entities.push({ kind: 'screen', key: key(f.rel), name: h.title || path.basename(f.rel), summary: trim(h.heads.join(' · '), 400) });
            relations.push({ from: { kind: 'screen', key: key(f.rel) }, to: projectRef, kind: 'part_of', evidence: [{ kind: 'file', ref: ref(f.rel) }] });
            for (const s of h.scripts) {
                if (/^(https?:)?\/\//.test(s.src)) continue;
                const target = path.posix.normalize(path.posix.join(path.posix.dirname(f.rel), s.src.split('?')[0]));
                if (known(target)) relations.push({ from: { kind: 'screen', key: key(f.rel) }, to: { kind: 'module', key: key(target) }, kind: 'loads', evidence: [{ kind: 'file', ref: ref(f.rel, s.line), quote: trim(s.quote, 200) }] });
            }
        }

        // Docs and the files they mention.
        // Each name's pattern is made once, and a doc is read line by line only for names it contains at all
        // (14 Dec: a prototype with 1,500 files and 120 docs took 27 s with a new pattern per line; now under a second).
        const mentionable = files.filter(f => CODE.has(f.ext) || f.ext === '.html').map(f => {
            const base = path.basename(f.rel);
            return { f, kind: CODE.has(f.ext) ? 'module' : 'screen', base, re: new RegExp(`(^|[^\\w.-])${base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`) };
        });
        for (const f of files.filter(f => f.ext === '.md')) {
            const lines = read.get(f.rel); if (!lines) continue;
            const m = readMd(lines);
            entities.push({ kind: 'doc', key: key(f.rel), name: m.title || path.basename(f.rel), summary: trim(m.heads.join(' · '), 400) });
            relations.push({ from: { kind: 'doc', key: key(f.rel) }, to: projectRef, kind: 'part_of', evidence: [{ kind: 'file', ref: ref(f.rel) }] });
            const whole = lines.join('\n');
            for (const t of mentionable) {
                if (!whole.includes(t.base)) continue;
                const hits = [];
                lines.forEach((line, i) => { if (hits.length < 3 && (line.includes(t.f.rel) || t.re.test(line))) hits.push({ line: i + 1, quote: line }); });
                if (hits.length) relations.push({ from: { kind: 'doc', key: key(f.rel) }, to: { kind: t.kind, key: key(t.f.rel) }, kind: 'describes', evidence: hits.map(h => ({ kind: 'file', ref: ref(f.rel, h.line), quote: trim(h.quote, 200) })) });
            }
        }
    }
    return { entities, relations, chunks };
}
