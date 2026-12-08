import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudio } from '../server/app.js';
import { memoryStore } from '../server/memories.js';
import { eventLog } from '../server/events.js';
import { dailyCards } from '../server/daily.js';

const DAY = 864e5;
function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-daily-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const db = studio.store.db, at = new Date().toISOString();
    db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('site','personal','Site','','Planned',?)").run(at);
    const clock = { now: new Date() };
    const memories = memoryStore({ db, now: () => clock.now });
    const events = eventLog({ db, now: () => clock.now });
    return { db, clock, memories, events, d: dailyCards({ db, memories, events, now: () => new Date(clock.now) }) };
}
const add = (db, id, text, { confidence = 0.6, workspace = 'personal', created = new Date().toISOString(), status = 'candidate' } = {}) =>
    db.prepare("INSERT INTO memory(id, workspace, project, kind, text, text_hash, status, confidence, created) VALUES(?,?,?,?,?,?,?,?,?)").run(id, workspace, 'site', 'correction', text, id, status, confidence, created);

test('one memory a day: the surest waiting one; once answered the day is done; one more on request; later waits; undo puts it back', t => {
    const { db, d } = setup(t);
    add(db, 'a', 'Use one blue accent', { confidence: 0.8 });
    add(db, 'b', 'Short answers please', { confidence: 0.6 });
    add(db, 'c', 'From a folder not linked yet', { confidence: 0.7, workspace: '' });
    add(db, 'x', 'Work only', { confidence: 0.9, workspace: 'professional' });
    assert.equal(d.memoryToday('personal').memory.id, 'a', 'the surest first; another workspace’s never');
    assert.equal(d.memoryToday('personal').memory.projectName, 'Site');

    const kept = d.answerMemory('personal', 'a', 'keep');
    assert.equal(kept.answered.decision, 'keep');
    assert.equal(kept.answered.memory.text, 'Use one blue accent');
    assert.equal(kept.memory, null, 'one a day');
    assert.equal(db.prepare("SELECT status FROM memory WHERE id='a'").get().status, 'approved');
    assert.equal(d.memoryToday('personal', { more: true }).memory.id, 'c', 'one more when asked: a suggestion from an unlinked folder counts too');

    const back = d.answerMemory('personal', 'a', 'undo');
    assert.equal(back.answered, null);
    assert.equal(back.memory.id, 'a', 'undone: it waits again');
    assert.equal(db.prepare("SELECT status, approved_at FROM memory WHERE id='a'").get().status, 'candidate');
    assert.equal(db.prepare("SELECT COUNT(*) n FROM memory_search WHERE id='a'").get().n, 0);

    d.answerMemory('personal', 'a', 'later');
    assert.equal(d.memoryToday('personal', { more: true }).memory.id, 'c', 'a memory put off waits until tomorrow');
    d.answerMemory('personal', 'c', 'drop');
    assert.equal(db.prepare("SELECT status, workspace FROM memory WHERE id='c'").get().status, 'rejected');
    assert.throws(() => d.answerMemory('personal', 'a', 'undo'), /today’s answer/, 'only the newest answer can be undone');
    assert.throws(() => d.answerMemory('personal', 'x', 'keep'), /Not found/);
    assert.throws(() => d.answerMemory('personal', 'c', 'keep'), /already decided/);
    assert.throws(() => d.answerMemory('personal', 'b', 'maybe'), /keep, drop, later or undo/);
    assert.throws(() => d.memoryToday('nowhere'), /Unknown workspace/);
});

test('rule I learned: the newest unconfirmed rule with the owner’s own words; keep, change or remove it', t => {
    const { db, memories, d, clock } = setup(t);
    const learn = (text, created) => {
        const id = memories.learn({ workspace: 'personal', project: 'site', kind: 'decision', text, active: true, scopeLevel: 'project', probationUntil: new Date(clock.now.getTime() + 30 * DAY).toISOString(), source: { ref: 's', label: 'Claude' } });
        db.prepare('UPDATE memory SET created=? WHERE id=?').run(created, id);
        db.prepare("INSERT INTO evidence(subject, source_kind, ref, quote, at) VALUES(?, 'session', ?, ?, ?)").run(id, 'r' + id, 'yes make A', created);
        return id;
    };
    assert.equal(d.ruleToday('personal'), null);
    learn('Approved: an old rule', new Date(clock.now.getTime() - 9 * DAY).toISOString());
    assert.equal(d.ruleToday('personal'), null, 'older than a week is not news');
    const id = learn('Approved: Home writes its own sentence', new Date(clock.now.getTime() - 3600e3).toISOString());
    const rule = d.ruleToday('personal');
    assert.deepEqual([rule.id, rule.said, rule.text, rule.words, rule.projectName], [id, 'approved', 'Home writes its own sentence', 'yes make A', 'Site']);

    assert.equal(d.answerRule('personal', id, 'change', 'Home writes its sentence from the data'), null, 'changed by the owner: confirmed in the new words');
    assert.equal(db.prepare('SELECT text, probation_until FROM memory WHERE id=?').get(id).text, 'Approved: Home writes its sentence from the data');
    const id2 = learn('Rejected: glossy logos', new Date().toISOString());
    assert.equal(d.ruleToday('personal').said, 'rejected');
    assert.equal(d.answerRule('personal', id2, 'remove'), null);
    assert.equal(db.prepare('SELECT status FROM memory WHERE id=?').get(id2).status, 'archived', 'removed: agents stop getting it');
    const id3 = learn('Approved: day folders on Home', new Date().toISOString());
    assert.equal(d.answerRule('personal', id3, 'keep'), null, 'kept: confirmed, no longer new');
    assert.equal(db.prepare('SELECT probation_until FROM memory WHERE id=?').get(id3).probation_until, '');
    assert.throws(() => d.answerRule('personal', id, 'shrug'), /keep, change or remove/);
    assert.throws(() => d.answerRule('professional', id, 'keep'), /Not found/);
});
