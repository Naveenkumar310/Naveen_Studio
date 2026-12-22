import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createStudio } from '../server/app.js';
import { cleanAgentEvent } from '../server/events.js';
import { claudeHooks, codexNotify, findSources } from '../server/sources.js';

const hook = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../bin/studio-hook.mjs');
const OTHER_APP = '{\n  "model": "opus",\n  "hooks": {\n    "Stop": [\n      { "hooks": [ { "type": "command", "command": "other-app-hook" } ] }\n    ]\n  }\n}\n';

/** A studio with a fake home folder holding one Claude profile (with another app's hook) and Codex. */
async function server(t) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-events-'));
    t.after(() => fs.rmSync(base, { recursive: true, force: true }));
    const root = path.join(base, 'studio'), home = path.join(base, 'home');
    fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude/settings.json'), OTHER_APP);
    fs.mkdirSync(path.join(home, '.claude-work/projects/-tmp-notes/memory'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude-work/projects/-tmp-notes/memory/style.md'), '---\nname: Style\ntype: feedback\n---\nShort answers.\n');
    fs.mkdirSync(path.join(home, '.claude-work/skills/demo'), { recursive: true });
    fs.writeFileSync(path.join(home, '.claude-work/skills/demo/SKILL.md'), '---\nname: demo\ndescription: A demo skill\n---\nDo it.\n');
    fs.mkdirSync(path.join(home, '.codex'), { recursive: true });
    fs.writeFileSync(path.join(home, '.codex/config.toml'), 'model = "gpt"\n\n[tools]\nweb = true\n');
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
    const db = studio.store.db, now = new Date().toISOString();
    db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('site','personal','Site','','Planned',?), ('job','professional','Job','','Planned',?)").run(now, now);
    db.prepare("INSERT INTO repo_links(id,workspace,project,path,name,created) VALUES('l1','personal','site','/tmp/site','site',?), ('l2','professional','job','/tmp/job','job',?)").run(now, now);
    return { root, home, port, studio, request };
}

/** Runs the hook like Claude Code does: JSON on stdin. Resolves with the exit code and the time it took. */
function runHook(args, input) {
    return new Promise(resolve => {
        const started = process.hrtime.bigint();
        const child = spawn(process.execPath, [hook, ...args], { stdio: ['pipe', 'ignore', 'ignore'] });
        child.on('exit', code => resolve({ code, ms: Number(process.hrtime.bigint() - started) / 1e6 }));
        child.stdin.end(input === undefined ? '' : JSON.stringify(input));
    });
}

test('only session details survive: prompts, tool input and unknown fields are dropped', () => {
    const e = cleanAgentEvent({ kind: 'tool.used', at: new Date().toISOString(), folder: '/tmp/site/', session: 'abc-123', tool: 'Bash', prompt: 'my secret plan', tool_input: { command: 'cat .env' }, skill: 'x'.repeat(200), reason: 'bad<script>' });
    assert.deepEqual(e.payload, { session: 'abc-123', tool: 'Bash' });
    assert.equal(e.folder, '/tmp/site');
    assert.throws(() => cleanAgentEvent({ kind: 'prompt.submitted' }), /Unknown event kind/);
    assert.equal(Date.parse(cleanAgentEvent({ kind: 'turn.end', at: '1999-01-01' }).at) > Date.now() - 60000, true, 'an implausible time becomes now');
});

test('Claude Code: connect, events through the real hook, filed by folder, live to one workspace, disconnect restores the file', async t => {
    const { root, home, port, request } = await server(t);
    const settings = path.join(home, '.claude/settings.json');
    const found = (await request('GET', '/api/sources')).body.sources;
    assert.deepEqual(found.map(s => s.label).sort(), ['~/.claude', '~/.claude-work', '~/.codex']);
    const profile = found.find(s => s.label === '~/.claude');
    const connected = (await request('POST', `/api/sources/${profile.id}/connect`)).body.sources.find(s => s.id === profile.id);
    assert.equal(connected.connected, true);
    assert.equal(connected.hooked, true);
    const src = connected.source;
    const keyFile = path.join(root, 'system/configurations/sources', src + '.key');
    assert.equal(fs.statSync(keyFile).mode & 0o777, 0o600);
    const cfg = JSON.parse(fs.readFileSync(settings, 'utf8'));
    assert.equal(cfg.model, 'opus');
    assert.equal(cfg.hooks.Stop.length, 2, 'the other app’s hook stays next to ours');
    assert.match(cfg.hooks.SessionStart[0].hooks[0].command, /studio-hook\.mjs" claude src[0-9a-f]+ --root/);
    assert.equal(cfg.hooks.PostToolUse[0].matcher, '*');
    assert.equal(cfg.hooks.UserPromptSubmit, undefined, 'prompts are never hooked');

    // Live stream for Personal, opened before the session starts.
    const live = [];
    const stream = http.get({ host: '127.0.0.1', port, path: '/api/w/personal/events/stream', headers: { Host: `127.0.0.1:${port}` } }, res => res.on('data', c => live.push(String(c))));
    t.after(() => stream.destroy());
    await new Promise(r => setTimeout(r, 150));

    const args = ['claude', src, '--root', root, '--port', String(port)];
    const started = Date.now();
    const r = await runHook(args, { hook_event_name: 'SessionStart', session_id: 's-1', cwd: '/tmp/site/app', source: 'startup', prompt: 'never keep this' });
    assert.equal(r.code, 0);
    await runHook(args, { hook_event_name: 'PostToolUse', session_id: 's-1', cwd: '/tmp/site', tool_name: 'Skill', tool_input: { skill: 'apple-design', args: 'secret' }, tool_response: 'output' });
    await runHook(args, { hook_event_name: 'UserPromptSubmit', session_id: 's-1', cwd: '/tmp/site', prompt: 'never keep this either' });
    await runHook(args, { hook_event_name: 'SessionStart', session_id: 's-2', cwd: '/tmp/job' });
    await runHook(args, { hook_event_name: 'SessionStart', session_id: 's-3', cwd: '/tmp/unlinked' });

    const personal = (await request('GET', '/api/w/personal/events')).body.filter(e => e.actor === 'claude-code');
    assert.deepEqual(personal.map(e => e.kind).sort(), ['session.start', 'tool.used']);
    const start = personal.find(e => e.kind === 'session.start');
    assert.equal(start.project, 'site');
    assert.deepEqual(start.payload, { session: 's-1', reason: 'startup', folder: '/tmp/site/app' });
    assert.deepEqual(personal.find(e => e.kind === 'tool.used').payload, { session: 's-1', tool: 'Skill', skill: 'apple-design', folder: '/tmp/site' });
    const everything = JSON.stringify((await request('GET', '/api/w/personal/events?limit=200')).body);
    assert.ok(!everything.includes('never keep') && !everything.includes('secret') && !everything.includes('output'));
    const work = (await request('GET', '/api/w/professional/events')).body.filter(e => e.actor === 'claude-code');
    assert.deepEqual(work.map(e => e.payload.session), ['s-2'], 'a Work session never shows in Personal');
    assert.equal((await request('GET', '/api/sources')).body.unfiled, 1, 'the unlinked folder waits unfiled');
    await new Promise(r => setTimeout(r, 100));
    const streamed = live.join('').split('\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).filter(e => e.actor === 'claude-code');
    assert.deepEqual(streamed.map(e => e.payload.session), ['s-1', 's-1'], 'the stream carried Personal’s events only');
    assert.ok(Date.now() - started < 10000);

    // Refusals: no key, a browser.
    assert.equal((await request('POST', '/api/events', { body: { kind: 'turn.end' } })).status, 401);
    const key = fs.readFileSync(keyFile, 'utf8');
    assert.equal((await request('POST', '/api/events', { body: { kind: 'turn.end' }, headers: { Authorization: 'Bearer ' + key, Origin: 'http://127.0.0.1:5173' } })).status, 403);

    // Naveen Studio not answering: the hook still exits at once, keeps the event, and it is imported later.
    const down = await runHook(['claude', src, '--root', root, '--port', '1'], { hook_event_name: 'Stop', session_id: 's-1', cwd: '/tmp/site' });
    assert.equal(down.code, 0);
    assert.ok(down.ms < 1500, `took ${down.ms} ms`);
    assert.equal(fs.readdirSync(path.join(root, 'system/outbox/events')).length, 1);
    await request('POST', '/api/sync', { body: { refresh: true } });
    assert.ok((await request('GET', '/api/w/personal/events')).body.some(e => e.kind === 'turn.end'));
    assert.equal(fs.readdirSync(path.join(root, 'system/outbox/events')).length, 0);

    // Disconnect: the file is back byte for byte, the key is gone, and the hook stores nothing.
    await request('POST', `/api/sources/${src}/disconnect`);
    assert.equal(fs.readFileSync(settings, 'utf8'), OTHER_APP);
    assert.equal(fs.existsSync(settings + '.before-my-studio'), false);
    assert.equal(fs.existsSync(keyFile), false);
    const before = (await request('GET', '/api/w/personal/events?limit=200')).body.length;
    assert.equal((await runHook(args, { hook_event_name: 'SessionStart', session_id: 's-9', cwd: '/tmp/site' })).code, 0);
    assert.equal((await request('GET', '/api/w/personal/events?limit=200')).body.length, before);
});

test('the hook is quick', async t => {
    const { root, port, request } = await server(t);
    const profile = (await request('GET', '/api/sources')).body.sources.find(s => s.label === '~/.claude');
    const src = (await request('POST', `/api/sources/${profile.id}/connect`)).body.sources.find(s => s.id === profile.id).source;
    const times = [];
    for (let i = 0; i < 9; i++) times.push((await runHook(['claude', src, '--root', root, '--port', String(port)], { hook_event_name: 'PostToolUse', session_id: 's', cwd: '/tmp/site', tool_name: 'Read' })).ms);
    const median = times.sort((a, b) => a - b)[4];
    console.log(`# hook median ${median.toFixed(0)} ms (Node start-up included)`);
    assert.ok(median < 400, `median ${median} ms`);
});

test('a connected profile adds its memory and skills; Codex gets one notify line that comes out cleanly', async t => {
    const { home, request } = await server(t);
    // Since 22 Dec 2026 (owner: "take all profile memory") every profile's memory is shown, connected or not.
    assert.ok((await request('GET', '/api/memory')).body.folders.some(f => f.label.includes('.claude-work')));
    const work = (await request('GET', '/api/sources')).body.sources.find(s => s.label === '~/.claude-work');
    await request('POST', `/api/sources/${work.id}/connect`);
    const folder = (await request('GET', '/api/memory')).body.folders.find(f => f.label.includes('~/.claude-work'));
    assert.ok(folder, 'the profile’s memory is listed');
    assert.equal((await request('GET', `/api/memory/${folder.id}/style.md`)).body.content.trim(), 'Short answers.');
    assert.ok((await request('GET', '/api/w/personal/skills')).body.skills.some(s => s.name === 'demo' && s.where.includes('.claude-work')));
    assert.equal(fs.existsSync(path.join(home, '.claude-work/settings.json')), false, 'nothing is written into the profile’s own settings file');
    const shared = JSON.parse(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'));
    assert.match(shared.hooks.SessionStart[0].hooks[0].command, /^case "\$CLAUDE_CONFIG_DIR" in ".*\.claude-work"\|".*\.claude-work\/"\) exec .*--profile ".*\.claude-work" ;; esac $/, 'the shared file, guarded by the profile');
    const src = (await request('GET', '/api/sources')).body.sources.find(s => s.id === work.id).source;
    await request('POST', `/api/sources/${src}/disconnect`);
    assert.equal(fs.readFileSync(path.join(home, '.claude/settings.json'), 'utf8'), OTHER_APP, 'the shared file is back byte for byte');
    assert.ok((await request('GET', '/api/memory')).body.folders.some(f => f.label.includes('.claude-work')), 'still shown, read-only');
    assert.ok(!(await request('GET', '/api/w/personal/skills')).body.skills.some(s => s.where.includes('.claude-work')), 'skills only while connected');

    const toml = path.join(home, '.codex/config.toml'), original = fs.readFileSync(toml, 'utf8');
    const codex = (await request('GET', '/api/sources')).body.sources.find(s => s.kind === 'codex');
    const c = (await request('POST', `/api/sources/${codex.id}/connect`)).body.sources.find(s => s.id === codex.id);
    const text = fs.readFileSync(toml, 'utf8');
    assert.match(text.split('\n')[1], /^notify = \[".*node.*", ".*studio-hook\.mjs", "codex", "src[0-9a-f]+", "--root", ".*", "--port", "\d+"\]$/);
    assert.ok(text.endsWith(original));
    await request('POST', `/api/sources/${c.source}/disconnect`);
    assert.equal(fs.readFileSync(toml, 'utf8'), original);
});

/** Runs a hook command the way Claude Code does: through the shell, with the session's environment. */
function runShell(command, env, input) {
    return new Promise(resolve => {
        const child = spawn('/bin/sh', ['-c', command], { stdio: ['pipe', 'ignore', 'ignore'], env: { PATH: process.env.PATH, HOME: env.HOME, ...env } });
        child.on('exit', code => resolve(code));
        child.stdin.on('error', () => { });
        child.stdin.end(JSON.stringify(input));
    });
}

test('hooks live in the shared settings file and act only in the connected profile; older entries in a profile’s own file are moved out', async t => {
    const { home, request } = await server(t);
    const own = path.join(home, '.claude-work/settings.json'), shared = path.join(home, '.claude/settings.json');
    const work = (await request('GET', '/api/sources')).body.sources.find(s => s.label === '~/.claude-work');
    const src = (await request('POST', `/api/sources/${work.id}/connect`)).body.sources.find(s => s.id === work.id).source;
    const command = JSON.parse(fs.readFileSync(shared, 'utf8')).hooks.SessionStart[0].hooks[0].command;
    const sessions = async () => (await request('GET', '/api/w/personal/events?limit=200')).body.filter(e => e.actor === 'claude-code').map(e => e.payload.session).sort();
    const start = session => ({ hook_event_name: 'SessionStart', session_id: session, cwd: '/tmp/site', source: 'startup' });
    assert.equal(await runShell(command, { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') }, start('in-work')), 0);
    assert.equal(await runShell(command, { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') + '/' }, start('in-work-slash')), 0);
    assert.equal(await runShell(command, { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-other') }, start('in-other')), 0, 'another profile: skipped, still exit 0');
    assert.equal(await runShell(command, { HOME: home }, start('in-default')), 0, 'the default profile: skipped');
    assert.deepEqual(await sessions(), ['in-work', 'in-work-slash']);

    // Even when run directly, the hook itself refuses the wrong profile.
    const args = ['claude', src, '--root', path.join(path.dirname(home), 'studio'), '--port', JSON.parse(fs.readFileSync(shared, 'utf8')).hooks.SessionStart[0].hooks[0].command.match(/--port "(\d+)"/)[1], '--profile', path.join(home, '.claude-work')];
    const direct = await new Promise(resolve => {
        const child = spawn(process.execPath, [hook, ...args], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(home, '.claude-other') } });
        child.on('exit', resolve); child.stdin.end(JSON.stringify(start('direct-other')));
    });
    assert.equal(direct, 0);
    assert.deepEqual(await sessions(), ['in-work', 'in-work-slash']);

    // A profile connected by an earlier version (entries in its own file, never run): relocating moves them out.
    await request('POST', `/api/sources/${src}/disconnect`);
    const before = '{\n  "model": "sonnet"\n}\n';
    fs.writeFileSync(own, before);
    const legacy = claudeHooks(own, `"node" "${hook}" claude ${src} --root "/x" --port "1" `, ` ${src} `);
    legacy.install();
    assert.ok(legacy.installed());
    const again = (await request('POST', `/api/sources/${work.id}/connect`)).body.sources.find(s => s.id === work.id);
    assert.equal(again.hooked, true);
    assert.equal(fs.readFileSync(own, 'utf8'), before, 'the profile’s own file is back byte for byte');
    assert.equal(fs.existsSync(own + '.before-my-studio'), false);
    await request('POST', `/api/sources/${again.source}/disconnect`);
    assert.equal(fs.readFileSync(shared, 'utf8'), OTHER_APP);
});

test('a folder with a signed-in account is connected for that account: the hook acts only while it is signed in, in any folder', async t => {
    const { home, port, request } = await server(t);
    const ME = 'aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa', OTHER = 'bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb';
    const signIn = (file, account, email) => fs.writeFileSync(file, JSON.stringify({ projects: {}, oauthAccount: { accountUuid: account, emailAddress: email, displayName: 'X' } }, null, 2));
    const homeJson = path.join(home, '.claude.json'), workJson = path.join(home, '.claude-work/.claude.json'), shared = path.join(home, '.claude/settings.json');
    signIn(homeJson, ME, 'me@example.com');
    signIn(workJson, OTHER, 'other@example.com');
    // Like the profile switcher: the other account's id is still cached elsewhere in the file it signed out of.
    fs.writeFileSync(workJson, JSON.stringify({ cachedUsage: { accountUuid: ME }, oauthAccount: { accountUuid: OTHER, emailAddress: 'other@example.com' } }, null, 2));

    const found = (await request('GET', '/api/sources')).body.sources;
    assert.equal(found.find(s => s.label === '~/.claude').who, 'me', 'Settings shows who is signed in where');
    assert.equal(found.find(s => s.label === '~/.claude-work').who, 'other');
    const mine = found.find(s => s.label === '~/.claude');
    const connected = (await request('POST', `/api/sources/${mine.id}/connect`)).body.sources.find(s => s.id === mine.id);
    assert.equal(connected.forAccount, true);
    assert.equal(connected.who, 'me');
    const command = JSON.parse(fs.readFileSync(shared, 'utf8')).hooks.SessionStart[0].hooks[0].command;
    assert.match(command, /^if grep -qsF -- "aaaaaaaa-[0-9a-f-]+" "\$\{CLAUDE_CONFIG_DIR:-\$HOME\}\/\.claude\.json"; then exec .*--account "aaaaaaaa-[0-9a-f-]+"; fi $/);
    assert.doesNotMatch(command, /CLAUDE_CONFIG_DIR" in/, 'no folder check');

    const sessions = async () => (await request('GET', '/api/w/personal/events?limit=200')).body.filter(e => e.actor === 'claude-code').map(e => e.payload.session).sort();
    const start = session => ({ hook_event_name: 'SessionStart', session_id: session, cwd: '/tmp/site', source: 'startup' });
    assert.equal(await runShell(command, { HOME: home }, start('me-default')), 0, 'VS Code: no CLAUDE_CONFIG_DIR, my account in ~/.claude.json');
    assert.equal(await runShell(command, { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') }, start('other-in-work')), 0, 'another account (my id only cached): skipped, exit 0');
    signIn(homeJson, OTHER, 'other@example.com');
    assert.equal(await runShell(command, { HOME: home }, start('other-default')), 0, 'someone else signed in to ~/.claude: skipped');
    signIn(workJson, ME, 'me@example.com');
    assert.equal(await runShell(command, { HOME: home, CLAUDE_CONFIG_DIR: path.join(home, '.claude-work') }, start('me-in-work')), 0, 'my account in another folder: acts');
    fs.rmSync(homeJson);
    assert.equal(await runShell(command, { HOME: home }, start('signed-out')), 0, 'signed out: skipped, exit 0');
    assert.deepEqual(await sessions(), ['me-default', 'me-in-work']);

    // Run directly, the hook still refuses another account.
    signIn(homeJson, OTHER, 'other@example.com');
    const src = connected.source;
    const direct = await new Promise(resolve => {
        const child = spawn(process.execPath, [hook, 'claude', src, '--root', path.join(path.dirname(home), 'studio'), '--port', String(port), '--account', ME], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: '' } });
        child.on('exit', resolve); child.stdin.end(JSON.stringify(start('direct-other')));
    });
    assert.equal(direct, 0);
    assert.deepEqual(await sessions(), ['me-default', 'me-in-work']);

    await request('POST', `/api/sources/${src}/disconnect`);
    assert.equal(fs.readFileSync(shared, 'utf8'), OTHER_APP, 'the shared file is back byte for byte');
});

test('two connected profiles share the file; removing one keeps the other and the backup', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-hooks-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'settings.json');
    fs.writeFileSync(file, OTHER_APP);
    const a = claudeHooks(file, 'node studio-hook.mjs claude srca ', ' srca '), b = claudeHooks(file, 'node studio-hook.mjs claude srcb ', ' srcb ');
    a.install(); b.install();
    a.uninstall();
    assert.equal(a.installed(), false);
    assert.equal(b.installed(), true);
    assert.ok(fs.existsSync(file + '.before-my-studio'), 'the backup stays while another profile still has entries');
    b.uninstall();
    assert.equal(fs.readFileSync(file, 'utf8'), OTHER_APP);
    assert.equal(fs.existsSync(file + '.before-my-studio'), false);
});

test('settings files that are not plain JSON, or a Codex that already notifies, are left alone', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-hooks-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const settings = path.join(dir, 'settings.json');
    fs.writeFileSync(settings, '{ // a comment\n}');
    assert.throws(() => claudeHooks(settings, 'node studio-hook.mjs claude srcx ', ' srcx ').install(), /not plain JSON/);
    assert.equal(fs.readFileSync(settings, 'utf8'), '{ // a comment\n}');
    const toml = path.join(dir, 'config.toml');
    fs.writeFileSync(toml, 'notify = ["say", "done"]\n');
    assert.throws(() => codexNotify(toml, ['node', 'studio-hook.mjs', 'codex', 'srcx'], 'srcx').install(), /already runs another notify/);
    assert.equal(fs.readFileSync(toml, 'utf8'), 'notify = ["say", "done"]\n');
    const home = path.join(dir, 'home');
    fs.mkdirSync(path.join(home, 'Library/Application Support/Claude Profiles/projects'), { recursive: true });
    fs.mkdirSync(path.join(home, '.claude-empty'), { recursive: true });
    assert.deepEqual(findSources(home).map(s => s.label), ['~/Library/Application Support/Claude Profiles'], 'folders without Claude files are not offered');
});

test('reports that reach a project and Naveen Studio’s own activity are events too (Morning decisions: tests/morning.test.js)', async t => {
    const { studio, request } = await server(t);
    await request('POST', '/api/w/personal/projects', { body: { name: 'Fresh' } });
    const report = { repo: { path: '/tmp/site', name: 'site' }, summary: 'Built the hero', git: { branch: 'main', commits: [{hash:'a'.repeat(40), date:new Date().toISOString(), subject:'Hero'}] }, deploys: [], docs: [] };
    const ok = await request('POST', '/api/ingest', { body: report, headers: { Authorization: 'Bearer ' + studio.key } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const list = (await request('GET', '/api/w/personal/events?limit=100')).body;
    await request('POST', '/api/ingest', { body: {...report, summary:'',git:{branch:'main',commits:[]}}, headers:{Authorization:'Bearer '+studio.key} });
    const db = studio.store.db;
    const empty = db.prepare("SELECT id FROM snapshots WHERE summary='' AND commits='[]'").get();
    assert.ok(empty);
    db.prepare("INSERT INTO events(uid,workspace,project,source,kind,at,subject,payload,dedupe_key) VALUES('legacy','personal','site','reporter','report.received',?,'Local edits','{}',?)").run(new Date().toISOString(),'report:'+empty.id);
    const replay = (await request('GET','/api/w/personal/events?limit=100')).body;
    assert.deepEqual(replay.filter(e=>e.kind==='report.received').map(e=>e.subject),['Built the hero']);
    const filed = list.find(e => e.kind === 'report.received');
    assert.equal(filed.project, 'site');
    assert.equal(filed.subject, 'Built the hero');
    assert.ok(list.some(e => e.kind === 'activity' && /Fresh/.test(e.subject)));
    assert.ok(!list.some(e => e.kind === 'activity' && /End-of-day report received/.test(e.subject)), 'a report is one event, not two');
    assert.ok(!(await request('GET', '/api/w/professional/events?limit=100')).body.some(e => e.kind === 'report.received'));
});
