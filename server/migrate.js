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
    {
        // Phase 1: one append-only log of what happened (server/events.js), and the places allowed to report into it.
        version: 3, name: 'events and sources', up: db => db.exec(`
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, workspace TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL DEFAULT '',
                payload TEXT NOT NULL DEFAULT '{}', sensitivity TEXT NOT NULL DEFAULT 'meta', dedupe_key TEXT UNIQUE);
            CREATE INDEX IF NOT EXISTS events_workspace_at ON events(workspace, at);
            CREATE INDEX IF NOT EXISTS events_project_at ON events(workspace, project, at);
            CREATE INDEX IF NOT EXISTS events_kind_at ON events(kind, at);
            CREATE TABLE IF NOT EXISTS sources (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL, label TEXT NOT NULL, location TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active', granted_at TEXT NOT NULL, revoked_at TEXT NOT NULL DEFAULT '', last_event_at TEXT NOT NULL DEFAULT '',
                UNIQUE(kind, location));`)
    },
    {
        // Phase 3: the job engine (server/jobs.js), things waiting for the owner, and a record of every action.
        version: 4, name: 'jobs, approvals and audit log', up: db => db.exec(`
            CREATE TABLE IF NOT EXISTS jobs (
                id TEXT PRIMARY KEY, kind TEXT NOT NULL, workspace TEXT NOT NULL DEFAULT '', label TEXT NOT NULL,
                paused TEXT NOT NULL DEFAULT '', paused_reason TEXT NOT NULL DEFAULT '', failures INTEGER NOT NULL DEFAULT 0,
                retry_at TEXT NOT NULL DEFAULT '', last_day TEXT NOT NULL DEFAULT '', last_run TEXT NOT NULL DEFAULT '');
            CREATE TABLE IF NOT EXISTS job_runs (
                id INTEGER PRIMARY KEY, job TEXT NOT NULL, workspace TEXT NOT NULL DEFAULT '', attempt INTEGER NOT NULL DEFAULT 1,
                trigger TEXT NOT NULL DEFAULT 'schedule', status TEXT NOT NULL, started TEXT NOT NULL, finished TEXT NOT NULL DEFAULT '',
                summary TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '');
            CREATE INDEX IF NOT EXISTS job_runs_job ON job_runs(job, started);
            CREATE TABLE IF NOT EXISTS approvals (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, subject TEXT NOT NULL, payload TEXT NOT NULL DEFAULT '{}',
                requested_by TEXT NOT NULL DEFAULT '', requested_at TEXT NOT NULL, decision TEXT NOT NULL DEFAULT '', decided_at TEXT NOT NULL DEFAULT '');
            CREATE TABLE IF NOT EXISTS audit_log (
                id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, workspace TEXT NOT NULL DEFAULT '',
                action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', result TEXT NOT NULL DEFAULT '');`)
    },
    {
        // Phase 4: memory (server/memories.js). Suggestions wait for the owner's yes; every item keeps its sources.
        version: 5, name: 'memory', up: db => db.exec(`
            CREATE TABLE IF NOT EXISTS memory (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text TEXT NOT NULL,
                text_hash TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, confidence REAL NOT NULL DEFAULT 0, shared INTEGER NOT NULL DEFAULT 0,
                created TEXT NOT NULL, approved_at TEXT NOT NULL DEFAULT '', last_used TEXT NOT NULL DEFAULT '', use_count INTEGER NOT NULL DEFAULT 0,
                review_after TEXT NOT NULL DEFAULT '', expires_at TEXT NOT NULL DEFAULT '', supersedes TEXT NOT NULL DEFAULT '');
            CREATE INDEX IF NOT EXISTS memory_workspace_status ON memory(workspace, status);
            CREATE TABLE IF NOT EXISTS memory_sources (
                memory TEXT NOT NULL, source_key TEXT NOT NULL, source_kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT '');
            CREATE INDEX IF NOT EXISTS memory_sources_key ON memory_sources(source_key);
            CREATE INDEX IF NOT EXISTS memory_sources_memory ON memory_sources(memory);
            CREATE VIRTUAL TABLE IF NOT EXISTS memory_search USING fts5(id UNINDEXED, workspace UNINDEXED, text);`)
    },
    {
        // Phase 7: skill changes proposed from repeated corrections (server/proposals.js). The draft lives here until
        // it is approved and installed; the old file is backed up under system/skills/backups/.
        version: 6, name: 'skill proposals', up: db => db.exec(`
            CREATE TABLE IF NOT EXISTS skill_proposals (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL DEFAULT '', theme TEXT NOT NULL, title TEXT NOT NULL,
                skill_name TEXT NOT NULL, mode TEXT NOT NULL, target_path TEXT NOT NULL DEFAULT '', draft TEXT NOT NULL, addition TEXT NOT NULL DEFAULT '',
                evidence TEXT NOT NULL DEFAULT '[]', tests TEXT NOT NULL DEFAULT '[]', status TEXT NOT NULL,
                created TEXT NOT NULL, decided TEXT NOT NULL DEFAULT '', installed_at TEXT NOT NULL DEFAULT '',
                backup_path TEXT NOT NULL DEFAULT '', before_hash TEXT NOT NULL DEFAULT '', after_hash TEXT NOT NULL DEFAULT '');
            CREATE INDEX IF NOT EXISTS skill_proposals_workspace ON skill_proposals(workspace, status);`)
    },
    {
        // Intelligence plan, Phase 0: full-text search over the newest copy of each project note. The index points at
        // repo_docs rows (external content), so the text is not stored twice; notes_index records which copy of each
        // note (project + folder + name) is in it. server/drawer.js keeps it in step after every report and at start.
        version: 7, name: 'notes search', up: db => db.exec(`
            CREATE VIRTUAL TABLE IF NOT EXISTS notes_search USING fts5(name, content, content='repo_docs', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
            CREATE TABLE IF NOT EXISTS notes_index (key TEXT PRIMARY KEY, doc INTEGER NOT NULL);`)
    },
    {
        // Intelligence plan, M1: what Naveen Studio knows about a project (server/knowledge.js). Entities and the links
        // between them, each link with its evidence (a file and line, a note, the owner's words); checkpoints that let
        // the next session continue; grants that say which connected profile may read which workspace; and the scope
        // of a learning (project, module, device, screen, temporary) on top of the memory table.
        version: 8, name: 'knowledge', up: db => {
            db.exec(`
            CREATE TABLE IF NOT EXISTS entities (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL, project TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, key TEXT NOT NULL,
                name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'active', origin TEXT NOT NULL,
                updated TEXT NOT NULL, UNIQUE(workspace, project, kind, key));
            CREATE INDEX IF NOT EXISTS entities_project ON entities(workspace, project, kind);
            CREATE TABLE IF NOT EXISTS relations (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL, src TEXT NOT NULL, dst TEXT NOT NULL, kind TEXT NOT NULL,
                confidence REAL NOT NULL, status TEXT NOT NULL, origin TEXT NOT NULL, updated TEXT NOT NULL, UNIQUE(src, dst, kind));
            CREATE INDEX IF NOT EXISTS relations_src ON relations(src);
            CREATE INDEX IF NOT EXISTS relations_dst ON relations(dst);
            CREATE TABLE IF NOT EXISTS evidence (
                id INTEGER PRIMARY KEY, subject TEXT NOT NULL, source_kind TEXT NOT NULL, ref TEXT NOT NULL, quote TEXT NOT NULL DEFAULT '',
                at TEXT NOT NULL, UNIQUE(subject, source_kind, ref));
            CREATE INDEX IF NOT EXISTS evidence_subject ON evidence(subject);
            CREATE TABLE IF NOT EXISTS checkpoints (
                id TEXT PRIMARY KEY, workspace TEXT NOT NULL, project TEXT NOT NULL DEFAULT '', folder TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL, session TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL, done TEXT NOT NULL DEFAULT '[]',
                next TEXT NOT NULL DEFAULT '[]', questions TEXT NOT NULL DEFAULT '[]', at TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS checkpoints_project ON checkpoints(workspace, project, at);
            CREATE TABLE IF NOT EXISTS grants (
                source TEXT NOT NULL, workspace TEXT NOT NULL, capability TEXT NOT NULL, granted_at TEXT NOT NULL,
                revoked_at TEXT NOT NULL DEFAULT '', PRIMARY KEY(source, workspace, capability));
            CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_search USING fts5(id UNINDEXED, workspace UNINDEXED, project UNINDEXED, text, tokenize='unicode61 remove_diacritics 2');`);
            const have = columns(db, 'memory');
            for (const [name, def] of [['scope_level', "TEXT NOT NULL DEFAULT 'workspace'"], ['scope_ref', "TEXT NOT NULL DEFAULT ''"], ['origin', "TEXT NOT NULL DEFAULT ''"], ['probation_until', "TEXT NOT NULL DEFAULT ''"]])
                if (!have.has(name)) db.exec(`ALTER TABLE memory ADD COLUMN ${name} ${def}`);
        }
    },
    {
        // 8 Dec 2026: on this Mac every Claude Code chat runs from ~/.claude and a profile switcher changes only the
        // signed-in account there, so a connected Claude Code source belongs to an account, not to a folder
        // (server/sources.js). Its id and its name as shown in Settings.
        version: 9, name: 'sources belong to an account', up: db => {
            const have = columns(db, 'sources');
            for (const name of ['account', 'account_name'])
                if (!have.has(name)) db.exec(`ALTER TABLE sources ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
        }
    },
    {
        // 14 Dec 2026: Studio Agent answers from the files in a project's linked folders, with the file and line.
        // The Project map job (server/indexer.js) cuts each file it reads into parts of about 30 lines; only workspaces
        // you gave a profile are read, and only folders you linked. The index keeps the words, not the text (contentless):
        // the lines are read from the file itself when a question needs them, so no copy of a project's files is kept.
        version: 10, name: 'folder text search', up: db => db.exec(`
            -- One row per file; its parts are rows id*4096+k of file_search, part k starting at line k*30+1.
            CREATE TABLE IF NOT EXISTS file_index (id INTEGER PRIMARY KEY, workspace TEXT NOT NULL, project TEXT NOT NULL, folder TEXT NOT NULL,
                rel TEXT NOT NULL, ref TEXT NOT NULL, parts INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS file_index_project ON file_index(workspace, project);
            CREATE VIRTUAL TABLE IF NOT EXISTS file_search USING fts5(text, content='', contentless_delete=1, tokenize='unicode61 remove_diacritics 2');`)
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
