import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createStudio } from '../server/app.js';
import { memoryStore } from '../server/memories.js';

const DAY = 864e5;
/** A studio with a Personal folder and a Work folder linked, and a memory store on a clock the test moves. */
function setup(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-memory-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const db = studio.store.db, at = new Date().toISOString();
    db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('site','personal','Site','','Planned',?), ('job','professional','Job','','Planned',?)").run(at, at);
    db.prepare("INSERT INTO repo_links(id,workspace,project,path,name,created) VALUES('l1','personal','site','/p/site','site',?), ('l2','professional','job','/w/job','job',?)").run(at, at);
    const clock = { now: new Date() };
    return { root, studio, db, clock, m: memoryStore({ db, now: () => clock.now }) };
}
const note = (over = {}) => ({ key: 'f/style.md', file: 'style.md', realPath: '/p/site', folderLabel: '~/p/site', title: 'Style', description: 'One accent colour only, blue', type: 'feedback', body: 'Long text', updated: new Date().toISOString(), ...over });

test('suggestions from Claude’s notes take the workspace of their linked folder; unlinked ones get none; nothing is suggested twice', t => {
    const { m } = setup(t);
    const r = m.collect({ notes: [note(), note({ key: 'f/MEMORY.md', file: 'MEMORY.md' }), note({ key: 'g/x.md', realPath: '/elsewhere/x', description: 'Prefers short answers', type: 'user' }), note({ key: 'h/w.md', realPath: '/w/job/sub', description: 'Deploys go out on Fridays' }), note({ key: 'p/status.md', description: 'Version 0.4 is built, not committed', type: 'project' }), note({ key: 'r/link.md', description: 'The dashboard lives at example.com', type: 'reference' })] });
    assert.equal(r.added, 3, 'the index, project status notes and reference notes are not suggestions');
    const personal = m.list('personal', 'waiting');
    assert.deepEqual(personal.map(x => [x.text, x.workspace, x.kind]).sort(), [['One accent colour only, blue', 'personal', 'correction'], ['Prefers short answers', '', 'preference']]);
    assert.ok(!personal.some(x => x.kind === 'project-note' || x.kind === 'fact'));
    assert.equal(personal.find(x => x.workspace === '').sources[0].kind, 'claude-note');
    assert.deepEqual(m.list('professional', 'waiting').map(x => x.text).sort(), ['Deploys go out on Fridays', 'Prefers short answers'], 'Work sees its own and the unfiled one, never Personal’s');
    assert.equal(m.collect({ notes: [note()] }).added, 0, 'the same note gives nothing new');
});

test('decisions written in a handoff note become suggestions in that project’s workspace', t => {
    const { m, db } = setup(t);
    const content = '# Handoff\n- The owner chose blue as the one colour.\n- Built the hero.\n- **Decided:** keep the dot sphere on Morning Pull.\n' + Array.from({ length: 12 }, (_, i) => `- The owner wants item ${i}`).join('\n');
    db.prepare("INSERT INTO repo_docs(id,workspace,project,name,hash,content,snapshot,created) VALUES('d1','personal','site','HANDOFF.md','h',?,'s',?)").run(content, new Date().toISOString());
    db.prepare("INSERT INTO repo_docs(id,workspace,project,name,hash,content,snapshot,created) VALUES('d2','personal','site','README.md','h2','The owner chose nothing here.','s',?)").run(new Date().toISOString());
    m.collect({ notes: [] });
    const waiting = m.list('personal', 'waiting');
    assert.equal(waiting.length, 8, 'at most 8 per note; README is not a handoff note');
    assert.ok(waiting.some(x => x.text === 'The owner chose blue as the one colour.' && x.kind === 'decision' && x.project === 'site'));
    assert.ok(waiting.some(x => x.text === 'Decided: keep the dot sphere on Morning Pull.'));
    assert.equal(waiting[0].sources[0].label, 'Site · HANDOFF.md');
    assert.deepEqual(m.list('professional', 'waiting'), []);
});

test('keep and drop: in batches, with edits; an unfiled one is filed where you keep it; Work cannot be decided from Personal', t => {
    const { m } = setup(t);
    m.collect({ notes: [note(), note({ key: 'g/x.md', realPath: '', description: 'Prefers short answers', type: 'user' }), note({ key: 'h/w.md', realPath: '/w/job', description: 'Deploys go out on Fridays' })] });
    const [a, b] = m.list('personal', 'waiting').sort((x, y) => x.text.localeCompare(y.text));
    const work = m.list('professional', 'waiting').find(x => x.workspace === 'professional');
    assert.equal(m.decide('personal', [a.id, b.id, work.id], 'keep', { [a.id]: 'One accent colour: electric blue' }), 2, 'the Work suggestion is not touched');
    const kept = m.list('personal');
    assert.deepEqual(kept.map(x => x.text).sort(), ['One accent colour: electric blue', 'Prefers short answers']);
    assert.ok(kept.every(x => x.workspace === 'personal' && x.approvedAt && x.sources.length), 'each shows where it came from and when');
    assert.equal(m.list('professional', 'waiting').length, 1);
    m.decide('professional', [work.id], 'drop');
    assert.equal(m.collect({ notes: [note({ key: 'h/w.md', realPath: '/w/job', description: 'Deploys go out on Fridays' })] }).added, 0, 'a dropped one is not suggested again');
});

test('search finds kept memory of this workspace only; deleting removes it from search and keeps no text', t => {
    const { m } = setup(t);
    const blue = m.remember('personal', 'Use one accent colour, electric blue', 'preference');
    m.remember('professional', 'The blue folder holds the invoices', 'fact');
    assert.deepEqual(m.search('personal', 'blue').map(x => x.text), ['Use one accent colour, electric blue']);
    assert.equal(blue.sources[0].label, 'You, in Naveen Studio');
    assert.throws(() => m.update('personal', m.remember('personal', 'A plain fact', 'fact').id, { shared: true }), /Only a preference/);
    m.update('personal', blue.id, { shared: true });
    assert.ok(m.search('professional', 'accent').some(x => x.id === blue.id), 'a preference about you can be kept for both');
    assert.throws(() => m.remove('professional', blue.id), /Not found/, 'only its own workspace can delete it');
    m.remove('personal', blue.id);
    assert.deepEqual(m.search('personal', 'accent'), []);
    assert.deepEqual(m.search('professional', 'accent'), []);
    assert.ok(!m.exportAll('personal').some(x => x.id === blue.id));
});

test('use is counted only for kept items of the same workspace (or shared preferences)', t => {
    const { m } = setup(t);
    const a = m.remember('personal', 'Use one accent colour', 'preference');
    const b = m.remember('professional', 'Ship on Fridays only', 'decision');
    assert.equal(m.markUsed('personal', [a.id, a.id, b.id, 'nope', 42]), 1, 'same id twice counts once; Work is never counted from Personal');
    const kept = m.list('personal').find(x => x.id === a.id);
    assert.equal(kept.useCount, 1);
    assert.ok(kept.lastUsed);
    assert.equal(m.list('professional').find(x => x.id === b.id).useCount, 0);
    assert.equal(m.markUsed('personal', []), 0);
});

test('suggestions expire after 30 days; decisions and preferences come back for review after 90', t => {
    const { m, clock } = setup(t);
    m.collect({ notes: [note()] });
    m.collect({ notes: [note({ key: 'f/other.md', description: 'Keep the PIN at four digits', type: 'user' })] });
    const keep = m.list('personal', 'waiting').find(x => x.text.startsWith('Keep the PIN'));
    m.decide('personal', [keep.id], 'keep');
    clock.now = new Date(Date.now() + 31 * DAY);
    assert.equal(m.collect({ notes: [] }).expired, 1);
    assert.deepEqual(m.list('personal', 'waiting'), []);
    clock.now = new Date(Date.now() + 91 * DAY);
    assert.equal(m.summary('personal').due, 1);
    assert.equal(m.list('personal')[0].due, true);
    m.update('personal', keep.id, { reviewed: true });
    assert.equal(m.summary('personal').due, 0);
});

test('a changed note suggests the new text, which replaces the kept one when you keep it', t => {
    const { m } = setup(t);
    m.collect({ notes: [note()] });
    m.decide('personal', m.list('personal', 'waiting').map(x => x.id), 'keep');
    m.collect({ notes: [note({ description: 'One accent colour only, electric blue #2f6dff' })] });
    const next = m.list('personal', 'waiting');
    assert.equal(next.length, 1);
    m.decide('personal', [next[0].id], 'keep');
    assert.deepEqual(m.list('personal').map(x => x.text), ['One accent colour only, electric blue #2f6dff']);
    assert.deepEqual(m.list('personal', 'archived').map(x => x.text), ['One accent colour only, blue']);
});

test('searching 10,000 memories answers in under 50 ms', t => {
    const { m, db } = setup(t);
    const words = ['blue', 'sphere', 'morning', 'deploy', 'garden', 'icon', 'friday', 'tamil', 'voice', 'report'];
    db.transaction(() => { for (let i = 0; i < 10000; i++) m.remember('personal', `Note ${i} about ${words[i % 10]} and ${words[(i * 7) % 10]} number ${i}`, 'fact'); })();
    const times = [];
    for (const w of words) { const t0 = process.hrtime.bigint(); const r = m.search('personal', w + ' number'); times.push(Number(process.hrtime.bigint() - t0) / 1e6); assert.ok(r.length > 0); }
    const median = times.sort((a, b) => a - b)[5];
    console.log(`# memory search median ${median.toFixed(1)} ms over 10,000`);
    assert.ok(median < 50, `median ${median} ms`);
});

test('memory over HTTP: remember, waiting, keep in a batch, summary, export', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-memory-http-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: text ? JSON.parse(text) : null }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    assert.equal((await request('POST', '/api/w/personal/memory', { text: 'Reply in plain words', kind: 'preference' })).status, 200);
    assert.equal((await request('POST', '/api/w/personal/memory', { text: 'x' })).status, 400);
    assert.deepEqual((await request('GET', '/api/w/personal/memory/summary')).body, { waiting: 0, kept: 1, due: 0 });
    assert.equal((await request('GET', '/api/w/personal/memory/search?q=plain')).body.length, 1);
    assert.deepEqual((await request('GET', '/api/w/professional/memory/search?q=plain')).body, []);
    const exp = await request('GET', '/api/w/personal/memory/export');
    assert.match(exp.headers['content-disposition'], /memory-personal\.json/);
    assert.equal(exp.body.memory[0].text, 'Reply in plain words');
    assert.equal((await request('POST', '/api/w/personal/memory/decide', { ids: [], decision: 'maybe' })).status, 400);
});
