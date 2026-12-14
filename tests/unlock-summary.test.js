import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { unlockSummary } from '../server/unlock-summary.js';

// The first unlock of the day: one text a day, only when switched on, no names, retried when it could not go.
// Messages and the internet check are fakes; names are made up.
function setup(t, { phone = '+910000000000', online = true, fail = false } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'unlock-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    fs.mkdirSync(path.join(root, 'system/configurations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'system/configurations/morning.json'), JSON.stringify({ phone }));
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE workspaces (id TEXT, name TEXT, archived TEXT); CREATE TABLE projects (id TEXT, workspace TEXT, name TEXT);
        CREATE TABLE tasks (workspace TEXT, title TEXT, status TEXT, due TEXT);
        INSERT INTO workspaces VALUES ('a','Personal',''), ('b','Hidden','2026-01-01'), ('c','Empty','');
        INSERT INTO projects VALUES ('p','a','Seed planner'), ('q','b','Secret thing');
        INSERT INTO tasks VALUES ('a','Write the seed plan','To do','2026-12-10'), ('a','Call the nursery','In progress','2026-12-14'), ('a','Old','Done','2026-12-01'), ('a','Someday','To do','');`);
    const sent = [], state = { online, fail };
    let clock = new Date(2026, 11, 14, 8, 5);
    const u = unlockSummary({ root, db, facts: w => ({ needs: w === 'a' ? ['Seed planner has 2 commits not pushed.'] : [] }), now: () => clock,
        online: async () => state.online, send: async (to, text) => { if (state.fail) throw Error('Messages refused'); sent.push({ to, text }); }, origin: () => 'https://studio.example' });
    const settle = async () => { for (let i = 0; i < 50 && !u.idle(); i++) await new Promise(r => setTimeout(r, 5)); };
    return { u, sent, state, settle, setClock: d => { clock = d; } };
}

test('the text: counts per visible workspace with projects, no project or task names, and the report link', t => {
    const { u } = setup(t);
    const text = u.text();
    assert.equal(text, 'Naveen Studio · Mon 14 Dec\nPersonal: 1 thing needs you, 3 open tasks, 1 overdue, 1 due today.\nFull report: https://studio.example/?report=today');
    assert.ok(!/Seed planner|Secret|nursery|Hidden|Empty/.test(text));
});

test('off until switched on; then one text on the first unlock of the day, none after', async t => {
    const { u, sent, settle, setClock } = setup(t);
    assert.equal(u.onUnlock(), false);
    u.update({ enabled: true });
    assert.equal(u.onUnlock(), true);
    await settle();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, '+910000000000');
    assert.equal(u.onUnlock(), false);
    assert.equal(u.status().sentToday, true);
    setClock(new Date(2026, 11, 15, 7, 0));
    u.onUnlock(); await settle();
    assert.equal(sent.length, 2, 'the next day gets its own text');
});

test('no internet or a refusal: nothing marked sent, so the next unlock tries again', async t => {
    const { u, sent, state, settle } = setup(t);
    u.update({ enabled: true });
    state.online = false;
    u.onUnlock(); await settle();
    assert.equal(sent.length, 0);
    assert.match(u.status().last.error, /No internet/);
    state.online = true; state.fail = true;
    u.onUnlock(); await settle();
    assert.match(u.status().last.error, /Messages refused/);
    state.fail = false;
    u.onUnlock(); await settle();
    assert.equal(sent.length, 1);
    assert.equal(u.status().last.ok, true);
});

test('cannot be switched on without a number', t => {
    const { u } = setup(t, { phone: '' });
    assert.throws(() => u.update({ enabled: true }), /Add your number/);
});
