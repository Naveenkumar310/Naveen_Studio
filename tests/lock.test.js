import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createStudio } from '../server/app.js';
import { pinLock } from '../server/lock.js';

async function server(t, options = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-lock-test-'));
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false, ...options });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); fs.rmSync(root, { recursive: true, force: true }); });
    let cookie = '';
    const request = (method, url, { body, headers = {}, keep = true } = {}) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(cookie && keep ? { Cookie: cookie } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
            const set = res.headers['set-cookie']?.[0];
            if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null, setCookie: set }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    return { root, studio, request, forget: () => { cookie = ''; } };
}

test('nothing is locked until a PIN is set; then every API call needs it', async t => {
    const { request, forget, root } = await server(t);
    assert.deepEqual((await request('GET', '/api/lock')).body, { required: true, configured: false, unlocked: true, wait: 0, autoLock: 15, length: 0 });
    assert.equal((await request('GET', '/api/w/personal/state')).status, 200);
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '12' } })).status, 400, 'too short');
    const set = await request('POST', '/api/lock/setup', { body: { pin: '482915' } });
    assert.equal(set.status, 200);
    assert.match(set.setCookie, /HttpOnly; SameSite=Strict/);
    assert.equal((await request('GET', '/api/w/personal/state')).status, 200, 'setting the PIN unlocks this browser');
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '111111' } })).status, 409, 'cannot be replaced without the old PIN');
    const saved = fs.readFileSync(path.join(root, 'system/configurations/lock.json'), 'utf8');
    assert.ok(!saved.includes('482915'), 'only a hash is stored');
    assert.equal(fs.statSync(path.join(root, 'system/configurations/lock.json')).mode & 0o777, 0o600);

    forget();
    for (const url of ['/api/w/personal/state', '/api/morning', '/api/memory', '/api/workspaces']) {
        const r = await request('GET', url);
        assert.equal(r.status, 401, url);
        assert.equal(r.body.locked, true);
    }
    assert.equal((await request('GET', '/api/health')).status, 200, 'the launcher can still see that Studio runs');
    assert.equal((await request('POST', '/api/lock/unlock', { body: { pin: '000000' } })).status, 401);
    assert.equal((await request('POST', '/api/lock/unlock', { body: { pin: '482915' } })).status, 200);
    assert.equal((await request('GET', '/api/w/personal/state')).status, 200);
    await request('POST', '/api/lock/lock');
    assert.equal((await request('GET', '/api/w/personal/state')).status, 401, 'Lock now ends the session');
});

test('reports from project folders still arrive while Studio is locked', async t => {
    const { request, studio, forget } = await server(t);
    await request('POST', '/api/lock/setup', { body: { pin: '4829' } });
    forget();
    const r = await request('POST', '/api/ingest', { body: { repo: { path: '/Users/x/site', name: 'site' }, git: { branch: 'main' } }, headers: { Authorization: `Bearer ${studio.key}` } });
    assert.equal(r.status, 200);
});

test('changing the PIN needs the current one and signs out other sessions', async t => {
    const { request, forget } = await server(t);
    await request('POST', '/api/lock/setup', { body: { pin: '4829' } });
    assert.equal((await request('POST', '/api/lock/change', { body: { current: '1111', pin: '5555' } })).status, 400);
    assert.equal((await request('POST', '/api/lock/change', { body: { current: '4829', pin: '5555' } })).status, 200);
    assert.equal((await request('GET', '/api/morning')).status, 200, 'this session continues');
    forget();
    assert.equal((await request('POST', '/api/lock/unlock', { body: { pin: '4829' } })).status, 401);
    assert.equal((await request('POST', '/api/lock/unlock', { body: { pin: '5555' } })).status, 200);
});

test('the lock can be switched off for test copies only', async t => {
    const { request } = await server(t, { pin: false });
    assert.equal((await request('GET', '/api/lock')).body.required, false);
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '4829' } })).status, 400);
});

test('wrong tries: five free, then a growing wait that survives a restart', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-lock-unit-'));
    const file = path.join(dir, 'lock.json');
    let clock = 1_000_000;
    const lock = pinLock({ file, now: () => clock });
    lock.setup('4829');
    for (let i = 0; i < 4; i++) assert.throws(() => lock.unlock('0000'), e => e.status === 401 && e.wait === 0);
    assert.throws(() => lock.unlock('0000'), e => e.status === 401 && e.wait === 30);
    assert.throws(() => lock.unlock('4829'), e => e.status === 429, 'even the right PIN waits');
    const again = pinLock({ file, now: () => clock });
    assert.throws(() => again.unlock('4829'), e => e.status === 429, 'restarting does not reset the wait');
    clock += 31000;
    assert.ok(again.unlock('4829'));
    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).failures, 0);
    fs.rmSync(dir, { recursive: true, force: true });
});

test('a session ends after a few idle minutes and after 12 hours', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-lock-unit-'));
    let clock = 1_000_000;
    const lock = pinLock({ file: path.join(dir, 'lock.json'), now: () => clock });
    const token = lock.setup('4829');
    const req = { headers: { cookie: `studio_session=${token}` } };
    clock += 2 * 60000; assert.ok(lock.allowed(req), 'the open app keeps it alive');
    clock += 4 * 60000; assert.ok(!lock.allowed(req), 'closed tab or sleeping Mac: locked');
    const t2 = lock.unlock('4829');
    const req2 = { headers: { cookie: `studio_session=${t2}` } };
    for (let i = 0; i < 12 * 30; i++) { clock += 2 * 60000; lock.allowed(req2); }
    clock += 60000;
    assert.ok(!lock.allowed(req2), 'never longer than 12 hours');
    fs.rmSync(dir, { recursive: true, force: true });
});

test('the lock screen learns the PIN length, so a full PIN opens without OK', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-lock-length-'));
    try {
        const file = path.join(dir, 'lock.json');
        const a = pinLock({ file });
        a.setup('4826');
        assert.equal(a.status({ headers: {} }).length, 4, 'kept when the PIN is set');
        // A PIN saved before the length was kept: unknown until its first right entry.
        const saved = JSON.parse(fs.readFileSync(file, 'utf8')); delete saved.length; fs.writeFileSync(file, JSON.stringify(saved));
        const b = pinLock({ file });
        assert.equal(b.status({ headers: {} }).length, 0);
        assert.throws(() => b.unlock('1111'));
        assert.equal(b.status({ headers: {} }).length, 0, 'a wrong PIN teaches nothing');
        b.unlock('4826');
        assert.equal(b.status({ headers: {} }).length, 4);
        assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).length, 4);
        assert.equal(pinLock({ file, disabled: true }).status({ headers: {} }).length, 0, 'nothing shown when the lock is off');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
