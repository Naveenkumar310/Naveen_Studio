# Changelog

## 0.3.3 — 2026-11-28

New **Skills** page: every Claude skill in the workspace's linked project folders (`.claude/skills` and `.agents/skills`) and on this Mac (`~/.claude/skills`, skills synced from claude.ai, plugin skills), laid out as a library: grouped by Sources or Kinds, with a path bar, folder chips, folder cards and a card per skill. Every skill has its own glossy icon, drawn from its name and kind. A skill page shows what it is made of (instructions, references, scripts, assets), each copy with its path and last change, flags copies whose SKILL.md differs ("2 versions"), and shows the skill's real folder as a file tree: click any text file to read it (read-only). Skills are read live when the page opens or on *Check again*; nothing is stored or changed, symlinked skill folders are followed only inside their own project folder or `~/.claude`, and each workspace sees only its own projects' skills. Four new tests (41 total).

Navigation (experimental): the sidebar is replaced by a floating bottom dock with magnifying icons, a sliding highlight, a Projects panel and a More panel; the workspace switcher moved to the header. The owner did not like it; three different directions are in `docs/concepts/navigation-ideas.html` and one of them will replace the dock.

## 0.3.2 — 2026-11-26

Pages now recover on their own: the app retries every 3 seconds while the local service is unreachable (instead of staying on "Opening your workspace…"), project pages, the Overview chart and docs retry their data, and a page that fails to render shows *Try again* instead of a blank app. The service also serves the built app, so http://127.0.0.1:4310 works without the dev server, and the Finder launcher builds, waits until the service answers, then opens it. Added an in-app Guide (docs/GUIDE.md). Every page was checked in Chrome and WebKit (Safari's engine) across both workspaces.

## 0.3.1 — 2026-11-26

Bulk import of existing project folders into separate workspaces, with branch clones of one repository grouped into one project. Added the evening auto-update with Settings controls, per-folder state on project pages, git health added up across a project's folders, sorting by last commit, SSH host alias resolution for repository links, plain HTML sites detected as Web, up to 1,000 commits per report with a collapsible list, the Google Sans Flex typeface, live links taken from each project's own docs, screenshots that remember their address, and strictly read-only git access. Six new tests (36 total).

## 0.3.0 — 2026-11-26

Turned My Studio into a personal drawer. Added end-of-day reports (`bin/studio-report.mjs`) with git state, version, tech, read-only doc copies, Cloudflare deploy links from Wrangler output, extra links and full-page screenshots; an Inbox for unlinked folders; folder linking and unlinking; an outbox for reports made while the app is stopped; and a close-session step that sends the report. Added the Overview dashboard (stat tiles, activity chart, Needs attention, latest screens, recent reports), a sidebar layout, Mobbin-scale spacing with the bundled Google Sans Flex font (as on m3.material.io), feature-card drawer with L/M/S sizes, and project pages with a screenshot viewer, version scrubber, timeline, builds, visuals compare, docs and notes. Fixed silent loss of unsaved document edits, silent overwrite of outside edits (409 conflicts), DNS-rebinding reads, "Scan now" doing nothing while paused, remote images in Markdown previews, partial document saves blanking fields, and duplicate commits across reports. Added 20 unit and HTTP tests and rewrote the browser tests.

## 0.2.0 — 2026-11-26

Replaced the left sidebar and permanent assistant with compact top navigation, full-width project gallery and on-demand retrieval sheet. Added project detail pages, persistent task board/list, drag-and-drop and keyboard-accessible status changes, project/task editing, priorities, owners, due dates, task-derived progress, project filters/search/sorting, My tasks, and workspace-safe project/document links. Preserved Markdown library, version history, full-text search, activity, settings and backups. Added a Finder launcher and a permanent project location. Added five project-management regression tests and isolated Playwright browser flows.

## 0.1.0 — 2026-11-26

Initial local-first foundation: React/TypeScript desktop UI, loopback Node service, four isolated workspaces, dynamic workspace creation, SQLite persistence, project status/grid/list, Markdown editor and live preview, tabs, favorites, version history, full-text command palette, incremental watcher, indexing controls, activity, source-cited local retrieval, local backups and disconnected provider catalog. Added security/architecture/design/data/integration documentation and regression tests. Semantic search, real provider adapters, automation and advanced filesystem features remain pending.
