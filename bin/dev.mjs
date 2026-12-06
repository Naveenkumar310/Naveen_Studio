#!/usr/bin/env node
// npm run dev: Vite with live reload on 5173, plus the API on 4310 — unless Naveen Studio already runs in the
// background (Start at login), in which case only Vite starts and talks to it. After changing server code,
// restart the background copy: Settings → Start at login → Restart, or node bin/studio-service.mjs restart.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const codeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const running = await fetch('http://127.0.0.1:4310/api/health', { signal: AbortSignal.timeout(1500) }).then(r => r.ok).catch(() => false);
const vite = '"vite --host 127.0.0.1"';
if (running) console.log('Naveen Studio is already running in the background; starting only Vite (http://127.0.0.1:5173).\nAfter server changes: node bin/studio-service.mjs restart');
const args = running ? ['-k', vite] : ['-k', '"node server/index.js"', vite];
const child = spawn(path.join(codeRoot, 'node_modules/.bin/concurrently'), args, { cwd: codeRoot, stdio: 'inherit', shell: true });
child.on('exit', code => process.exit(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
