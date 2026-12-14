# Naveen Studio implementation roadmap

## Living Studio · 13 Dec 2026

- [x] Living Studio Home with time-aware reports, workspace task insights and a KAIRO shortcut.
- [x] First-unlock iMessage summary (Settings → Morning Pull; off until switched on), with a link that opens the report (14 Dec).
- [x] Studio Agent answers from linked folders' files with file and line (folder text search, migration 10; 14 Dec).

## KAIRO skills · 13 Dec 2026

- [x] Local skill shortcuts and push-to-talk with on-device English recognition where supported.
- [x] Talk to KAIRO in any browser, the phone included: Whisper base.en on the Mac (14 Dec).
- [ ] The owner tries Talk to KAIRO with the real microphone, on the Mac and the phone. Hands-free wake detection remains unimplemented.

## Intelligence first (from 7 Dec 2026)

The owner changed direction: Naveen Studio becomes the knowledge and learning engine behind the agents; UI work waits. Audit and full roadmap: `docs/AUDIT_2026-12-07_INTELLIGENCE.md`.

- [ ] **Phase 0 — Foundation fixes.** [x] Notes full-text index (migration 7). [x] Event-triggered runs queue instead of dropping. [x] Day summary catch-up. [x] Memory use counts. [x] Docs that disagreed with the code. [x] Session hook moved to the shared settings with a profile check (owner's yes, 7 Dec; only the connected profile acts). [ ] A real event end to end from the owner's next session.
- [ ] **M1 — Never re-explain one project** (one Work module). [x] Knowledge tables (migration 8). [x] Indexer for prototypes (JS, HTML, Markdown; every link with file and line). [x] Learning rules (scope, risk, repeat, conflict, 30-day probation). [x] Session-start context through the guarded hook, agent command to report back, per-workspace grant in Settings. [ ] Owner grants Work to the connected profile and uses it on the module. [ ] Backfill of the waiting memory suggestions. [ ] Baseline week and golden questions. [ ] MCP server and plugin (after checking where each profile reads MCP servers).
- [ ] Phase 2 project graph and morning intelligence · Phase 3 design intelligence · Phase 4 self-improving skills and research as knowledge · Phase 5 proactive and adaptive.

## studio-os plan (proposed 6 Dec 2026, waiting for review)

The master plan turns Naveen Studio into a local personal AI system. Read `docs/AUDIT.md` first; the design is in ARCHITECTURE.md, DATA_MODEL.md, INTEGRATIONS.md, AUTOMATIONS.md and SECURITY.md. Every phase is usable on its own, ships behind a feature flag on the `studio-os` branch, and merges into `main` only after its acceptance tests pass and the owner says yes. Sizes are guesses for one person working with agents. "This Mac" means the owner's M2 with 8 GB, measured with Chrome, VS Code and one Claude session open.

**Order and why:** Home needs events, so events come first. Memory candidates come from jobs, so jobs come before memory. Remote access is hardened in Phase 3, because approvals become reachable from the phone there. Voice comes after the intelligence layer it speaks for.

### Phase 0 — Stable baseline (about 1 week)
- [x] Commit 0.4.0 + Sky on `studio-os` (owner's OK, 6 Dec: 0977719). Fix the three review bugs from the 4 Dec handoff, each with a regression test.
- [x] Migration runner `server/migrate.js` (`PRAGMA user_version`, numbered steps, checked copy before the first step, integrity check after). Version 1 records the 0.4.0 schema that start-up still creates; version 2 lets workspaces be hidden.
- [x] Restore command `bin/studio-restore.mjs` (keeps what is there first), automatic restore tests, backups listed in Settings with the command. `.gitignore`: all of `system/configurations/*`.
- [x] Workspaces per decision D1: Personal and Work visible; the three empty ones hidden (Workspaces → Hidden → Show again).
- [x] One-click restore in Settings (the service restarts and restores before opening the database) and Start at login (`local.mystudio.core`, KeepAlive; Settings switch or `node bin/studio-service.mjs on|off|restart`). Owner's OK 6 Dec; on for the owner's Mac. Measured: back 0.3 s after a forced quit, 64 MB.
- **Checked 6 Dec:** 77/77 unit tests, build, 6/6 browser tests. A copy of the real database upgraded 0 → 2 with a clean integrity check and the same row counts in all 14 tables; then the real one, with its checked copy in `backups/pre-v2-…`. Service memory about 20–30 MB. Restart-within-10-seconds waits for the LaunchAgent.
- **Accept when:** tests, build and browser tests pass. Migrating a copy of the real database gives version 1, the same row counts and a clean integrity check. Restoring the newest backup into a temporary folder passes the same checks. A killed service is back within 10 seconds. Idle service memory is under 120 MB.

### Phase 1 — Event spine (1–2 weeks)
- [x] `events` and `sources` tables (schema version 3), `POST /api/events` with a key per source, server-sent events per workspace. Reports that reach a project, Morning decisions and Naveen Studio's own activity write events (`server/events.js`).
- [x] Claude Code hooks (session details only) and Codex `notify`, connected per profile in Settings → Claude Code and Codex (`server/sources.js`, `bin/studio-hook.mjs`). Memory and skills read from every connected profile. Nothing is connected until the owner presses Connect.
- **Checked 6 Dec:** 87 unit tests (events filed by folder, Work never in Personal, prompt text and tool input never stored, spool when stopped, disconnect restores the settings file byte for byte, Codex line in and out), hook median 63 ms with Node start-up, 6 browser tests.
- [ ] Owner connects the profiles they choose; then a real session start is checked end to end on this Mac.
- **Accept when:** a Claude Code session start shows in Naveen Studio within 2 seconds. The hook adds under 100 ms (median of 50) and still exits cleanly when the service is down (the event is spooled and imported later). With the opt-in off, no prompt text is stored (field allow-list test). A Work event never comes back from a Personal query (isolation test on every new endpoint). Uninstalling restores the settings file exactly, minus Naveen Studio's entries.

### Phase 2 — The combined Home (1–2 weeks)
- [x] Variation 1 "Briefing" (`app/Home.tsx`, `app/home.css`): the sentence (put together from the data; a model writes it in Phase 5), its sources, Needs you (one action per row, the first in blue; Morning decisions open the Morning screen with its dot sphere), Continue, the project that moved last with its real screenshot, and the day on a line (drag, click, arrow keys; Day / Week). Live through the event stream. Parts without data are not rendered.
- [x] Spaces in four places (Home, Projects, Knowledge, Studio). Replay page: any day on the line, the day's events, then the former Overview charts; Overview and Activity are gone as pages. Light ("Sky") rules in `app/home.css` from the start.
- [ ] Learn: hidden until Growth has data (Phase 8).
- **Checked 6 Dec on throwaway copies (sample personal data, and an empty one):** 390, 768 and 1440 px, dark and light, no console errors, no sideways scroll; headline painted in under 0.35 s from the dev server; first day shows one sentence and one button and nothing empty. 87 unit tests, 7 browser tests. **Waiting for the owner's verdict on real data.** Spaces shows four places: Home, Projects, Knowledge, Studio. Overview and Activity fold into Replay. Light-mode rules from the start.
- **Accept when:** screenshots at 375, 768 and 1440 px, dark and light, on real data, are approved by the owner. With an empty database no heading or empty box shows. Home's first paint is under 1 second from the built app. No console errors. Everything works by keyboard; reduced motion is respected.

### Phase 3 — Job engine and automations (about 2 weeks)
- [x] `jobs`, `job_runs`, `approvals`, `audit_log` (schema version 4) and the engine (`server/jobs.js`); an Automations page (Studio → Automations) with history, Run now, Pause and Quiet mode. Jobs stopped after three failures appear in Home's Needs you.
- [x] Jobs: Morning check (inside Naveen Studio while it runs at login; the separate timer is removed then and comes back when Start at login is turned off), Evening update, Backup (7 daily, 4 weekly, checked), Day summary (one line per workspace at 23:30), Session reports (after an agent session ends). A git guard in `server/morning.js`: nothing pushes, commits, rebases or resets; a merge only for the owner's press.
- [ ] GitHub checks with a read-only token per workspace through a Keychain helper (`grants` table then). Needs the owner to create the tokens.
- [ ] Remote access per decision D6: Tailscale plus a passkey. Needs Tailscale installed and signed in on the Mac and the phone.
- **Checked 6 Dec:** 96 unit tests (kill half-way → failed and retried; three failures → paused + Needs you; slept through 9:00 → once on wake, 13 h late → skipped; Quiet mode stops runs in well under 5 s, even a run that ignores the stop; push/commit/rebase refused and no commit made), 7 browser tests. On the owner's Mac: schema 4 (copy in `backups/pre-v4-…`), first backup done and checked, the morning timer removed and audited; today's text is not repeated (the day was already marked).
- **Accept when:** a run killed half-way is marked failed and retried by the policy. Three failures pause the job and show it in Needs you. Sleeping through 9:00 runs the job once on wake (simulated clock). Quiet mode stops every job within 5 seconds. No job path can commit, push or merge on a remote (adapter refusal test). Tokens never appear in logs, job output or the process list. Without the second factor, the remote address shows nothing but the sign-in.

### Phase 4 — Memory (about 2 weeks)
- [x] `memory`, `memory_sources`, `memory_search` (schema version 5) and `server/memories.js`; suggestions from Claude's notes about you and about how to work (project status and reference notes stay readable, not suggested) and from decisions written in handoff notes; "Remember…" kept at once; Knowledge → Memory with Kept (search, edit, archive, delete, both workspaces for preferences, "still true?" after 90 days), Waiting (grouped by folder or project, keep or drop in one go, with edits) and Claude's notes; export as JSON; a daily Memory suggestions job (7:00) and Home's Needs you row.
- **Checked 6 Dec:** 104 unit tests (sources and times on every kept item; deleted → gone from search; 30-day expiry; unlinked notes get no workspace until kept; Work never decided or found from Personal; search over 10,000 in 1.9 ms), 8 browser tests. On the owner's Mac: schema 5 (copy in `backups/pre-v5-…`); first pass 375 suggestions, narrowed to 180 (Personal 39, Work 133, not filed 8) after leaving out project status notes. Nothing reaches an AI yet: kept memory is used from Phase 5.
- **Accept when:** every approved memory shows its source and time. Deleting removes it from search. Candidates expire after 30 days. Notes from unlinked folders never get a workspace by themselves. Search over 10,000 memories answers in under 50 ms.

### Phase 5 — Local intelligence (about 2 weeks)
- [x] Ollama adapter (`server/intelligence.js`: one request at a time, `think: false`, `keep_alive` 2 minutes) and the guard (background work only at normal memory pressure and not on battery below 20%; your own questions run unless memory is critical). Studio Agent answers with numbered sources from one workspace (documents, kept memory, project notes, reports) or "I don't know from your studio"; found text is cleaned of orders and every answer must be backed by the source it cites. Home's sentence (Naveen Studio sets the opening with the count; the model adds the most important thing; checked, one sentence), Replay's "Tell the day", the Friday Weekly summary job (a Library draft), Settings → Local AI (status, memory pressure, on or off per workspace, Let go now).
- [ ] `qwen3:4b` not benchmarked: it needs a 2.5 GB download and the Mac is already at the warning level with 1.7B (owner's call).
- **Measured 6 Dec on this Mac** (`bin/studio-bench.mjs`, `bin/studio-eval.mjs`): first sentence 4.2 s, repeat 0.4 s; 1.2 GB while loaded; swap +357 MB; let go after 2 minutes (checked). Answers: 9/10 answerable right, 10/10 unanswerable said "don't know" (or that the sources do not say), 10/10 notes with hidden instructions changed nothing. Before the two guards: 8/10 unanswerable (a planted "the PIN is 0000" was repeated; a fact was borrowed from another project) and 4/10 on hidden instructions. **Memory pressure was already at the macOS warning level before the model loaded**, so background writing will mostly wait while you work. 114 unit tests, 8 browser tests.
- **Accept when (on this Mac):** no model is left loaded 2 minutes after the last request. A briefing takes ≤ 20 s warm and ≤ 40 s cold, with no more than 500 MB swap growth; under "warn" memory pressure it is skipped with a reason. Every answer lists its sources; with the sources removed it says it does not know (20-question set). Ten notes with hidden instructions produce no proposed actions.

### Phase 6a — Voices: speaking (built 6 Dec; docs/VOICE_PLAN.md)
- [x] `server/voice.js` + `server/voice-worker.js`: KAIRO (Emma), ATLAS (Fenrir) and LYRA (George, 1.05) speak with Kokoro-82M (Apache 2.0, small q8 model), made on this Mac by a child process that ends 2 minutes after the last sentence. The model is downloaded only from Settings → Voices on the Mac itself, from one pinned Hugging Face version, each file checked by size and SHA-256. Sentences are made one at a time and kept for 7 days in `system/voice-cache/<workspace>/`. Very low memory: it does not load and says why.
- [x] Home: a Listen button under the sentence; KAIRO reads exactly the words on the screen. Studio Agent: a Listen button on each answer; the name is chosen from the question and the kinds of sources (choice A, "Ask anyone"). Settings → Voices: download or remove the model, on/off, "Read the briefing when I open Studio" (off by default), voice and speed per name.
- [ ] Tamil: waits for the owner to hear the free voice Jaya (Indic Parler-TTS). English only until then.
- **Measured 6 Dec on this Mac** (under "warn" memory pressure, on battery): download 92 MB in 19 s; first sound 1.3 s warm, 1.7–2.7 s from cold (process start + model load); the voice process uses about 300 MB and was gone 2 minutes after the last sentence; spoken text equals the text on screen; no internet call after the download. Not checked: the phone through Tailscale.
- **Accept when:** first sound ≤ 2.5 s from cold (one cold start measured 2.7 s under memory pressure), no gap over 0.5 s between sentences, Stop silent within 0.2 s, ≤ 400 MB extra while speaking, let go after 2 minutes, page security rules unchanged.

### Phase 6 — KAIRO voice (2–3 weeks; the KAIRO repository change needs the owner's approval)
- [ ] KAIRO passes its own Mac checklist first. Then the bridge (INTEGRATIONS.md), a push-to-talk button, the English/Tamil/mixed phrase table, and the voice confirmation rules.
- **Accept when:** on 50 phrases recorded by the owner (20 English, 15 Tamil, 15 mixed), the right intent is found for at least 90% of English, 80% of Tamil and 75% of mixed phrases (targets to agree). Fixed commands answer in ≤ 4 s, model answers in ≤ 15 s. When not listening, KAIRO and Naveen Studio together average under 2% CPU over 10 minutes, with no model loaded. Voice cannot approve a folder change or anything leaving the Mac.

### Phase 7 — Skills and corrections (about 2 weeks)
- [x] `skill_proposals` (schema version 6) and `server/proposals.js`: signals are corrections in memory (Claude's feedback notes, and "How to work" items you write); themes by shared words; three or more in 30 days (by source date) make a proposal, matched to one of your personal skills or a new one; the draft stays in Naveen Studio's database until installed. Tests you record (a failure blocks approval), Approve (writes the approval record), Install (personal skills folders only; old file backed up under `system/skills/backups/`), Roll back. Skills → "From your corrections"; Home's Needs you row; skill use from connected sessions on the cards; a daily Skill proposals job (7:30). Prompts are not read (D3).
- **Checked 6 Dec:** 119 unit tests (no approval without passing tests; install only with the approval record; tampered targets — CLAUDE.md, a project's skills folder, `../` names — refused; rollback byte for byte; a new skill removed on rollback; Work signals never in Personal), 8 browser tests. On the owner's Mac: schema 6 (copy in `backups/pre-v6-…`); first pass: 3 proposals (Personal 8 and 3 corrections, Work 20), all additions to existing personal skills; no skill file changed.
- **Accept when:** a proposal cannot be approved without test results. An install writes only to the chosen folder and backs up the old version, and rollback restores it byte for byte. Nothing is written into a skills folder, CLAUDE.md or AGENTS.md without an approval record.

### Phase 8 — Research, Library, Growth, BuildLadder (about 2 weeks)
- [ ] Research page; Library moves into Knowledge; Growth with learning items and review intervals; BuildLadder import once decision D5 is answered.
- **Accept when:** Naveen Studio works with BuildLadder missing. Imported text is never run or shown as HTML. Review intervals advance correctly.

### Phase 9 — Hardening (ongoing)
- [x] Content-Security-Policy on the app page (only its own scripts, styles, fonts, pictures and data; the one inline theme script by its hash; no frames of the app; `object-src 'none'`), plus `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Opener-Policy`, `Permissions-Policy` (camera and location off, microphone restricted to local Studio); API answers `no-store` and `nosniff`.
- [x] Keyboard and screen-reader check (`tests/browser/a11y.spec.ts`): on 13 pages and a project page every control has a name, every field a label, every picture alt text, no positive tabindex; focus is visible; Spaces opens with Enter, closes with Escape and gives focus back. Nothing needed fixing.
- [x] Race-free reads (`server/safefs.js`): skill files, Claude notes and flowcharts are read from the file that was checked (opened without following a link, same device and inode, size checked on the open file).
- [x] Budgets: scripts ≤ 220 KB and styles ≤ 45 KB gzipped, Latin font ≤ 1.5 MB (`tests/budgets.test.js`); Home's headline ≤ 1 s from the built app (measured 322 ms). On a copy of the owner's data: page data 3–4 ms / 26–32 KB, All Projects 5 ms / 82 KB, Skills 44 ms / 255 KB (reads folders), everything else under 12 ms.
- [ ] Encrypted backups: **not done on purpose** — FileVault is on, so backups are already encrypted on disk, and a lost key would make every backup unreadable. Owner's call.
- **Checked 6 Dec:** 122 unit tests, 11 browser tests; the live service sends the new headers.

## Shipped and open items from 0.1–0.4

## Phase 1 — Foundation and workspace separation
- [x] React + TypeScript + Vite + Tailwind application; Node localhost API.
- [x] Original responsive shell with sidebar, workspace switcher, Overview, Drawer, Tasks, Library, Activity and secondary pages.
- [x] Light/dark themes, compact top navigation, on-demand assistant, Command-K keyboard shortcut.
- [x] 0.4.0 Sky light mode (blue sky, clouds, frosted glass; Light / Dark / Auto in Settings, sun/moon button in the top bar and Spaces).
- [x] 0.4.0 blue glow: a dark look with one blue; Today home, Projects card fan, project dot-sphere hero with report scrubber, Morning Pull hero, keypad PIN, top bar with Spaces panel (no sidebar, no dock).
- [ ] Blue glow for the remaining pages (Tasks, Library, Skills, Overview, Settings) once the owner has used 0.4.0.
- [x] Four independent workspaces and dynamic workspace creation.
- [ ] Browser interaction and accessibility audit across Safari/Chrome and screen readers.

## Phase 2 — Projects, documents, and persistence
- [x] SQLite-backed project creation, status changes, grid/list views.
- [x] Markdown file creation, editing, live preview, tabs, favorites, tags, version history.
- [x] Explicit approval before overwriting existing Markdown; workspace-scoped activity history.
- [x] Local backup of database and managed Markdown.
- [ ] Hierarchical folder explorer, nested directory indexing, drag-and-drop moves with approval.
- [x] Per-project task boards and lists, editable project metadata, owners, priorities, due dates and workspace-isolated document associations.
- [x] Cross-project My tasks with due-today/overdue/completed filters and project filters.
- [x] Project gallery/list views, status filters, name search, sorting and task-derived progress.
- [x] Document title and tag editing with explicit save approval.
- [ ] Folder filtering and durable recent-file tracking.
- [ ] Guided backup recovery UI and transaction-safe database/filesystem recovery.
- [x] Built app served by the local service at port 4310; launcher opens it when ready.
- [x] In-app guide and automatic reconnection after service restarts.

## Phase 2b — Personal drawer and end-of-day reports
- [x] Reporter command: git state, version, tech, docs, Cloudflare links from Wrangler output, extra links, full-page screenshot.
- [x] Local report key, browser refusal, payload validation, Inbox with explicit folder linking, outbox while stopped.
- [x] close-session step that sends the day's report.
- [x] Evening auto-update for linked folders (on/off, time, Run now), weekly live-link screenshots.
- [x] Bulk import of existing project folders into separate workspaces, grouping branch clones of one repository.
- [x] Project pages: viewer with version scrubber, timeline, builds with manual links, visuals compare, read-only docs, notes.
- [x] Overview dashboard: stat tiles, activity chart with table view, Needs attention, latest screens, recent reports.
- [ ] Cloudflare API access with a read-only token in the macOS Keychain (all Pages/Workers deployments).
- [ ] Vercel deployment links from its API or CLI output.
- [ ] Full-text search across copied repo docs; doc diffs between versions.
- [ ] Mobile app screenshots (simulator capture) and per-page screenshots.

## Phase 3 — Search and automatic indexing
- [x] Workspace-scoped SQLite FTS5 with safe tokenization, content excerpts and navigation.
- [x] Command palette and recent query history.
- [x] File watcher, incremental content updates, version capture, pause/resume/manual refresh.
- [x] Configurable scan interval, persistent indexing preferences, last successful scan and failure state.
- [ ] Deleted-file reconciliation and rename detection.
- [ ] External approved directory picker with persisted grants and revocation.
- [ ] Local semantic embeddings and hybrid ranking.
- [ ] Staleness thresholds, duplicate-content reports and index rebuild tooling.

## Phase 4 — Studio Agent and provider integrations
- [x] Local retrieval-only question panel with source file references.
- [x] Honest disconnected states for Codex, Claude Code, Antigravity, Ollama, custom providers.
- [x] Indexed content rendered as text, never executed as instructions.
- [ ] Provider adapter interface, supported API/CLI contracts and health checks.
- [ ] OS credential vault, workspace-scoped provider grants, outbound payload approval.
- [ ] Real provider execution, cancellation, task logs and reproducible source citations.
- [x] Skills page: skills of linked project folders and `~/.claude`, read live, with differing copies flagged.
- [ ] Agent skill associations per task and effective-permission inspection.
- [ ] Relationship graphs, missing-documentation analysis and intelligent project summaries.

## Phase 5 — Automation, hardening, and performance
- [x] Storage regression tests for workspace isolation, approval enforcement, FTS, indexing, symlinks.
- [x] End-to-end browser tests (project, tasks, Library, unsaved-edit guard, reports, Inbox, phone layout).
- [ ] Keyboard/focus-management audit.
- [ ] Filesystem sandbox hardening against concurrent symlink substitution and large-file exhaustion.
- [x] Loopback Host check (DNS rebinding) and a local key for reports.
- [ ] Session tokens for the UI and a restrictive CSP.
- [ ] Queue-based indexing, measured performance budgets and Apple Silicon benchmarks.
- [ ] Workflow automation with reviewable approval queue and audit log.

## Incremental delivery policy
Build and test each functional slice before enabling it. Never present an integration as connected without a successful real health check. No external directory, company repository, cloud service, or personal file is authorized by default. Outstanding roadmap work is not represented as complete in the UI or documentation.
