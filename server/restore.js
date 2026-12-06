import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { checkFile } from './migrate.js';

// Backups and putting one back (bin/studio-restore.mjs). Restoring runs only while Naveen Studio is stopped:
// it first keeps what is there now in backups/before-restore-<time>/, then puts the backup's database (and its
// workspaces/ folder, when the backup has one) in place, and checks the result.

const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');
const entries = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const kindOf = name => name.startsWith('pre-v') ? 'before upgrade' : name.startsWith('before-restore') ? 'before restore' : name.startsWith('studio-before-import') ? 'before import' : 'backup';

export function listBackups(root) {
    const dir = path.join(root, 'backups');
    return entries(dir)
        .filter(e => e.isDirectory() && NAME.test(e.name) && fs.existsSync(path.join(dir, e.name, 'studio.sqlite')))
        .map(e => {
            const st = fs.statSync(path.join(dir, e.name, 'studio.sqlite'));
            return { name: e.name, kind: kindOf(e.name), created: st.mtime.toISOString(), bytes: st.size, withDocuments: fs.existsSync(path.join(dir, e.name, 'workspaces')) };
        })
        .sort((a, b) => b.created.localeCompare(a.created));
}

/** Checks a backup without changing anything; returns its folder and database file. */
export function validateBackup(root, name) {
    const dir = path.join(root, 'backups');
    if (!NAME.test(String(name))) throw Error('There is no backup with that name');
    const src = path.join(dir, name), file = path.join(src, 'studio.sqlite');
    if (!fs.existsSync(file)) throw Error('There is no backup with that name');
    if (fs.lstatSync(src).isSymbolicLink() || fs.lstatSync(file).isSymbolicLink() || !fs.realpathSync(src).startsWith(fs.realpathSync(dir) + path.sep)) throw Error('That backup is not a plain folder inside backups/');
    const check = checkFile(file);
    if (check !== 'ok') throw Error(`That backup failed its check (${check}); nothing was changed`);
    const probe = new Database(file, { readonly: true });
    const usable = !!probe.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='workspaces'").get();
    probe.close();
    if (!usable) throw Error('That file is not a Naveen Studio database; nothing was changed');
    return { dir, src, file };
}

export function restoreBackup(root, name, { now = () => new Date() } = {}) {
    const { dir, src, file } = validateBackup(root, name);

    // 1. Keep what is there now. Opening the live database folds in its write-ahead log; closing it checkpoints.
    const live = path.join(root, 'system/studio.sqlite'), docs = path.join(root, 'workspaces'), srcDocs = path.join(src, 'workspaces');
    const safety = path.join(dir, `before-restore-${stamp(now())}`);
    fs.mkdirSync(safety, { recursive: true });
    if (fs.existsSync(live)) {
        const db = new Database(live);
        db.exec(`VACUUM INTO '${path.join(safety, 'studio.sqlite').replace(/'/g, "''")}'`);
        db.close();
    }
    if (fs.existsSync(srcDocs) && fs.existsSync(docs)) fs.cpSync(docs, path.join(safety, 'workspaces'), { recursive: true });

    // 2. Put the backup in place.
    fs.mkdirSync(path.dirname(live), { recursive: true });
    for (const extra of ['-wal', '-shm']) fs.rmSync(live + extra, { force: true });
    fs.copyFileSync(file, live + '.restoring');
    fs.renameSync(live + '.restoring', live);
    if (fs.existsSync(srcDocs)) {
        fs.rmSync(docs, { recursive: true, force: true });
        fs.cpSync(srcDocs, docs, { recursive: true });
    }
    const after = checkFile(live);
    if (after !== 'ok') throw Error(`The restored database failed its check (${after}); what was there before is in backups/${path.basename(safety)}`);
    return { restored: name, safety: path.basename(safety), withDocuments: fs.existsSync(srcDocs) };
}

// One-click restore from Settings: the running service checks the backup and leaves a request, then restarts.
// The new process applies the request before it opens the database (server/index.js) and leaves the result.
const pendingFile = root => path.join(root, 'system/configurations/restore-pending.json');
const resultFile = root => path.join(root, 'system/configurations/restore-result.json');

export function requestRestore(root, name, now = new Date()) {
    validateBackup(root, name);
    fs.writeFileSync(pendingFile(root), JSON.stringify({ name, requested: now.toISOString() }), { mode: 0o600 });
}

export function applyPendingRestore(root, now = () => new Date()) {
    let request;
    try { request = JSON.parse(fs.readFileSync(pendingFile(root), 'utf8')); } catch { return null; }
    fs.rmSync(pendingFile(root), { force: true });
    let result;
    try { result = { ok: true, ...restoreBackup(root, String(request.name || ''), { now }) }; }
    catch (e) { result = { ok: false, name: String(request.name || ''), error: e.message }; }
    result.at = now().toISOString();
    fs.writeFileSync(resultFile(root), JSON.stringify(result), { mode: 0o600 });
    return result;
}

export function lastRestore(root) {
    try { return JSON.parse(fs.readFileSync(resultFile(root), 'utf8')); } catch { return null; }
}

/**
 * The daily backup job: a checked copy of the database and documents in backups/auto-<day>/. Keeps the 7 newest
 * daily copies, and Sunday copies for 4 weeks. Copies the owner made, and the safety copies from upgrades and
 * restores, are never touched here.
 */
export async function autoBackup({ db, root, now = new Date() }) {
    const dir = path.join(root, 'backups');
    const day = now.toISOString().slice(0, 10);
    const target = path.join(dir, `auto-${day}`);
    fs.mkdirSync(target, { recursive: true });
    const file = path.join(target, 'studio.sqlite');
    await db.backup(file);
    const docs = path.join(root, 'workspaces');
    if (fs.existsSync(docs)) { fs.rmSync(path.join(target, 'workspaces'), { recursive: true, force: true }); fs.cpSync(docs, path.join(target, 'workspaces'), { recursive: true }); }
    const check = checkFile(file);
    if (check !== 'ok') throw Error(`Today's backup failed its check (${check})`);
    const autos = entries(dir).filter(e => e.isDirectory() && /^auto-\d{4}-\d{2}-\d{2}$/.test(e.name)).map(e => e.name).sort().reverse();
    let removed = 0;
    autos.forEach((name, i) => {
        if (i < 7) return;
        const d = new Date(name.slice(5) + 'T12:00:00Z');
        if (d.getUTCDay() === 0 && now - d < 29 * 86400000) return;
        fs.rmSync(path.join(dir, name), { recursive: true, force: true }); removed++;
    });
    return { name: `auto-${day}`, kept: autos.length - removed, removed };
}
