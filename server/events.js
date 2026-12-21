import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

// The event log (docs/DATA_MODEL.md §2). Every source writes here first; screens, memory and automations read it.
// Each event belongs to one workspace, found from the folder it happened in — a folder the owner linked. Events
// from folders that are not linked are kept unfiled ('') and never assigned by guess.

// What Claude Code and Codex may report (decision D3, session details only): when a session starts and ends,
// when a turn ends, which tool or skill was used, and in which folder. Never prompt text, tool input or output.
export const AGENT_KINDS = new Set(['session.start', 'session.end', 'turn.end', 'tool.used']);
const AGENT_FIELDS = { session: 100, tool: 80, skill: 80, reason: 40 };
const SAFE_VALUE = /^[\w .:@/+-]+$/;
const DAY = 24 * 60 * 60 * 1000;

const fail = (message, status = 400) => Object.assign(Error(message), { status });

/** Keeps only the allowed session details from what a hook sent; everything else is dropped. */
export function cleanAgentEvent(raw, now = new Date()) {
    if (!raw || typeof raw !== 'object') throw fail('Expected an event');
    const kind = String(raw.kind || '');
    if (!AGENT_KINDS.has(kind)) throw fail('Unknown event kind');
    const t = Date.parse(raw.at);
    const at = Number.isFinite(t) && Math.abs(t - now.getTime()) < 2 * DAY ? new Date(t).toISOString() : now.toISOString();
    const folder = typeof raw.folder === 'string' && raw.folder.startsWith('/') && raw.folder.length <= 1000 && !raw.folder.includes('\0') ? raw.folder.replace(/\/+$/, '') || '/' : '';
    const payload = {};
    for (const [key, max] of Object.entries(AGENT_FIELDS)) {
        const v = raw[key];
        if (typeof v === 'string' && v && v.length <= max && SAFE_VALUE.test(v)) payload[key] = v;
    }
    return { kind, at, folder, payload };
}

export function eventLog({ db, now = () => new Date() }) {
    const bus = new EventEmitter();
    bus.setMaxListeners(100);
    const shape = r => ({ id: Number(r.id), uid: r.uid, workspace: r.workspace, project: r.project, source: r.source, kind: r.kind, at: r.at, actor: r.actor, subject: r.subject, payload: JSON.parse(r.payload || '{}') });

    /** The workspace and project of the linked folder that holds `folder` (the deepest one), or none. */
    function place(folder) {
        let best = null;
        if (folder) for (const l of db.prepare('SELECT path, workspace, project FROM repo_links').all()) {
            const base = l.path.replace(/\/+$/, '');
            if ((folder === base || folder.startsWith(base + '/')) && (!best || base.length > best.base.length)) best = { ...l, base };
        }
        return best ? { workspace: best.workspace, project: best.project } : { workspace: '', project: '' };
    }

    function record({ source, kind, at, actor = '', subject = '', payload = {}, folder = '', workspace, project = '', dedupe = null, sensitivity = 'meta' }) {
        if (!/^[a-z][a-z0-9.-]{1,60}$/.test(kind || '')) throw fail('Invalid event kind');
        if (!/^[\w.:-]{1,80}$/.test(source || '')) throw fail('Invalid event source');
        const where = workspace !== undefined ? { workspace, project } : place(folder);
        const body = JSON.stringify(folder ? { ...payload, folder } : payload);
        if (body.length > 8192) throw fail('Event too large');
        const row = { uid: crypto.randomUUID(), workspace: where.workspace || '', project: where.project || '', source, kind, at: at || now().toISOString(), actor, subject: String(subject).slice(0, 300), payload: body, sensitivity, dedupe_key: dedupe };
        try {
            row.id = db.prepare(`INSERT INTO events(uid, workspace, project, source, kind, at, actor, subject, payload, sensitivity, dedupe_key)
                VALUES(@uid, @workspace, @project, @source, @kind, @at, @actor, @subject, @payload, @sensitivity, @dedupe_key)`).run(row).lastInsertRowid;
        } catch (e) {
            if (dedupe && /UNIQUE/.test(e.message)) return null;
            throw e;
        }
        const event = shape(row);
        bus.emit('event', event);
        return event;
    }

    /** Newest first, one workspace only; optionally one project, and a time window [since, until). */
    function list(workspace, { limit = 50, project = '', since = '', until = '' } = {}) {
        const n = Math.max(1, Math.min(1000, Number(limit) || 50));
        const iso = v => { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : ''; };
        const where = ['workspace=?', `(kind != 'report.received' OR EXISTS (
            SELECT 1 FROM report_snapshots r WHERE r.id=substr(events.dedupe_key,8)
            AND events.dedupe_key='report:' || r.id AND r.workspace=events.workspace AND r.project=events.project))`], args = [workspace];
        if (project) { where.push('project=?'); args.push(project); }
        if (iso(since)) { where.push('at>=?'); args.push(iso(since)); }
        if (iso(until)) { where.push('at<?'); args.push(iso(until)); }
        return db.prepare(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY at DESC, id DESC LIMIT ?`).all(...args, n).map(shape);
    }

    /** Calls `fn` for each new event of one workspace; returns the function that stops it. */
    function subscribe(workspace, fn) {
        const handler = e => { if (e.workspace === workspace) fn(e); };
        bus.on('event', handler);
        return () => bus.off('event', handler);
    }

    /** Every new event, any workspace (for the job engine's event-triggered jobs). */
    const onAny = fn => { bus.on('event', fn); return () => bus.off('event', fn); };

    const unfiled = (days = 30) => db.prepare("SELECT COUNT(*) n FROM events WHERE workspace='' AND at>=?").get(new Date(now().getTime() - days * DAY).toISOString()).n;

    return { record, list, subscribe, onAny, place, unfiled };
}
