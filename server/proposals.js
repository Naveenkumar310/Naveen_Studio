import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { userSkills } from './skills.js';

// Skill changes from repeated corrections (studio-os Phase 7; docs/ARCHITECTURE.md §7).
//  - Signals: corrections in memory (Claude's "feedback" notes, kept or waiting, and "How to work" items you wrote),
//    dated by their source. Prompt text is never read (decision D3).
//  - A theme: corrections sharing words. Three or more on one theme within 30 days make a proposal: a draft
//    SKILL.md (a new personal skill, or an added section in one of your personal skills), with the evidence.
//  - Tested: you record test results; a proposal cannot be approved without them, or with one that failed.
//  - Approved, then installed: writes only <a Claude profile>/skills/<name>/SKILL.md, after backing up the old file;
//    an approval record is required. Rolled back: the old file comes back byte for byte (or the new one goes).
// Never written: project folders (they are read-only for Naveen Studio), CLAUDE.md, AGENTS.md, synced or plugin skills.

const DAY = 864e5;
const STOP = new Set(('the and for with that this from have has had not never always dont don’t does did into onto when what which while where your you our they them their then than also just only very more most less some such each every much many any all one two use used uses using make made keep kept like want wants wanted asked ask said says should must would could will can may might need needs user owner claude session sessions project projects file files thing things time times way ways work working done doing does good better best new old first last next same other others before after again still even here there about over under because instead without within across between through').split(' '));
const words = text => [...new Set((String(text).toLowerCase().match(/[\p{L}]{4,}/gu) || []).filter(w => !STOP.has(w)).map(w => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '')).filter(w => w.length >= 4))];
const hash = s => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const fail = (message, status = 400) => Object.assign(Error(message), { status });
const SKILL_NAME = /^[a-z0-9][a-z0-9-]{1,59}$/;

/** Groups signals into themes: a signal joins the theme it shares at least two words with. */
export function themes(signals) {
    const groups = [];
    for (const s of signals) {
        const w = words(s.text);
        let best = null, score = 1;
        for (const g of groups) { const shared = w.filter(x => g.counts.has(x)).length; if (shared > score) { best = g; score = shared; } }
        if (!best) groups.push(best = { counts: new Map(), items: [] });
        best.items.push(s);
        for (const x of w) best.counts.set(x, (best.counts.get(x) || 0) + 1);
    }
    return groups.map(g => {
        const top = [...g.counts.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([w]) => w);
        return { key: top.slice(0, 3).sort().join('-'), top, items: g.items };
    }).filter(g => g.top.length >= 2);
}

export function proposalStore({ db, claudeDirs, root, audit = () => { }, asks, now = () => new Date() }) {
    const backups = path.join(root, 'system/skills/backups');
    const iso = () => now().toISOString();
    const row = id => db.prepare('SELECT * FROM skill_proposals WHERE id=?').get(id);
    const shape = p => p && ({ id: p.id, workspace: p.workspace, theme: p.theme, title: p.title, skillName: p.skill_name, mode: p.mode, target: p.target_path, draft: p.draft, addition: p.addition,
        evidence: JSON.parse(p.evidence), tests: JSON.parse(p.tests), status: p.status, created: p.created, decided: p.decided, installedAt: p.installed_at, since: p.status === 'installed' ? since(p) : 0 });

    /** Corrections of one workspace (and unfiled ones), with the date of their source. */
    function signals(w) {
        return db.prepare(`SELECT m.id, m.text, m.status, m.workspace, COALESCE(MAX(s.at), m.created) AS at, MAX(s.label) AS label
            FROM memory m LEFT JOIN memory_sources s ON s.memory=m.id
            WHERE m.kind='correction' AND m.status IN ('approved','candidate') AND m.workspace IN (?, '') GROUP BY m.id ORDER BY at DESC`).all(w);
    }
    /** Personal skills you may change: your own skills folders in each Claude profile (not synced, not plugins). */
    function personal() {
        const out = [];
        for (const dir of claudeDirs()) for (const s of userSkills(dir)) if (s.scope === 'personal') out.push({ ...s, dir: path.join(dir, 'skills') });
        return out;
    }
    const roots = () => claudeDirs().map(d => path.join(d, 'skills'));

    /** Looks for themes with three or more corrections in 30 days and drafts a proposal for each new one. */
    function build(w, { max = 5 } = {}) {
        const since30 = now().getTime() - 30 * DAY;
        const recent = signals(w).filter(s => Date.parse(s.at) >= since30);
        const skills = personal();
        let added = 0;
        for (const t of themes(recent).filter(t => t.items.length >= 3).sort((a, b) => b.items.length - a.items.length)) {
            if (added >= max) break;
            if (db.prepare("SELECT 1 FROM skill_proposals WHERE workspace=? AND theme=?").get(w, t.key)) continue;   // proposed before (in any state)
            const match = skills.map(s => ({ s, score: words(`${s.name} ${s.description}`).filter(x => t.top.slice(0, 6).includes(x)).length })).sort((a, b) => b.score - a.score)[0];
            const rules = t.items.slice(0, 12).map(i => `- ${i.text.replace(/\s+/g, ' ').trim()}`);
            const evidence = t.items.slice(0, 20).map(i => ({ memory: i.id, text: i.text, source: i.label || '', at: i.at, kept: i.status === 'approved' }));
            const label = t.top.slice(0, 3).join(', ');
            const addition = `\n\n## Rules from your corrections (${label})\n\nAdded by Naveen Studio on ${iso().slice(0, 10)} from ${t.items.length} corrections. Follow these:\n\n${rules.join('\n')}\n`;
            let mode, name, target, draft;
            if (match && match.score >= 2) {
                mode = 'update'; name = match.s.name; target = path.join(match.s.real, 'SKILL.md');
                draft = (fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\s+$/, '') : '') + addition;
            } else {
                mode = 'new'; name = slug(`my-${t.top.slice(0, 2).join('-')}-rules`); target = '';
                draft = `---\nname: ${name}\ndescription: Rules from your own repeated corrections about ${label}. Use when working on ${label}.\n---\n\n# ${t.top.slice(0, 2).map(x => x[0].toUpperCase() + x.slice(1)).join(' and ')}: your rules${addition.replace(/^\n\n## Rules from your corrections \([^)]*\)\n\n/, '\n\n')}`;
            }
            const tests = [
                { prompt: `In a new Claude Code session, ask for something about ${label} and check that this rule is followed: “${t.items[0].text.slice(0, 140)}”`, result: '', note: '' },
                { prompt: `Ask for something unrelated (not about ${label}) and check nothing changed there.`, result: '', note: '' },
            ];
            db.prepare(`INSERT INTO skill_proposals(id, workspace, theme, title, skill_name, mode, target_path, draft, addition, evidence, tests, status, created)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(crypto.randomUUID(), w, t.key, `Your rules about ${label}`, name, mode, target, draft, addition, JSON.stringify(evidence), JSON.stringify(tests), 'draft', iso());
            added++;
        }
        return { added };
    }

    const list = (w, open = true) => db.prepare(`SELECT * FROM skill_proposals WHERE workspace=? ${open ? "AND status IN ('draft','tested','approved','installed')" : ''} ORDER BY created DESC`).all(w).map(shape);
    function own(w, id) { const p = row(String(id)); if (!p || p.workspace !== w) throw fail('Not found in this workspace', 404); return p; }

    /** Record one test result. All tests passing makes the proposal "tested"; a failure sends it back to draft. */
    function test(w, id, index, result, note = '') {
        const p = own(w, id);
        if (!['draft', 'tested'].includes(p.status)) throw fail('This proposal is past testing');
        if (!['passed', 'failed'].includes(result)) throw fail('Say passed or failed');
        const tests = JSON.parse(p.tests);
        if (!tests[index]) throw fail('No such test');
        tests[index] = { ...tests[index], result, note: String(note).slice(0, 300), at: iso() };
        const status = tests.every(t => t.result === 'passed') ? 'tested' : 'draft';
        db.prepare('UPDATE skill_proposals SET tests=?, status=? WHERE id=?').run(JSON.stringify(tests), status, p.id);
        return shape(row(p.id));
    }
    /** Approve: only after every test passed. Writes the approval record that installing requires. */
    function approve(w, id) {
        const p = own(w, id);
        const tests = JSON.parse(p.tests);
        if (p.status !== 'tested' || !tests.length || !tests.every(t => t.result === 'passed')) throw fail('Record passing test results first', 409);
        db.prepare("UPDATE skill_proposals SET status='approved', decided=? WHERE id=?").run(iso(), p.id);
        db.prepare("INSERT INTO approvals(id, workspace, kind, subject, payload, requested_by, requested_at, decision, decided_at) VALUES(?,?,?,?,?,?,?,?,?)")
            .run(crypto.randomUUID(), w, 'skill-proposal', p.title, JSON.stringify({ skill: p.skill_name, mode: p.mode }), `proposal:${p.id}`, p.created, 'approved', iso());
        audit('you', 'approved a skill change', p.skill_name, p.title, w);
        return shape(row(p.id));
    }
    function drop(w, id) {
        const p = own(w, id);
        if (p.status === 'installed') throw fail('Roll it back first');
        db.prepare("UPDATE skill_proposals SET status='dropped', decided=? WHERE id=?").run(iso(), p.id);
        return { ok: true };
    }
    /** Where an install may write: <a skills root>/<name>/SKILL.md, nowhere else. */
    function destination(p, rootChoice) {
        if (!SKILL_NAME.test(p.skill_name)) throw fail('Unusable skill name');
        const allowed = roots();
        if (p.mode === 'update') {
            const real = fs.realpathSync(path.dirname(p.target_path));
            if (!allowed.some(r => { try { return real.startsWith(fs.realpathSync(r) + path.sep); } catch { return false; } }) || path.basename(p.target_path) !== 'SKILL.md') throw fail('That skill is not in one of your personal skills folders');
            return p.target_path;
        }
        const base = allowed.find(r => r === rootChoice) || allowed[0];
        return path.join(base, p.skill_name, 'SKILL.md');
    }
    /** Install: requires the approval record; backs up the old file; writes the draft; checks what was written. */
    function install(w, id, rootChoice) {
        const p = own(w, id);
        const approved = db.prepare("SELECT 1 FROM approvals WHERE requested_by=? AND kind='skill-proposal' AND decision='approved'").get(`proposal:${p.id}`);
        if (p.status !== 'approved' || !approved) throw fail('Approve it first', 409);
        const dest = destination(p, rootChoice);
        const dir = path.join(backups, p.id);
        fs.mkdirSync(dir, { recursive: true });
        let before = '', backup = '';
        if (fs.existsSync(dest)) {
            if (fs.lstatSync(dest).isSymbolicLink()) throw fail('That SKILL.md is a link; Naveen Studio leaves it alone');
            backup = path.join(dir, 'SKILL.md.before');
            fs.copyFileSync(dest, backup);
            before = hash(fs.readFileSync(dest, 'utf8'));
        } else if (p.mode === 'update') throw fail('The skill is no longer there');
        const draft = p.mode === 'update' ? fs.readFileSync(dest, 'utf8').replace(/\s+$/, '') + p.addition : p.draft;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const tmp = dest + `.my-studio-${process.pid}.tmp`;
        fs.writeFileSync(tmp, draft);
        fs.renameSync(tmp, dest);
        const after = hash(fs.readFileSync(dest, 'utf8'));
        db.prepare("UPDATE skill_proposals SET status='installed', installed_at=?, target_path=?, backup_path=?, before_hash=?, after_hash=? WHERE id=?").run(iso(), dest, backup, before, after, p.id);
        audit('you', 'installed a skill change', dest, p.title, w);
        return shape(row(p.id));
    }
    /** Roll back: the old file comes back byte for byte, or a skill Naveen Studio created is removed. */
    function rollback(w, id) {
        const p = own(w, id);
        if (p.status !== 'installed') throw fail('Nothing installed to roll back');
        if (p.backup_path) fs.copyFileSync(p.backup_path, p.target_path);
        else { fs.rmSync(p.target_path, { force: true }); try { fs.rmdirSync(path.dirname(p.target_path)); } catch { } }
        db.prepare("UPDATE skill_proposals SET status='rolled-back', decided=? WHERE id=?").run(iso(), p.id);
        audit('you', 'rolled back a skill change', p.target_path, p.title, w);
        return shape(row(p.id));
    }
    /** Corrections on the same theme since it was installed (fewer is the point). */
    function since(p) {
        const top = new Set(p.theme.split('-'));
        return signals(p.workspace).filter(s => Date.parse(s.at) > Date.parse(p.installed_at) && words(s.text).filter(x => top.has(x)).length >= 2).length;
    }
    const summary = w => ({ open: db.prepare("SELECT COUNT(*) n FROM skill_proposals WHERE workspace=? AND status IN ('draft','tested','approved')").get(w).n });
    /** How often each skill was used in the last 30 days, from connected sessions. */
    const usage = w => Object.fromEntries(db.prepare("SELECT json_extract(payload, '$.skill') AS skill, COUNT(*) n FROM events WHERE workspace=? AND kind='tool.used' AND at>=? AND json_extract(payload, '$.skill') IS NOT NULL GROUP BY 1")
        .all(w, new Date(now().getTime() - 30 * DAY).toISOString()).map(r => [r.skill, r.n]));

    return { signals, build, list, test, approve, drop, install, rollback, summary, usage, roots };
}
