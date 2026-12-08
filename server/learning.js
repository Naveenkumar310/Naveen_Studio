// What an agent reports it learned from the owner: a correction, an approval, a rejection, a preference or a way of
// working (docs/AUDIT_2026-12-07_INTELLIGENCE.md §6). Prompts are never read (decision D3): the agent sends the
// owner's exact words as evidence and the rule in one line. Ordinary rules decide the rest:
//   scope    — temporary ("for now", "today"), a device (mobile, tablet, desktop), a known screen or module of the
//              project, the project, or wider; wider than the project is never switched on by itself;
//   risk     — anything about git, deleting, secrets, money, security, sending or publishing waits for the owner;
//   repeat   — the same rule again in the same scope is counted as a repeat (the agent did not have it): no new item;
//   conflict — the opposite of an active rule in the same scope waits for the owner, linked to the one it contradicts.
// Low-risk learnings with evidence, scoped to the project or narrower, become active at once on a 30-day probation.

const DAY = 864e5;
export const LEARNING_KINDS = { correction: 'correction', approval: 'decision', rejection: 'decision', preference: 'preference', method: 'preference' };
export const SCOPES = ['temporary', 'screen', 'module', 'device', 'project', 'workspace', 'personal'];
const RISKY = /\b(git|push|commit|merge|rebase|branch|delete|deleting|remove files?|rm\b|drop|secret|password|token|credential|api key|security|permission|payment|price|invoice|send|email|publish|deploy|production|database|migration)\b/i;
const TEMPORARY = /\b(for now|today|tonight|this time|just this|temporar(?:y|ily)|until (?:tomorrow|friday|monday|next week))\b/i;
// Quoted names are not instructions: “Today, by the clock” names a design, it is not "for today". An opening quote
// with no closing one runs to the end; a straight apostrophe inside a word (don't) is not a quote.
const QUOTED = /(^|[\s(])(?:“[^”]*(?:”|$)|"[^"]*(?:"|$)|‘[^’]*(?:’|$)|'[^']*'(?=[\s.,;:!?)]|$))/g;
const unquoted = s => String(s).replace(QUOTED, '$1');
const DEVICE = [['mobile', /\b(mobile|phone|iphone|android|small screens?)\b/i], ['tablet', /\b(ipad|tablet)\b/i], ['desktop', /\b(desktop|laptop|large screens?|web view)\b/i]];
const NEGATION = /\b(no|not|never|don'?t|do not|avoid|without|stop|remove)\b/i;
const STOP = new Set(['the', 'and', 'for', 'with', 'this', 'that', 'from', 'into', 'when', 'then', 'should', 'must', 'always', 'never', 'dont', 'not', 'are', 'was', 'use', 'any', 'all', 'our', 'you', 'your']);
const words = s => new Set((String(s).toLowerCase().match(/[\p{L}\p{N}]+/gu) || []).filter(w => w.length > 2 && !STOP.has(w)));
const overlap = (a, b) => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.min(A.size, B.size); };
const fail = (message, status = 400) => Object.assign(Error(message), { status });

/** Where a learning applies, from its own words and the agent's suggestion; unknown screens and modules fall back. */
export function scopeOf({ text, suggested = '', ref = '', project = '', known = [] }) {
    if (TEMPORARY.test(unquoted(text)) || suggested === 'temporary') return { level: 'temporary', ref: '' };
    if (suggested === 'personal' || suggested === 'workspace') return { level: suggested, ref: '' };
    if (!project) return { level: 'workspace', ref: '' };
    if ((suggested === 'screen' || suggested === 'module') && ref) {
        const hit = known.find(e => [e.name, e.key, e.key.split('/').pop()].some(n => n && n.toLowerCase() === ref.toLowerCase()));
        if (hit) return { level: hit.kind === 'screen' ? 'screen' : 'module', ref: hit.key };
    }
    const device = DEVICE.find(([, re]) => re.test(text) || re.test(ref));
    if (device || suggested === 'device') return { level: 'device', ref: device ? device[0] : String(ref || '').toLowerCase().slice(0, 20) };
    return { level: 'project', ref: '' };
}

export function learningRules({ db, memories, knowledge, events, now = () => new Date() }) {
    const active = (workspace, project) => db.prepare(`SELECT * FROM memory WHERE status='approved' AND workspace=? AND project=? AND (expires_at='' OR expires_at>?)`).all(workspace, project, now().toISOString());

    /** One report from an agent. Returns what happened: active, waiting (for the owner), or repeat. */
    function record({ source, workspace, project = '', session = '', words: said, rule, kind = 'correction', scope = '', ref = '', why = '' }) {
        const quote = String(said || '').trim().slice(0, 300);
        if (quote.length < 3) throw fail('Send the owner’s exact words as evidence');
        if (!LEARNING_KINDS[kind]) throw fail('Kind must be correction, approval, rejection, preference or method');
        const base = String(rule || quote).trim();
        const text = (kind === 'approval' ? 'Approved: ' : kind === 'rejection' ? 'Rejected: ' : '') + base + (why ? ` (why: ${String(why).trim()})` : '');
        const known = project ? knowledge.ofProject(workspace, project, ['screen', 'module']) : [];
        const s = scopeOf({ text: `${base} ${quote}`, suggested: SCOPES.includes(scope) ? scope : '', ref: String(ref || ''), project, known });
        const sameScope = project ? active(workspace, project).filter(m => (m.scope_level || 'workspace') === s.level && (m.scope_ref || '') === s.ref) : [];
        const close = sameScope.map(m => ({ m, o: overlap(m.text, text) })).filter(x => x.o >= 0.6).sort((a, b) => b.o - a.o)[0];
        const log = (status, id, extra = {}) => events.record({ source: 'agent', kind: 'learning.' + status, workspace, project, subject: text.slice(0, 200), payload: { memory: id, scope: s.level, ref: s.ref, by: source.id, ...extra } });
        if (close && NEGATION.test(close.m.text) === NEGATION.test(text)) {
            knowledge.addEvidence(close.m.id, [{ kind: 'session', ref: `${source.id}:${session || 'session'}:${now().toISOString()}`, quote }]);
            log('repeat', close.m.id);
            return { status: 'repeat', id: close.m.id, scope: s, note: 'Already known in this scope; counted as a repeat.' };
        }
        const conflict = close ? close.m.id : '';
        const risky = RISKY.test(text);
        const narrow = ['temporary', 'screen', 'module', 'device', 'project'].includes(s.level) && !!project;
        const on = !risky && narrow && !conflict;
        const at = now().getTime();
        const id = memories.learn({
            workspace, project, kind: LEARNING_KINDS[kind], text, active: on, scopeLevel: s.level, scopeRef: s.ref,
            probationUntil: on ? new Date(at + 30 * DAY).toISOString() : '', expiresAt: s.level === 'temporary' ? new Date(at + 7 * DAY).toISOString() : '',
            source: { ref: `${source.id}:${session}`, label: source.label || source.id },
        });
        knowledge.addEvidence(id, [{ kind: 'session', ref: `${source.id}:${session || 'session'}`, quote }]);
        if (conflict) db.prepare("UPDATE memory SET supersedes=? WHERE id=?").run(conflict, id);
        const why_ = on ? '' : risky ? 'it touches something only the owner decides (git, deleting, secrets, money, sending, security)' : conflict ? 'it contradicts an active rule in the same scope' : 'its scope is wider than the project';
        log(on ? 'active' : 'waiting', id, why_ ? { reason: why_ } : {});
        return { status: on ? 'active' : 'waiting', id, scope: s, note: on ? 'Active now, on probation for 30 days.' : `Waits for the owner: ${why_}.` };
    }

    /** Active learnings for one project, most specific first; device- and screen-scoped ones keep their label. */
    function forProject(workspace, project, { limit = 12 } = {}) {
        const order = { screen: 0, module: 0, device: 1, temporary: 1, project: 2, workspace: 3, personal: 4 };
        const rows = db.prepare(`SELECT * FROM memory WHERE status='approved' AND kind IN ('correction','preference','decision') AND (expires_at='' OR expires_at>?)
            AND ((workspace=? AND (project=? OR scope_level IN ('workspace','personal') OR project='')) OR shared=1)`).all(now().toISOString(), workspace, project);
        return rows.filter(m => m.project === project || ['workspace', 'personal'].includes(m.scope_level || 'workspace') || m.shared)
            .sort((a, b) => (order[a.scope_level] ?? 3) - (order[b.scope_level] ?? 3) || b.use_count - a.use_count || (b.approved_at > a.approved_at ? 1 : -1))
            .slice(0, limit);
    }

    return { record, forProject };
}
