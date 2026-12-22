import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collectMemory, memoryRoots, projectLabel } from '../server/memorycollect.js';
import { memoryNotes, decodeMoved } from '../server/memory.js';

function tmp(t, prefix) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}
const note = (dir, name, text) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };

function fakeHome(t) {
    const home = tmp(t, 'studio-memhome-');
    const slug = p => p.replace(/[^A-Za-z0-9]/g, '-');
    const diet = path.join(home, 'Projects/Work/Diet');
    fs.mkdirSync(diet, { recursive: true });
    note(path.join(home, '.claude/projects', slug(diet), 'memory'), 'MEMORY.md', '- [A](a.md)\n');
    note(path.join(home, '.claude/projects', slug(diet), 'memory'), 'a.md', '---\nname: a\n---\nfact A\n');
    note(path.join(home, '.claude-other/projects', slug(diet), 'memory'), 'b.md', 'fact B\n');
    note(path.join(home, 'Library/Application Support/Claude Profiles/projects', slug(diet), 'memory'), 'c.md', 'fact C\n');
    note(path.join(home, '.claude/projects', slug(path.join(home, 'Projects/Gone')), 'memory'), 'old.md', 'old\n');
    fs.mkdirSync(path.join(home, '.claude-Empty/projects'), { recursive: true });
    fs.symlinkSync('/etc/hosts', path.join(home, '.claude/projects', slug(diet), 'memory/hosts.md'));
    const decode = name => name === slug(diet) ? diet : null;
    return { home, diet, slug, decode };
}

test('finds every profile on this Mac, and the Claude Profiles app', t => {
    const { home } = fakeHome(t);
    assert.deepEqual(memoryRoots(home).map(r => r.name).sort(), ['claude', 'claude-Empty', 'claude-profiles', 'claude-other'].sort());
});

test('readable project names: the path under ~/Projects, or the old name for a moved folder', t => {
    const { home, diet, slug, decode } = fakeHome(t);
    assert.equal(projectLabel(slug(diet), home, decode), 'Work - Diet');
    assert.equal(projectLabel(slug(path.join(home, 'Projects/Gone')), home, decode), 'Gone (folder moved or deleted)');
});

test('copies every profile’s memory into one place by project, keeps the originals, and only copies changes', t => {
    const { home, diet, slug, decode } = fakeHome(t);
    const studioHome = path.join(home, 'Studio');
    const c = collectMemory({ home, studioHome, decode });
    const first = c.run();
    assert.equal(first.copied, 5);
    const at = path.join(studioHome, 'memory/Work - Diet');
    assert.deepEqual(fs.readdirSync(at).sort(), ['claude', 'claude-other', 'claude-profiles']);
    assert.deepEqual(fs.readdirSync(path.join(at, 'claude')).sort(), ['MEMORY.md', 'a.md'], 'symlinks are left out');
    assert.equal(fs.readFileSync(path.join(at, 'claude-profiles/c.md'), 'utf8'), 'fact C\n');
    const index = fs.readFileSync(path.join(studioHome, 'memory/README.md'), 'utf8');
    assert.match(index, /\| Work - Diet \| claude-other \| 1 \|/);
    assert.match(index, /2 projects, 5 files\./);
    // Originals untouched.
    assert.equal(fs.readFileSync(path.join(home, '.claude-other/projects', slug(diet), 'memory/b.md'), 'utf8'), 'fact B\n');
    // Nothing changed: nothing copied, index kept.
    assert.equal(c.run().copied, 0);
    // A changed note is copied again; a removed one keeps its copy.
    const a = path.join(home, '.claude/projects', slug(diet), 'memory/a.md');
    fs.writeFileSync(a, 'fact A, changed\n');
    fs.utimesSync(a, new Date(), new Date(Date.now() + 5000));
    fs.rmSync(path.join(home, '.claude-other/projects', slug(diet), 'memory/b.md'));
    assert.equal(c.run().copied, 1);
    assert.equal(fs.readFileSync(path.join(at, 'claude/a.md'), 'utf8'), 'fact A, changed\n');
    assert.ok(fs.existsSync(path.join(at, 'claude-other/b.md')));
});

test('the Memory page shows other profiles too, but only connected ones feed memory suggestions', t => {
    const { home, diet, slug } = fakeHome(t);
    const m = memoryNotes({ claudeDirs: () => [path.join(home, '.claude')], home, moreDirs: () => memoryRoots(home).map(r => path.dirname(r.dir)) });
    const labels = m.list().folders.map(f => f.label).join('\n');
    assert.match(labels, /\.claude-other/);
    assert.match(labels, /Claude Profiles/);
    const other = m.list().folders.find(f => f.label.includes('.claude-other'));
    assert.equal(m.read(other.id, 'b.md').content, 'fact B\n');
    assert.ok(m.allNotes().every(n => !n.key.split('/')[0].includes('.')), 'suggestions read only the connected profile');
    assert.ok(m.allNotes().some(n => n.file === 'a.md'));
    assert.ok(m.list().folders.some(f => f.id === slug(diet)), 'the connected profile keeps its plain ids');
});

test('a folder that moved with its parent is still found: no "moved or deleted" copies, the same project name', t => {
    const home = tmp(t, 'studio-memmove-');
    const slug = p => p.replace(/[^A-Za-z0-9]/g, '-');
    const oldDiet = path.join(home, 'Projects/Work/Diet'), newDiet = path.join(home, 'Studio/Projects/Work/Diet');
    fs.mkdirSync(newDiet, { recursive: true });
    note(path.join(home, '.claude/projects', slug(oldDiet), 'memory'), 'a.md', 'fact A\n');
    const moves = [{ from: path.join(home, 'Projects'), to: path.join(home, 'Studio/Projects') }];
    assert.equal(decodeMoved(slug(oldDiet), moves), newDiet);
    assert.equal(decodeMoved(slug(oldDiet), []), null);
    collectMemory({ home, studioHome: path.join(home, 'Studio'), decode: n => decodeMoved(n, moves) }).run();
    assert.deepEqual(fs.readdirSync(path.join(home, 'Studio/memory')).sort(), ['README.md', 'Work - Diet']);
    const m = memoryNotes({ claudeDirs: () => [path.join(home, '.claude')], home, moves });
    assert.equal(m.allNotes()[0].realPath, newDiet);
});
