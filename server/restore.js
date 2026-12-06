import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { checkFile } from './migrate.js';

// Backups and putting one back (bin/studio-restore.mjs). Restoring runs only while My Studio is stopped:
// it first keeps what is there now in backups/before-restore-<time>/, then puts the backup's database (and its
// workspaces/ folder, when the backup has one) in place, and checks the result.

const NAME = /^[A-Za-z0-9._-]{1,120}$/;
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

export function restoreBackup(root, name, { now = () => new Date() } = {}) {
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
    if (!usable) throw Error('That file is not a My Studio database; nothing was changed');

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
