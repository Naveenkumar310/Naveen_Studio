import path from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import { createStudio } from './app.js';
import { applyPendingRestore } from './restore.js';

const root = process.env.STUDIO_DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.env.STUDIO_PORT || 4310);
// Started by launchd (Start at login) while another copy holds the port (npm run dev, the launcher): wait,
// without opening the database or running any timers, and take over when it stops.
if (process.env.STUDIO_SERVICE === '1') {
    const free = () => new Promise(resolve => { const s = net.createServer().once('error', () => resolve(false)).once('listening', () => s.close(() => resolve(true))).listen(port, '127.0.0.1'); });
    let told = false;
    while (!(await free())) { if (!told) { console.log(`Port ${port} is in use; waiting for it to be free`); told = true; } await new Promise(r => setTimeout(r, 3000)); }
}
// A restore chosen in Settings is applied before the database is opened.
const restored = applyPendingRestore(root);
if (restored) console.log(restored.ok ? `Restored backup ${restored.restored}` : `Restore failed: ${restored.error}`);
const { app } = createStudio({ root, port, uiOrigins: process.env.STUDIO_UI_ORIGIN ? [process.env.STUDIO_UI_ORIGIN] : [], pin: process.env.STUDIO_LOCK !== 'off' });
app.listen(port, '127.0.0.1', () => console.log(`Studio API http://127.0.0.1:${port}`));
