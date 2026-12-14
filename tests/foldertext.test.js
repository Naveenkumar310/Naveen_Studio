import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { MIGRATIONS } from '../server/migrate.js';
import { readProject, chunksOf } from '../server/indexer.js';
import { folderSearch } from '../server/foldertext.js';

// Studio Agent's answers from linked folders: a word index (no copy of the text), read back from the file itself,
// only for shared workspaces and linked folders. Throwaway folders, made-up names.
function setup(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'foldertext-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const app = path.join(dir, 'seed-app');
    const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(app, rel)), { recursive: true }); fs.writeFileSync(path.join(app, rel), text); };
    w('docs/LOCK.md', '# Lock\n\nAfter five wrong tries the keypad pauses for thirty seconds, then doubles the pause.\n');
    w('js/lock.js', '// The keypad.\n' + 'const x = 1;\n'.repeat(40) + 'function pauseKeypad() { return 30; } // wrong tries pause\n');
    w('dist/bundle.min.js', 'var a=' + 'b'.repeat(5000) + '; // wrong tries pause keypad\n');
    w('page.html', '<html><body><script>var hidden = "keypad";</script><h1>Seed requests</h1><p>Approve a request here.</p></body></html>\n');
    const db = new Database(':memory:');
    db.exec("CREATE TABLE memory (id TEXT)");
    for (const v of [8, 10]) MIGRATIONS.find(m => m.version === v).up(db);   // grants; the folder index
    db.exec(`CREATE TABLE repo_links (id TEXT PRIMARY KEY, workspace TEXT NOT NULL, project TEXT NOT NULL, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, name TEXT)`);
    db.prepare("INSERT INTO repo_links VALUES ('l1','w1','p1',?,'seed-app','')").run(app);
    db.prepare("INSERT INTO grants(source, workspace, capability, granted_at) VALUES ('s1','w1','context','now')").run();
    const f = folderSearch({ db });
    const read = readProject([{ path: app, name: 'seed-app' }]);
    f.replace('w1', 'p1', read.chunks);
    return { db, f, app, dir, read };
}

test('parts: about 30 lines each with their first line; HTML loses tags and scripts', () => {
    const parts = chunksOf(Array.from({ length: 65 }, (_, i) => `line ${i + 1} words`), '.md');
    assert.deepEqual(parts.map(p => p.line), [1, 31, 61]);
    assert.equal(chunksOf(['<p>Hello <b>there</b></p><script>var secret = 1</script>'], '.html')[0].text, 'Hello there');
});

test('search: finds the file and line, quoting the file as it is now; built code is not read', t => {
    const { f, db, app } = setup(t);
    assert.ok(!db.prepare("SELECT 1 FROM sqlite_master WHERE name='file_search_content'").get(), 'no stored copy of the text');
    const hits = f.search('w1', 'Which file shows how wrong tries pause the keypad?');
    assert.ok(hits.length >= 2);
    assert.ok(hits.some(h => h.ref === 'seed-app/docs/LOCK.md' && h.line === 1 && /five wrong tries/.test(h.text)));
    assert.ok(hits.some(h => h.ref === 'seed-app/js/lock.js' && h.line === 31 && /pauseKeypad/.test(h.text)));
    assert.ok(!hits.some(h => h.ref.includes('bundle.min.js')));
    fs.writeFileSync(path.join(app, 'docs/LOCK.md'), '# Lock\n\nWrong tries pause the keypad for a minute now.\n');
    assert.match(f.search('w1', 'wrong tries keypad').find(h => h.ref.endsWith('LOCK.md')).text, /a minute now/);
    assert.equal(f.search('w1', 'hidden').length, 0, 'scripts inside pages are not words of the page');
});

test('search: nothing without the grant, from an unlinked folder, or from a file that left the folder', t => {
    const { f, db, app, dir } = setup(t);
    fs.rmSync(path.join(app, 'docs/LOCK.md'));
    fs.symlinkSync(path.join(dir, 'outside.md'), path.join(app, 'docs/LOCK.md'));
    fs.writeFileSync(path.join(dir, 'outside.md'), 'wrong tries keypad outside');
    assert.ok(!f.search('w1', 'wrong tries keypad').some(h => h.ref.endsWith('LOCK.md')), 'a link out of the folder is not read');
    assert.equal(f.search('w2', 'keypad').length, 0, 'another workspace sees nothing');
    db.prepare("UPDATE grants SET revoked_at='now'").run();
    assert.equal(f.search('w1', 'keypad').length, 0, 'taking the grant back stops it at once');
    db.prepare("UPDATE grants SET revoked_at=''").run();
    db.prepare('DELETE FROM repo_links').run();
    assert.equal(f.search('w1', 'keypad').length, 0, 'an unlinked folder is not used');
});

test('replace: a fresh reading replaces the old parts', t => {
    const { f, read } = setup(t);
    const before = f.count('w1');
    assert.ok(before > 0);
    assert.equal(f.replace('w1', 'p1', read.chunks), before);
    assert.equal(f.count('w1'), before);
    f.replace('w1', 'p1', []);
    assert.equal(f.count('w1'), 0);
    assert.equal(f.search('w1', 'keypad').length, 0);
});
