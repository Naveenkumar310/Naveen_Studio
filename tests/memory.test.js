import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { memoryNotes, decodeProjectDir } from '../server/memory.js';

function fixture(t) {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-memory-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const project = path.join(home, 'Projects', 'Orders_Admin & Web');
    fs.mkdirSync(project, { recursive: true });
    const encoded = project.replace(/[^A-Za-z0-9]/g, '-');
    const mem = path.join(home, '.claude', 'projects', encoded, 'memory');
    fs.mkdirSync(mem, { recursive: true });
    fs.writeFileSync(path.join(mem, 'MEMORY.md'), '- [Rule](rule.md) — hook\n');
    fs.writeFileSync(path.join(mem, 'rule.md'), '---\nname: date-filter-right\ndescription: Date filters sit on the right\nmetadata:\n  type: feedback\n---\n\nPut date filters on the right.\n');
    fs.writeFileSync(path.join(mem, 'notes.txt'), 'not a note');
    fs.mkdirSync(path.join(home, '.claude', 'projects', '-gone-folder', 'memory'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude', 'projects', '-gone-folder', 'memory', 'a.md'), 'x');
    return { home, project, encoded, notes: memoryNotes({ claudeDir: path.join(home, '.claude'), home }) };
}

test('folder names turn back into real paths, even with spaces and symbols', t => {
    const { project, encoded } = fixture(t);
    assert.equal(decodeProjectDir(encoded), project);
    assert.equal(decodeProjectDir('-no-such-place-anywhere'), null);
});

test('notes are listed per project with their title, type and description; the index first', t => {
    const { notes, encoded } = fixture(t);
    const { folders } = notes.list();
    const f = folders.find(x => x.id === encoded);
    assert.equal(f.label, '~/Projects/Orders_Admin & Web');
    assert.deepEqual(f.files.map(x => [x.name, x.type]), [['MEMORY.md', 'index'], ['rule.md', 'feedback']]);
    assert.equal(f.files[1].title, 'date-filter-right');
    assert.equal(f.files[1].description, 'Date filters sit on the right');
    const n = notes.read(encoded, 'rule.md');
    assert.equal(n.content, 'Put date filters on the right.\n');
});

test('only .md notes inside a memory folder can be read', t => {
    const { notes, encoded, home } = fixture(t);
    fs.symlinkSync(path.join(home, 'secret.md'), path.join(home, '.claude', 'projects', encoded, 'memory', 'link.md'));
    fs.writeFileSync(path.join(home, 'secret.md'), 'secret');
    for (const [dir, file] of [[encoded, 'notes.txt'], [encoded, '../../x.md'], ['..', 'MEMORY.md'], [encoded, 'link.md'], [encoded, 'missing.md']])
        assert.throws(() => notes.read(dir, file), e => e.status === 404, `${dir}/${file}`);
});
