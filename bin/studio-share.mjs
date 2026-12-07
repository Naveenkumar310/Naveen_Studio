#!/usr/bin/env node
// Phone access with ONE address that never changes, on the owner's own domain through a Cloudflare Tunnel.
// History: until 7 Dec 2026 a temporary trycloudflare link (new address every time); then Tailscale Funnel, whose
// entry servers are in Paris and whose IPv4 connections hung 26-56 s on this Mac's network (an IPv6 phone hotspot that
// drops IPv4 packets over 1280 bytes). A named Cloudflare tunnel keeps an always-open connection to Cloudflare's
// servers in India, and Cloudflare serves the address.
//
//   node bin/studio-share.mjs --setup app.example.com   once: create the tunnel, point the address at it, start it
//   node bin/studio-share.mjs                           switch phone access on (or show the address)
//   node bin/studio-share.mjs --off                     switch phone access off
//
// The tunnel runs in the background by itself (LaunchAgent local.naveenstudio.cloudflared), so no window has to stay
// open. Its settings live in ~/Library/Application Support/Naveen Studio/cloudflared (outside this public repository).
// The address is written to system/configurations/remote-origin, so the service accepts it, with the PIN still required.
// Needs `cloudflared tunnel login` once (it writes ~/.cloudflared/cert.pem) and a PIN set in Naveen Studio.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(process.env.STUDIO_DATA_DIR || path.join(here, '..'));
const service = (process.env.STUDIO_URL || 'http://127.0.0.1:4310').replace(/\/$/, '');
const file = path.join(root, 'system/configurations/remote-origin');
const dir = path.join(os.homedir(), 'Library/Application Support/Naveen Studio/cloudflared');
const config = path.join(dir, 'config.yml');
const LABEL = 'local.naveenstudio.cloudflared';
const plist = path.join(os.homedir(), 'Library/LaunchAgents', LABEL + '.plist');
const NAME = 'naveen-studio';
const say = (s = '') => process.stdout.write(s + '\n');
const stop = (message, code = 1) => { say(message); process.exit(code); };
const why = e => String(e?.stderr || e?.message || e).trim();

function cloudflared() {
    const dirs = [...(process.env.PATH || '').split(':'), '/opt/homebrew/bin', '/usr/local/bin'];
    for (const d of dirs) { const f = path.join(d, 'cloudflared'); if (d && fs.existsSync(f)) return f; }
    return '';
}
const bin = cloudflared();
if (!bin) stop('cloudflared is not installed. Install it with:  brew install cloudflared');
const cf = args => execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60000 });
const uid = String(process.getuid?.() ?? '');
const launchctl = args => { try { execFileSync('/bin/launchctl', args, { stdio: 'ignore' }); return true; } catch { return false; } };
const running = () => launchctl(['print', `gui/${uid}/${LABEL}`]);
const hostOf = () => { try { return (fs.readFileSync(config, 'utf8').match(/^\s*- hostname:\s*([a-z0-9.-]+)\s*$/m) || [])[1] || ''; } catch { return ''; } };
const validHost = h => /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/.test(h);

if (process.argv.includes('--off')) {
    launchctl(['bootout', `gui/${uid}/${LABEL}`]);
    fs.rmSync(file, { force: true });
    stop('Phone access is off. The address stays yours; run this again to switch it back on.', 0);
}

const setupAt = process.argv.indexOf('--setup');
if (setupAt !== -1) {
    const host = String(process.argv[setupAt + 1] || '').toLowerCase();
    if (!validHost(host)) stop('Give the address, for example:  node bin/studio-share.mjs --setup app.example.com');
    if (!fs.existsSync(path.join(os.homedir(), '.cloudflared/cert.pem'))) stop('Sign in to Cloudflare first:  cloudflared tunnel login  (choose the domain when it asks)');
    let tunnel;
    try { tunnel = (JSON.parse(cf(['tunnel', 'list', '--output', 'json', '--name', NAME])) || [])[0]; } catch (e) { stop('Cloudflare did not answer: ' + why(e)); }
    if (!tunnel) {
        say(`Creating the tunnel "${NAME}"…`);
        try { cf(['tunnel', 'create', NAME]); tunnel = (JSON.parse(cf(['tunnel', 'list', '--output', 'json', '--name', NAME])) || [])[0]; } catch (e) { stop('Could not create the tunnel: ' + why(e)); }
    }
    const id = tunnel.id, creds = path.join(os.homedir(), '.cloudflared', id + '.json');
    if (!fs.existsSync(creds)) stop(`The tunnel exists but its key (${creds}) is not on this Mac. Delete the tunnel in Cloudflare and run --setup again.`);
    say(`Pointing ${host} at the tunnel…`);
    try { cf(['tunnel', 'route', 'dns', '--overwrite-dns', id, host]); } catch (e) { stop('Could not set the address: ' + why(e)); }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // http2 over TCP: TCP adapts its packet size to the network; QUIC (UDP) was not needed and is easier to break.
    fs.writeFileSync(config, [
        `tunnel: ${id}`, `credentials-file: ${creds}`, 'protocol: http2', 'no-autoupdate: true', 'ingress:',
        `  - hostname: ${host}`, `    service: ${service}`, '  - service: http_status:404', '',
    ].join('\n'), { mode: 0o600 });
    fs.mkdirSync(path.dirname(plist), { recursive: true });
    const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array><string>${esc(bin)}</string><string>tunnel</string><string>--config</string><string>${esc(config)}</string><string>run</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>${esc(path.join(dir, 'cloudflared.log'))}</string>
  <key>StandardErrorPath</key><string>${esc(path.join(dir, 'cloudflared.log'))}</string>
</dict>
</plist>
`);
    launchctl(['bootout', `gui/${uid}/${LABEL}`]);
    if (!launchctl(['bootstrap', `gui/${uid}`, plist])) stop('macOS did not start the tunnel (launchctl bootstrap failed).');
    // Setting up does not switch the phone address over: a new domain can take hours to work, and the address in
    // remote-origin is the only one the service accepts, so switching early would cut off the address in use now.
    stop(`The tunnel is set up and starts by itself with this Mac. When https://${host} opens, switch over with:  node bin/studio-share.mjs`, 0);
}

async function json(url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return r.json();
}
try { await json(service + '/api/health'); } catch { stop(`Naveen Studio isn't running at ${service}. Start it first (Start Naveen Studio.command), then run this again.`); }
const lock = await json(service + '/api/lock').catch(() => null);
if (!lock?.required || !lock?.configured) stop('Set a PIN in Naveen Studio first. Phone access stays off without one.');

const host = hostOf();
if (!host) stop('The phone address is not set up yet. Run once:  node bin/studio-share.mjs --setup app.<your domain>');
if (!running() && !(fs.existsSync(plist) && launchctl(['bootstrap', `gui/${uid}`, plist]))) stop('macOS did not start the tunnel. Run --setup again.');
const link = 'https://' + host;

// Check that the address reaches this Mac BEFORE switching to it: the service accepts only one phone address, so
// switching while a brand-new domain is still waiting (hours, for .in KYC) would cut off the address in use now.
// Naveen Studio answering at all counts, including its own "Phone access is off".
const reaches = async () => {
    try {
        const r = await fetch(link + '/api/health', { signal: AbortSignal.timeout(8000) });
        return r.ok || (r.status === 403 && /Phone access/i.test(await r.text()));
    } catch { return false; }
};
let answers = false;
for (let i = 0; i < 10 && !answers; i++) { answers = await reaches(); if (!answers) await new Promise(r => setTimeout(r, 3000)); }
let before = '';
try { before = fs.readFileSync(file, 'utf8').trim(); } catch { }
if (!answers) stop(`${link} does not reach this Mac yet (a new domain can take hours). ${before ? `Phone access stays on ${before}.` : 'Phone access stays off.'} Try again later.`);
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, link + '\n', { mode: 0o600 });
try { execFileSync('pbcopy', { input: link }); } catch { }
say('');
say('  Naveen Studio on your phone. This address never changes:');
say('  ' + link);
say('');
say('  The link is copied. Bookmark it on your phone and enter your PIN.');
say('  It works whenever this Mac is on and awake. No window has to stay open.');
say('  Anyone with the link sees the PIN screen, so share it with no one.');
if (before && before !== link) say(`  The old address (${before}) no longer opens Naveen Studio.`);
say('  To switch phone access off:  node bin/studio-share.mjs --off');
