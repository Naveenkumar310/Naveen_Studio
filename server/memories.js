import crypto from 'node:crypto';

// Memory (docs/DATA_MODEL.md §3). Suggestions come from Claude's memory notes on this Mac and from decisions
// written in projects' handoff notes; anything you type with "Remember" is kept at once. Nothing else becomes a
// memory without your yes. Every item keeps where it came from and when. A suggestion belongs to the workspace of
// the linked folder it came from; one from a folder that is not linked has no workspace until you keep it in one.
// Suggestions wait 30 days. Deleting removes the text and its search entry; the source is remembered only so the
// same text is not suggested again.

export const KINDS = ['preference', 'decision', 'fact', 'correction', 'project-note'];
// Only notes about you and about how to work become suggestions; project status notes change every session and
// stay readable as Claude's notes (Memory → Claude's notes), as do reference notes.
const NOTE_KIND = { user: 'preference', feedback: 'correction' };
const REVIEWED = new Set(['preference', 'decision', 'correction']);
const DAY = 864e5;
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
/** Markdown marks out, words and symbols like #2f6dff or snake_case kept. */
export const plain = s => String(s || '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')                    // [text](link) → text
    .replace(/^\s*(#{1,6}|>)\s*/gm, '')                           // heading and quote marks at a line start
    .replace(/\*\*|__|`/g, '')                                      // bold and code marks
    .replace(/(^|\s)[*_](\S(?:[^*_]*\S)?)[*_](?=[\s.,;:!?]|$)/g, '$1$2') // *italic* and _italic_
    .replace(/\s+/g, ' ').trim();
const DECISION = /\b(owner|user|client|they|we)\s+(chose|picked|decided|agreed|prefers?|wants?|asked for)\b|\bdecided\s*:/i;
const fail = (message, status = 400) => Object.assign(Error(message), { status });

export function memoryStore({ db, now = () => new Date() }) {
    const iso = () => now().toISOString();
    const links = () => db.prepare('SELECT path, workspace, project FROM repo_links').all();
    function place(folder, list = links()) {
        let best = null;
        for (const l of list) { const base = l.path.replace(/\/+$/, ''); if ((folder === base || folder.startsWith(base + '/')) && (!best || base.length > best.base.length)) best = { ...l, base }; }
        return best ? { workspace: best.workspace, project: best.project } : { workspace: '', project: '' };
    }
    const index = m => { db.prepare('DELETE FROM memory_search WHERE id=?').run(m.id); if (m.status === 'approved' || m.status === 'archived') db.prepare('INSERT INTO memory_search(id, workspace, text) VALUES(?,?,?)').run(m.id, m.shared ? '*' : m.workspace, m.text); };
    const row = id => db.prepare('SELECT * FROM memory WHERE id=?').get(id);

    /** A suggestion from one source; nothing happens if that source already gave the same text (kept, waiting or dropped). */
    function suggest({ workspace = '', project = '', kind, text, confidence, source }) {
        const key = `${source.kind}:${source.ref}`, h = hash(text);
        const prior = db.prepare('SELECT m.* FROM memory m JOIN memory_sources s ON s.memory=m.id WHERE s.source_key=? ORDER BY m.created DESC LIMIT 1').get(key);
        if (prior && prior.text_hash === h) return null;
        if (prior && prior.status === 'candidate') {
            db.prepare('UPDATE memory SET text=?, text_hash=?, created=?, expires_at=? WHERE id=?').run(text, h, iso(), new Date(now().getTime() + 30 * DAY).toISOString(), prior.id);
            return prior.id;
        }
        const id = crypto.randomUUID();
        db.prepare(`INSERT INTO memory(id, workspace, project, kind, text, text_hash, status, confidence, created, expires_at, supersedes)
            VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(id, workspace, project, kind, text, h, 'candidate', confidence, iso(), new Date(now().getTime() + 30 * DAY).toISOString(), prior?.status === 'approved' ? prior.id : '');
        db.prepare('INSERT INTO memory_sources(memory, source_key, source_kind, ref, label, at) VALUES(?,?,?,?,?,?)').run(id, key, source.kind, source.ref, source.label || '', source.at || iso());
        return id;
    }

    /** Looks through Claude's notes and the handoff notes for new suggestions, and lets old ones expire. */
    function collect({ notes = [] } = {}) {
        let added = 0;
        const all = links();
        // Suggestions of kinds no longer offered (project and reference notes), never decided on, are cleared.
        const stale = db.prepare(`SELECT m.id FROM memory m JOIN memory_sources s ON s.memory=m.id WHERE m.status='candidate' AND s.source_kind='claude-note' AND m.kind NOT IN ('preference','correction')`).all().map(r => r.id);
        for (const id of stale) { db.prepare('DELETE FROM memory_sources WHERE memory=?').run(id); db.prepare('DELETE FROM memory WHERE id=?').run(id); }
        for (const n of notes) {
            if (n.file === 'MEMORY.md' || !NOTE_KIND[n.type]) continue;
            const text = plain(n.description || (n.body || '').split('\n').find(l => l.trim()) || '').slice(0, 400);
            if (text.length < 8) continue;
            const where = n.realPath ? place(n.realPath, all) : { workspace: '', project: '' };
            if (suggest({ ...where, kind: NOTE_KIND[n.type], text, confidence: 0.8, source: { kind: 'claude-note', ref: n.key, label: `${n.title} · ${n.folderLabel}`, at: n.updated } })) added++;
        }
        // Decisions written down in a project's handoff or decisions note (the newest copy the reports brought in).
        const docs = db.prepare(`SELECT d.*, p.name AS projectName FROM repo_docs d JOIN projects p ON p.id=d.project
            WHERE d.created=(SELECT MAX(created) FROM repo_docs x WHERE x.project=d.project AND x.name=d.name)`).all()
            .filter(d => /(^|\/)(handoff|decisions?)[^/]*\.md$/i.test(d.name));
        for (const d of docs) {
            let found = 0;
            for (const line of d.content.split('\n')) {
                if (found >= 8 || !DECISION.test(line)) continue;
                const text = plain(line.replace(/^\s*([-*+]|\d+\.)\s+/, '')).slice(0, 300);
                if (text.length < 12) continue;
                found++;
                if (suggest({ workspace: d.workspace, project: d.project, kind: 'decision', text, confidence: 0.6, source: { kind: 'handoff', ref: `${d.project}:${d.name}:${hash(text)}`, label: `${d.projectName} · ${d.name}`, at: d.created } })) added++;
            }
        }
        const expired = db.prepare("UPDATE memory SET status='expired' WHERE status='candidate' AND expires_at<?").run(iso()).changes;
        return { added, expired };
    }

    const shape = m => {
        const sources = db.prepare('SELECT source_kind AS kind, label, at FROM memory_sources WHERE memory=? ORDER BY at').all(m.id);
        return { id: m.id, workspace: m.workspace, project: m.project, kind: m.kind, text: m.text, status: m.status, shared: !!m.shared, created: m.created, approvedAt: m.approved_at,
            reviewAfter: m.review_after, expiresAt: m.expires_at, due: !!m.review_after && m.review_after < iso() && m.status === 'approved', useCount: m.use_count || 0, lastUsed: m.last_used || '',
            scope: m.scope_level || 'workspace', scopeRef: m.scope_ref || '', origin: m.origin || '', probationUntil: m.probation_until || '', sources };
    };
    /** Kept (approved), archived, or waiting (this workspace's suggestions plus those from unlinked folders). */
    function list(w, status = 'approved') {
        const rows = status === 'waiting'
            ? db.prepare("SELECT * FROM memory WHERE status='candidate' AND workspace IN (?, '') ORDER BY created DESC LIMIT 500").all(w)
            : db.prepare('SELECT * FROM memory WHERE status=? AND (workspace=? OR shared=1) ORDER BY approved_at DESC, created DESC LIMIT 500').all(status === 'archived' ? 'archived' : 'approved', w);
        return rows.map(shape);
    }
    /** Full-text search over kept and archived memory of one workspace (and preferences kept for both). */
    function search(w, q, { any = false } = {}) {
        const tokens = String(q || '').match(/[\p{L}\p{N}]+/gu) || [];
        if (!tokens.length) return [];
        return db.prepare(`SELECT m.* FROM memory_search s JOIN memory m ON m.id=s.id WHERE memory_search MATCH ? AND s.workspace IN (?, '*') ORDER BY rank LIMIT 50`)
            .all(tokens.slice(0, 12).map(t => `"${t}"*`).join(any ? ' OR ' : ' AND '), w).map(shape);
    }
    /**
     * A learning an agent reported (server/learning.js decides scope and whether it is active). Active ones are kept
     * at once on probation; the rest wait in the review list like any suggestion. Scope says where it applies.
     */
    function learn({ workspace, project = '', kind, text, active, scopeLevel = 'workspace', scopeRef = '', probationUntil = '', expiresAt = '', source }) {
        const t = plain(text).slice(0, 400);
        if (t.length < 3) throw fail('Write what was learned');
        if (!KINDS.includes(kind)) throw fail('Unknown kind');
        const id = crypto.randomUUID(), at = iso();
        db.prepare(`INSERT INTO memory(id, workspace, project, kind, text, text_hash, status, confidence, created, approved_at, review_after, expires_at, scope_level, scope_ref, origin, probation_until)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, workspace, project, kind, t, hash(t), active ? 'approved' : 'candidate', active ? 0.8 : 0.6, at, active ? at : '',
            active ? probationUntil : '', active ? expiresAt : (expiresAt || new Date(now().getTime() + 30 * DAY).toISOString()), scopeLevel, scopeRef, 'agent', active ? probationUntil : '');
        db.prepare('INSERT INTO memory_sources(memory, source_key, source_kind, ref, label, at) VALUES(?,?,?,?,?,?)').run(id, `agent:${id}`, 'agent', source.ref || '', source.label || '', at);
        index(row(id));
        return id;
    }

    /** Kept items that were given to a model or an agent: counted, with the time, so unused ones can be reviewed. */
    function markUsed(w, ids = []) {
        const list = [...new Set(ids.filter(id => typeof id === 'string' && id))].slice(0, 100);
        if (!list.length) return 0;
        const at = iso();
        const bump = db.prepare("UPDATE memory SET use_count=use_count+1, last_used=? WHERE id=? AND status='approved' AND (workspace=? OR shared=1)");
        return db.transaction(() => list.reduce((n, id) => n + bump.run(at, id, w).changes, 0))();
    }
    /** "Remember…": typed by you, so kept at once. */
    function remember(w, text, kind = 'fact') {
        const t = plain(text).slice(0, 400);
        if (t.length < 3) throw fail('Write what to remember');
        if (!KINDS.includes(kind)) throw fail('Unknown kind');
        const id = crypto.randomUUID();
        db.prepare(`INSERT INTO memory(id, workspace, kind, text, text_hash, status, confidence, created, approved_at, review_after) VALUES(?,?,?,?,?,?,?,?,?,?)`)
            .run(id, w, kind, t, hash(t), 'approved', 1, iso(), iso(), REVIEWED.has(kind) ? new Date(now().getTime() + 90 * DAY).toISOString() : '');
        db.prepare('INSERT INTO memory_sources(memory, source_key, source_kind, ref, label, at) VALUES(?,?,?,?,?,?)').run(id, `typed:${id}`, 'typed', id, 'You, in Naveen Studio', iso());
        index(row(id));
        return shape(row(id));
    }
    /** Keep or drop suggestions, in one go. Keeping one from an unlinked folder files it in this workspace. */
    function decide(w, ids, decision, edits = {}) {
        if (!['keep', 'drop'].includes(decision)) throw fail('Say keep or drop');
        const done = [];
        db.transaction(() => {
            for (const id of [...new Set(ids)].slice(0, 500)) {
                const m = row(String(id));
                if (!m || m.status !== 'candidate' || (m.workspace !== w && m.workspace !== '')) continue;
                if (decision === 'drop') { db.prepare("UPDATE memory SET status='rejected' WHERE id=?").run(m.id); done.push(m.id); continue; }
                const text = edits[m.id] !== undefined ? plain(edits[m.id]).slice(0, 400) : m.text;
                if (text.length < 3) continue;
                db.prepare("UPDATE memory SET workspace=?, text=?, status='approved', approved_at=?, review_after=? WHERE id=?")
                    .run(w, text, iso(), REVIEWED.has(m.kind) ? new Date(now().getTime() + 90 * DAY).toISOString() : '', m.id);
                if (m.supersedes) { const old = row(m.supersedes); if (old && old.workspace === w && old.status === 'approved') { db.prepare("UPDATE memory SET status='archived' WHERE id=?").run(old.id); index(row(old.id)); } }
                index(row(m.id));
                done.push(m.id);
            }
        })();
        return done.length;
    }
    function update(w, id, { text, status, shared, reviewed } = {}) {
        const m = row(String(id));
        if (!m || m.workspace !== w || !['approved', 'archived'].includes(m.status)) throw fail('Not found in this workspace', 404);
        if (text !== undefined) { const t = plain(text).slice(0, 400); if (t.length < 3) throw fail('Write what to remember'); db.prepare('UPDATE memory SET text=?, text_hash=? WHERE id=?').run(t, hash(t), m.id); }
        if (status !== undefined) { if (!['approved', 'archived'].includes(status)) throw fail('Unknown status'); db.prepare('UPDATE memory SET status=? WHERE id=?').run(status, m.id); }
        if (shared !== undefined) { if (shared && m.kind !== 'preference') throw fail('Only a preference about you can be kept for both workspaces'); db.prepare('UPDATE memory SET shared=? WHERE id=?').run(shared ? 1 : 0, m.id); }
        if (reviewed) db.prepare('UPDATE memory SET review_after=? WHERE id=?').run(new Date(now().getTime() + 90 * DAY).toISOString(), m.id);
        index(row(m.id));
        return shape(row(m.id));
    }
    /** Deletes the memory: its text and search entry go; the source stays known so it is not suggested again. */
    function remove(w, id) {
        const m = row(String(id));
        if (!m || m.workspace !== w || m.status === 'deleted') throw fail('Not found in this workspace', 404);
        db.prepare("UPDATE memory SET status='deleted', text='', shared=0 WHERE id=?").run(m.id);
        db.prepare('DELETE FROM memory_search WHERE id=?').run(m.id);
    }
    function summary(w) {
        return {
            waiting: db.prepare("SELECT COUNT(*) n FROM memory WHERE status='candidate' AND workspace IN (?, '')").get(w).n,
            kept: db.prepare("SELECT COUNT(*) n FROM memory WHERE status='approved' AND (workspace=? OR shared=1)").get(w).n,
            due: db.prepare("SELECT COUNT(*) n FROM memory WHERE status='approved' AND workspace=? AND review_after!='' AND review_after<?").get(w, iso()).n,
        };
    }
    const exportAll = w => db.prepare("SELECT * FROM memory WHERE status IN ('approved','archived') AND (workspace=? OR shared=1) ORDER BY approved_at").all(w).map(shape);

    return { collect, suggest, list, search, remember, decide, update, remove, summary, exportAll, place, markUsed, learn };
}
