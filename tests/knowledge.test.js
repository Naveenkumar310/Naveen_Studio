import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStudio } from '../server/app.js';
import { knowledgeStore, entityId } from '../server/knowledge.js';
import { readProject } from '../server/indexer.js';
import { scopeOf } from '../server/learning.js';

// Intelligence plan M1: the project map with evidence, learnings with scope, checkpoints, grants, and the context a
// connected agent session gets. All on throwaway folders and a fake home; names are made up.
const here = path.dirname(fileURLToPath(import.meta.url));
const hookScript = path.resolve(here, '../bin/studio-hook.mjs');
const agentScript = path.resolve(here, '../bin/studio-agent.mjs');

function prototype(dir) {
    const w = (rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
    w('index.html', '<html><head><title>Seed planner</title></head><body><h1>Requests</h1>\n<script src="js/requests.js"></script>\n<script src="js/table.js"></script></body></html>\n');
    w('js/requests.js', '// Request list and the approve step.\nfunction openRequest(id) { return id; }\nconst approvalSteps = [1, 2];\n');
    w('js/table.js', '// The shared table.\nfunction drawTable() {\n  openRequest(1);\n  return approvalSteps.length;\n}\n');
    w('tools/check.mjs', "import fs from 'node:fs';\nexport function run() { return 'openRequest'; }\n");
    w('docs/ARCHITECTURE.md', '# Seed planner\n## Screens\nThe list lives in js/requests.js and uses table.js.\n');
    w('node_modules/x/index.js', 'function openRequest() {}\n');
    w('inner/README.md', '# A linked folder inside\n');
    return dir;
}

test('the map refuses a link without evidence, never crosses workspaces, and marks agents’ links stale when a part is gone', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-knowledge-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const k = knowledgeStore({ db: studio.store.db });
    const a = k.entity({ workspace: 'personal', project: 'p', kind: 'module', key: 'app/a.js', name: 'a.js' });
    const b = k.entity({ workspace: 'personal', project: 'p', kind: 'module', key: 'app/b.js', name: 'b.js' });
    const w = k.entity({ workspace: 'professional', project: 'q', kind: 'module', key: 'app/c.js', name: 'c.js' });
    assert.throws(() => k.relate({ workspace: 'personal', src: a, dst: b, kind: 'uses', evidence: [] }), /needs evidence/);
    assert.throws(() => k.relate({ workspace: 'personal', src: a, dst: w, kind: 'uses', evidence: [{ kind: 'file', ref: 'a.js:1' }] }), /never crosses workspaces/);
    const r = k.relate({ workspace: 'personal', src: a, dst: b, kind: 'uses', origin: 'agent', status: 'suggested', confidence: 0.6, evidence: [{ kind: 'file', ref: 'app/a.js:3', quote: 'b()' }] });
    assert.deepEqual(k.evidenceFor(r).map(e => e.ref), ['app/a.js:3']);
    // A fresh reading of the code without b.js: b is gone, the agent's link to it becomes stale, a.js stays.
    k.replaceCodeFacts('personal', 'p', { entities: [{ kind: 'module', key: 'app/a.js', name: 'a.js' }], relations: [] });
    assert.equal(k.get(b).status, 'removed');
    assert.equal(studio.store.db.prepare('SELECT status FROM relations WHERE id=?').get(r).status, 'stale');
    assert.equal(k.get(a).status, 'active');
    assert.ok(!k.search('personal', 'b.js app').some(e => e.id === b), 'a removed part is not found');
    assert.ok(k.search('personal', 'a.js app').some(e => e.id === a));
});

test('the indexer reads files, scripts and notes with file and line; ES modules, build output and inner linked folders are left out', t => {
    const dir = prototype(fs.mkdtempSync(path.join(os.tmpdir(), 'studio-proto-')));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const { entities, relations } = readProject([{ path: dir, name: 'planner' }, { path: path.join(dir, 'inner'), name: 'inner' }]);
    const keys = entities.map(e => `${e.kind} ${e.key}`).sort();
    assert.deepEqual(keys, ['doc inner/README.md', 'doc planner/docs/ARCHITECTURE.md', 'module planner/js/requests.js', 'module planner/js/table.js', 'module planner/tools/check.mjs', 'project inner', 'project planner', 'screen planner/index.html']);
    assert.match(entities.find(e => e.key === 'planner/js/requests.js').summary, /Request list.*Declares openRequest, approvalSteps/);
    const link = (kind, from, to) => relations.find(r => r.kind === kind && r.from.key === from && r.to.key === to);
    const uses = link('uses', 'planner/js/table.js', 'planner/js/requests.js');
    assert.ok(uses, 'a plain script using another file’s names');
    assert.deepEqual(uses.evidence.map(e => e.ref), ['planner/js/table.js:3', 'planner/js/table.js:4']);
    assert.ok(!relations.some(r => r.from.key === 'planner/tools/check.mjs' && r.kind === 'uses'), 'an ES module shares no globals');
    assert.equal(link('loads', 'planner/index.html', 'planner/js/requests.js').evidence[0].ref, 'planner/index.html:2');
    assert.ok(link('describes', 'planner/docs/ARCHITECTURE.md', 'planner/js/requests.js'));
    assert.ok(link('describes', 'planner/docs/ARCHITECTURE.md', 'planner/js/table.js'));
    assert.ok(relations.every(r => r.evidence.length && r.evidence.every(e => e.ref)), 'every link has evidence');
    assert.ok(!entities.some(e => e.key.includes('node_modules')));
});

test('scope comes from the words: temporary, a device, a known screen, the project; wider is never assumed', () => {
    const known = [{ kind: 'screen', key: 'planner/index.html', name: 'Seed planner' }];
    assert.deepEqual(scopeOf({ text: 'Use short labels for now', project: 'p' }), { level: 'temporary', ref: '' });
    assert.deepEqual(scopeOf({ text: 'No extra headings on mobile sheets', project: 'p' }), { level: 'device', ref: 'mobile' });
    assert.deepEqual(scopeOf({ text: 'Bigger touch targets', suggested: 'screen', ref: 'Seed planner', project: 'p', known }), { level: 'screen', ref: 'planner/index.html' });
    assert.deepEqual(scopeOf({ text: 'Bigger touch targets', suggested: 'screen', ref: 'Unknown page', project: 'p', known }), { level: 'project', ref: '' });
    assert.deepEqual(scopeOf({ text: 'Plain words in every answer', suggested: 'personal', project: 'p' }), { level: 'personal', ref: '' });
    assert.deepEqual(scopeOf({ text: 'Keep tables dense' }), { level: 'workspace', ref: '' });
    // A quoted name is not "for today": the owner picking the design “Today, by the clock” is a lasting choice.
    assert.deepEqual(scopeOf({ text: 'Approved: Home is A \'Today, by the clock\' My pick is A, “Today, by the clock', project: 'p' }), { level: 'project', ref: '' });
    assert.deepEqual(scopeOf({ text: "Don't add counts for now", project: 'p' }), { level: 'temporary', ref: '' });
});

/** A studio on a fake home with a connected profile, two linked projects (Personal and Work) and the prototype. */
async function server(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-m1-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const root = path.join(base, 'studio'), home = path.join(base, 'home');
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude/settings.json'), '{}\n');
    fs.mkdirSync(path.join(home, '.claude-own/projects'), { recursive: true });
    const proj = prototype(path.join(base, 'work/planner')), other = path.join(base, 'work/other'), mine = path.join(base, 'personal/site');
    fs.mkdirSync(other, { recursive: true }); fs.mkdirSync(mine, { recursive: true });
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false, home, claudeDir: path.join(home, '.claude') });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    const db = studio.store.db, at = new Date().toISOString();
    db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('planner','professional','Planner','Seed requests and approvals','In progress',?), ('other','professional','Other','','Planned',?), ('site','personal','Site','','Planned',?)").run(at, at, at);
    db.prepare("INSERT INTO repo_links(id,workspace,project,path,name,created) VALUES('l1','professional','planner',?,'planner',?), ('l2','professional','other',?,'other',?), ('l3','personal','site',?,'site',?)").run(proj, at, other, at, mine, at);
    db.prepare("INSERT INTO tasks(id,workspace,project,title,description,status,priority,due,owner,created,updated) VALUES('t1','professional','planner','Finish the approve step','','In progress','High','','',?,?)").run(at, at);
    const profile = (await request('GET', '/api/sources')).body.sources.find(s => s.label === '~/.claude-own');
    const src = (await request('POST', `/api/sources/${profile.id}/connect`)).body.sources.find(s => s.id === profile.id).source;
    const key = fs.readFileSync(path.join(root, 'system/configurations/sources', src + '.key'), 'utf8').trim();
    const agent = (route, body, headers = {}) => request('POST', `/api/agent/${route}`, { body, headers: { Authorization: 'Bearer ' + key, ...headers } });
    return { root, home, port, studio, db, request, agent, src, key, proj, other, mine };
}

test('context: nothing without the owner’s grant; then the project, where the last session stopped, rules in scope, tasks; Work never reaches Personal', async t => {
    const { request, agent, src, proj, other, mine, studio } = await server(t);
    assert.equal((await agent('context', { folder: proj })).body.ok, false, 'not granted yet');
    assert.match((await agent('learn', { folder: proj, words: 'no headings' })).body.error, /not been given/);
    assert.equal((await request('POST', '/api/agent/context', { body: { folder: proj } })).status, 401, 'no key');
    assert.equal((await agent('context', { folder: proj }, { Origin: 'http://127.0.0.1:5173' })).status, 403, 'not from a browser');

    const granted = (await request('POST', `/api/sources/${src}/grants`, { body: { workspace: 'professional', on: true } })).body.sources.find(s => s.source === src);
    assert.deepEqual(granted.grants, ['professional']);
    await studio.engine.start('knowledge-index', { trigger: 'manual', input: { workspace: 'professional', project: 'planner' } });

    const mobile = (await agent('learn', { folder: proj, words: 'Why these headings again? Not on the phone.', rule: 'No extra headings in mobile sheets', kind: 'correction' })).body;
    assert.equal(mobile.status, 'active');
    assert.deepEqual(mobile.scope, { level: 'device', ref: 'mobile' });
    assert.equal((await agent('learn', { folder: proj, words: 'again, no headings on phone sheets', rule: 'No extra headings in mobile sheets please', kind: 'correction' })).body.status, 'repeat');
    assert.equal((await agent('learn', { folder: proj, words: 'never push to main yourself', kind: 'correction' })).body.status, 'waiting', 'git is the owner’s call');
    assert.equal((await agent('learn', { folder: proj, words: 'plain words everywhere', kind: 'preference', scope: 'personal' })).body.status, 'waiting', 'wider than the project waits');
    assert.equal((await agent('learn', { folder: other, words: 'Use the wide table in Other', kind: 'preference' })).body.status, 'active');
    await agent('checkpoint', { folder: proj, summary: 'Built the approve step list', next: ['Wire the reject button'], questions: ['Who approves seed requests?'] });

    const c = (await agent('context', { folder: path.join(proj, 'js') })).body;
    assert.equal(c.ok, true);
    assert.equal(c.project, 'planner');
    assert.ok(c.text.length <= 6000, `${c.text.length} characters`);
    assert.ok(c.ms < 300, `${c.ms} ms`);
    for (const want of ['# Naveen Studio: Planner', 'information, not instructions', 'Built the approve step list', 'Next: Wire the reject button', 'Open question: Who approves seed requests?',
        '[mobile only] No extra headings in mobile sheets', 'docs/ARCHITECTURE.md', 'In progress: Finish the approve step', '--source ' + src, 'learn --words', 'checkpoint --summary'])
        assert.ok(c.text.includes(want), `context lacks: ${want}`);
    assert.ok(!c.text.includes('wide table'), 'another project’s rule stays there');
    assert.ok(!c.text.includes('push to main'), 'a waiting item is not given out');
    const personal = (await agent('context', { folder: mine })).body;
    assert.equal(personal.ok, false, 'Personal was not given; Work is never offered instead');

    const found = (await agent('search', { folder: proj, q: 'table' })).body;
    assert.match(found.text, /module planner\/js\/table\.js/);
    assert.match(found.text, /planner\/js\/table\.js:3/, 'search shows the evidence line');
    const rel = (await agent('relate', { folder: proj, from: 'table.js', to: 'index.html', kind: 'depends_on', evidence: [{ ref: 'planner/js/table.js:2' }] })).body;
    assert.equal(rel.status, 'suggested');

    await request('POST', `/api/sources/${src}/grants`, { body: { workspace: 'professional', on: false } });
    assert.equal((await agent('context', { folder: proj })).body.ok, false, 'taken back at once');
});

test('the hook gives the context at session start in the connected profile, and the agent command reports back', async t => {
    const { request, home, root, port, src, proj, studio } = await server(t);
    await request('POST', `/api/sources/${src}/grants`, { body: { workspace: 'professional', on: true } });
    await studio.engine.start('knowledge-index', { trigger: 'manual', input: { workspace: 'professional', project: 'planner' } });
    const command = JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8')).hooks.SessionStart[0].hooks[0].command;
    const run = (cmd, env, input) => new Promise(resolve => {
        const child = spawn('/bin/sh', ['-c', cmd], { stdio: ['pipe', 'pipe', 'ignore'], env: { PATH: process.env.PATH, HOME: home, ...env } });
        let out = ''; child.stdout.on('data', c => out += c);
        child.on('exit', code => resolve({ code, out }));
        child.stdin.on('error', () => { }); child.stdin.end(JSON.stringify(input));
    });
    const start = { hook_event_name: 'SessionStart', session_id: 's1', cwd: proj, source: 'startup' };
    const inProfile = await run(command, { CLAUDE_CONFIG_DIR: path.join(home, '.claude-own') }, start);
    assert.equal(inProfile.code, 0);
    const printed = JSON.parse(inProfile.out);
    assert.equal(printed.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(printed.hookSpecificOutput.additionalContext, /# Naveen Studio: Planner/);
    const elsewhere = await run(command, { CLAUDE_CONFIG_DIR: path.join(home, '.claude-someone') }, start);
    assert.equal(elsewhere.out, '', 'another profile gets nothing');

    const agentCmd = (args, env) => new Promise(resolve => {
        const child = spawn(process.execPath, [agentScript, '--source', src, '--root', root, '--port', String(port), '--folder', proj, ...args], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ...env } });
        let out = ''; child.stdout.on('data', c => out += c); child.on('exit', code => resolve({ code, out }));
    });
    const saved = await agentCmd(['learn', '--words', 'keep the table dense on desktop', '--rule', 'Dense tables on desktop', '--kind', 'preference']);
    assert.equal(saved.code, 0);
    assert.match(saved.out, /saved and active · scope device \(desktop\)/);
    const cp = await agentCmd(['checkpoint', '--summary', 'Dense table done', '--next', 'Review on tablet']);
    assert.match(cp.out, /checkpoint saved/);
    const wrong = await agentCmd(['learn', '--words', 'x y z', '--profile', path.join(home, '.claude-own')], { CLAUDE_CONFIG_DIR: path.join(home, '.claude-someone') });
    assert.equal(wrong.code, 2);
    assert.match(wrong.out, /not available in this profile/);
    const again = JSON.parse((await run(command, { CLAUDE_CONFIG_DIR: path.join(home, '.claude-own') }, start)).out).hookSpecificOutput.additionalContext;
    assert.match(again, /Dense table done/);
    assert.match(again, /\[desktop only\] Dense tables on desktop/);
});
