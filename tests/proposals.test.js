import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createStudio } from '../server/app.js';
import { themes } from '../server/proposals.js';

const DAY = 864e5;
const SKILL = '---\nname: design-taste\ndescription: Taste rules for colour, accent and layout in interfaces\n---\n\n# Design taste\n\nKeep it calm.\n';

async function setup(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-proposals-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const root = path.join(base, 'studio'), home = path.join(base, 'home'), claude = path.join(home, '.claude');
    fs.mkdirSync(path.join(claude, 'skills/design-taste'), { recursive: true });
    fs.writeFileSync(path.join(claude, 'skills/design-taste/SKILL.md'), SKILL);
    const project = path.join(base, 'project');
    fs.mkdirSync(path.join(project, '.claude/skills/local'), { recursive: true });
    fs.writeFileSync(path.join(project, 'CLAUDE.md'), '# Project rules\n');
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false, home, claudeDir: claude });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    const db = studio.store.db;
    let n = 0;
    const correction = (text, { w = 'personal', daysAgo = 1 } = {}) => {
        const id = `m${++n}`, at = new Date(Date.now() - daysAgo * DAY).toISOString();
        db.prepare("INSERT INTO memory(id,workspace,kind,text,status,created) VALUES(?,?,?,?,?,?)").run(id, w, 'correction', text, 'candidate', at);
        db.prepare("INSERT INTO memory_sources(memory,source_key,source_kind,ref,label,at) VALUES(?,?,?,?,?,?)").run(id, 'claude-note:' + id, 'claude-note', id, `note ${n} · ~/p`, at);
    };
    const run = async () => { await request('POST', '/api/automations/skill-proposals/run'); await studio.engine.wait('skill-proposals'); return (await request('GET', '/api/w/personal/proposals')).body; };
    return { root, home, claude, project, studio, db, request, correction, run };
}

test('themes: corrections that share words group together', () => {
    const t = themes([
        { text: 'Use one accent colour, never rainbow colours' }, { text: 'One accent colour only, electric blue' }, { text: 'No rainbow icons: a single accent colour' },
        { text: 'Keep commit messages short' },
    ]);
    assert.equal(t.length, 1);
    assert.equal(t[0].items.length, 3);
    assert.ok(t[0].top.includes('accent') && t[0].top.includes('colour'));
});

test('three corrections on one theme in 30 days make one proposal; fewer, or older, do not; no repeats', async t => {
    const { correction, run, db } = await setup(t);
    correction('Use one accent colour, never rainbow colours');
    correction('One accent colour only, electric blue');
    assert.equal((await run()).length, 0, 'two are not enough');
    correction('No rainbow icons, a single accent colour', { daysAgo: 45 });
    assert.equal((await run()).length, 0, 'one of them is older than 30 days');
    correction('Rainbow tiles look cheap; one accent colour', { daysAgo: 3 });
    const list = await run();
    assert.equal(list.length, 1);
    const p = list[0];
    assert.equal(p.mode, 'update', 'it matches the personal skill about colour and accent');
    assert.equal(p.skillName, 'design-taste');
    assert.equal(p.evidence.length, 3);
    assert.match(p.addition, /## Rules from your corrections/);
    assert.equal(p.status, 'draft');
    assert.equal((await run()).length, 1, 'the same theme is not proposed twice');
    correction('Accent colour on the hero must be blue', { w: 'professional' });
    assert.equal(db.prepare("SELECT COUNT(*) n FROM skill_proposals WHERE workspace='professional'").get().n, 0, 'Work signals never make a Personal proposal');
});

test('no approval without passing tests; install backs up and writes only the skill; rollback is byte for byte', async t => {
    const { correction, run, request, claude, db } = await setup(t);
    for (const x of ['Use one accent colour, never rainbow colours', 'One accent colour only, electric blue', 'Rainbow tiles look cheap; one accent colour']) correction(x);
    const [p] = await run();
    const base = `/api/w/personal/proposals/${p.id}`;
    assert.equal((await request('POST', base + '/approve')).status, 409, 'no tests yet');
    assert.equal((await request('POST', base + '/install')).status, 409, 'not approved');
    await request('POST', base + '/test', { index: 0, result: 'failed', note: 'It still used two colours' });
    await request('POST', base + '/test', { index: 1, result: 'passed' });
    assert.equal((await request('POST', base + '/approve')).status, 409, 'a failed test blocks approval');
    const tested = (await request('POST', base + '/test', { index: 0, result: 'passed' })).body;
    assert.equal(tested.status, 'tested');
    // A proposal marked approved without the approval record still cannot install.
    db.prepare("UPDATE skill_proposals SET status='approved' WHERE id=?").run(p.id);
    assert.equal((await request('POST', base + '/install')).status, 409);
    db.prepare("UPDATE skill_proposals SET status='tested' WHERE id=?").run(p.id);
    assert.equal((await request('POST', base + '/approve')).body.status, 'approved');
    const file = path.join(claude, 'skills/design-taste/SKILL.md');
    const installed = (await request('POST', base + '/install')).body;
    assert.equal(installed.status, 'installed');
    const now = fs.readFileSync(file, 'utf8');
    assert.ok(now.startsWith(SKILL.trimEnd()), 'the old text is kept');
    assert.match(now, /## Rules from your corrections/);
    assert.deepEqual(fs.readdirSync(path.join(claude, 'skills')), ['design-taste'], 'nothing else in the skills folder changed');
    const audit = db.prepare('SELECT action FROM audit_log ORDER BY id').all().map(a => a.action);
    assert.ok(audit.includes('approved a skill change') && audit.includes('installed a skill change'));
    assert.equal((await request('POST', base + '/rollback')).body.status, 'rolled-back');
    assert.equal(fs.readFileSync(file, 'utf8'), SKILL, 'byte for byte');
});

test('a new skill goes into a personal skills folder only; rollback removes it; project folders, CLAUDE.md and odd names are refused', async t => {
    const { correction, run, request, claude, project, db } = await setup(t);
    for (const x of ['Commit messages: short imperative subject line', 'Short commit messages, imperative subject', 'Imperative commit subject, keep messages short']) correction(x);
    const [p] = await run();
    assert.equal(p.mode, 'new');
    assert.match(p.skillName, /^my-[a-z-]+-rules$/);
    const base = `/api/w/personal/proposals/${p.id}`;
    for (const i of [0, 1]) await request('POST', base + '/test', { index: i, result: 'passed' });
    await request('POST', base + '/approve');
    // Tampered targets are refused even with the approval record in place.
    db.prepare("UPDATE skill_proposals SET mode='update', target_path=? WHERE id=?").run(path.join(project, 'CLAUDE.md'), p.id);
    assert.equal((await request('POST', base + '/install')).status, 400);
    db.prepare("UPDATE skill_proposals SET target_path=? WHERE id=?").run(path.join(project, '.claude/skills/local/SKILL.md'), p.id);
    assert.equal((await request('POST', base + '/install')).status, 400);
    db.prepare("UPDATE skill_proposals SET mode='new', target_path='', skill_name='../escape' WHERE id=?").run(p.id);
    assert.equal((await request('POST', base + '/install')).status, 400);
    assert.equal(fs.readFileSync(path.join(project, 'CLAUDE.md'), 'utf8'), '# Project rules\n');
    db.prepare("UPDATE skill_proposals SET skill_name=? WHERE id=?").run(p.skillName, p.id);
    const roots = (await request('GET', '/api/skill-roots')).body;
    assert.deepEqual(roots.map(r => r.label), ['~/.claude/skills']);
    const done = (await request('POST', base + '/install', { root: roots[0].path })).body;
    const file = path.join(claude, 'skills', p.skillName, 'SKILL.md');
    assert.equal(done.target, file);
    assert.match(fs.readFileSync(file, 'utf8'), new RegExp(`^---\\nname: ${p.skillName}\\n`));
    await request('POST', base + '/rollback');
    assert.equal(fs.existsSync(path.join(claude, 'skills', p.skillName)), false);
});

test('skill use is counted from connected sessions', async t => {
    const { db, request } = await setup(t);
    const at = new Date().toISOString();
    for (const s of ['animate', 'animate', 'close-session']) db.prepare("INSERT INTO events(uid,workspace,source,kind,at,actor,payload) VALUES(lower(hex(randomblob(8))),'personal','src','tool.used',?,'claude-code',?)").run(at, JSON.stringify({ tool: 'Skill', skill: s }));
    assert.deepEqual((await request('GET', '/api/w/personal/skills/usage')).body, { animate: 2, 'close-session': 1 });
    assert.deepEqual((await request('GET', '/api/w/professional/skills/usage')).body, {});
});
