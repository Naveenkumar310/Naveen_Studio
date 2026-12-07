#!/usr/bin/env node
// Phone access with ONE address that never changes: Tailscale Funnel at https://naveen-studio.<tailnet>.ts.net.
// (Until 7 Dec 2026 this made a temporary trycloudflare link with a new address every time; the owner asked for the
// same link always.) Tailscale runs in the background by itself (LaunchAgent local.naveenstudio.tailscaled, tailscaled
// in userspace mode, its files in ~/Library/Application Support/Naveen Studio/tailscale), so no window has to stay open.
// This switches Funnel on for Naveen Studio and writes the address to system/configurations/remote-origin, so the service
// accepts it with the PIN still required. It stays on through sleep and restarts. `--off` switches phone access off.
// Needs a PIN set in Naveen Studio.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.STUDIO_DATA_DIR || path.join(here, '..'));
const service = (process.env.STUDIO_URL || 'http://127.0.0.1:4310').replace(/\/$/, '');
const port = new URL(service).port || '80';
const file = path.join(root, 'system/configurations/remote-origin');
const socket = process.env.STUDIO_TS_SOCKET || path.join(os.homedir(), 'Library/Application Support/Naveen Studio/tailscale/tailscaled.sock');
const say = (s = '') => process.stdout.write(s + '\n');
const stop = (message, code = 1) => { say(message); process.exit(code); };

function tailscaleBin() {
    const dirs = [...(process.env.PATH || '').split(':'), '/opt/homebrew/bin', '/usr/local/bin'];
    for (const d of dirs) { const f = path.join(d, 'tailscale'); if (d && fs.existsSync(f)) return f; }
    return '';
}
const bin = tailscaleBin();
if (!bin) stop('Tailscale is not installed. Install it with:  brew install tailscale');
const ts = args => execFileSync(bin, ['--socket=' + socket, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 30000 });
const why = e => String(e?.stderr || e?.message || e).trim();

if (process.argv.includes('--off')) {
    try { ts(['funnel', 'reset']); } catch (e) { say('Tailscale did not answer: ' + why(e)); }
    fs.rmSync(file, { force: true });
    stop('Phone access is off. The address stays the same; run this again to switch it back on.', 0);
}

async function json(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return r.json();
}
try { await json(service + '/api/health'); } catch { stop(`Naveen Studio isn't running at ${service}. Start it first (Start Naveen Studio.command), then run this again.`); }
const lock = await json(service + '/api/lock').catch(() => null);
if (!lock?.required || !lock?.configured) stop('Set a PIN in Naveen Studio first. Phone access stays off without one.');

if (!fs.existsSync(socket)) stop('Tailscale is not running in the background on this Mac. Start it with:\n  launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.naveenstudio.tailscaled.plist');
let st;
try { st = JSON.parse(ts(['status', '--json'])); } catch (e) { stop('Tailscale did not answer: ' + why(e)); }
if (st.BackendState !== 'Running') stop(`Tailscale is not signed in (${st.BackendState}). Sign in with:\n  tailscale --socket="${socket}" up --hostname=naveen-studio`);
const name = String(st.Self?.DNSName || '').replace(/\.$/, '').toLowerCase();
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) stop('Tailscale has no address for this Mac yet.');
const link = 'https://' + name;

// The address first, so the service knows it the moment Funnel opens it (until then, visits to it are refused).
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, link + '\n', { mode: 0o600 });

// The first time, Tailscale asks you to allow Funnel in the browser; this waits until you do.
say('Switching on the fixed phone address…');
await new Promise(resolve => {
    const child = spawn(bin, ['--socket=' + socket, 'funnel', '--bg', port], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', opened = false;
    const watch = d => {
        out = (out + d).slice(-8000);
        const m = out.match(/https:\/\/login\.tailscale\.com\/\S+/);
        if (m && !opened) { opened = true; say('Tailscale asks you to allow Funnel once. Opening ' + m[0]); try { execFileSync('open', [m[0]]); } catch { } }
    };
    child.stdout.on('data', watch);
    child.stderr.on('data', watch);
    child.on('exit', code => {
        if (code) { fs.rmSync(file, { force: true }); stop('Tailscale could not switch Funnel on:\n' + out.trim()); }
        resolve();
    });
});

// A new address takes a few seconds to get its certificate and answer everywhere.
let answers = false;
for (let i = 0; i < 30 && !answers; i++) {
    try { answers = (await fetch(link + '/api/health', { signal: AbortSignal.timeout(6000) })).ok; } catch { }
    if (!answers) await new Promise(r => setTimeout(r, 2000));
}
try { execFileSync('pbcopy', { input: link }); } catch { }
say('');
say('  Naveen Studio on your phone. This address never changes:');
say('  ' + link);
say('');
say('  The link is copied. Bookmark it on your phone and enter your PIN.');
say('  It works whenever this Mac is on and awake. No window has to stay open.');
say('  Anyone with the link sees the PIN screen, so share it with no one.');
if (!answers) say('  (This Mac could not reach it yet. Try it on the phone in a minute.)');
say('  To switch phone access off:  node bin/studio-share.mjs --off');
