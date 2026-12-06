import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

// Numbered schema steps (docs/ARCHITECTURE.md §8). Each step runs once, in order, inside a transaction, and
// only adds (new tables or columns), so the previous release still runs against an upgraded database.
// Before the first pending step on a database that already holds the owner's data, a copy is written with
// VACUUM INTO and checked; after the steps the database must pass PRAGMA integrity_check. The version is kept
// in PRAGMA user_version and, with the backup used, in the `migrations` table.
//
// Version 1 is the schema that store.js, projects.js and drawer.js create at start-up (0.4.0); it records
// that starting point. New tables and columns go in new steps below, never in those files.

const columns = (db, table) => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name));

export const MIGRATIONS = [
    { version: 1, name: 'baseline 0.4.0', up: () => { } },
    {
        version: 2, name: 'workspaces can be hidden', up: db => {
            if (!columns(db, 'workspaces').has('archived')) db.exec("ALTER TABLE workspaces ADD COLUMN archived TEXT NOT NULL DEFAULT ''");
        }
    },
];

const OWNER_DATA = ['projects', 'tasks', 'documents', 'snapshots', 'repo_links'];
function holdsData(db) {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(t => t.name));
    return OWNER_DATA.some(t => tables.has(t) && db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get());
}
const stamp = d => d.toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-');

/** Checks a database file without changing it; returns 'ok' or SQLite's first complaint. */
export function checkFile(file) {
    const copy = new Database(file, { readonly: true, fileMustExist: true });
    try { return copy.pragma('integrity_check', { simple: true }); } finally { copy.close(); }
}

export function migrate(db, { backupDir, list = MIGRATIONS, now = () => new Date() } = {}) {
    db.exec("CREATE TABLE IF NOT EXISTS migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, backup_path TEXT NOT NULL DEFAULT '')");
    const from = db.pragma('user_version', { simple: true });
    const pending = list.filter(m => m.version > from).sort((a, b) => a.version - b.version);
    if (!pending.length) return { from, to: from, applied: [], backup: '' };
    const to = pending.at(-1).version;

    let backup = '';
    if (backupDir && holdsData(db)) {
        backup = path.join(backupDir, `pre-v${to}-${stamp(now())}`);
        fs.mkdirSync(backup, { recursive: true });
        const file = path.join(backup, 'studio.sqlite');
        db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
        const result = checkFile(file);
        if (result !== 'ok') throw Error(`The copy taken before upgrading failed its check (${result}); nothing was changed`);
    }
    for (const m of pending) {
        db.transaction(() => {
            m.up(db);
            db.pragma(`user_version = ${m.version}`);
            db.prepare('INSERT OR REPLACE INTO migrations VALUES (?, ?, ?, ?)').run(m.version, m.name, now().toISOString(), backup);
        })();
    }
    const result = db.pragma('integrity_check', { simple: true });
    if (result !== 'ok') throw Error(`The database failed its check after upgrading (${result})${backup ? `; the copy from before is in ${backup}` : ''}`);
    return { from, to, applied: pending.map(m => m.name), backup };
}
