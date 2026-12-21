import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { createStudio } from '../server/app.js';
import { jobEngine, dailyDue, summaryDay, auditLog, approvals, RETRY_MINUTES } from '../server/jobs.js';
import { gitAllowed, git } from '../server/morning.js';
import { morningPull, morningJob, morningPaths, readJSON, waitForInternet } from '../server/morning-pull.js';
import { checkFile } from '../server/migrate.js';

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-jobs-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const at = (d, h, m = 0) => { const x = new Date(d); x.setHours(h, m, 0, 0); return x; };
const settle = () => new Promise(r => setTimeout(r, 20));

/** A bare engine on a real (migrated) database, with a clock the test moves. */
function engine(t, root = tmp(t)) {
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const clock = { now: at(new Date(), 8) };
    const db = studio.store.db;
    const asks = approvals(db, () => clock.now);
    const e = jobEngine({ db, now: () => clock.now, audit: auditLog(db, () => clock.now), asks, settingsFile: path.join(root, 'automations-test.json') });
    return { e, db, clock, asks, root, studio };
}

test('a once-a-day time: due after it, once per day, and skipped when more than 12 hours late', () => {
    const day = new Date();
    assert.equal(dailyDue('09:00', '', at(day, 8, 59)), null);
    assert.equal(dailyDue('09:00', '', at(day, 9, 0)), 'run');
    assert.equal(dailyDue('09:00', '', at(day, 20, 59)), 'run');
    assert.equal(dailyDue('09:00', '', at(day, 21, 1)), 'skip');
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    assert.equal(dailyDue('09:00', key, at(day, 10)), null, 'already done today');
    assert.equal(dailyDue('nope', '', at(day, 10)), null);
});

test('sleeping through the time runs the job once on wake; a day missed by more than 12 hours is recorded as skipped', async t => {
    const { e, db, clock } = engine(t);
    let runs = 0;
    e.register({ id: 'daily', label: 'Daily', due: (j, now) => dailyDue('09:00', j.last_day, now), run: async () => { runs++; return { summary: 'done' }; } });
    clock.now = at(clock.now, 8); e.check(); await settle();
    assert.equal(runs, 0);
    const next = new Date(clock.now); next.setDate(next.getDate() + 1);
    clock.now = at(next, 10, 30); e.check(); await settle();     // the Mac slept through 9:00
    clock.now = at(next, 10, 31); e.check(); await settle();
    assert.equal(runs, 1, 'once, not twice');
    const after = new Date(next); after.setDate(after.getDate() + 1);
    clock.now = at(after, 22); e.check(); await settle();        // 13 hours late
    assert.equal(runs, 1);
    assert.deepEqual(e.runs('daily').map(r => r.status), ['skipped', 'ok']);
    clock.now = at(after, 22, 5); e.check(); await settle();
    assert.equal(e.runs('daily').length, 2, 'the skip is recorded once');
    void db;
});

test('a run cut off when Naveen Studio stopped counts as failed and is retried by the policy', async t => {
    const root = tmp(t);
    const first = engine(t, root);
    first.e.register({ id: 'slow', label: 'Slow job', due: () => null, run: () => new Promise(() => { }) });
    first.e.start('slow').catch(() => { });                  // never finishes: Naveen Studio "stops" here
    t.after(() => first.e.stop());
    await settle();
    assert.equal(first.e.runs('slow')[0].status, 'running');
    // A new start of Naveen Studio on the same database.
    const db = first.db, clock = first.clock;
    const again = jobEngine({ db, now: () => clock.now, audit: auditLog(db), asks: approvals(db), settingsFile: path.join(root, 'automations-test.json') });
    let tries = 0;
    again.register({ id: 'slow', label: 'Slow job', due: () => null, run: async () => { tries++; return { summary: 'finished this time' }; } });
    again.recover();
    const failed = again.runs('slow')[0];
    assert.equal(failed.status, 'failed');
    assert.equal(failed.error, 'Stopped when Naveen Studio stopped');
    again.check(); await settle();
    assert.equal(tries, 0, 'waits for the retry time');
    clock.now = new Date(clock.now.getTime() + RETRY_MINUTES[0] * 60000 + 1000);
    again.check(); await settle();
    assert.equal(tries, 1);
    assert.deepEqual(again.runs('slow').map(r => [r.status, r.attempt]), [['ok', 2], ['failed', 1]]);
});

test('three failures in a row pause the job and put one item in Needs you; resuming clears it', async t => {
    const { e, clock, asks } = engine(t);
    e.register({ id: 'flaky', label: 'Flaky job', due: (j, now) => dailyDue('08:00', j.last_day, now), run: async () => { throw Error('GitHub did not answer'); } });
    clock.now = at(clock.now, 8, 1); e.check(); await settle();
    for (const m of RETRY_MINUTES.slice(0, 2)) { clock.now = new Date(clock.now.getTime() + m * 60000 + 1000); e.check(); await settle(); }
    const job = e.list().find(j => j.id === 'flaky');
    assert.equal(job.paused, true);
    assert.match(job.pausedReason, /Stopped after 3 failed tries: GitHub did not answer/);
    assert.equal(e.runs('flaky').length, 3);
    const open = asks.list();
    assert.equal(open.length, 1);
    assert.equal(open[0].subject, 'Flaky job stopped');
    clock.now = new Date(clock.now.getTime() + 3600e3); e.check(); await settle();
    assert.equal(e.runs('flaky').length, 3, 'a paused job does not run');
    e.setPaused('flaky', false);
    assert.equal(asks.list().length, 0);
    assert.equal(e.list().find(j => j.id === 'flaky').failures, 0);
});

test('Quiet mode stops a running job within 5 seconds and starts nothing new; at most two run at once', async t => {
    const { e, clock } = engine(t);
    const long = ({ signal }) => new Promise((resolve, reject) => { const timer = setTimeout(resolve, 20000); signal.addEventListener('abort', () => { clearTimeout(timer); reject(Error('stopped')); }); });
    let started = 0;
    for (const id of ['a', 'b', 'c']) e.register({ id, label: id, due: () => 'run', run: (ctx) => { started++; return long(ctx); } });
    e.check(); await settle();
    assert.equal(started, 2, 'two at once');
    const t0 = Date.now();
    e.setQuiet(true);
    await Promise.all([e.wait('a'), e.wait('b')]);
    assert.ok(Date.now() - t0 < 5000);
    assert.deepEqual(['a', 'b'].map(id => e.runs(id)[0].status), ['cancelled', 'cancelled']);
    clock.now = new Date(clock.now.getTime() + 60000); e.check(); await settle();
    assert.equal(started, 2, 'nothing starts while quiet');
    await assert.rejects(e.start('c'), /Quiet mode is on/);
    e.setQuiet(false);
});

test('an event can start a job (a report after an agent session ends)', async t => {
    const { e } = engine(t);
    const seen = [];
    e.register({ id: 'after', label: 'After sessions', triggers: ['session.end'], wants: ev => !!ev.workspace, run: async ({ input }) => { seen.push(input.payload.session); return {}; } });
    e.onEvent({ kind: 'session.start', workspace: 'personal', payload: { session: 'x' } });
    e.onEvent({ kind: 'session.end', workspace: '', payload: { session: 'unfiled' } });
    e.onEvent({ kind: 'session.end', workspace: 'personal', payload: { session: 's1' } });
    await settle();
    assert.deepEqual(seen, ['s1']);
});

test('an event that finds its job busy waits its turn instead of being dropped', async t => {
    const { e } = engine(t);
    const gates = [];
    e.register({ id: 'after', label: 'After sessions', triggers: ['session.end'], run: () => new Promise(resolve => gates.push(() => resolve({}))) });
    e.register({ id: 'other', label: 'Other', triggers: ['session.end'], wants: () => false, run: async () => ({}) });
    const end = s => e.onEvent({ kind: 'session.end', workspace: 'personal', payload: { session: s } });
    end('s1'); end('s2'); end('s3');
    await settle();
    assert.equal(gates.length, 1, 'one run of a job at a time');
    assert.equal(e.waiting(), 2, 'the other two wait instead of being dropped');
    gates[0](); await settle();
    assert.equal(gates.length, 2, 'the next one starts when the slot is free');
    gates[1](); await settle(); gates[2](); await settle();
    assert.equal(e.waiting(), 0);
    assert.equal(e.runs('after').length, 3, 'all three sessions got their run');
    e.setQuiet(true); end('s4'); assert.equal(e.waiting(), 0, 'nothing waits in Quiet mode'); e.setQuiet(false);
});

test('the day summary is for a finished day: a night slept through is caught up, and Run now leaves the evening free', async t => {
    const day = new Date(2026, 11, 7);
    assert.equal(summaryDay(at(day, 23, 30)), '2026-12-07');
    assert.equal(summaryDay(at(day, 23, 59)), '2026-12-07');
    assert.equal(summaryDay(at(day, 8, 0)), '2026-12-06', 'before 23:30 the finished day is yesterday');
    assert.equal(summaryDay(at(new Date(2026, 0, 1), 1, 0)), '2025-12-31', 'across a year');
    const root = tmp(t);
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const db = studio.store.db;
    const last = () => db.prepare("SELECT last_day FROM jobs WHERE id='day-summary'").get().last_day;
    const manual = await studio.engine.start('day-summary', { trigger: 'manual' });
    assert.equal(manual.status, 'ok');
    assert.match(manual.summary, /today so far/);
    assert.equal(last(), '', 'Run now does not mark the day done');
    const scheduled = await studio.engine.start('day-summary', { trigger: 'schedule' });
    assert.equal(scheduled.status, 'ok');
    assert.equal(last(), summaryDay(new Date()), 'a scheduled run marks the day it summarised');
});

test('nothing in Naveen Studio can push, commit or rebase; a merge needs the owner’s own press', async t => {
    for (const sub of ['push', 'commit', 'rebase', 'reset', 'clean', 'tag', 'stash', 'checkout', 'branch']) assert.equal(gitAllowed([sub]), false, sub);
    assert.equal(gitAllowed(['merge', '--ff-only', 'abc']), false, 'a job cannot merge');
    assert.equal(gitAllowed(['merge', '--ff-only', 'abc'], { owner: true }), true);
    assert.equal(gitAllowed(['push'], { owner: true }), false, 'not even for the owner');
    for (const ok of [['fetch', 'origin'], ['rev-parse', 'HEAD'], ['status', '--porcelain=v1'], ['config', 'user.email'], ['config', '--get', 'x']]) assert.equal(gitAllowed(ok), true, ok.join(' '));
    assert.equal(gitAllowed(['config', 'user.email', 'me@x']), false, 'config is read, never written');
    const dir = tmp(t);
    execFileSync('git', ['init', '-q', dir]);
    const r = await git(dir, ['commit', '--allow-empty', '-m', 'x']);
    assert.equal(r.refused, true);
    assert.equal(execFileSync('git', ['-C', dir, 'rev-list', '--all', '--count'], { encoding: 'utf8' }).trim(), '0', 'no commit was made');
});

test('the morning check waits for the internet: no check and no text while it is down, one text once it is back', async t => {
    const root = tmp(t);
    fs.mkdirSync(path.join(root, 'system/configurations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'system/configurations/morning.json'), JSON.stringify({ enabled: true, time: '08:30', phone: '+911234567890' }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    // Down for the first three checks, then back: one text, after the wait.
    let calls = 0;
    const texts = [];
    const back = await morningJob({ root, db: studio.store.db, story: async () => null, now: new Date(), everyMs: 1, tries: 10, online: async () => ++calls > 3, send: async (to, text) => { texts.push(text); } });
    assert.match(back.summary, /text sent/);
    assert.equal(texts.length, 1);
    assert.ok(calls >= 4, 'it waited for the internet');
    // Down the whole time: no check, no text, the day still counts as done, and the reason is kept.
    fs.rmSync(morningPaths(root).agent, { force: true });
    const down = await morningJob({ root, db: studio.store.db, now: new Date(), everyMs: 1, tries: 5, online: async () => false, send: async () => { throw new Error('must not send'); } });
    assert.match(down.summary, /No internet .* no check and no text/);
    const agent = readJSON(morningPaths(root).agent, {});
    assert.ok(agent.lastScheduledDay, 'the day is marked, so it does not run again and again');
    assert.equal(agent.lastSend.ok, false);
    // Stopping (quiet mode) ends the wait at once.
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 20);
    const started = Date.now();
    assert.equal(await waitForInternet({ online: async () => false, everyMs: 60000, tries: 180, signal: stop.signal }), false);
    assert.ok(Date.now() - started < 5000, 'the wait ends when stopped');
});

test('the morning check as a job: one text with the report, the day marked first; the separate timer can come back', async t => {
    const root = tmp(t);
    fs.mkdirSync(path.join(root, 'system/configurations'), { recursive: true });
    fs.writeFileSync(path.join(root, 'system/configurations/morning.json'), JSON.stringify({ enabled: true, time: '08:30', phone: '+911234567890' }));
    const studio = createStudio({ root, watch: false });
    t.after(() => studio.stop());
    const texts = [];
    const r = await morningJob({ root, db: studio.store.db, story: async () => null, now: new Date(), online: async () => true, send: async (to, text) => { texts.push([to, text]); } });
    assert.match(r.summary, /0 folders checked · nothing to decide · text sent/);
    assert.equal(texts.length, 1);
    assert.equal(texts[0][0], '+911234567890');
    assert.match(texts[0][1], /^☀️ Morning Pull · \w{3} \d{1,2} \w{3}: no new updates on GitHub since the last check\.$/);
    assert.ok(readJSON(morningPaths(root).agent, {}).lastScheduledDay, 'the day is marked');
    // While the engine runs it, saving settings removes the separate timer; turning the engine off brings it back.
    let installed = true;
    const agent = { installed: () => installed, install: async () => { installed = true; }, uninstall: async () => { installed = false; }, kick: async () => { } };
    let engineOn = true;
    const m = morningPull({ root, db: studio.store.db, codeRoot: root, agent, engine: () => engineOn });
    await m.update({ time: '08:45' });
    assert.equal(installed, false);
    assert.equal(m.status().settings.installed, true, 'shown as on: the engine runs it');
    engineOn = false;
    assert.equal(await m.fallbackTimer(), true);
    assert.equal(installed, true);
});

test('Automations over HTTP: every job, pause and resume, run the backup now, Quiet mode', async t => {
    const root = tmp(t);
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    const list = (await request('GET', '/api/automations')).body;
    assert.deepEqual(list.jobs.map(j => j.id), ['morning', 'evening-update', 'backup', 'day-summary', 'session-report', 'memory-suggestions', 'weekly-summary', 'skill-proposals', 'knowledge-index', 'brief-focus', 'brief-design', 'brief-blockers', 'brief-wrap', 'brief-week']);
    assert.equal(list.quiet, false);
    for (const id of ['brief-focus','brief-design','brief-blockers','brief-wrap','brief-week']) {
        await request('POST','/api/automations/'+id+'/run');
        await studio.engine.wait(id);
        const run=(await request('GET','/api/automations/'+id+'/runs')).body[0];
        assert.equal(run.status,'ok',run.error);
    }
    const ask=async (w,question)=>(await request('POST','/api/w/'+w+'/ask',{question})).body.answer;
    studio.store.db.prepare("UPDATE local_briefs SET body='Team-only note' WHERE workspace='professional'").run();
    assert.match(await ask('professional','Saved briefs'),/Team-only note/);
    assert.match(await ask('professional','Saved briefs today'),/Morning focus/);
    assert.match(await ask('professional','Saved briefs yesterday'),/No saved briefs for/);
    assert.match(await ask('professional','Pending decisions yesterday'),/current tasks only/);
    assert.doesNotMatch(await ask('personal','Saved briefs'),/Team-only note/);
    for(const question of ['ATLAS','Quality agent','Design review','Decision tracker']) assert.ok(await ask('personal',question));
    assert.equal((await request('POST', '/api/automations/session-report/run')).status, 400, 'event-only jobs have no Run now');
    await request('POST', '/api/automations/backup/run');
    await studio.engine.wait('backup');
    const runs = (await request('GET', '/api/automations/backup/runs')).body;
    assert.equal(runs[0].status, 'ok', runs[0].error);
    const copy = fs.readdirSync(path.join(root, 'backups')).find(n => n.startsWith('auto-'));
    assert.equal(checkFile(path.join(root, 'backups', copy, 'studio.sqlite')), 'ok');
    assert.equal((await request('POST', '/api/automations/backup/pause', { paused: true })).body.jobs.find(j => j.id === 'backup').paused, true);
    assert.equal((await request('POST', '/api/automations/backup/pause', { paused: false })).body.jobs.find(j => j.id === 'backup').paused, false);
    assert.equal((await request('POST', '/api/automations/quiet', { quiet: true })).body.quiet, true);
    assert.equal((await request('POST', '/api/automations/backup/run')).status, 409);
    await request('POST', '/api/automations/quiet', { quiet: false });
    const audit = studio.store.db.prepare('SELECT action FROM audit_log ORDER BY id').all().map(a => a.action);
    assert.deepEqual(audit, [...Array(6).fill('ran a job now'), 'paused a job', 'resumed a job', 'turned Quiet mode on', 'turned Quiet mode off']);
    assert.deepEqual((await request('GET', '/api/approvals')).body, []);
});
