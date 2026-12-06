import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createStudio } from '../server/app.js';
import { corePlist, coreService } from '../server/mac.js';
import { applyPendingRestore, lastRestore } from '../server/restore.js';

test('Start at login: the job keeps Naveen Studio running and says it is the service', () => {
    const plist = corePlist({ node: '/opt/node/bin/node', codeRoot: '/Users/a b/Naveen Studio', root: '/Users/a b/Naveen Studio', port: 4310, log: '/tmp/core.log' });
    assert.match(plist, /<key>Label<\/key><string>local\.mystudio\.core<\/string>/);
    assert.match(plist, /<string>\/Users\/a b\/Naveen Studio\/server\/index\.js<\/string>/);
    assert.match(plist, /<key>KeepAlive<\/key><true\/>/);
    assert.match(plist, /<key>ThrottleInterval<\/key><integer>5<\/integer>/);
    assert.match(plist, /<key>STUDIO_SERVICE<\/key><string>1<\/string>/);
    assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);
});

test('turning Start at login off removes the file before stopping the job (the job may be this process)', async t => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-core-'));
    t.after(() => fs.rmSync(home, { recursive: true, force: true }));
    const seen = [];
    let core;
    const exec = async (file, args) => { seen.push([args[0], core?.installed()]); return { ok: true, stdout: '', stderr: '' }; };
    core = coreService({ root: home, codeRoot: home, home, uid: 501, exec, pause: async () => { }, managed: false });
    await core.install();
    assert.equal(core.installed(), true);
    seen.length = 0;
    await core.uninstall();
    assert.deepEqual(seen, [['bootout', false]], 'the file was already gone when bootout ran');
});

async function server(t, service) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-svc-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const port = 41000 + Math.floor(Math.random() * 8000);
    let exited = 0;
    const studio = createStudio({ root, port, watch: false, service, exit: () => { exited++; } });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    return { root, studio, request, exited: () => exited };
}
const fakeService = managed => {
    let on = managed;
    return { managed, installed: () => on, install: async () => { on = true; }, uninstall: async () => { on = false; }, restart: async () => { } };
};

test('without Start at login, Settings shows the restore command instead of a button', async t => {
    const { request } = await server(t, fakeService(false));
    assert.deepEqual((await request('GET', '/api/service')).body, { installed: false, managed: false });
    const made = (await request('POST', '/api/backup', {})).body.path;
    const r = await request('POST', `/api/backups/${path.basename(made)}/restore`, {});
    assert.equal(r.status, 409);
    assert.match(r.body.error, /Start at login/);
    assert.equal((await request('POST', '/api/service', { enabled: true })).body.installed, true);
});

test('one-click restore: checked, requested, Naveen Studio restarts, and the new start puts the backup back', async t => {
    const { root, studio, request, exited } = await server(t, fakeService(true));
    const listing = await request('GET', '/api/backups');
    assert.equal(listing.body.canRestore, true);
    studio.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('a','personal','Kept','','Planned',?)").run(new Date().toISOString());
    const made = path.basename((await request('POST', '/api/backup', {})).body.path);
    studio.store.db.prepare("INSERT INTO projects(id,workspace,name,description,status,created) VALUES('b','personal','Later','','Planned',?)").run(new Date().toISOString());
    for (const bad of ['..', '.hidden', 'missing']) assert.equal((await request('POST', `/api/backups/${bad}/restore`, {})).status, 400, bad);
    const r = await request('POST', `/api/backups/${made}/restore`, {});
    assert.deepEqual(r.body, { ok: true, restarting: true });
    await new Promise(res => setTimeout(res, 400));
    assert.equal(exited(), 1, 'the service ends itself so launchd starts it again');
    studio.stop();
    const result = applyPendingRestore(root);
    assert.equal(result.ok, true);
    assert.equal(result.restored, made);
    assert.equal(applyPendingRestore(root), null, 'a request is applied once');
    assert.deepEqual(lastRestore(root), result);
    const again = createStudio({ root, watch: false });
    t.after(() => again.stop());
    assert.deepEqual(again.store.db.prepare('SELECT name FROM projects').all().map(p => p.name), ['Kept']);
});
