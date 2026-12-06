#!/usr/bin/env node
// Start at login, from Terminal (the same switch as Settings → Start at login).
//   node bin/studio-service.mjs status | on | off | restart
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { coreService } from '../server/mac.js';

const codeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.STUDIO_DATA_DIR || codeRoot;
const port = Number(process.env.STUDIO_PORT || 4310);
const core = coreService({ root, codeRoot, port });
const answering = () => fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }).then(r => r.ok).catch(() => false);
const command = process.argv[2] || 'status';
try {
    if (command === 'on') { await core.install(); console.log('Start at login is on. Naveen Studio runs by itself (it waits if another copy holds the port).'); }
    else if (command === 'off') { await core.uninstall(); console.log('Start at login is off, and the background copy is stopped.'); }
    else if (command === 'restart') { await core.restart(); console.log('Restarted.'); }
    else console.log(`Start at login: ${core.installed() ? 'on' : 'off'} · Naveen Studio ${await answering() ? 'is answering' : 'is not answering'} on port ${port}`);
} catch (e) { console.error(e.message); process.exit(1); }
