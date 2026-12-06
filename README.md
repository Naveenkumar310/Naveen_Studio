# Naveen Studio

A local-first personal drawer for your projects: every project's git state, versions, Cloudflare deploy links, docs, screenshots, tasks and notes in one place on this Mac. Later capabilities are tracked in [docs/ROADMAP.md](docs/ROADMAP.md).

## Start

Clone the repository anywhere on your Mac. Double-click **Start Naveen Studio.command** in Finder. It installs dependencies on first run, builds the app, starts it and opens **http://127.0.0.1:4310** once it answers. Keep the Terminal window open while using the app; Control-C stops it.

Want it as a Mac app? Run `node bin/studio-app.mjs` once: it puts **Naveen Studio.app** (with the Bite icon) in your Applications folder. Open it from Spotlight, Launchpad or the Dock; it opens the studio, and starts it first if needed. `node bin/studio-app.mjs --remove` takes it away.

New here? Read the **[guide](docs/GUIDE.md)** — the same guide is in the app under *Guide*.

## Project structure

```
app/                 React + TypeScript interface (Vite)
  main.tsx           shell: header, navigation, forms, settings
  Lock.tsx           PIN gate, PIN setup and settings
  Morning.tsx        Morning Pull, one project at a time
  MorningSettings.tsx  Morning Pull settings card
  Memory.tsx         Claude's memory notes, read-only
  Overview.tsx       dashboard: stat tiles, activity chart, needs attention
  Drawer.tsx         drawer grid and project pages
  Charts.tsx         hand-written SVG charts
  Library.tsx        Markdown editor with versions
  Skills.tsx         Skills library and skill pages
  skillArt.tsx       generated skill icons and folder art
  Tasks.tsx          task board and lists
  style.css          design tokens and styles
server/              local API (Express + SQLite)
  index.js           starts the service
  app.js             routes, host/origin checks, report endpoint, scans
  store.js           documents, versions, full-text search
  projects.js        projects and tasks
  drawer.js          reports, inbox, folder links, builds, docs, screenshots
  auto-update.js     evening auto-update
  skills.js          reads skills live from linked folders and ~/.claude
  lock.js            PIN lock: hash, sessions, wrong-try waits
  morning.js         per-folder git check, pull and merge
  morning-pull.js    daily check, decisions, the text, settings
  mac.js             LaunchAgent and iMessage
  memory.js          reads ~/.claude/projects/*/memory
  migrate.js         numbered schema upgrades, checked copy first
  restore.js         lists backups and puts one back
reporter/collect.js  reads one project folder (git, docs, tech, deploy links)
bin/studio-report.mjs  end-of-day report command
bin/studio-morning.mjs Morning Pull job (run by the LaunchAgent; --check to check by hand)
bin/studio-restore.mjs puts a backup back (Naveen Studio stopped)
bin/studio-app.mjs     makes Naveen Studio.app in ~/Applications (--remove to undo)
bin/studio-icons.mjs   draws the Bite icons: bin/mac/*.icns and public/ (web app icons)
tests/               Node unit and HTTP tests; tests/browser/ Playwright tests
docs/                architecture, data model, design system, integrations, roadmap, progress
Start Naveen Studio.command  Finder launcher
```

Created at runtime and never committed: `system/` (database, settings, report key, inbox, outbox), `workspaces/` (Markdown and screenshots), `backups/`.

## Run

Requires Node.js 22 and npm. From this directory:

```sh
npm install
npm run dev
```

With **Start at login** on (Settings, or `node bin/studio-service.mjs on`), Naveen Studio always answers at **http://127.0.0.1:4310** without a Terminal window; after pulling new code, run `npm run build` and `node bin/studio-service.mjs restart`. `npm run dev` is for development: open **http://127.0.0.1:5173** (Vite, with live reload); it starts the service on **127.0.0.1:4310** only when the background copy is not running. `npm run build` then `npm start` runs the built app at **http://127.0.0.1:4310** only (this is what the launcher does). Both bind to loopback only. Run the unit and HTTP tests with `npm test`.

If the service stops or restarts, open pages show a notice and reconnect by themselves; a page that fails to render shows *Try again* instead of a blank screen.

## Use

- **Morning**: every morning Naveen Studio checks GitHub for every linked folder and asks, one project at a time, whether to pull what teammates pushed (Pull, Merge for me, Check again, Skip). A short iMessage tells you how many projects changed. See the Guide.
- **PIN lock**: set on first open, asked on every open.
- **Memory** (under More): Claude Code's memory notes on this Mac, read-only.
- **Overview**: greeting, stat tiles for commits, reports, deploys and open tasks with seven-day trends and "vs last week", an activity chart (commits, reports, deploys or tasks; 7, 30 or 90 days; hover for each day, or open the table view), a Needs attention list (unpushed commits, uncommitted files, overdue tasks, Inbox reports), the latest screens and recent reports.
- **Drawer**: every project as a large card with its newest screenshot. Filter by type (Web, Mobile, Tool, Other) and status, search, sort, and switch card size (L, M, S). Hover a card to scroll through its full-page screenshot.
- **Project page**: Overview (screenshot viewer with a version scrubber, thumbnails and full screen; details with branch, commit, pushed and uncommitted state, live link, linked folder and a 30-day commit sparkline), Tasks (board and list), Timeline (one entry per report), Builds (deploy links, plus links you add), Visuals (grid, or before/after compare), Docs (read-only copies of the project's README, CHANGELOG, handoff notes and `docs/*.md`) and Notes (linked Library documents).
- **Skills**: a library of every Claude skill in the workspace's linked project folders and in `~/.claude` (personal, claude.ai-synced and plugin skills): Sources/Kinds grouping with a path bar, folder cards, a generated icon per skill, where each copy lives, a warning when copies differ, and each skill's folder as a file tree with read-only text files. Read live; nothing is stored or changed.
- **Tasks**, **Library** (Markdown editor with preview, version history and approval before overwriting), **Activity**, and Workspaces, AI Agents, Settings, Guide and Developer Tools under More in the bottom dock (the navigation is being redesigned; ideas in `docs/concepts/navigation-ideas.html`).
- ⌘K searches projects, tasks and full document text in the current workspace.

## End-of-day reports

At the end of a session, the `close-session` skill runs the reporter in the project folder:

```sh
node "<Naveen Studio folder>/bin/studio-report.mjs" --summary "What changed today" --link "Production=https://…"
```

It reads only that folder: git branch, commit, today's commits, unpushed and uncommitted counts, remote URL (credentials removed), version from package.json or the latest tag, tech from package.json and config files, the docs listed above, and Cloudflare deploy links from Wrangler's output. It takes a full-page screenshot of the newest production link (or `--screenshot <url>`) with the installed Chrome, then sends everything to Naveen Studio on this Mac.

- A folder's first report waits in the **Inbox**. Choosing a project there links the folder; later reports from it go straight to that project. Unlink it from the project page or Settings.
- If Naveen Studio is not running, the report is saved to `system/outbox/` and imported at the next start.
- **Evening auto-update** (Settings, on by default at 7 pm): once a day Naveen Studio runs the same reporter for every linked folder that has not reported that day, taking a screenshot of the project's live link at most once a week. It runs only while Naveen Studio is open; "Run now" starts it immediately.
- Remotes that use SSH shortcuts such as `github-work` are resolved to their real host (read from `~/.ssh/config` with `ssh -G`; nothing connects).
- Cloudflare links need Wrangler's output file: deploy with `WRANGLER_OUTPUT_FILE_DIRECTORY=.wrangler/output` (for example in the deploy script). Links can also be added by hand on a project's Builds tab.
- Run with `--help` for all options, or `--dry-run` to see what would be sent.

## Storage

- `workspaces/<id>/*.md`: canonical Markdown content.
- `workspaces/<id>/assets/`: report screenshots.
- `system/studio.sqlite`: metadata, projects, tasks, reports, deploy links, copied docs, versions, activity, FTS5 index.
- `system/configurations/`: indexing preferences and the private report key (`ingest-token`, readable only by your user).
- `system/inbox/`, `system/outbox/`: screenshots for unfiled reports; reports saved while the app was stopped.
- `backups/studio-<timestamp>/`: database and `workspaces/` backup.

The starter has no fabricated projects, documents, reports or connected agents. See [SECURITY.md](SECURITY.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [docs/PROGRESS.md](docs/PROGRESS.md).

## Backup recovery

Create a backup in Settings; Naveen Studio also keeps a checked copy by itself before every schema upgrade (`backups/pre-v…`). To put one back, stop Naveen Studio, then:

```sh
node bin/studio-restore.mjs            # lists the backups, newest first
node bin/studio-restore.mjs <name>     # restores one; what is there now is kept as backups/before-restore-<time>
```

It checks the backup before changing anything and checks the result. A one-click restore in Settings is planned.

## Browser verification

`PLAYWRIGHT_CHANNEL=chrome npm run test:browser` runs the browser tests with the installed Google Chrome (or run `npx playwright install chromium` and omit the variable). They start isolated services on ports 4311 and 5174 with temporary data and never touch your workspaces.
