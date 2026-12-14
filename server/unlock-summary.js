import path from 'node:path';
import { readJSON, writeJSON, readSettings as morningSettings, internetUp } from './morning-pull.js';
import { sendText } from './mac.js';

// The first unlock of the day (14 Dec 2026, owner): when the PIN opens Naveen Studio for the first time on a day, on
// the Mac or the phone, the Mac texts you a short summary through Messages and the link opens the full report in the
// app. Built from the same facts as Home's sentence (server/intelligence.js facts), no model, nothing online but the
// text itself. Rules:
//  - off until you switch it on (Settings → Morning Pull → First unlock of the day); it uses Morning Pull's number;
//  - at most one text a day; a text that could not go (no internet, Messages refused) is tried again at the next unlock;
//  - like the morning text, no project names, task names or people: counts per workspace, and the link;
//  - it never waits on the unlock: the PIN answers at once, the text goes after.

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export function unlockSummary({ root, db, facts, send = sendText, online = internetUp, now = () => new Date(), audit = () => { }, events, origin = () => '' }) {
    const file = path.join(root, 'system/configurations/unlock-summary.json');
    const read = () => ({ enabled: false, lastDay: '', last: null, ...readJSON(file, {}) });
    let busy = false;

    function status() {
        const s = read(), phone = !!morningSettings(root).phone;
        return { enabled: s.enabled, phone, lastDay: s.lastDay, last: s.last, sentToday: s.lastDay === ymd(now()) };
    }
    function update(body = {}) {
        const s = read();
        if (typeof body.enabled === 'boolean') {
            if (body.enabled && !morningSettings(root).phone) throw Object.assign(Error('Add your number in Morning Pull first'), { status: 400 });
            s.enabled = body.enabled;
            audit('you', body.enabled ? 'switched on the first-unlock text' : 'switched off the first-unlock text', 'Messages');
        }
        writeJSON(file, s);
        return status();
    }

    /** The text, in plain words: per visible workspace, what needs you and the tasks; then the link to the report. */
    function text(d = now()) {
        const day = ymd(d);
        const lines = [`Naveen Studio · ${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}`];
        for (const w of db.prepare("SELECT id, name FROM workspaces WHERE archived='' ORDER BY rowid").all()) {
            const projects = db.prepare("SELECT COUNT(*) n FROM projects WHERE workspace=?").get(w.id).n;
            if (!projects) continue;
            const t = db.prepare(`SELECT COUNT(*) open, SUM(due!='' AND due<?) late, SUM(due=?) today FROM tasks WHERE workspace=? AND status NOT IN ('Done','Complete')`).get(day, day, w.id);
            const needs = facts(w.id).needs.length;
            const parts = [needs ? `${plural(needs, 'thing')} need${needs === 1 ? 's' : ''} you` : 'nothing needs you',
                plural(t.open || 0, 'open task'), t.late ? `${t.late} overdue` : 'none overdue', ...(t.today ? [`${t.today} due today`] : [])];
            lines.push(`${w.name}: ${parts.join(', ')}.`);
        }
        const base = origin() || '';
        lines.push(base ? `Full report: ${base.replace(/\/$/, '')}/?report=today` : 'Open Naveen Studio for the full report.');
        return lines.join('\n');
    }

    /** Called after every correct PIN. Sends today's text once, in the background. */
    function onUnlock() {
        const s = read(), day = ymd(now());
        if (!s.enabled || s.lastDay === day || busy) return false;
        const phone = morningSettings(root).phone;
        if (!phone) return false;
        busy = true;
        (async () => {
            const at = now().toISOString();
            try {
                // Messages takes a text offline and then drops it quietly (7 Dec), so it goes only with the internet there.
                if (!(await online())) throw Error('No internet; it will try again at the next unlock');
                const body = text();
                await send(phone, body);
                writeJSON(file, { ...read(), lastDay: day, last: { at, ok: true } });
                events?.record({ source: 'studio', kind: 'unlock.summary', workspace: '', actor: 'studio', payload: { ok: true, lines: body.split('\n').length } });
            } catch (e) {
                writeJSON(file, { ...read(), last: { at, ok: false, error: e.message } });
                events?.record({ source: 'studio', kind: 'unlock.summary', workspace: '', actor: 'studio', payload: { ok: false } });
            } finally { busy = false; }
        })();
        return true;
    }
    return { status, update, text, onUnlock, idle: () => !busy };
}
