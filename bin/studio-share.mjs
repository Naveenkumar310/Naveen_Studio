#!/usr/bin/env node
// Open Naveen Studio on your phone through a temporary Cloudflare tunnel (https://<words>.trycloudflare.com).
// Naveen Studio keeps running on this Mac; the tunnel only forwards to it. While this runs, the tunnel's address
// is written to system/configurations/remote-origin so the service accepts it (with the PIN still required);
// stopping this (Control-C or closing the window) removes the file and closes the address. The address
// changes every time. Needs cloudflared (brew install cloudflared) and a PIN set in Naveen Studio.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.STUDIO_DATA_DIR || path.join(here, '..'));
const service = (process.env.STUDIO_URL || 'http://127.0.0.1:4310').replace(/\/$/, '');
const file = path.join(root, 'system/configurations/remote-origin');
const say = (s = '') => process.stdout.write(s + '\n');
const stop = (message, code = 1) => { say(message); process.exit(code); };

async function json(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return r.json();
}

function cloudflared() {
    const dirs = [...(process.env.PATH || '').split(':'), '/opt/homebrew/bin', '/usr/local/bin'];
    for (const d of dirs) { const f = path.join(d, 'cloudflared'); if (d && fs.existsSync(f)) return f; }
    return '';
}

try { await json(service + '/api/health'); } catch { stop(`Naveen Studio isn't running at ${service}. Start it first (Start Naveen Studio.command), then run this again.`); }
const lock = await json(service + '/api/lock').catch(() => null);
if (!lock?.required || !lock?.configured) stop('Set a PIN in Naveen Studio first. Phone access stays off without one.');
const bin = cloudflared();
if (!bin) stop('cloudflared is not installed. Install it with:  brew install cloudflared');

let child = null, cleaned = false;
const cleanup = () => {
    if (cleaned) return; cleaned = true;
    try { fs.rmSync(file, { force: true }); } catch { }
    try { child?.kill('SIGTERM'); } catch { }
};
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup(); say('\nPhone access is off.'); process.exit(0); });

say('Opening a temporary Cloudflare tunnel to Naveen Studio…');
child = spawn(bin, ['tunnel', '--no-autoupdate', '--url', service], { stdio: ['ignore', 'pipe', 'pipe'] });
let link = '', buffer = '';
const watch = chunk => {
    buffer = (buffer + chunk.toString()).slice(-20000);
    if (link) return;
    const m = buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (!m) return;
    link = m[0];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, link + '\n', { mode: 0o600 });
    ready();
};
child.stdout.on('data', watch);
child.stderr.on('data', watch);
child.on('exit', code => { cleanup(); stop(link ? `The tunnel stopped (code ${code}). Phone access is off.` : `cloudflared stopped before giving an address (code ${code}).\n${buffer.split('\n').slice(-8).join('\n')}`); });

async function ready() {
    // A new address takes a few seconds to answer everywhere.
    for (let i = 0; i < 60; i++) {
        try { const r = await fetch(link + '/api/health', { signal: AbortSignal.timeout(4000) }); if (r.ok) break; } catch { }
        await new Promise(r => setTimeout(r, 1000));
    }
    try { execFileSync('pbcopy', { input: link }); } catch { }
    say('');
    say('  Naveen Studio on your phone:');
    say('  ' + link);
    say('');
    say('  The link is copied. Open it on your phone and enter your PIN.');
    say('  It works while this Mac is awake, Naveen Studio is running and this window stays open.');
    say('  Anyone with the link sees the PIN screen, so share it with no one. It changes every time.');
    say('  Press Control-C (or close this window) to switch phone access off.');
}
