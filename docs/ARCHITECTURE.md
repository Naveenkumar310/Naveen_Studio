# Architecture

Two parts: **§1 is what runs today**, and **§2–8 are the target for the `studio-os` plan**. The target is a proposal waiting for review; nothing in §2–8 is built yet. Read `docs/AUDIT.md` first.

## 1. Today (0.4.0)

The browser runs a React/TypeScript app (Vite in development, `dist/` served by the service otherwise). `/api` goes to an Express service on 127.0.0.1:4310. No cloud dependency at runtime; Google Sans Flex is bundled.

**Server.** `server/app.js` builds the app (`createStudio`): host and origin checks, PIN gate, report ingest, workspace routes, the watcher, scans, outbox import, backups, the evening timer. `server/store.js` owns SQLite (WAL), Markdown writes, versions, 409 on conflicting saves, FTS5. `server/projects.js`: projects, tasks, document links. `server/drawer.js`: reports, Inbox, folder links, snapshots, deploys, copied notes, screenshots, summaries, activity series. `server/skills.js`, `server/memory.js` and `server/flowcharts.js` read outside folders live and read-only. `server/everywhere.js` gives the read-only All Projects view. `server/lock.js`: PIN. `server/morning.js` and `server/morning-pull.js`: Morning Pull. `server/mac.js`: LaunchAgent and Messages. `server/migrate.js`: numbered schema steps with a checked copy first. `server/restore.js` and `bin/studio-restore.mjs`: list backups and put one back while the service is stopped. Intelligence (M1, 8 Dec): `server/knowledge.js` (entities, links with evidence, checkpoints, grants), `server/indexer.js` (reads a project's linked folders into facts with file and line, no model), `server/learning.js` (scope, risk, repeat and conflict rules for what agents report), `server/context.js` (the session-start context, built by code within a budget), Mac-only `/api/agent/*` routes; `bin/studio-hook.mjs` prints the context at session start and `bin/studio-agent.mjs` is what a session runs to report back.

**Security checks.** Every request must use a loopback Host (blocks DNS rebinding) or the one shared tunnel address; other Origins get 403. `POST /api/ingest` needs the key in `system/configurations/ingest-token` and refuses requests with an Origin header. No endpoint accepts a filesystem path. Details in SECURITY.md.

**Reporter.** `bin/studio-report.mjs` with `reporter/collect.js` runs inside one project folder: git metadata (`GIT_OPTIONAL_LOCKS=0`), package.json, every Markdown note, Wrangler output, an optional screenshot. It posts with the key, or writes to `system/outbox/`.

**Client.** `app/main.tsx` is the shell: top bar and Spaces panel (`app/Spaces.tsx`), ⌘K palette, forms, unsaved-edit guard. Pages: `Home.tsx` and `LivingHome.tsx` (clock-based Home, task evidence, dated workspace reports and Replay, styled by `home.css` and `living.css`), `AllProjects.tsx` + `Deck.tsx` + `Drawer.tsx` + `ProjectHero.tsx` (projects), `Morning.tsx`, `Tasks.tsx`, `Library.tsx`, `Skills.tsx`, `Memory.tsx`, `Overview.tsx`, `Flowcharts.tsx`, `Lock.tsx`. Shared motion and parts in `app/glow/`. Looks: `app/glow.css` (dark), `app/sky.css` (light, all under `[data-theme=light]`), `app/theme.tsx`. The client polls `/state` every 10 seconds; Home and Settings also listen to `/api/w/:w/events/stream`. `app/cache.ts` keeps the last answers in page memory only (never on disk), emptied when the studio locks: pages opened again show at once and refresh quietly, and after login the other workspaces and All Projects are fetched while the browser is idle (a project's data when the pointer reaches its card). While data is on its way a page shows nothing; `app/Pending.tsx` adds one quiet line only after 2.5 seconds. JSON answers over one packet go out Brotli- or gzip-compressed (`server/app.js`).

**Scheduled work.** Morning Pull: LaunchAgent `local.mystudio.morning-pull` at 9:00. Evening update: `setInterval` in the service at 19:00, only while it runs.

## 2. Principles for the target

1. **Collect by itself, act only when asked.** Observing is automatic once a source is approved. Changing anything outside Naveen Studio's own data needs a permission, and most actions need a yes each time.
2. **One workspace at a time for anything that thinks.** Retrieval, briefings, memory and automations are always scoped to one workspace. The only cross-workspace screen is the read-only All Projects view you open on purpose.
3. **Everything is an event first.** Sources write events. Screens, memory and automations read events. Nothing is collected twice.
4. **Nothing heavy stays on.** At most one model in memory, loaded on demand and unloaded after use. Background jobs run one or two at a time and back off under memory pressure or on battery.
5. **Adapters, never shortcuts.** Every outside system sits behind an adapter with a declared contract, a real health check and a permission set. No reading another app's private files, no reusing another app's credentials.
6. **Show only what is verified.** No fabricated status, results or connections (unchanged from AGENTS.md).

## 3. Target shape

```
                       ┌──────────────── this Mac ─────────────────────────────────────┐
  Sources (observe)    │  studio-core (Node, one process, LaunchAgent, 127.0.0.1:4310)  │
  ─────────────────    │  ┌───────────┐  ┌────────────┐  ┌────────────┐  ┌───────────┐  │
  Claude Code hooks ──►│  │ Ingest    │─►│ Event log  │─►│ Projections│─►│ API + SSE │──┼──► UI (Mac, phone)
  Codex notify     ──►│  │ (per-     │  │ (append-   │  │ home, replay│ │ (PIN,     │  │
  Reporter (git)   ──►│  │  source   │  │  only)     │  │ activity   │  │  sessions)│  │
  Morning check    ──►│  │  tokens)  │  └─────┬──────┘  └────────────┘  └───────────┘  │
  KAIRO            ──►│  └───────────┘        │                                         │
                       │        ┌──────────────┼──────────────┬──────────────┐          │
                       │        ▼              ▼              ▼              ▼          │
                       │  ┌──────────┐  ┌────────────┐  ┌───────────┐  ┌────────────┐   │
                       │  │ Job      │  │ Memory     │  │ Intelli-  │  │ Approvals  │   │
                       │  │ engine   │  │ (candidates│  │ gence     │  │ queue      │   │
                       │  │ (sched., │  │  → approved│  │ (context, │  │ (one place │   │
                       │  │  runs,   │  │  → archive)│  │  router,  │  │  for every │   │
                       │  │  retries)│  └────────────┘  │  governor)│  │  "yes?")   │   │
                       │  └────┬─────┘                  └─────┬─────┘  └────────────┘   │
                       │       ▼                              ▼                          │
                       │  Adapter registry: git · GitHub · Claude Code · Codex · Ollama  │
                       │  · KAIRO · Figma · macOS (Keychain, Messages, notifications)    │
                       └────────────────────────────────────────────────────────────────┘
                             │ workers (child processes)      │ loopback HTTP
                             ▼                                ▼
                       reporter, git fetch, Chrome      Ollama :11434 (on demand)
                       screenshot (one at a time)       KAIRO (own process; mic, Whisper, voice)
```

**Processes.** One always-on service, `studio-core`, started at login by a LaunchAgent with `KeepAlive`. It replaces the Morning Pull LaunchAgent and the in-app evening timer, so scheduled jobs run whether a browser is open or not. Heavy work (reporter, `git fetch`, Chrome screenshots) runs in short-lived child processes. Ollama stays the existing Homebrew service; models load only for a request. KAIRO stays its own project and process; Naveen Studio talks to it over loopback HTTP with a token (INTEGRATIONS.md). A small Swift helper does what Node cannot do safely: Keychain reads and writes, and notifications.

**Resource governor** (inside the intelligence layer and the job engine). It reads memory pressure (`memory_pressure`, `vm_stat`) and power state (`pmset -g batt`) before starting work. On "warn" pressure or below 20% battery, AI jobs and screenshots wait. Only one model request runs at a time, with `keep_alive` of 2 minutes or less. Budgets are acceptance tests in ROADMAP.md.

## 4. Modules (engine) and who owns what

| Module | Owns | Built from |
| --- | --- | --- |
| Projects | projects, tasks, folder links, reports, deploys, notes, flowcharts | today's `projects.js`, `drawer.js`, `flowcharts.js`, `everywhere.js` |
| Agents | agent registry, grants per workspace, health checks, run history | new; replaces the AI Agents placeholder |
| Skills | discovered skills, usage, proposals, installs, versions | today's `skills.js` + new lifecycle (§7) |
| Memory | memory items, candidates, sources, approvals, retention | today's `memory.js` (one source among several) + new store |
| Automations | jobs, schedules, runs, retries, pauses, permissions | new job engine; absorbs Morning Pull and the evening update |
| Replay | the day and the week rebuilt from events | new projection over the event log |
| Research | questions, sources, saved answers | new; uses the intelligence layer with sources |
| Library | your own Markdown documents, versions | today's `store.js` |
| Growth | learning items, reviews, BuildLadder imports, progress | new |
| Settings | workspaces, security, sources, adapters, backups, appearance | today's Settings, extended |

**Intelligence layer** (shared, not a screen): it builds context from one workspace (FTS5 now, local embeddings later if they pass the budget), routes to a provider (local Ollama by default; any cloud provider only through an authorised adapter), returns every answer with its sources, and stores the request and answer as events. KAIRO is the **voice** in front of it: KAIRO listens and speaks, Naveen Studio knows and asks permission.

**Voices** (Phase 6a, `server/voice.js`): KAIRO, ATLAS and LYRA read the briefing and answers aloud. The service makes the sound with Kokoro in a short-lived child process and the page only plays it, so a phone can listen. On loopback, app/Kairo.tsx supports one spoken question at a time with on-device English recognition. Six built-in skills read the current workspace state. Other questions use the existing ask endpoint. No skill Markdown is executed.

## 5. Screen map

Four places, not ten. The top bar stays as it is: wordmark (Home), back, search/ask (⌘K), voice, Spaces, lock. Spaces lists the four places and their pages; there is no sidebar and no dock.

```
PIN ──► Home   (variation 1 "Briefing", chosen 6 Dec: the sentence leads; docs/concepts/home-os.html)
        ├─ Needs you (approvals queue: Inbox folders, Morning decisions, memory, skill proposals, automation asks)
        ├─ Continue (unfinished work: dirty folders, unpushed commits, open sessions, tasks due)
        ├─ Showcase (latest-moved project: live site, what changed)
        ├─ Replay (time control: today ◄► this week; opens the full Replay view)
        └─ Learn (one recommendation from Growth)

Projects ── All Projects (Cards · Grid · Updates · Flowcharts · Documents; workspace filter)
        └─ Project ── hero + report scrubber · Tasks · Timeline · Builds · Visuals · Flowcharts · Docs · Notes · Sessions (new: agent runs and events for this project)
                    └─ Morning (dot sphere + dot-matrix count; Pull · Merge · Skip), flowchart viewer, document reader

Knowledge ── Library (your documents) · Research (questions with sources) · Memory (approved, queue, sources) · Skills (library, proposals, installs) · Growth (learning, reviews)

Studio ── Agents (registry, grants, health, runs) · Automations (jobs, runs, pause, history) · Settings (workspaces, sources, security, backups, appearance) · Guide

Always: search/ask (⌘K) · voice (push to talk, KAIRO) · approvals badge · lock
```

What disappears as separate pages: Overview (its charts move into Replay), Activity (becomes the event list inside Replay), Developer Tools (moves into Settings), Morning as a menu item (its check becomes a workflow; **the Morning screen itself stays, with its dot sphere and dot-matrix count**, reached from Needs you and from Spaces), Workspaces (Settings). Light mode: every new screen needs its `sky.css` rules from the start.

## 6. Integration contracts (summary)

Every adapter implements the same contract (full detail in INTEGRATIONS.md):

```
id, kind            'claude-code' | 'codex' | 'github' | 'ollama' | 'kairo' | 'figma' | 'macos' | 'git'
capabilities        ['observe', 'read', 'propose', 'act-local', 'act-project', 'act-external']
health()            → { ok, checkedAt, detail }       real check, never assumed
observe(sink)       pushes events (hooks, notify, polling) — optional
call(action, input, ctx)                              ctx = { workspace, grant, runId, dryRun }
                    → { ok, output, events[], cost }  refused if the grant lacks the capability
limits              timeout, max concurrent, retry policy, max payload
credentials         Keychain item names only; never values in config or logs
```

## 7. Agent and skill lifecycle

**Agents** (Claude Code, Codex, KAIRO, local Ollama, later others):

| Stage | Meaning | Who moves it |
| --- | --- | --- |
| Available | An adapter exists in the code | Developer |
| Configured | Its credential (if any) is in the Keychain; its interface is found | You, in Studio → Agents |
| Granted | Capabilities given for one workspace (e.g. Personal: observe + propose) | You, per workspace |
| Healthy | The last real health check passed; shown with its time | The adapter |
| Running | Each run has a record: who asked, inputs, outputs, events, duration, result | Job engine |
| Suspended | Three failed runs in a row, a failed health check, or your pause | Automatic or you |
| Removed | Grants revoked, credential deleted, history kept | You |

Today Claude Code and Codex stay at **Available, observe only** (hooks and notify). Naveen Studio does not start either of them until a supported, authorised interface is set up (CLAUDE.md).

**Skills**:

1. **Discovered**: read live from approved folders (today's Skills page), with every copy and version.
2. **Observed**: usage arrives as events (Skill tool calls from Claude Code hooks).
3. **Signal**: a correction is linked to a skill or topic. Sources, in order: Claude's `feedback` memory notes, corrections you mark in Naveen Studio, then (only after opt-in) prompt text.
4. **Proposal**: three or more signals on one theme within 30 days make a proposal: a draft change kept in Naveen Studio's database (`skill_proposals`, built 6 Dec), with the evidence linked. Never written into a skills folder before it is approved and installed, and then only into a personal skills folder (`<Claude profile>/skills/`); project folders stay read-only.
5. **Tested**: a checklist and test prompts; with an authorised agent, a dry run in a throwaway folder, results attached. Untested proposals cannot be approved.
6. **Approved → Installed**: you choose the target folder; the old version is backed up and the new version recorded.
7. **Monitored**: corrections after install are counted against the new version.
8. **Rolled back / Retired**: one click restores the backup.

Naveen Studio never edits CLAUDE.md, AGENTS.md or any agent's instructions by itself. It can only propose a change for you to apply.

## 8. Migration and rollback

- **Branches and versions.** All work on `studio-os`. A phase merges into `main` only after its acceptance tests pass and you say yes; each merge is tagged (`v0.5.0`, …). Nothing is pushed without your say-so.
- **Schema.** One runner (`server/migrate.js`) applies numbered migrations in order, records `PRAGMA user_version`, and before each step takes an online backup (`db.backup`) to `backups/pre-<version>-<time>/` and runs `PRAGMA integrity_check` after. Until Phase 6 every migration only adds (new tables or columns, never drops or renames), so the previous tag still runs against the new database (expand first, contract later).
- **Feature flags.** `system/configurations/features.json`. Every new module ships off and is switched on after its acceptance tests.
- **Rollback, in order:** (1) switch the flag off; (2) if the schema is the problem: stop the service, export events written since the backup to JSON Lines, check out the previous tag, restore the pre-migration backup, start, re-import the export.
- **Recovery is tested.** A unit test restores a backup into a temporary folder and compares row counts and the integrity check. A guided restore in Settings follows in Phase 0.
- **Outside the repo.** Hook and LaunchAgent installers keep a backup of the file they change and add only entries marked as Naveen Studio's, so uninstalling removes exactly those.
