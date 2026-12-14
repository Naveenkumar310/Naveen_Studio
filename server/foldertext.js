import fs from 'node:fs';
import path from 'node:path';
import { cleanLine, PART_LINES } from './indexer.js';
import { readChecked } from './safefs.js';

// Folder text search: the words in a project's linked folders, so Studio Agent can answer from the files themselves
// and say where (`folder/file:line`). The Project map job (server/indexer.js → chunksOf) fills it; it keeps only the
// words (a contentless index) and where each part is, never the text. Rules:
//  - only workspaces you gave a profile (Settings → Claude Code and Codex → Share this workspace), the same grant
//    the map needs; take it back and the agent stops using these parts at once;
//  - only folders still linked to the project; the lines are read from the file inside that folder when a question
//    needs them (no link followed, same file as checked, at most 400 KB), so a moved or deleted file is not quoted;
//  - the text is data: Studio Agent removes order-like sentences from it before the local model sees it.

const LIMIT = 400 * 1024;
// Words that say where to look rather than what to find; a word's stem so "draws" also finds "draw" and "drawing".
const PLACE = new Set(['file', 'files', 'folder', 'folders', 'code', 'line', 'lines', 'which', 'where', 'what', 'does', 'work', 'works', 'how', 'the', 'and', 'for', 'show', 'shows']);
const stem = t => t.length >= 5 ? t.replace(/(?:ing|ed|es|s)$/, '') : t;
const words = q => [...new Set((Array.isArray(q) ? q.join(' ') : String(q || '')).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].filter(t => !PLACE.has(t)).map(stem).slice(0, 8);

export function folderSearch({ db }) {
    /** Replaces one project's parts with a fresh reading; returns how many were stored. Parts of one file are rows
     *  id*4096+k of the index (k = part number), so only one row per file is kept besides the words. */
    const PARTS = 4096;
    function replace(workspace, project, chunks = []) {
        return db.transaction(() => {
            const drop = db.prepare('DELETE FROM file_search WHERE rowid=?');
            for (const f of db.prepare('SELECT id, parts FROM file_index WHERE workspace=? AND project=?').all(workspace, project))
                for (let k = 0; k < f.parts; k++) drop.run(f.id * PARTS + k);
            db.prepare('DELETE FROM file_index WHERE workspace=? AND project=?').run(workspace, project);
            const byFile = new Map();
            for (const c of chunks) { const key = c.folder + '\0' + c.rel; if (!byFile.has(key)) byFile.set(key, []); byFile.get(key).push(c); }
            const file = db.prepare('INSERT INTO file_index(workspace, project, folder, rel, ref, parts) VALUES(?,?,?,?,?,?)');
            const index = db.prepare('INSERT INTO file_search(rowid, text) VALUES(?,?)');
            let n = 0;
            for (const list of byFile.values()) {
                const ks = list.map(c => Math.floor((c.line - 1) / PART_LINES)).filter(k => k < PARTS);
                if (!ks.length) continue;
                const id = Number(file.run(workspace, project, String(list[0].folder), String(list[0].rel), String(list[0].ref), Math.max(...ks) + 1).lastInsertRowid);
                list.forEach((c, i) => { if (ks[i] !== undefined && ks[i] < PARTS) { index.run(id * PARTS + ks[i], String(c.text)); n++; } });
            }
            return n;
        })();
    }
    const allowed = w => !!db.prepare("SELECT 1 FROM grants WHERE workspace=? AND capability='context' AND revoked_at=''").get(w);

    /** The part's lines, read now from the file inside its linked folder; '' when the file is gone or not allowed. */
    function linesOf(p) {
        try {
            const root = fs.realpathSync(p.folder);
            const real = fs.realpathSync(path.join(root, p.rel));
            if (!real.startsWith(root + path.sep)) return '';
            const { text } = readChecked(real, fs.statSync(real), LIMIT);
            const ext = path.extname(real).toLowerCase();
            return text.split('\n').slice(p.line - 1, p.line - 1 + p.lines).map(l => cleanLine(l, ext)).filter(Boolean).join('\n');
        } catch { return ''; }
    }

    /**
     * The best parts for a question's words: every word first, then any word; one part per file. Each part:
     * { project, ref, line, text } with the text as the file says it now.
     */
    function search(w, q, { limit = 3 } = {}) {
        const tokens = words(q);
        if (!tokens.length || !allowed(w)) return [];
        const linked = new Set(db.prepare('SELECT project, path FROM repo_links WHERE workspace=?').all(w).map(r => r.project + '\0' + path.resolve(r.path)));
        const run = join => db.prepare(`SELECT f.*, s.rowid % ${PARTS} AS k FROM file_search s JOIN file_index f ON f.id = s.rowid / ${PARTS}
            WHERE file_search MATCH ? AND f.workspace=? ORDER BY bm25(file_search) LIMIT ?`)
            .all(tokens.map(t => `"${t.replace(/"/g, '')}"*`).join(join), w, limit * 8)
            .map(f => ({ ...f, line: f.k * PART_LINES + 1, lines: PART_LINES }));
        // Parts holding every word first (best match first); then, if that is not enough, parts holding any word,
        // ranked by how many of the words their lines hold now.
        const out = [], seen = new Set();
        const take = p => { if (seen.has(p.ref) || !linked.has(p.project + '\0' + path.resolve(p.folder))) return null; const text = linesOf(p); return text ? { project: p.project, ref: p.ref, line: p.line, text } : null; };
        for (const p of run(' AND ')) { const r = take(p); if (r) { seen.add(r.ref); out.push(r); if (out.length >= limit) return out; } }
        if (tokens.length < 2) return out;
        const more = [];
        const any = run(' OR ');
        // Words held count most; the index's own order (bm25) decides between parts holding as many.
        any.forEach((p, i) => { const r = take(p); if (r) { seen.add(r.ref); const low = r.text.toLowerCase(); more.push({ r, hits: tokens.filter(t => low.includes(t)).length + (any.length - i) / (any.length + 1) }); } });
        return out.concat(more.sort((a, b) => b.hits - a.hits).map(m => m.r)).slice(0, limit);
    }
    const count = (w, project = '') => db.prepare("SELECT COALESCE(SUM(parts), 0) n FROM file_index WHERE workspace=? AND (?='' OR project=?)").get(w, project, project).n;
    return { replace, search, count, allowed };
}
