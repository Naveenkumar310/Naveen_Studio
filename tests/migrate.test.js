import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import Database from 'better-sqlite3';
import { createStudio } from '../server/app.js';
import { createStore } from '../server/store.js';
import { projectManagement } from '../server/projects.js';
import { drawerManagement } from '../server/drawer.js';
import { migrate, MIGRATIONS, checkFile } from '../server/migrate.js';

const tmp = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-migrate-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };
const backups = root => fs.readdirSync(path.join(root, 'backups')).filter(n => n.startsWith('pre-v'));
const latest = MIGRATIONS.at(-1).version;

/** A database as 0.4.0 left it: tables created at start-up, no schema version, some of the owner's data. */
function oldDatabase(root) {
    const store = createStore(path.join(root, 'system'), path.join(root, 'workspaces'));
    const pm = projectManagement(store);
    drawerManagement(store, pm, { inboxDir: path.join(root, 'system/inbox') });
    pm.saveProject('personal', { name: 'Site' });
    pm.saveProject('personal', { name: 'App' });
    assert.equal(store.db.pragma('user_version', { simple: true }), 0);
    store.db.close();
}

test('a fresh database starts at the newest version without a backup', t => {
    const root = tmp(t);
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    assert.equal(studio.store.db.pragma('user_version', { simple: true }), latest);
    assert.deepEqual(backups(root), [], 'nothing to protect yet');
});

test('an existing database is copied and checked first, upgraded once, and keeps every row', t => {
    const root = tmp(t);
    oldDatabase(root);
    const first = createStudio({ root, watch: false });
    const db = first.store.db;
    assert.equal(db.pragma('user_version', { simple: true }), latest);
    assert.equal(db.prepare("SELECT COUNT(*) n FROM projects").get().n, 2);
    assert.ok(db.prepare('PRAGMA table_info(workspaces)').all().some(c => c.name === 'archived'));
    const [copy] = backups(root);
    assert.match(copy, new RegExp(`^pre-v${latest}-\\d{8}-\\d{6}$`));
    const file = path.join(root, 'backups', copy, 'studio.sqlite');
    assert.equal(checkFile(file), 'ok');
    const before = new Database(file, { readonly: true });
    assert.equal(before.prepare('SELECT COUNT(*) n FROM projects').get().n, 2, 'the copy holds the data from before');
    assert.equal(before.pragma('user_version', { simple: true }), 0, 'the copy is the old version');
    before.close();
    const rows = db.prepare('SELECT version, name, backup_path FROM migrations ORDER BY version').all();
    assert.deepEqual(rows.map(r => r.version), MIGRATIONS.map(m => m.version));
    assert.ok(rows.every(r => r.backup_path.endsWith(copy)));
    first.stop();
    const again = createStudio({ root, watch: false });
    again.stop();
    assert.equal(backups(root).length, 1, 'an up-to-date database is left alone');
});

test('a step that fails is undone and the version stays where it was', t => {
    const root = tmp(t);
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const db = studio.store.db;
    const broken = [...MIGRATIONS, { version: latest + 1, name: 'broken', up: d => { d.exec('CREATE TABLE half_done (a)'); throw Error('boom'); } }];
    assert.throws(() => migrate(db, { list: broken }), /boom/);
    assert.equal(db.pragma('user_version', { simple: true }), latest);
    assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='half_done'").get(), undefined);
});

test('a workspace can be hidden and shown again; the last visible one cannot be hidden', async t => {
    const root = tmp(t);
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    const list = (await request('GET', '/api/workspaces')).body;
    assert.equal(list.length, 4);
    assert.ok(list.every(w => w.archived === false));
    const hidden = (await request('POST', '/api/workspaces/anne/hidden', { hidden: true })).body;
    assert.equal(hidden.find(w => w.id === 'anne').archived, true);
    assert.ok(!(await request('GET', '/api/all')).body.workspaces.some(w => w.id === 'anne'), 'All Projects leaves hidden workspaces out');
    for (const id of ['professional', 'experiments']) await request('POST', `/api/workspaces/${id}/hidden`, { hidden: true });
    const last = await request('POST', '/api/workspaces/personal/hidden', { hidden: true });
    assert.equal(last.status, 400);
    assert.match(last.body.error, /at least one/);
    const shown = (await request('POST', '/api/workspaces/anne/hidden', { hidden: false })).body;
    assert.equal(shown.find(w => w.id === 'anne').archived, false);
    assert.equal((await request('POST', '/api/workspaces/nope/hidden', { hidden: true })).status, 400);
    assert.equal((await request('POST', '/api/workspaces', { name: 'Work' })).status, 200, 'new workspaces still work with the new column');
});
