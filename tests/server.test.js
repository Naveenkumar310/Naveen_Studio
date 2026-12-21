import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createStudio } from '../server/app.js';

// Starts the real HTTP app on a spare loopback port with temporary data.
async function server(t) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-http-test-'));
    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); fs.rmSync(root, { recursive: true, force: true }); });
    const request = (method, url, { body, headers = {} } = {}) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
            let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: text ? JSON.parse(text) : null, cookie: String(res.headers['set-cookie'] || '') }));
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    return { root, port, studio, request };
}
const report = { repo: { path: '/Users/someone/site', name: 'site' }, summary: 'Day one', git: { branch: 'main' }, deploys: [], docs: [] };

test('requests addressed to another hostname are refused (DNS rebinding)', async t => {
    const { request, port } = await server(t);
    assert.equal((await request('GET', '/api/w/personal/state')).status, 200);
    assert.equal((await request('GET', '/api/w/personal/state', { headers: { Host: `attacker.example:${port}` } })).status, 421);
    assert.equal((await request('GET', '/api/w/personal/state', { headers: { Host: '127.0.0.1:5173' } })).status, 200, 'the Vite proxy keeps the UI host');
});

test('browser origins other than the local UI cannot write', async t => {
    const { request } = await server(t);
    const denied = await request('POST', '/api/workspaces', { body: { name: 'x' }, headers: { Origin: 'https://evil.example' } });
    assert.equal(denied.status, 403);
    const allowed = await request('POST', '/api/w/personal/projects', { body: { name: 'Mine' }, headers: { Origin: 'http://127.0.0.1:5173' } });
    assert.equal(allowed.status, 200);
});

test('reports need the local key and are refused from browsers', async t => {
    const { request, studio } = await server(t);
    assert.equal((await request('POST', '/api/ingest', { body: report })).status, 401);
    assert.equal((await request('POST', '/api/ingest', { body: report, headers: { Authorization: 'Bearer ' + '0'.repeat(64) } })).status, 401);
    assert.equal((await request('POST', '/api/ingest', { body: report, headers: { Authorization: `Bearer ${studio.key}`, Origin: 'http://127.0.0.1:5173' } })).status, 403);
    const ok = await request('POST', '/api/ingest', { body: report, headers: { Authorization: `Bearer ${studio.key}` } });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.status, 'inbox');
    const bad = await request('POST', '/api/ingest', { body: { ...report, repo: { path: 'relative' } }, headers: { Authorization: `Bearer ${studio.key}` } });
    assert.equal(bad.status, 400);
});

test('the report key file is private to the user', async t => {
    const { root } = await server(t);
    const mode = fs.statSync(path.join(root, 'system/configurations/ingest-token')).mode & 0o777;
    assert.equal(mode, 0o600);
});

test('saving over an outside change returns 409 instead of overwriting', async t => {
    const { request } = await server(t);
    const doc = (await request('POST', '/api/w/personal/documents', { body: { title: 'Plan', content: 'v1' } })).body;
    const first = await request('POST', '/api/w/personal/documents', { body: { ...doc, content: 'mine', approved: true } });
    assert.equal(first.status, 200);
    const stale = await request('POST', '/api/w/personal/documents', { body: { ...doc, content: 'stale tab', approved: true } });
    assert.equal(stale.status, 409);
    const current = (await request('GET', '/api/w/personal/state')).body.documents[0];
    assert.equal(current.content, 'mine');
});

test('outbox reports are imported when the service starts', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-outbox-test-'));
    fs.mkdirSync(path.join(root, 'system/outbox'), { recursive: true });
    fs.writeFileSync(path.join(root, 'system/outbox/a.json'), JSON.stringify({...report, git:{branch:'main',commits:[{hash:'a'.repeat(40),date:new Date().toISOString(),subject:'Day one'}]}}));
    fs.writeFileSync(path.join(root, 'system/outbox/b.json'), '{not json');
    const studio = createStudio({ root, port: 41999, watch: false });
    t.after(() => { studio.stop(); fs.rmSync(root, { recursive: true, force: true }); });
    assert.equal(studio.drawer.inbox().length, 1);
    assert.deepEqual(fs.readdirSync(path.join(root, 'system/outbox')).sort(), ['b.json.rejected']);
});

test('unknown API paths return JSON 404s', async t => {
    const { request } = await server(t);
    const r = await request('GET', '/api/nope');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Not found');
});

test('the app is served from the service address and any page path reloads it', async t => {
    const { request, port } = await server(t);
    const raw = (path, host = `127.0.0.1:${port}`) => new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path, headers: { Host: host } }, res => { let body = ''; res.on('data', c => body += c); res.on('end', () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', body })); }).on('error', reject);
    });
    const home = await raw('/');
    const deep = await raw('/projects/anything');
    assert.ok([200, 503].includes(home.status), 'built app, or a plain message asking to build it');
    assert.equal(deep.status, home.status);
    if (home.status === 200) assert.match(home.type, /html/);
    assert.equal((await raw('/', 'attacker.example')).status, 421, 'the host check still applies to the app');
    assert.equal((await request('GET', '/api/nope')).status, 404, 'API paths keep JSON 404s');
});

test('phone access: only the shared tunnel address, only with a PIN, never report ingest', async t => {
    const { root, request } = await server(t);
    const tunnel = { Host: 'quiet-river-1234.trycloudflare.com', 'CF-Ray': 'abc', Origin: 'https://quiet-river-1234.trycloudflare.com' };
    assert.equal((await request('GET', '/api/lock', { headers: tunnel })).status, 403, 'no tunnel address shared yet');
    fs.writeFileSync(path.join(root, 'system/configurations/remote-origin'), 'https://quiet-river-1234.trycloudflare.com\n');
    const noPin = await request('GET', '/api/lock', { headers: tunnel });
    assert.equal(noPin.status, 403);
    assert.match(noPin.body.error, /PIN/);
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '4826' }, headers: tunnel })).status, 403, 'a PIN cannot be set from the phone');
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '4826' } })).status, 200);
    assert.equal((await request('GET', '/api/lock', { headers: tunnel })).status, 200);
    assert.equal((await request('GET', '/api/w/personal/state', { headers: tunnel })).status, 401, 'still locked until the PIN is entered');
    const open = await request('POST', '/api/lock/unlock', { body: { pin: '4826' }, headers: tunnel });
    assert.equal(open.status, 200);
    assert.match(open.cookie, /; Secure/);
    assert.equal((await request('GET', '/api/lock', { headers: { ...tunnel, Origin: 'https://evil.trycloudflare.com' } })).status, 403, 'other origins are refused');
    assert.equal((await request('GET', '/api/lock', { headers: { ...tunnel, Host: 'other-name.trycloudflare.com', 'CF-Ray': '' } })).status, 421, 'another hostname is refused');
    assert.equal((await request('POST', '/api/ingest', { body: report, headers: { Host: tunnel.Host, 'CF-Ray': 'abc', Authorization: 'Bearer x' } })).status, 403, 'reports only from this Mac');
    fs.rmSync(path.join(root, 'system/configurations/remote-origin'));
    assert.equal((await request('GET', '/api/lock', { headers: tunnel })).status, 403, 'stopping the share closes the address');
});

test('the built app goes out compressed and is kept by the browser; the page itself is always checked again', async t => {
    const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
    const names = fs.existsSync(path.join(dist, 'assets')) ? fs.readdirSync(path.join(dist, 'assets')) : [];
    const js = names.find(n => n.endsWith('.js')), font = names.find(n => n.endsWith('.woff2'));
    if (!js) return t.skip('not built');
    const { port } = await server(t);
    const get = (p, enc) => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: p, headers: { Host: `127.0.0.1:${port}`, ...(enc ? { 'Accept-Encoding': enc } : {}) } }, res => {
        const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject));
    const original = fs.readFileSync(path.join(dist, 'assets', js));
    const br = await get('/assets/' + js, 'gzip, deflate, br');
    assert.equal(br.headers['content-encoding'], 'br');
    assert.ok(zlib.brotliDecompressSync(br.body).equals(original), 'Brotli unpacks to the same file');
    assert.ok(br.body.length < original.length / 2, 'and is much smaller');
    assert.match(br.headers['cache-control'], /immutable/);
    assert.match(br.headers['content-type'], /javascript/);
    assert.equal(br.headers.vary, 'Accept-Encoding');
    const gz = await get('/assets/' + js, 'gzip');
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.ok(zlib.gunzipSync(gz.body).equals(original), 'gzip unpacks to the same file');
    const plain = await get('/assets/' + js);
    assert.equal(plain.headers['content-encoding'], undefined, 'no compression when the browser does not ask');
    assert.ok(plain.body.equals(original));
    if (font) assert.match((await get('/assets/' + font, 'br')).headers['cache-control'], /immutable/, 'fonts are kept too');
    assert.equal((await get('/assets/nothing-here.js', 'br')).status, 200, 'a missing file falls back to the app page as before');
    assert.equal((await get('/', 'br')).headers['cache-control'], 'no-cache', 'the page is checked every time, so a new build shows at once');
});

test('phone access through Tailscale Funnel: the fixed address needs the PIN, and Tailscale headers never count as this Mac', async t => {
    const { root, request, port } = await server(t);
    const fixed = 'https://naveen-studio.tail1234.ts.net';
    const funnel = { Host: 'naveen-studio.tail1234.ts.net', 'Tailscale-Funnel-Request': '?1', Origin: fixed };
    const sneaky = { Host: `127.0.0.1:${port}`, 'Tailscale-Funnel-Request': '?1' };
    assert.equal((await request('GET', '/api/lock', { headers: funnel })).status, 403, 'phone access is off until the address is shared');
    assert.equal((await request('GET', '/api/lock', { headers: sneaky })).status, 403, 'a Funnel request with a local Host is still a phone visit');
    fs.writeFileSync(path.join(root, 'system/configurations/remote-origin'), fixed + '\n');
    assert.match((await request('GET', '/api/lock', { headers: funnel })).body.error, /PIN/, 'needs a PIN set on the Mac first');
    assert.equal((await request('POST', '/api/lock/setup', { body: { pin: '4826' } })).status, 200);
    assert.equal((await request('GET', '/api/lock', { headers: funnel })).status, 200);
    assert.equal((await request('GET', '/api/w/personal/state', { headers: funnel })).status, 401, 'locked until the PIN is entered');
    const open = await request('POST', '/api/lock/unlock', { body: { pin: '4826' }, headers: funnel });
    assert.equal(open.status, 200);
    assert.match(open.cookie, /; Secure/);
    const cookie = open.cookie.split(';')[0];
    assert.equal((await request('GET', '/api/w/personal/state', { headers: { ...funnel, Cookie: cookie } })).status, 200, 'unlocked with the PIN');
    assert.equal((await request('POST', '/api/voice/model', { body: {}, headers: { ...funnel, Cookie: cookie } })).status, 403, 'Mac-only actions are refused');
    assert.equal((await request('POST', '/api/voice/model', { body: {}, headers: { ...sneaky, Origin: fixed, Cookie: cookie } })).status, 403, 'also with a local Host');
    assert.equal((await request('POST', '/api/ingest', { body: report, headers: { ...funnel, Authorization: 'Bearer x' } })).status, 403, 'reports only from this Mac');
});

test('the app page allows only its own code and the one inline script; API answers are not cached or sniffed', async t => {
    const { request, port } = await server(t);
    void port;
    const page = await new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port, path: '/', headers: { Host: `127.0.0.1:${port}` } }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }).on('error', reject);
    });
    if (page.status === 503) return;                                          // not built in this checkout
    const csp = page.headers['content-security-policy'];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    const inline = [...page.body.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
    for (const code of inline) assert.ok(csp.includes(`'sha256-${(await import('node:crypto')).createHash('sha256').update(code).digest('base64')}'`), 'the inline theme script is allowed by its hash');
    assert.ok(!/unsafe-eval/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp));
    assert.equal(page.headers['x-frame-options'], 'DENY');
    const api = await request('GET', '/api/health');
    void api;
    const h = await new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port, path: '/api/workspaces', headers: { Host: `127.0.0.1:${port}` } }, res => { res.resume(); resolve(res.headers); }).on('error', reject); });
    assert.equal(h['cache-control'], 'no-store');
    assert.equal(h['x-content-type-options'], 'nosniff');
});

test('Close the day: the pick for tomorrow is an event; a task must be in the workspace; empty text clears it', async t => {
    const { request } = await server(t);
    const project = (await request('POST', '/api/w/personal/projects', { body: { name: 'Aurora' } })).body;
    const task = (await request('POST', `/api/w/personal/projects/${project.id}/tasks`, { body: { title: 'Write the golden questions' } })).body;
    const pick = await request('POST', '/api/w/personal/tomorrow', { body: { text: '  Write the   golden questions ', task: task.id, day: '2026-12-09' } });
    assert.equal(pick.status, 200);
    assert.equal(pick.body.kind, 'day.pick');
    assert.equal(pick.body.subject, 'Write the golden questions');
    assert.deepEqual(pick.body.payload, { day: '2026-12-09', task: task.id });
    assert.equal(pick.body.project, project.id);
    assert.equal((await request('POST', '/api/w/personal/tomorrow', { body: { text: 'x', task: 'nope', day: '2026-12-09' } })).status, 400);
    assert.equal((await request('POST', '/api/w/personal/tomorrow', { body: { text: 'x', day: 'tomorrow' } })).status, 400);
    assert.equal((await request('POST', '/api/w/nowhere/tomorrow', { body: { text: 'x', day: '2026-12-09' } })).status, 404);
    const cleared = await request('POST', '/api/w/personal/tomorrow', { body: { text: '', day: '2026-12-09' } });
    assert.deepEqual(cleared.body.payload, { day: '2026-12-09', cleared: true });
    const list = (await request('GET', '/api/w/personal/events?limit=10')).body;
    assert.equal(list.filter(e => e.kind === 'day.pick').length, 2);
    assert.deepEqual((await request('GET', '/api/w/personal/days')).body, []);
});
