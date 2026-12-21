import path from 'node:path';

// All Projects: one read-only view across every workspace, at the owner's request. Writes (tasks, links,
// edits) still go through a single workspace; opening a project switches the app to its workspace.

export function everywhere({ db, drawer }) {
    function state(days = 120) {
        const since = new Date(Date.now() - Math.min(Math.max(Number(days) || 120, 7), 366) * 86400000).toISOString();
        const workspaces = db.prepare('SELECT * FROM workspaces').all().filter(w => !w.archived).map(w => ({ id: w.id, name: w.name }));
        const counts = (sql) => Object.fromEntries(db.prepare(sql).all().map(r => [r.project, r.n]));
        const updates = db.prepare(`SELECT id, workspace, project, repo, created, source, version, branch, dirty, unpushed, substr(summary, 1, 1200) AS summary, commits, screenshot
            FROM report_snapshots WHERE created >= ? AND (summary != '' OR commits != '[]') ORDER BY created DESC LIMIT 500`).all(since)
            .map(({ commits, repo, ...s }) => {
                const list = JSON.parse(commits);
                return { ...s, folder: repo ? path.basename(repo) : '', commitCount: list.length, commits: list.slice(0, 5).map(c => ({ hash: c.hash, subject: String(c.subject || '').slice(0, 200), date: c.date })) };
            });
        return {
            workspaces,
            projects: db.prepare('SELECT * FROM projects ORDER BY created DESC').all(),
            drawer: workspaces.flatMap(w => drawer.summaries(w.id)),
            docs: counts('SELECT project, count(DISTINCT name) AS n FROM repo_docs GROUP BY project'),
            tasks: counts("SELECT project, count(*) AS n FROM tasks WHERE status != 'Done' GROUP BY project"),
            folders: counts('SELECT project, count(*) AS n FROM repo_links GROUP BY project'),
            reports: counts('SELECT project, count(*) AS n FROM report_snapshots GROUP BY project'),
            updates,
        };
    }

    /** The newest copy of every note in every project, with how many versions were kept. */
    function docs() {
        const seen = new Map();
        for (const d of db.prepare(`SELECT d.id, d.workspace, d.project, d.name, d.created, length(d.content) AS size, s.repo FROM repo_docs d
            LEFT JOIN snapshots s ON s.id = d.snapshot ORDER BY d.created DESC`).all()) {
            const key = `${d.project}\0${d.repo || ''}\0${d.name}`, hit = seen.get(key);
            if (hit) hit.versions++;
            else { const { repo, ...rest } = d; seen.set(key, { ...rest, folder: repo ? path.basename(repo) : '', versions: 1 }); }
        }
        return [...seen.values()];
    }

    return { state, docs };
}
