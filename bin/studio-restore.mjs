#!/usr/bin/env node
// Puts a Naveen Studio backup back in place. Stop Naveen Studio first (Control-C in its Terminal window).
//   node bin/studio-restore.mjs            lists the backups, newest first
//   node bin/studio-restore.mjs <name>     restores that backup; what is there now is kept as before-restore-<time>
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listBackups, restoreBackup } from '../server/restore.js';

const root = process.env.STUDIO_DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.STUDIO_PORT || 4310);
const name = process.argv[2];

if (!name || name === '--list' || name === '--help') {
    const list = listBackups(root);
    if (!list.length) console.log('No backups yet. Create one in Settings → Backups.');
    for (const b of list) console.log(`${b.name.padEnd(40)} ${b.kind.padEnd(15)} ${new Date(b.created).toLocaleString()}${b.withDocuments ? '  (with documents)' : ''}`);
    console.log('\nTo restore one: stop Naveen Studio, then run  node bin/studio-restore.mjs <name>');
    process.exit(0);
}

const running = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1500) }).then(r => r.ok).catch(() => false);
if (running) {
    console.error('Naveen Studio is still running. Stop it first (Control-C in its Terminal window), then run this again.');
    process.exit(1);
}
try {
    const r = restoreBackup(root, name);
    console.log(`Restored ${r.restored}${r.withDocuments ? ' (database and documents)' : ' (database)'}.`);
    console.log(`What was there before is kept in backups/${r.safety}. Start Naveen Studio again.`);
} catch (e) {
    console.error(e.message);
    process.exit(1);
}
