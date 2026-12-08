import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStudio } from '../server/app.js';

// Full-text search over the newest copy of each project note (migration 7, server/drawer.js).
function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-notes-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    return { root, studio, drawer: studio.drawer, db: studio.store.db };
}
const report = (repo, docs, extra = {}) => ({
    repo: { path: repo, name: path.basename(repo) }, source: 'close-session', summary: 'Work done', version: '1.0.0', kind: 'Web', tech: [],
    git: { branch: 'main', head: 'a'.repeat(40), remote: '', dirty: 0, unpushed: 0, commits: [] }, deploys: [], docs, ...extra,
});
const names = list => list.map(n => n.name).sort();
const healthy = db => assert.doesNotThrow(() => db.prepare("INSERT INTO notes_search(notes_search) VALUES('integrity-check')").run());

test('notes search: newest copy only, one per folder and name, and never across workspaces', t => {
    const { drawer, db } = setup(t);
    const first = drawer.ingest(report('/p/orchard', [{ name: 'README.md', content: 'Feeding schedule for the orchard birds' }, { name: 'docs/HANDOFF.md', content: 'Next: the approvals screen' }]));
    const orchard = drawer.assign(first.id, 'personal', { name: 'Orchard' });
    const work = drawer.ingest(report('/w/harbour', [{ name: 'README.md', content: 'Feeding schedule for the harbour seals' }]));
    drawer.assign(work.id, 'professional', { name: 'Harbour' });

    assert.deepEqual(names(drawer.searchNotes('personal', 'feeding schedule')), ['README.md']);
    assert.match(drawer.searchNotes('personal', 'feeding')[0].excerpt, /orchard birds/);
    assert.equal(drawer.searchNotes('personal', 'seals').length, 0, 'Work notes are never found from Personal');
    assert.equal(drawer.searchNotes('professional', 'seals').length, 1);
    assert.deepEqual(names(drawer.searchNotes('personal', 'approval')), ['docs/HANDOFF.md'], 'prefix match');
    assert.equal(drawer.searchNotes('personal', 'orchard approvals').length, 0, 'all words by default');
    assert.equal(drawer.searchNotes('personal', 'orchard approvals', { any: true }).length, 2, 'any word when asked');

    // A newer copy replaces the old one in the index.
    drawer.ingest(report('/p/orchard', [{ name: 'README.md', content: 'Seed mix plan for the orchard birds' }, { name: 'docs/HANDOFF.md', content: 'Next: the approvals screen' }]));
    assert.equal(drawer.searchNotes('personal', 'feeding').length, 0, 'the old text is gone from search');
    assert.equal(drawer.searchNotes('personal', 'seed').length, 1);

    // A second folder of the same project with its own README.md: two notes, not one.
    const second = drawer.ingest(report('/p/orchard-app', [{ name: 'README.md', content: 'The orchard phone companion' }]));
    drawer.assign(second.id, 'personal', { project: orchard.project });
    assert.equal(drawer.searchNotes('personal', 'orchard readme', { any: true }).filter(n => n.name === 'README.md').length, 2);
    assert.equal(drawer.searchNotes('personal', 'orchard', { project: 'nope' }).length, 0, 'one project when asked');
    assert.equal(drawer.searchNotes('personal', '  ').length, 0);
    healthy(db);
});

test('notes search repairs itself after copies were added without it (an older release), and stays consistent', t => {
    const { drawer, db } = setup(t);
    const first = drawer.ingest(report('/p/lantern', [{ name: 'README.md', content: 'Lantern uses one accent colour' }]));
    const { project, snapshot } = drawer.assign(first.id, 'personal', { name: 'Lantern' });
    // What an older release would do: store a newer copy without touching the index.
    db.prepare("INSERT INTO repo_docs(id, workspace, project, name, hash, content, snapshot, created) VALUES('x1', 'personal', ?, 'README.md', 'h2', 'Lantern moved to teal', ?, ?)")
        .run(project, snapshot, new Date(Date.now() + 1000).toISOString());
    assert.equal(drawer.searchNotes('personal', 'teal').length, 0, 'not indexed yet');
    assert.deepEqual(drawer.syncNotes(), { added: 1, removed: 1 });
    assert.equal(drawer.searchNotes('personal', 'teal').length, 1);
    assert.equal(drawer.searchNotes('personal', 'accent').length, 0);
    assert.deepEqual(drawer.syncNotes(), { added: 0, removed: 0 }, 'a second run changes nothing');
    healthy(db);
});
