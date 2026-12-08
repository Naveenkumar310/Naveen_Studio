// Home, direction A, daytime (docs/concepts/home-features.html, phase 2): two small cards that show the learning work.
//
// One memory a day: one waiting memory suggestion at a time — Keep, Not true or Later — instead of a long list. The
// answer is recorded as a "memory.daily" event, so Home knows the day's one is done and Replay shows it; Undo puts the
// memory back as it was, only for today's answer.
//
// Rule I learned: the newest rule an agent recorded from the owner's own words (server/learning.js) that the owner has
// not confirmed yet, with those words. Keep ends its probation; Change rewrites it; Remove archives it (agents stop
// getting it). Nothing here writes into project folders, and nothing is kept without the owner pressing a button.

const DAY = 864e5;
const fail = (message, status = 400) => Object.assign(Error(message), { status });

export function dailyCards({ db, memories, events, now = () => new Date() }) {
    const iso = () => now().toISOString();
    const startOfDay = () => { const d = now(); d.setHours(0, 0, 0, 0); return d.toISOString(); };
    const row = id => db.prepare('SELECT * FROM memory WHERE id=?').get(String(id || ''));
    const projectName = id => id ? db.prepare('SELECT name FROM projects WHERE id=?').get(id)?.name || '' : '';
    const known = w => { if (!db.prepare('SELECT 1 FROM workspaces WHERE id=?').get(w)) throw fail('Unknown workspace', 404); };
    const card = m => {
        const s = db.prepare('SELECT source_kind AS kind, label FROM memory_sources WHERE memory=? ORDER BY at LIMIT 1').get(m.id);
        return { id: m.id, kind: m.kind, text: m.text, project: m.project, projectName: projectName(m.project), source: s?.kind || '', created: m.created, status: m.status };
    };
    /** Today's answer (the newest memory.daily event since midnight), unless it was undone. */
    const answered = w => {
        const e = db.prepare("SELECT * FROM events WHERE workspace=? AND kind='memory.daily' AND at>=? ORDER BY at DESC, id DESC LIMIT 1").get(w, startOfDay());
        if (!e) return null;
        const p = JSON.parse(e.payload || '{}');
        return p.decision === 'undo' ? null : { decision: p.decision, memory: p.memory };
    };
    /** The next waiting suggestion: not put off until later, the most certain first, then the newest. */
    const next = w => db.prepare(`SELECT * FROM memory WHERE status='candidate' AND workspace IN (?, '') AND (review_after='' OR review_after<?)
        ORDER BY confidence DESC, created DESC LIMIT 1`).get(w, iso());

    function memoryToday(w, { more = false } = {}) {
        known(w);
        const done = answered(w);
        if (done && !more) { const m = row(done.memory); return { answered: m ? { decision: done.decision, memory: card(m) } : null, memory: null }; }
        const m = next(w);
        return { answered: null, memory: m ? card(m) : null };
    }

    function answerMemory(w, id, decision) {
        known(w);
        if (!['keep', 'drop', 'later', 'undo'].includes(decision)) throw fail('Say keep, drop, later or undo');
        const m = row(id);
        if (!m || (m.workspace !== w && m.workspace !== '')) throw fail('Not found in this workspace', 404);
        if (decision === 'undo') {
            const done = answered(w);
            if (!done || done.memory !== m.id) throw fail('Only today’s answer can be undone');
            // Back to waiting, as it was: out of the kept list and its search, no review date.
            db.prepare("UPDATE memory SET status='candidate', approved_at='', review_after='' WHERE id=? AND status IN ('approved','rejected','candidate')").run(m.id);
            db.prepare('DELETE FROM memory_search WHERE id=?').run(m.id);
        } else {
            if (m.status !== 'candidate') throw fail('This memory was already decided');
            if (decision === 'later') db.prepare('UPDATE memory SET review_after=? WHERE id=?').run(new Date(now().getTime() + 20 * 3600e3).toISOString(), m.id);
            else if (!memories.decide(w, [m.id], decision)) throw fail('This memory could not be decided');
        }
        events.record({ source: 'studio', kind: 'memory.daily', workspace: w, project: m.project || '', subject: m.text.slice(0, 160), payload: { memory: m.id, decision } });
        return memoryToday(w);
    }

    /** The newest rule an agent learned from the owner in the last week and still on probation (not confirmed yet). */
    function ruleToday(w) {
        known(w);
        const m = db.prepare(`SELECT * FROM memory WHERE workspace=? AND origin='agent' AND status='approved' AND scope_level!='temporary'
            AND probation_until>? AND created>=? ORDER BY created DESC LIMIT 1`).get(w, iso(), new Date(now().getTime() - 7 * DAY).toISOString());
        if (!m) return null;
        const words = db.prepare("SELECT quote FROM evidence WHERE subject=? AND quote!='' ORDER BY at LIMIT 1").get(m.id)?.quote || '';
        const said = /^Rejected:\s*/.test(m.text) ? 'rejected' : /^Approved:\s*/.test(m.text) ? 'approved' : m.kind;
        return { id: m.id, said, text: m.text.replace(/^(Approved|Rejected):\s*/, ''), words, project: m.project, projectName: projectName(m.project), created: m.created };
    }

    function answerRule(w, id, action, text = '') {
        known(w);
        const m = row(id);
        if (!m || m.workspace !== w || m.origin !== 'agent' || m.status !== 'approved') throw fail('Not found in this workspace', 404);
        if (action === 'keep') db.prepare('UPDATE memory SET probation_until=?, review_after=? WHERE id=?').run('', new Date(now().getTime() + 90 * DAY).toISOString(), m.id);
        else if (action === 'change') {
            const prefix = (m.text.match(/^(Approved|Rejected):\s*/) || [''])[0];
            memories.update(w, m.id, { text: prefix + String(text || '').trim() });
            db.prepare('UPDATE memory SET probation_until=?, review_after=? WHERE id=?').run('', new Date(now().getTime() + 90 * DAY).toISOString(), m.id);
        } else if (action === 'remove') memories.update(w, m.id, { status: 'archived' });
        else throw fail('Say keep, change or remove');
        events.record({ source: 'studio', kind: 'learning.' + (action === 'keep' ? 'kept' : action === 'change' ? 'changed' : 'archived'), workspace: w, project: m.project || '', subject: row(m.id).text.slice(0, 200), payload: { memory: m.id } });
        return ruleToday(w);
    }

    return { memoryToday, answerMemory, ruleToday, answerRule };
}
