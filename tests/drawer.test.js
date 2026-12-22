import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStore } from '../server/store.js';
import { projectManagement } from '../server/projects.js';
import { drawerManagement, cleanReport, headline } from '../server/drawer.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]).toString('base64');
function fixture(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-drawer-test-'));
    const store = createStore(root);
    const pm = projectManagement(store);
    const drawer = drawerManagement(store, pm, { inboxDir: path.join(root, 'inbox') });
    t.after(() => { store.db.close(); fs.rmSync(root, { recursive: true, force: true }); });
    return { root, store, pm, drawer };
}
const report = (extra = {}) => ({
    repo: { path: '/Users/someone/Projects/aurora', name: 'aurora' }, source: 'close-session', summary: 'Shipped the hero',
    version: '1.0.0', kind: 'Web', tech: ['React', 'Cloudflare'],
    git: { branch: 'main', head: 'a'.repeat(40), remote: 'https://github.com/acme/aurora', dirty: 0, unpushed: 2, commits: [{ hash: 'a'.repeat(40), date: new Date().toISOString(), subject: 'Hero' }] },
    deploys: [{ provider: 'cloudflare', environment: 'production', label: 'aurora', url: 'https://aurora.pages.dev', ref: 'abc', created: '2026-11-26T10:00:00Z', key: 'cf:1' }],
    docs: [{ name: 'README.md', content: '# Aurora' }],
    ...extra
});

test('reports from unlinked folders wait in the inbox until the user files them', t => {
    const { drawer, store } = fixture(t);
    const first = drawer.ingest(report());
    assert.equal(first.status, 'inbox');
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM snapshots').get().n, 0);
    assert.equal(drawer.inbox().length, 1);
    const again = drawer.ingest(report({ summary: 'Newer' }));
    assert.equal(again.id, first.id, 'a second report from the same folder replaces the waiting one');
    const filed = drawer.assign(first.id, 'personal', { name: 'Aurora' });
    assert.equal(drawer.inbox().length, 0);
    const page = drawer.projectDrawer('personal', filed.project);
    assert.equal(page.snapshots[0].summary, 'Newer');
    assert.equal(page.repos[0].path, '/Users/someone/Projects/aurora');
    const linked = drawer.ingest(report({ summary: 'Day two' }));
    assert.equal(linked.status, 'linked');
    assert.equal(linked.project, 'Aurora');
    assert.equal(drawer.projectDrawer('personal', filed.project).snapshots.length, 2);
});

test('linked reports stay inside their workspace', t => {
    const { drawer, pm } = fixture(t);
    const p = pm.saveProject('professional', { name: 'Client site' });
    drawer.assign(drawer.ingest(report()).id, 'professional', { project: p.id });
    assert.throws(() => drawer.projectDrawer('personal', p.id), /not found/);
    assert.equal(drawer.summaries('personal').length, 0);
    assert.equal(drawer.summaries('professional').length, 1);
    assert.throws(() => drawer.assign('missing', 'personal', {}), /not found/);
    const waiting = drawer.ingest(report({ repo: { path: '/Users/someone/Projects/other' } }));
    assert.throws(() => drawer.assign(waiting.id, 'anne', { project: p.id }), /not found/, 'a project from another workspace cannot be chosen');
    assert.equal(drawer.inbox().length, 1, 'the report keeps waiting');
});

test('deploys, docs and commits are de-duplicated across reports', t => {
    const { drawer } = fixture(t);
    const { project } = drawer.assign(drawer.ingest(report()).id, 'personal', {});
    drawer.ingest(report({ docs: [{ name: 'README.md', content: '# Aurora' }, { name: 'docs/plan.md', content: 'Plan' }] }));
    drawer.ingest(report({ docs: [{ name: 'README.md', content: '# Aurora v2' }] }));
    const page = drawer.projectDrawer('personal', project);
    assert.equal(page.deploys.length, 1);
    assert.deepEqual(page.docs.map(d => [d.name, d.versions]), [['docs/plan.md', 1], ['README.md', 2]]);
    assert.equal(page.snapshots[0].commits.length, 0, 'commits already reported are not repeated');
    assert.equal(page.snapshots.at(-1).commits.length, 1);
    assert.equal(drawer.summaries('personal')[0].live, 'https://aurora.pages.dev/');
});

test('invalid reports are rejected before anything is stored', t => {
    const { drawer, store } = fixture(t);
    assert.throws(() => cleanReport(report({ repo: { path: 'relative/path' } })), /folder path/);
    assert.throws(() => cleanReport(report({ deploys: [{ environment: 'production', url: 'javascript:alert(1)' }] })), /deploy link/);
    assert.throws(() => cleanReport(report({ docs: [{ name: '../../etc/passwd.md', content: 'x' }] })), /document name/);
    assert.equal(cleanReport(report({ docs: [{ name: 'research/2026/interviews/Notes & ideas.md', content: 'x' }] })).report.docs[0].name, 'research/2026/interviews/Notes & ideas.md', 'notes at any depth, with any normal characters');
    for (const name of ['/etc/hosts.md', 'a//b.md', 'a\\b.md']) assert.throws(() => cleanReport(report({ docs: [{ name, content: 'x' }] })), /document name/);
    assert.throws(() => cleanReport(report({ git: { head: 'not-a-hash' } })), /commit/);
    assert.throws(() => cleanReport(report({ screenshot: { type: 'jpg', data: Buffer.from('<svg/>').toString('base64') } })), /screenshot/);
    assert.equal(cleanReport(report({ git: { remote: 'https://user:secret@github.com/acme/aurora' } })).report.git.remote, 'https://github.com/acme/aurora');
    assert.throws(() => drawer.ingest(null), /Invalid report/);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM inbox').get().n, 0);
});

test('screenshots move from the inbox into the workspace and are served by safe name only', t => {
    const { drawer, store } = fixture(t);
    const waiting = drawer.ingest(report({ screenshot: { type: 'jpg', data: JPEG } }));
    const { project } = drawer.assign(waiting.id, 'personal', {});
    const shot = drawer.summaries('personal')[0].screenshot;
    assert.match(shot, /^[0-9a-f-]{36}\.jpg$/);
    assert.ok(fs.existsSync(drawer.asset('personal', shot)));
    assert.throws(() => drawer.asset('personal', '../../system/studio.sqlite'), /Not found/);
    assert.throws(() => drawer.asset('anne', shot), /Not found/);
    assert.equal(fs.readdirSync(path.join(path.dirname(store.directory('personal')), '..', 'inbox')).length, 0);
    assert.ok(project);
});

test('manual links can be added and removed; reported links cannot be removed', t => {
    const { drawer } = fixture(t);
    const { project } = drawer.assign(drawer.ingest(report()).id, 'personal', {});
    const link = drawer.addLink('personal', project, { label: 'Staging', url: 'https://staging.example.com', environment: 'preview' });
    assert.throws(() => drawer.addLink('personal', project, { url: 'file:///etc/passwd' }), /Invalid/);
    const reported = drawer.projectDrawer('personal', project).deploys.find(d => d.provider === 'cloudflare');
    assert.throws(() => drawer.removeLink('personal', project, reported.id), /not found/);
    drawer.removeLink('personal', project, link.id);
    assert.equal(drawer.projectDrawer('personal', project).deploys.length, 1);
});

test('unlinking a folder sends its next report back to the inbox', t => {
    const { drawer } = fixture(t);
    const { project } = drawer.assign(drawer.ingest(report()).id, 'personal', {});
    const [repo] = drawer.repos('personal');
    assert.throws(() => drawer.unlink('anne', repo.id), /not found/);
    drawer.unlink('personal', repo.id);
    assert.equal(drawer.ingest(report()).status, 'inbox');
    assert.equal(drawer.projectDrawer('personal', project).snapshots.length, 1, 'past reports stay');
});

test('git health adds up every linked folder of a project', t => {
    const { drawer } = fixture(t);
    const web = report({ repo: { path: '/Users/someone/admin-web' }, git: { branch: 'web', dirty: 11, unpushed: 2 } });
    const tablet = report({ repo: { path: '/Users/someone/admin-tablet' }, git: { branch: 'tablet', dirty: 0, unpushed: null } });
    const { project } = drawer.assign(drawer.ingest(web).id, 'personal', { name: 'Admin' });
    drawer.assign(drawer.ingest(tablet).id, 'personal', { project });
    const [summary] = drawer.summaries('personal');
    assert.equal(drawer.summaries('personal').length, 1, 'one summary per project, even for reports in the same millisecond');
    assert.equal(summary.dirty, 11, 'but the web folder’s uncommitted files still count');
    assert.equal(summary.unpushed, 2);
});

test('a screenshot keeps the address it was taken from, through the inbox', t => {
    const { drawer } = fixture(t);
    const waiting = drawer.ingest(report({ screenshot: { type: 'jpg', data: JPEG, url: 'https://module.example.com' } }));
    const { project } = drawer.assign(waiting.id, 'personal', {});
    assert.equal(drawer.projectDrawer('personal', project).snapshots[0].screenshot_url, 'https://module.example.com/');
    assert.throws(() => cleanReport(report({ screenshot: { type: 'jpg', data: JPEG, url: 'javascript:x' } })), /screenshot link/);
});

test('Home day folders: reports grouped by local day, a short headline, up to three screenshots; the reader gets each summary once', t => {
    const { drawer, store } = fixture(t);
    const filed = drawer.assign(drawer.ingest(report()).id, 'personal', { name: 'Aurora' });
    const add = (created, summary, screenshot = '', commits = [{hash:'abcdef12',date:created,subject:summary}]) => store.db.prepare(`INSERT INTO snapshots(id, workspace, project, created, source, summary, screenshot, commits) VALUES(?,?,?,?,?,?,?,?)`)
        .run(created + summary.length, 'personal', filed.project, created, 'close-session', summary, screenshot, JSON.stringify(commits));
    store.db.prepare('DELETE FROM snapshots').run();
    add('2026-12-07T12:00:00.000Z', 'Voices work on the live app: the model is in place.', 'a.jpg');
    add('2026-12-08T09:00:00.000Z', 'Small fix.', 'b.jpg');
    add('2026-12-08T10:00:00.000Z', 'Intelligence first: audited the Studio against the new brief and fixed the foundation.', 'c.jpg');
    add('2026-12-08T11:00:00.000Z', 'Small fix.', 'c.jpg');
    add('2026-12-09T10:00:00.000Z', '', '', []);   // local edits only: no words, no commits
    add('2026-12-10T10:00:00.000Z', '');           // a commit but no words: a report, but nothing for the reader
    assert.deepEqual(drawer.day('personal','2026-12-09'), []);
    const days = drawer.days('personal');
    const local = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    assert.deepEqual(days.map(d => d.day), [local('2026-12-08T10:00:00.000Z'), local('2026-12-07T12:00:00.000Z')]);
    assert.equal(days[0].headline, 'Intelligence first', 'the longest summary of the day, cut at its colon');
    assert.deepEqual(days[0].shots, ['c.jpg', 'b.jpg'], 'newest first, each screenshot once');
    assert.equal(days[0].reports, 2, 'the same number the reader shows (Small fix. twice is one)');
    const one = drawer.day('personal', days[0].day);
    assert.deepEqual(one.map(r => r.summary), ['Small fix.', 'Intelligence first: audited the Studio against the new brief and fixed the foundation.']);
    assert.throws(() => drawer.day('personal', '8 Dec'), /YYYY-MM-DD/);
    assert.equal(headline('Redesigned the Spaces panel as direction B (four big tiles). More.'), 'Redesigned the Spaces panel as direction B');
    assert.equal(headline(''), '');
    assert.ok(headline('word '.repeat(40)).length <= 52);
});

test('snapshots with no words and no commits keep their files but are not reports; written reports always count', t => {
    const {store,drawer} = fixture(t);
    const queued = drawer.ingest(report({git:{branch:'main',dirty:2,commits:[]}, summary:''}));
    assert.equal(drawer.inbox().length, 1, 'a new folder can always be filed');
    const {project} = drawer.assign(queued.id,'personal',{name:'Local only'});
    const page=drawer.projectDrawer('personal',project);
    assert.deepEqual(page.snapshots,[]);
    assert.equal(page.resources[0].dirty,2);
    assert.equal(drawer.summaries('personal')[0].reported,'');
    assert.deepEqual(drawer.activity('personal').reports,[]);
    assert.deepEqual(drawer.days('personal'),[]);
    // A second report the same day has no new commits (they were counted already), but its words still count.
    drawer.ingest(report({git:{branch:'main',dirty:0,commits:[]}, summary:'Wrote the evening notes'}));
    assert.deepEqual(drawer.projectDrawer('personal',project).snapshots.map(s => s.summary), ['Wrote the evening notes']);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM snapshots').get().n, 2);
});
