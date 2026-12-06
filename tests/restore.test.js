import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudio } from '../server/app.js';
import { listBackups, restoreBackup } from '../server/restore.js';
import { checkFile } from '../server/migrate.js';

test('a backup is put back with its documents, and what was there before is kept', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restore-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    let studio = createStudio({ root, watch: false });
    studio.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('a','personal','Kept','','Planned',?)").run(new Date().toISOString());
    studio.store.save('personal', { title: 'Note', content: 'first version' });
    // The same copy Settings → Create backup makes.
    const copy = path.join(root, 'backups', 'studio-1');
    fs.mkdirSync(copy, { recursive: true });
    fs.cpSync(path.join(root, 'workspaces'), path.join(copy, 'workspaces'), { recursive: true });
    await studio.store.db.backup(path.join(copy, 'studio.sqlite'));
    studio.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('b','personal','Later','','Planned',?)").run(new Date().toISOString());
    const later = studio.store.save('personal', { title: 'Second', content: 'written after the backup' });
    studio.stop();

    assert.ok(listBackups(root).some(b => b.name === 'studio-1' && b.withDocuments && b.kind === 'backup'));
    const r = restoreBackup(root, 'studio-1');
    assert.equal(r.withDocuments, true);
    studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    assert.deepEqual(studio.store.db.prepare('SELECT name FROM projects ORDER BY name').all().map(p => p.name), ['Kept']);
    assert.equal(fs.existsSync(path.join(root, 'workspaces/personal', later.id + '.md')), false, 'documents are back to the backup too');
    const safety = path.join(root, 'backups', r.safety);
    assert.equal(checkFile(path.join(safety, 'studio.sqlite')), 'ok');
    assert.ok(fs.existsSync(path.join(safety, 'workspaces/personal', later.id + '.md')), 'what was there before is kept');
    assert.ok(listBackups(root).some(b => b.name === r.safety && b.kind === 'before restore'));
});

test('restoring refuses odd names, missing backups and broken files, and changes nothing', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restore-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const studio = createStudio({ root, watch: false });
    studio.stop();
    const live = path.join(root, 'system/studio.sqlite'), before = fs.readFileSync(live);
    assert.throws(() => restoreBackup(root, '../system'), /no backup/);
    assert.throws(() => restoreBackup(root, 'missing'), /no backup/);
    fs.mkdirSync(path.join(root, 'backups/bad'), { recursive: true });
    fs.writeFileSync(path.join(root, 'backups/bad/studio.sqlite'), 'not a database at all');
    assert.throws(() => restoreBackup(root, 'bad'), /check|not a database/);
    fs.mkdirSync(path.join(root, 'outside'));
    fs.symlinkSync(path.join(root, 'outside'), path.join(root, 'backups/link'));
    fs.copyFileSync(live, path.join(root, 'outside/studio.sqlite'));
    assert.throws(() => restoreBackup(root, 'link'), /plain folder/);
    assert.deepEqual(fs.readFileSync(live), before, 'the live database is untouched');
});
