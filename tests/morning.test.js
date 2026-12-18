import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { inspect, pull, merge, parseStatus, clashes, hintsFor, displayUrl, fetchProblem, areasOf } from '../server/morning.js';
import { runCheck, messageText, morningPull, pendingCount, readJSON, morningPaths, pastTime } from '../server/morning-pull.js';
import { tellUpdates, groupUpdates, partsOf, cleanSentence, note } from '../server/morning-story.js';
import { agentPlist, cleanRecipient, sendText, launchAgent } from '../server/mac.js';
import { createStore } from '../server/store.js';
import { projectManagement } from '../server/projects.js';
import { drawerManagement } from '../server/drawer.js';

// Real git, in throwaway folders: a bare "GitHub", the owner's clone and a teammate's clone.
// The owner's global git settings are left out so signing or rebase defaults cannot change the result.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
const run = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (dir, file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
function clone(remote, dir, name, email) {
    run(path.dirname(dir), 'clone', '-q', remote, dir);
    run(dir, 'config', 'user.name', name); run(dir, 'config', 'user.email', email);
    return dir;
}
function commit(dir, files, message) {
    for (const [f, t] of Object.entries(files)) write(dir, f, t);
    run(dir, 'add', '-A'); run(dir, 'commit', '-q', '-m', message);
}
function repos(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-morning-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const remote = path.join(root, 'github.git');
    run(root, 'init', '-q', '--bare', '-b', 'main', remote);
    const seed = clone(remote, path.join(root, 'seed'), 'Seed', 'seed@example.com');
    commit(seed, { 'README.md': 'hello\n', 'src/app.js': 'one\n', 'src/style.css': 'a{}\n' }, 'Start');
    run(seed, 'push', '-q', 'origin', 'main');
    const me = clone(remote, path.join(root, 'me'), 'Me', 'me@example.com');
    const mate = clone(remote, path.join(root, 'mate'), 'Ravi', 'ravi@example.com');
    return { root, remote, me, mate };
}
const push = dir => run(dir, 'push', '-q', 'origin', 'HEAD');

test('new teammate commits are listed and safe to pull; pulling is a fast-forward', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'two\n' }, 'App: second line');
    commit(mate, { 'package.json': '{}\n', 'prisma/migrations/1/migration.sql': 'x' }, 'Add packages and a migration');
    push(mate);
    const r = await inspect(me);
    assert.equal(r.status, 'ok');
    assert.equal(r.state, 'safe');
    assert.equal(r.behind, 2);
    assert.equal(r.ahead, 0);
    assert.deepEqual(r.authors, [{ name: 'Ravi', count: 2 }]);
    assert.deepEqual(r.commits.map(c => c.subject), ['Add packages and a migration', 'App: second line']);
    assert.deepEqual(r.hints.map(h => h.cmd), ['npm install', 'npx prisma migrate deploy']);
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'one\n', 'checking does not change files');
    const p = await pull(me);
    assert.equal(p.ok, true);
    assert.equal(p.pulled, 2);
    assert.equal(p.inspect.state, 'up-to-date');
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'two\n');
    assert.equal(run(me, 'rev-list', '--count', 'HEAD'), '3', 'no merge commit');
});

test('a file the owner is still editing that also changed upstream blocks the pull and stays untouched', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'theirs\n' }, 'Change app');
    push(mate);
    write(me, 'src/app.js', 'my unsaved work\n');
    const r = await inspect(me);
    assert.equal(r.state, 'clash');
    assert.deepEqual(r.clash, ['src/app.js']);
    const p = await pull(me);
    assert.equal(p.ok, false);
    assert.match(p.message, /editing files/);
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'my unsaved work\n');
});

test('an untracked file that a teammate adds under the same name is a clash too', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'docs/new.md': 'theirs\n' }, 'Add docs');
    push(mate);
    write(me, 'docs/new.md', 'mine\n');
    const r = await inspect(me);
    assert.equal(r.state, 'clash');
    assert.deepEqual(r.clash, ['docs/new.md']);
});

test('edits in other files do not block a pull and are kept', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'theirs\n' }, 'Change app');
    push(mate);
    write(me, 'src/style.css', 'mine{}\n');
    const r = await inspect(me);
    assert.equal(r.state, 'safe');
    assert.equal(r.editingOthers, true);
    assert.equal((await pull(me)).ok, true);
    assert.equal(fs.readFileSync(path.join(me, 'src/style.css'), 'utf8'), 'mine{}\n');
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'theirs\n');
});

test('both sides moved: merge combines them; a conflict is undone and nothing changes', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'theirs\n' }, 'Theirs');
    push(mate);
    commit(me, { 'src/style.css': 'mine{}\n' }, 'Mine');
    let r = await inspect(me);
    assert.equal(r.state, 'diverged');
    assert.equal(r.ahead, 1);
    assert.equal((await pull(me)).ok, false, 'a plain pull refuses');
    const m = await merge(me);
    assert.equal(m.ok, true);
    assert.equal(m.merged, true);
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'theirs\n');

    commit(mate, { 'README.md': 'theirs\n' }, 'Theirs again');
    push(mate);
    commit(me, { 'README.md': 'mine\n' }, 'Mine again');
    const head = run(me, 'rev-parse', 'HEAD');
    const c = await merge(me);
    assert.equal(c.ok, false);
    assert.deepEqual(c.conflicted, ['README.md']);
    assert.equal(run(me, 'rev-parse', 'HEAD'), head);
    assert.equal(run(me, 'status', '--porcelain'), '', 'no half-done merge left behind');
    assert.equal(fs.readFileSync(path.join(me, 'README.md'), 'utf8'), 'mine\n');
});

test('merge waits for a clean working tree', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'theirs\n' }, 'Theirs');
    push(mate);
    commit(me, { 'src/style.css': 'mine{}\n' }, 'Mine');
    write(me, 'README.md', 'unfinished\n');
    assert.equal((await inspect(me)).state, 'diverged-dirty');
    const m = await merge(me);
    assert.equal(m.ok, false);
    assert.match(m.message, /Commit your unfinished changes/);
});

test('teammates’ new branches are spotted against the last check', async t => {
    const { me, mate } = repos(t);
    const first = await inspect(me);
    run(mate, 'checkout', '-q', '-b', 'feature/stock-alerts');
    commit(mate, { 'src/alerts.js': 'x\n' }, 'Alerts');
    run(mate, 'push', '-q', 'origin', 'feature/stock-alerts');
    const second = await inspect(me, { previous: first.branchSnapshot });
    assert.deepEqual(second.branches.map(b => [b.name, b.kind, b.author]), [['feature/stock-alerts', 'new', 'Ravi']]);
    commit(mate, { 'src/alerts.js': 'y\n' }, 'More alerts');
    run(mate, 'push', '-q', 'origin', 'feature/stock-alerts');
    const third = await inspect(me, { previous: second.branchSnapshot });
    assert.deepEqual(third.branches.map(b => [b.name, b.kind, b.newCommits]), [['feature/stock-alerts', 'moved', 1]]);
    assert.deepEqual(third.branches[0].updates.map(u => [u.subject, u.author]), [['More alerts', 'Ravi']], 'the branch says what moved, in the teammate’s words');
});

test('the updates since the last check are kept, pulled or not, and nothing new means none', async t => {
    const { me, mate } = repos(t);
    const first = await inspect(me);
    commit(mate, { 'src/a.js': 'a\n' }, 'FEAT: Order screen');
    commit(mate, { 'src/b.js': 'b\n' }, 'FIX: Date picker');
    push(mate);
    const second = await inspect(me, { previous: first.branchSnapshot });
    assert.deepEqual(second.fresh.map(u => u.subject), ['FIX: Date picker', 'FEAT: Order screen']);
    assert.equal(second.freshTotal, 2);
    const again = await inspect(me, { previous: second.branchSnapshot });
    assert.equal(again.freshTotal, 0, 'the next check, with nothing new on GitHub, reports nothing');
    assert.equal(again.behind, 2, 'even though both still wait to be pulled');
});

test('folders that cannot be checked say why', async t => {
    const { root, me } = repos(t);
    assert.equal((await inspect(path.join(root, 'gone'))).status, 'missing');
    fs.mkdirSync(path.join(root, 'plain'));
    assert.equal((await inspect(path.join(root, 'plain'))).status, 'not-git');
    run(root, 'init', '-q', path.join(root, 'local-only'));
    assert.equal((await inspect(path.join(root, 'local-only'))).status, 'no-remote');
    run(me, 'remote', 'set-url', 'origin', path.join(root, 'nowhere.git'));
    assert.equal((await inspect(me)).status, 'no-access');
});

test('helpers: status parsing, clashes, hints, remote names and fetch errors', () => {
    assert.deepEqual(parseStatus(' M a.js\0R  new.js\0old.js\0?? tmp/\0?? b.txt\0'), { tracked: ['a.js', 'new.js'], untracked: ['tmp/', 'b.txt'] });
    assert.deepEqual(clashes([{ status: 'A', file: 'tmp/x.js' }, { status: 'M', file: 'a.js' }], { tracked: ['a.js'], untracked: ['tmp/'] }), ['a.js', 'tmp/x.js']);
    assert.deepEqual(hintsFor([{ file: 'web/package.json' }], f => f === 'web/yarn.lock').map(h => h.cmd), ['cd web && yarn install']);
    assert.equal(displayUrl('git@github-work:Org/repo.git'), 'github.com/Org/repo');
    assert.equal(displayUrl('https://user:token@github.com/Org/repo.git'), 'github.com/Org/repo');
    assert.equal(fetchProblem('ssh: Could not resolve hostname github.com').status, 'offline');
    assert.equal(fetchProblem('ERROR: Repository not found.').status, 'no-access');
    assert.equal(fetchProblem('', true).status, 'slow', 'a fetch cut off by the time limit is slow, not offline');
    assert.deepEqual(areasOf([{ file: 'package.json' }, { file: 'src/components/table.tsx' }, { file: 'src/pages/orders.tsx' }]), ['src/components', 'src/pages'], 'folders before single root files');
    assert.deepEqual(areasOf([{ file: 'src/components/header.tsx' }, { file: 'src/theme.ts' }]), ['src/components'], 'no parent next to its own folder');
});

test('the text says what changed and where in sentences, then branches and what could not be checked; no commits, nothing about pushing', async () => {
    const u = (subject, author, ...files) => ({ subject, author, files });
    const check = { day: '2026-12-18', folders: [
        { status: 'ok', projectName: 'Seed planner', folder: 'seed', branch: 'main', upstream: 'origin/main', remoteUrl: 'github.com/acme/seed', behind: 9, ahead: 4, dirtyCount: 2, freshTotal: 5,
            fresh: [u('FEAT: Order screen', 'Ravi', 'src/views/orders/List.tsx', 'src/views/orders/Edit.tsx'), u('FIX(orders): totals round to two places', 'Asha', 'src/views/orders/Total.tsx'),
                u('feat: login remembers the user', 'Ravi', 'src/components/auth/Login.tsx'), u('docs: setup notes', 'Asha', 'docs/setup.md')],
            branches: [{ name: 'feature/maps', author: 'Asha', kind: 'new', newCommits: 1, updates: [u('FEAT: Map of the farms', 'Asha', 'src/features/farmMaps/Map.tsx')] }, { name: 'qa', author: 'Ravi', kind: 'moved', newCommits: 0, updates: [] }] },
        { status: 'ok', projectName: 'Seed planner', folder: 'seed-qa', branch: 'qa', upstream: 'origin/qa', remoteUrl: 'github.com/acme/seed', freshTotal: 0, fresh: [], branches: [{ name: 'feature/maps', author: 'Asha', kind: 'new', updates: [u('x', 'Asha')] }] },
        { status: 'ok', projectName: 'Quiet', folder: 'quiet', branch: 'main', upstream: 'origin/main', ahead: 2, dirtyCount: 3, freshTotal: 0, fresh: [] },
        { status: 'no-access', projectName: 'Locked', folder: 'locked' },
        { status: 'offline', projectName: 'Away', folder: 'Away' },
        { status: 'not-git', projectName: 'Notes', folder: 'notes' }] };
    const day = new Date('2026-12-18T09:00:00');
    // Without the model: plain sentences from the notes, one per part of the app.
    assert.equal(messageText(check, day), [
        '☀️ Morning Pull · Fri 18 Dec', 'What your team changed on GitHub since the last check.', '',
        '▸ SEED PLANNER (seed)', 'On main:',
        '• Orders: Order screen; totals round to two places. (Ravi, Asha)', '• Auth: Login remembers the user. (Ravi)', '• Documentation: Setup notes. (Asha)', '• And 1 more update like these.',
        '', 'New branch feature/maps:', '• Farm maps: Map of the farms. (Asha)',
        '', 'COULD NOT CHECK', '· Locked (locked): your GitHub account cannot read it', '· Away: GitHub could not be reached'].join('\n'));
    // With the model: its sentence per part, asked once per part, with only that part's notes.
    const asked = [];
    const chat = async ({ user }) => { asked.push(user); return { text: user.includes('Orders') ? 'The orders list got a new screen, and totals now round to two places.' : '<think>x</think> "Login now remembers who signed in."' }; };
    const told = await tellUpdates(structuredClone(check), { chat });
    const text = messageText(told, day);
    assert.ok(text.includes('• Orders: The orders list got a new screen, and totals now round to two places. (Ravi, Asha)'), text);
    assert.ok(text.includes('• Auth: Login now remembers who signed in. (Ravi)'), text);
    assert.match(asked[0], /^Part of the app: Orders\nChange notes:\n- Order screen\n- totals round to two places$/);
    for (const word of ['push', 'to pull', 'or merge', 'Quiet', 'commit', 'FEAT', 'FIX']) assert.ok(!text.includes(word), word);
    assert.equal(messageText({ folders: [{ status: 'ok', freshTotal: 0 }] }, day), '☀️ Morning Pull · Fri 18 Dec: no new updates on GitHub since the last check.');
    assert.match(messageText({ folders: [{ status: 'offline' }] }), /could not reach GitHub/);
});

test('parts of the app come from the folders; the model’s words are tidied or refused', async () => {
    assert.deepEqual(partsOf('src/components/garden/plants/PlantCard.tsx'), ['garden', 'plants']);
    assert.deepEqual(partsOf('src/app/(module)/seed-store/order/page.tsx'), ['seed-store', 'order']);
    assert.deepEqual(partsOf('public/locales/en-IN/common.json'), []);
    assert.equal(groupUpdates([{ subject: 'a', author: 'A', files: ['src/views/plantCare/List.tsx'] }])[0].name, 'Plant care');
    assert.equal(cleanSentence('As an AI, I cannot'), null);
    assert.equal(cleanSentence('One.  Two.  Three.'), 'One. Two.');
    assert.equal(note('BUGFIX : resolve tickets'), 'resolve tickets');
    const slow = await tellUpdates({ folders: [{ status: 'ok', upstream: 'origin/main', fresh: [{ subject: 'FIX: a thing', author: 'A', files: ['src/x/a.ts'] }] }] }, { chat: async () => { throw Error('busy'); } });
    assert.deepEqual(slow.folders[0].story, [{ part: 'X', who: ['A'], count: 1, text: 'A thing.', model: false }], 'a model that fails leaves the plain sentence');
});

function studio(t, folders) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-morning-app-'));
    const store = createStore(path.join(root, 'system'), path.join(root, 'workspaces'));
    const pm = projectManagement(store);
    drawerManagement(store, pm, { inboxDir: path.join(root, 'inbox') });
    t.after(() => { store.db.close(); fs.rmSync(root, { recursive: true, force: true }); });
    for (const f of folders) {
        const project = pm.saveProject('personal', { name: f.name });
        store.db.prepare('INSERT INTO repo_links VALUES (?,?,?,?,?,?)').run(crypto.randomUUID(), 'personal', project.id, f.path, path.basename(f.path), new Date().toISOString());
    }
    const agent = { on: false, kicks: 0, installed() { return this.on; }, async install(time) { this.on = true; this.time = time; }, async uninstall() { this.on = false; }, async kick() { this.kicks++; } };
    return { root, store, agent };
}

test('a check records every folder; skip, undo and pull are remembered for the day', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'two\n' }, 'Second');
    push(mate);
    const { root, store, agent } = studio(t, [{ name: 'Orders', path: me }]);
    const seen = [];
    const m = morningPull({ root, db: store.db, codeRoot: root, agent, onEvent: e => seen.push(e) });
    m.startCheck();
    while (m.isChecking()) await new Promise(r => setTimeout(r, 50));
    let s = m.status();
    assert.equal(s.check.folders.length, 1);
    assert.equal(s.check.folders[0].projectName, 'Orders');
    assert.equal(s.pending, 1);
    assert.ok(fs.existsSync(morningPaths(root).branches));
    const id = s.check.folders[0].id;
    s = (await m.act(id, 'skip')).status;
    assert.equal(s.pending, 0);
    s = (await m.act(id, 'undo')).status;
    assert.equal(s.pending, 1);
    const done = await m.act(id, 'pull');
    assert.equal(done.result.ok, true);
    assert.equal(done.status.pending, 0);
    assert.equal(done.status.decisions[id].action, 'pull');
    assert.equal(done.status.check.folders[0].state, 'up-to-date');
    assert.deepEqual(seen.map(e => [e.kind, e.folder, e.payload.pulled]), [['morning.skip', me, 0], ['morning.pull', me, 1]], 'each decision is told to the event log; undo is not');
});

test('settings: switching on installs the timer, a past time counts today as done, the test text needs both', async t => {
    const { root, store, agent } = studio(t, []);
    const at = new Date(); at.setHours(10, 30, 0, 0);
    const m = morningPull({ root, db: store.db, codeRoot: root, agent, now: () => at });
    await assert.rejects(m.test(), /Add your number/);
    await assert.rejects(m.update({ phone: 'call me' }), /country code/);
    let s = await m.update({ phone: '+91 98765 43210' });
    assert.equal(s.settings.phone, '+919876543210');
    await assert.rejects(m.test(), /Switch Morning Pull on/);
    s = await m.update({ enabled: true, time: '09:00' });
    assert.equal(agent.on, true);
    assert.equal(agent.time, '09:00');
    assert.equal(readJSON(morningPaths(root).agent, {}).lastScheduledDay, s.day, '10:30 is past 9:00, so the first text is tomorrow');
    await m.test();
    assert.equal(agent.kicks, 1);
    assert.equal(readJSON(morningPaths(root).request, {}).action, 'test');
    s = await m.update({ enabled: false });
    assert.equal(agent.on, false);
    assert.equal(fs.statSync(morningPaths(root).settings).mode & 0o777, 0o600, 'the number is readable only by the owner');
});

test('the morning timer file is valid and texts are sent as arguments, not inside the script', async () => {
    const plist = agentPlist({ node: '/Users/a b/node', script: '/Users/a b/Naveen Studio/bin/studio-morning.mjs', root: '/Users/a b/Naveen Studio', hour: 9, minute: 0, log: '/tmp/x.log' });
    assert.match(plist, /<key>Hour<\/key><integer>9<\/integer>/);
    assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);
    if (process.platform === 'darwin') {
        const file = path.join(os.tmpdir(), `studio-plist-${process.pid}.plist`);
        fs.writeFileSync(file, plist);
        try { assert.match(execFileSync('/usr/bin/plutil', ['-lint', file], { encoding: 'utf8' }), /OK/); } finally { fs.rmSync(file); }
    }
    const calls = [];
    await sendText('+911234567890', 'Hi "there"; do shell script', async (file, args) => { calls.push([file, args]); return { ok: true, stdout: '', stderr: '' }; });
    assert.equal(calls[0][0], '/usr/bin/osascript');
    assert.deepEqual(calls[0][1].slice(-2), ['Hi "there"; do shell script', '+911234567890']);
    await assert.rejects(sendText('x', 'y', async () => ({ ok: false, stderr: 'execution error: Not authorized to send Apple events to Messages. (-1743)' })), /Automation/);
    assert.equal(cleanRecipient('me@icloud.com'), 'me@icloud.com');
    assert.ok(pastTime('09:00', new Date(2026, 0, 1, 9, 0)));
    assert.ok(!pastTime('09:00', new Date(2026, 0, 1, 8, 59)));
});

test('pull and merge take exactly the commits the card showed; newer GitHub changes stop them', async t => {
    const { me, mate } = repos(t);
    commit(mate, { 'src/app.js': 'two\n' }, 'Shown on the card'); push(mate);
    const card = await inspect(me);
    commit(mate, { 'src/style.css': 'b{}\n' }, 'Pushed after the card'); push(mate);
    const head = run(me, 'rev-parse', 'HEAD');
    const p = await pull(me, { expect: card.upstreamHead });
    assert.equal(p.ok, false);
    assert.equal(p.moved, true);
    assert.equal(run(me, 'rev-parse', 'HEAD'), head, 'nothing changed');
    assert.equal(p.inspect.behind, 2, 'the fresh look shows both commits');
    const again = await pull(me, { expect: p.inspect.upstreamHead });
    assert.equal(again.ok, true);
    assert.equal(again.pulled, 2);
    assert.equal(run(me, 'rev-parse', 'HEAD'), run(mate, 'rev-parse', 'HEAD'));

    commit(me, { 'notes.md': 'mine\n' }, 'My commit');
    commit(mate, { 'README.md': 'hello again\n' }, 'Shown'); push(mate);
    const card2 = await inspect(me);
    assert.equal(card2.state, 'diverged');
    commit(mate, { 'src/app.js': 'three\n' }, 'Later'); push(mate);
    const mine = run(me, 'rev-parse', 'HEAD');
    const m = await merge(me, { expect: card2.upstreamHead });
    assert.equal(m.ok, false);
    assert.equal(m.moved, true);
    assert.equal(run(me, 'rev-parse', 'HEAD'), mine, 'no merge commit was made');
    const m2 = await merge(me, { expect: m.inspect.upstreamHead });
    assert.equal(m2.ok, true);
    assert.equal(m2.merged, true);
    assert.equal(fs.readFileSync(path.join(me, 'src/app.js'), 'utf8'), 'three\n');
});

test('a morning timer macOS does not accept is not left looking switched on', async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-agent-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const calls = []; let fails = 3;
    const exec = async (file, args) => {
        calls.push(args[0]);
        if (args[0] === 'bootstrap' && fails-- > 0) return { ok: false, stdout: '', stderr: 'Bootstrap failed: 5: Input/output error' };
        return { ok: true, stdout: '', stderr: '' };
    };
    const agent = launchAgent({ root: home, codeRoot: home, home, uid: 501, exec, pause: async () => { } });
    await assert.rejects(agent.install('09:00'), /did not accept the morning timer: Bootstrap failed/);
    assert.equal(agent.installed(), false, 'the timer file is removed when macOS refuses it');
    assert.deepEqual(calls, ['bootout', 'bootstrap', 'bootstrap', 'bootstrap']);
    fails = 1; calls.length = 0;
    await agent.install('09:00');
    assert.equal(agent.installed(), true, 'a refusal right after bootout is retried');
    assert.deepEqual(calls, ['bootout', 'bootstrap', 'bootstrap']);
});
