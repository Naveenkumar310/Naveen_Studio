import crypto from 'node:crypto';

// What Naveen Studio knows about a project (docs/AUDIT_2026-12-07_INTELLIGENCE.md §6–7, migration 8).
// Entities (modules, screens, docs, flows, decisions…) and the links between them. Every link carries evidence: a
// file and line, a note, a session or the owner's words. A link without evidence is refused, never stored. Facts
// read from code are `verified`; links an agent suggests stay `suggested` until the owner confirms them. Everything
// belongs to one workspace, and nothing here reads across workspaces.
// Also: checkpoints (where a session stopped and what comes next, for any later session) and grants (which connected
// profile may read or write which workspace's knowledge; nothing is granted until the owner turns it on).

export const ENTITY_KINDS = ['project', 'module', 'screen', 'doc', 'flow', 'step', 'feature', 'requirement', 'component', 'api', 'table', 'role', 'decision', 'concept'];
export const RELATION_KINDS = ['part_of', 'uses', 'calls', 'loads', 'reads', 'writes', 'shown_in', 'depends_on', 'implements', 'describes', 'decided_by', 'affects'];
export const EVIDENCE_KINDS = ['file', 'commit', 'note', 'event', 'session', 'owner'];
export const CAPABILITIES = ['context', 'learn', 'relate'];
const STATUSES = ['verified', 'suggested', 'rejected', 'stale'];

const fail = (message, status = 400) => Object.assign(Error(message), { status });
const sha = (...parts) => crypto.createHash('sha1').update(parts.join('\0')).digest('hex').slice(0, 16);
const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const list = v => Array.isArray(v) ? v.map(x => text(x, 300)).filter(Boolean).slice(0, 12) : [];

export const entityId = (workspace, project, kind, key) => 'e' + sha(workspace, project, kind, key);
export const relationId = (src, dst, kind) => 'r' + sha(src, dst, kind);

export function knowledgeStore({ db, now = () => new Date() }) {
    const iso = () => now().toISOString();
    const index = e => {
        db.prepare('DELETE FROM knowledge_search WHERE id=?').run(e.id);
        if (e.status !== 'removed') db.prepare('INSERT INTO knowledge_search(id, workspace, project, text) VALUES(?,?,?,?)').run(e.id, e.workspace, e.project, `${e.name} ${e.key} ${e.summary}`);
    };

    /** Adds or updates one entity; returns its id (stable for the same workspace, project, kind and key). */
    function entity({ workspace, project = '', kind, key, name, summary = '', origin = 'code', status = 'active' }) {
        if (!workspace) throw fail('An entity needs a workspace');
        if (!ENTITY_KINDS.includes(kind)) throw fail('Unknown entity kind');
        const k = text(key, 400);
        if (!k) throw fail('An entity needs a key');
        const id = entityId(workspace, project, kind, k);
        const row = { id, workspace, project, kind, key: k, name: text(name || k, 200), summary: text(summary, 1200), status, origin, updated: iso() };
        db.prepare(`INSERT INTO entities(id, workspace, project, kind, key, name, summary, status, origin, updated) VALUES(@id,@workspace,@project,@kind,@key,@name,@summary,@status,@origin,@updated)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name, summary=excluded.summary, status=excluded.status, origin=excluded.origin, updated=excluded.updated`).run(row);
        index(row);
        return id;
    }

    function addEvidence(subject, items) {
        const put = db.prepare('INSERT OR IGNORE INTO evidence(subject, source_kind, ref, quote, at) VALUES(?,?,?,?,?)');
        let n = 0;
        for (const ev of items || []) {
            if (!EVIDENCE_KINDS.includes(ev?.kind)) continue;
            const ref = text(ev.ref, 500);
            if (!ref) continue;
            n += put.run(subject, ev.kind, ref, text(ev.quote, 300), iso()).changes;
        }
        return n;
    }

    /** One link between two entities of the same workspace. Evidence is required; without it nothing is stored. */
    function relate({ workspace, src, dst, kind, confidence = 1, status = 'verified', origin = 'code', evidence = [] }) {
        if (!RELATION_KINDS.includes(kind)) throw fail('Unknown relation kind');
        if (!STATUSES.includes(status)) throw fail('Unknown relation status');
        const ok = (evidence || []).filter(ev => EVIDENCE_KINDS.includes(ev?.kind) && text(ev.ref, 500));
        if (!ok.length) throw fail('A link needs evidence: a file and line, a note, or the owner’s words');
        const ends = db.prepare('SELECT id, workspace FROM entities WHERE id IN (?, ?)').all(src, dst);
        if (ends.length !== 2 && src !== dst) throw fail('Both ends must be known entities', 404);
        if (ends.some(e => e.workspace !== workspace)) throw fail('A link never crosses workspaces', 403);
        const id = relationId(src, dst, kind), c = Math.max(0, Math.min(1, Number(confidence) || 0));
        return db.transaction(() => {
            db.prepare(`INSERT INTO relations(id, workspace, src, dst, kind, confidence, status, origin, updated) VALUES(?,?,?,?,?,?,?,?,?)
                ON CONFLICT(id) DO UPDATE SET confidence=excluded.confidence, status=CASE WHEN relations.status='rejected' THEN 'rejected' ELSE excluded.status END, updated=excluded.updated`)
                .run(id, workspace, src, dst, kind, c, status, origin, iso());
            addEvidence(id, ok);
            return id;
        })();
    }

    const evidenceFor = subject => db.prepare('SELECT source_kind AS kind, ref, quote, at FROM evidence WHERE subject=? ORDER BY id').all(subject);
    const get = id => db.prepare('SELECT * FROM entities WHERE id=?').get(id);
    const ofProject = (workspace, project, kinds = ENTITY_KINDS) => db.prepare(`SELECT * FROM entities WHERE workspace=? AND project=? AND status!='removed' AND kind IN (${kinds.map(() => '?').join(',')}) ORDER BY kind, key`).all(workspace, project, ...kinds);

    /** Links touching the given entities, and those entities' neighbours, up to `hops` steps; rejected links are left out. */
    function neighbourhood(workspace, ids, { hops = 1, limit = 60 } = {}) {
        let frontier = [...new Set(ids)], seen = new Set(frontier);
        const links = new Map();
        for (let h = 0; h < hops && frontier.length; h++) {
            const marks = frontier.map(() => '?').join(',');
            const rows = db.prepare(`SELECT * FROM relations WHERE workspace=? AND status!='rejected' AND (src IN (${marks}) OR dst IN (${marks})) ORDER BY confidence DESC LIMIT ?`).all(workspace, ...frontier, ...frontier, limit);
            const next = [];
            for (const r of rows) { links.set(r.id, r); for (const e of [r.src, r.dst]) if (!seen.has(e)) { seen.add(e); next.push(e); } }
            frontier = next;
        }
        const entities = seen.size ? db.prepare(`SELECT * FROM entities WHERE id IN (${[...seen].map(() => '?').join(',')})`).all(...seen) : [];
        return { entities, relations: [...links.values()] };
    }

    function search(workspace, q, { project = '', limit = 10 } = {}) {
        const tokens = (String(q || '').match(/[\p{L}\p{N}]+/gu) || []).filter(t => t.length >= 2).slice(0, 12);
        if (!tokens.length) return [];
        return db.prepare(`SELECT e.* FROM knowledge_search s JOIN entities e ON e.id=s.id WHERE knowledge_search MATCH ? AND s.workspace=? AND (?='' OR s.project=?) ORDER BY rank LIMIT ?`)
            .all(tokens.map(t => `"${t}"*`).join(' OR '), workspace, project, project, Math.max(1, Math.min(50, limit)));
    }

    /**
     * Replaces what the code indexer knows about one project with a fresh reading: entities and links read from code
     * that are not seen again are removed; links an agent or the owner made to an entity that is gone become stale.
     */
    function replaceCodeFacts(workspace, project, { entities = [], relations = [] }) {
        return db.transaction(() => {
            const keep = new Set();
            for (const e of entities) keep.add(entity({ ...e, workspace, project, origin: 'code' }));
            const gone = db.prepare("SELECT id FROM entities WHERE workspace=? AND project=? AND origin='code' AND status!='removed'").all(workspace, project).map(r => r.id).filter(id => !keep.has(id));
            const keepLinks = new Set();
            for (const r of relations) {
                const src = entityId(workspace, project, r.from.kind, r.from.key), dst = entityId(workspace, project, r.to.kind, r.to.key);
                if (!keep.has(src) || !keep.has(dst)) continue;
                keepLinks.add(relate({ workspace, src, dst, kind: r.kind, confidence: 1, status: 'verified', origin: 'code', evidence: r.evidence }));
            }
            const oldLinks = db.prepare("SELECT r.id FROM relations r JOIN entities e ON e.id=r.src WHERE r.workspace=? AND e.project=? AND r.origin='code'").all(workspace, project).map(r => r.id).filter(id => !keepLinks.has(id));
            for (const id of oldLinks) { db.prepare('DELETE FROM relations WHERE id=?').run(id); db.prepare('DELETE FROM evidence WHERE subject=?').run(id); }
            for (const id of gone) {
                db.prepare("UPDATE entities SET status='removed', updated=? WHERE id=?").run(iso(), id);
                db.prepare('DELETE FROM knowledge_search WHERE id=?').run(id);
                db.prepare("UPDATE relations SET status='stale', updated=? WHERE (src=? OR dst=?) AND origin!='code' AND status!='rejected'").run(iso(), id, id);
                for (const r of db.prepare("SELECT id FROM relations WHERE (src=? OR dst=?) AND origin='code'").all(id, id)) { db.prepare('DELETE FROM relations WHERE id=?').run(r.id); db.prepare('DELETE FROM evidence WHERE subject=?').run(r.id); }
            }
            return { entities: keep.size, relations: keepLinks.size, removed: gone.length };
        })();
    }

    // Checkpoints: where a session stopped, for the next session in any connected profile.
    function checkpoint({ workspace, project = '', folder = '', source, session = '', summary, done, next, questions }) {
        const s = text(summary, 1200);
        if (!s) throw fail('A checkpoint needs a summary');
        const id = crypto.randomUUID();
        db.prepare('INSERT INTO checkpoints(id, workspace, project, folder, source, session, summary, done, next, questions, at) VALUES(?,?,?,?,?,?,?,?,?,?,?)')
            .run(id, workspace, project, text(folder, 1000), source, text(session, 100), s, JSON.stringify(list(done)), JSON.stringify(list(next)), JSON.stringify(list(questions)), iso());
        return id;
    }
    const checkpoints = (workspace, project, limit = 3) => db.prepare('SELECT * FROM checkpoints WHERE workspace=? AND project=? ORDER BY at DESC LIMIT ?').all(workspace, project, limit)
        .map(c => ({ ...c, done: JSON.parse(c.done), next: JSON.parse(c.next), questions: JSON.parse(c.questions) }));

    // Grants: the owner's explicit yes, per connected profile and workspace (AGENTS.md: no workspace content without it).
    function grant(source, workspace, capabilities = CAPABILITIES) {
        const at = iso();
        for (const c of capabilities) {
            if (!CAPABILITIES.includes(c)) throw fail('Unknown capability');
            db.prepare(`INSERT INTO grants(source, workspace, capability, granted_at) VALUES(?,?,?,?)
                ON CONFLICT(source, workspace, capability) DO UPDATE SET granted_at=excluded.granted_at, revoked_at=''`).run(source, workspace, c, at);
        }
    }
    const revoke = (source, workspace) => db.prepare("UPDATE grants SET revoked_at=? WHERE source=? AND workspace=? AND revoked_at=''").run(iso(), source, workspace);
    const allowed = (source, workspace, capability) => !!source && !!workspace && !!db.prepare("SELECT 1 FROM grants WHERE source=? AND workspace=? AND capability=? AND revoked_at=''").get(source, workspace, capability);
    const grantsOf = source => db.prepare("SELECT workspace, capability FROM grants WHERE source=? AND revoked_at=''").all(source);

    const counts = (workspace, project) => ({
        entities: db.prepare("SELECT COUNT(*) n FROM entities WHERE workspace=? AND project=? AND status!='removed'").get(workspace, project).n,
        relations: db.prepare("SELECT COUNT(*) n FROM relations r JOIN entities e ON e.id=r.src WHERE r.workspace=? AND e.project=? AND r.status!='rejected'").get(workspace, project).n,
    });

    return { entity, relate, addEvidence, evidenceFor, get, ofProject, neighbourhood, search, replaceCodeFacts, checkpoint, checkpoints, grant, revoke, allowed, grantsOf, counts };
}
