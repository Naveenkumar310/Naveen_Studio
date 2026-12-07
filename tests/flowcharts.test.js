import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createStudio } from '../server/app.js';
import Database from 'better-sqlite3';
import { flowcharts, flowKey, groupVersions, isFlowchart, scanFolder } from '../server/flowcharts.js';

test('flowcharts are pages and pictures named for a flow or diagram', () => {
    for (const yes of ['flowchart.html', 'flow.html', 'shop-flow-map.html', 'process-flow.html', 'Diagram for Onboarding.png', 'changeItemFlow.svg', 'WORKFLOWS.pdf']) assert.ok(isFlowchart(yes), yes);
    for (const no of ['flower.jpg', 'WORKFLOWS.md', 'index.html', 'overflow.css', 'flow.js', 'cashflow-report.html']) assert.equal(isFlowchart(no), false, no);
});

test('scanning skips packages, hidden folders and symlinks', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-scan-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const put = (rel, body = '<p>x</p>') => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), body); };
    put('docs/flowchart.html'); put('mockups/order-flow.html'); put('node_modules/pkg/flow.html'); put('.hidden/flow.html'); put('readme.md');
    fs.symlinkSync(path.join(dir, 'docs'), path.join(dir, 'linked'));
    assert.deepEqual(scanFolder(dir).map(f => f.rel).sort(), ['docs/flowchart.html', 'mockups/order-flow.html']);
});

test('versions of one flow share a key: version marks, copies, dates and backup folders do not count', () => {
    const same = (...rels) => assert.equal(new Set(rels.map(flowKey)).size, 1, rels.join(' , '));
    const differ = (a, b) => assert.notEqual(flowKey(a), flowKey(b), `${a} , ${b}`);
    same('src/flowchart.html', 'src/flowchart-v2.html', 'src/flowchart_v4.html', 'src/flowchart V3.html', 'src/flowchart copy 2.html', 'src/flowchart (1).html', 'src/flowchart-final.html');
    same('order-flow.html', 'backups/2026-10-26-before-build/order-flow.html', 'backups/2026-10-26-before-simplify/order-flow.html', 'old/order-flow.html');
    same('diagram-2026-11-03.png', 'diagram 20261103.png', 'diagram.png');
    differ('design/flows/discovery-flow.html', 'design/flows/overall-flow.html');
    differ('planner/day/flow.html', 'templates/discovery/flow.html');
    differ('step-1-flow.html', 'step-2-flow.html');
});

test('one card per flow: the newest file leads and every file is a version', () => {
    const f = (project, rel, modified) => ({ id: rel, project, rel, name: path.basename(rel), folder: 'repo', ext: 'html', size: 1, modified, url: '/' + rel });
    const grouped = groupVersions([f('a', 'flowchart-v2.html', '2026-11-30'), f('a', 'flowchart.html', '2026-12-01'), f('a', 'flowchart-v4.html', '2026-12-01T00:00'), f('b', 'flowchart.html', '2026-10-01'), f('a', 'other-flow.html', '2026-11-01')]);
    assert.deepEqual(grouped.map(g => [g.project, g.rel, g.versions.length]), [['a', 'flowchart-v4.html', 3], ['a', 'other-flow.html', 1], ['b', 'flowchart.html', 1]]);
    assert.deepEqual(grouped[0].versions.map(v => v.rel), ['flowchart-v4.html', 'flowchart.html', 'flowchart-v2.html'], 'newest first');
});

test('a parent folder leaves out sub-folders that are linked on their own', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-nested-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    for (const rel of ['flow.html', 'child/flow.html', 'child/deep/diagram.svg', 'other/process-flow.html']) { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), 'x'); }
    assert.deepEqual(scanFolder(dir, new Set([path.join(dir, 'child')])).map(f => f.rel).sort(), ['flow.html', 'other/process-flow.html']);
});

test('a folder list answers from its last scan and is read again in the background', async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-stale-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.writeFileSync(path.join(dir, 'order-flow.html'), 'x');
    const db = new Database(':memory:');
    db.exec("CREATE TABLE workspaces(id TEXT); INSERT INTO workspaces VALUES('w'); CREATE TABLE repo_links(id TEXT, workspace TEXT, project TEXT, path TEXT, name TEXT, created TEXT)");
    db.prepare("INSERT INTO repo_links VALUES('r','w','p',?,'repo','')").run(dir);
    const f = flowcharts({ db, ttl: 0 });
    assert.deepEqual(f.list('w').map(x => x.rel), ['order-flow.html']);
    fs.writeFileSync(path.join(dir, 'gate-flow.html'), 'x');
    assert.deepEqual(f.list('w').map(x => x.rel), ['order-flow.html'], 'the last list answers at once');
    await new Promise(r => setTimeout(r, 20));
    assert.deepEqual(f.list('w').map(x => x.rel).sort(), ['gate-flow.html', 'order-flow.html'], 'the new file shows after the quiet re-read');
});

async function studio(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-http-'));
    const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-repo-'));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-flow-outside-'));
    fs.mkdirSync(path.join(repo, 'flows/assets'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'flows/order-flow.html'), '<link rel="stylesheet" href="assets/s.css"><h1>Order request</h1>');
    fs.writeFileSync(path.join(repo, 'flows/assets/s.css'), 'h1{color:blue}');
    fs.writeFileSync(path.join(outside, 'secret-flow.html'), 'secret');
    fs.symlinkSync(path.join(outside, 'secret-flow.html'), path.join(repo, 'flows/escape-flow.html'));
    const port = 41000 + Math.floor(Math.random() * 8000);
    const s = createStudio({ root, port, watch: false, pin: false });
    const listener = await new Promise(resolve => { const l = s.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); s.stop(); for (const d of [root, repo, outside]) fs.rmSync(d, { recursive: true, force: true }); });
    const get = (url, headers = {}) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: url, headers: { Host: `127.0.0.1:${port}`, ...headers } }, res => { let body = ''; res.on('data', c => body += c); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); }).on('error', reject);
    });
    const project = s.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('p1','anne','Orders','', 'In progress', ?) RETURNING id").get(new Date().toISOString());
    s.store.db.prepare("INSERT INTO repo_links(id,workspace,project,path,name,created) VALUES('r1','anne',?,?,'orders',?)").run(project.id, repo, new Date().toISOString());
    const link = (id, sub, name) => {
        s.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('p2','anne','Order flows','', 'In progress', ?)").run(new Date().toISOString());
        s.store.db.prepare("INSERT INTO repo_links(id,workspace,project,path,name,created) VALUES('r2','anne','p2',?,?,?)").run(path.join(repo, sub), name, new Date().toISOString());
    };
    return { get, link };
}

test('flowcharts are listed across workspaces and served sandboxed, never outside their folder', async t => {
    const { get } = await studio(t);
    const list = JSON.parse((await get('/api/all/flowcharts')).body);
    assert.deepEqual(list.map(f => f.rel), ['flows/order-flow.html'], 'the symlink that leaves the folder is not listed');
    assert.equal(list[0].workspace, 'anne');
    const page = await get(list[0].url);
    assert.equal(page.status, 200);
    assert.match(page.body, /Order request/);
    assert.match(page.headers['content-security-policy'], /^sandbox allow-scripts/);
    const css = await get(list[0].url.replace('order-flow.html', 'assets/s.css'), { Origin: 'null' });
    assert.equal(css.status, 200, 'the sandboxed page can load its own styles');
    assert.equal((await get(list[0].url.replace('order-flow.html', 'escape-flow.html'))).status, 404, 'symlinks out of the folder are refused');
    assert.equal((await get(list[0].url.replace('order-flow.html', '..%2F..%2Fetc%2Fhosts'))).status, 404);
    assert.equal((await get(list[0].url.replace(/\/[0-9a-f]{32}\//, '/' + '0'.repeat(32) + '/'))).status, 403, 'a wrong token is refused');
    assert.equal((await get('/api/w/anne/projects/p1/flowcharts')).status, 200);
    const everything = JSON.parse((await get('/api/all')).body);
    assert.ok(everything.workspaces.length >= 2);
    assert.ok(everything.projects.some(p => p.id === 'p1' && p.workspace === 'anne'));
    assert.equal(everything.folders.p1, 1);
});

test('a flowchart in a linked sub-folder is listed once, under the sub-folder, even across projects', async t => {
    const { get, link } = await studio(t);
    link('p1', 'flows', 'flows-only');
    const list = JSON.parse((await get('/api/all/flowcharts')).body);
    assert.deepEqual(list.map(f => [f.repo, f.rel]), [['r2', 'order-flow.html']]);
    assert.equal(list[0].versions.length, 1);
});
