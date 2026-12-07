# System audit — 6 Dec 2026

Done before any work on the master plan ("personal AI operating system"). Branch `studio-os`, made from `main` at a4c8080 with the uncommitted 0.4.0 work carried over. Nothing in the app was changed for this audit.

How each statement is backed up:
- **[Observed]**: seen in the code, the database, the running services or on this Mac.
- **[Research]**: known, documented behaviour of a tool.
- **[Inference]**: worked out from the two above.
- **[Guess]**: no evidence yet. Treat it as a question.

## 1. Verdict

My Studio is a good foundation for the **collect and show** half of the plan. It has none of the **think and act** half. [Observed]

- **Solid, keep:** the local service and its security checks, the workspace scoping in SQL, the reporter, the Inbox linking rule, Morning Pull's "ask before changing anything" pattern, the PIN lock and the 0.4.0 visual language.
- **Missing completely:** an event log, a job engine, memory storage, any AI provider, agent and skill lifecycles, voice, research and growth.
- **Must change before building more:** schema migrations, backup and restore, the 10-second `/state` polling, and how the scheduled jobs run (two different mechanisms today, one of which only works while the app is open). [Observed]

Building the AI layer straight on top of today's code would compound three open problems: 0.4.0 is not committed, three known bugs are unfixed, and about 15 open design questions in the handoff are unanswered. **Phase 0 (stabilise) comes first.** [Inference, High confidence]

## 2. What exists today

Size: server 1,889 lines, reporter and commands 580, app 3,238 lines of TypeScript and 1,678 of CSS, tests 1,324. 69/69 unit tests pass and TypeScript compiles (checked 6 Dec on this branch). [Observed]

| Area | What it does | State | Reuse |
| --- | --- | --- | --- |
| Local service (`server/app.js`) | Express on 127.0.0.1:4310; loopback Host check (DNS rebinding), Origin check, PIN gate, serves the built app | Works | Keep. Becomes the core service. |
| Storage (`server/store.js`, `projects.js`, `drawer.js`) | SQLite (WAL) + Markdown files, FTS5 search, versions, 15 tables | Works | Keep the tables. Replace how they are created (see §4). |
| Workspaces | 5 workspaces. Personal has 7 projects and 22 tasks; Work has 17 projects; 3 are empty (Anne's, Professional, Research) | Works, but untidy | Merge down to Personal and Work (decision D1). |
| Reporter (`bin/studio-report.mjs`, `reporter/collect.js`) | Reads one folder: git, version, tech, every note, Wrangler links, screenshot; sends to `/api/ingest` with a key, or to the outbox | Works; 220 reports, 785 notes stored | Keep. Becomes the "git + notes" event source. |
| close-session step | The global Claude Code skill runs the reporter after committing | Works | Keep. Joined later by real hooks (see §5). |
| Evening auto-update (`server/auto-update.js`) | Runs the reporter at 19:00 for folders that have not reported | Works **only while the app is open** | Move into the job engine. |
| Morning Pull (`server/morning*.js`, `server/mac.js`) | LaunchAgent at 9:00 fetches every linked folder and sends an iMessage with counts; Pull/Merge only on a press | Works; the LaunchAgent is installed and was last run 6 Dec | Keep the decision flow. Move scheduling into the job engine. |
| PIN lock (`server/lock.js`) | scrypt hash, HttpOnly session, waits after wrong tries, 3-minute idle / 12-hour limit | Works | Keep for the Mac. Not strong enough for remote use (see §6). |
| Phone link (`bin/studio-share.mjs`) | Tailscale Funnel at one fixed address (was a temporary trycloudflare tunnel until 7 Dec 2026), PIN only, no ingest or Mac-only actions through it | Works, by the owner's choice | Optional: Tailscale Serve (private, phone app needed) or Cloudflare Access in front. |
| Skills page (`server/skills.js`) | Reads skills live from linked folders and `~/.claude` | Works, read-only | Keep as the "discover" step of the skill lifecycle. |
| Memory page (`server/memory.js`) | Reads Claude Code memory notes live, read-only | Works, but sees only one of three Claude profiles (see §4) | Becomes one source for the memory store. |
| Flowcharts (`server/flowcharts.js`) | Reads flowcharts live, serves them sandboxed with signed links | Works | Keep. |
| All Projects (`server/everywhere.js`) | Every workspace in one read-only view | Works; the owner asked for it on 6 Dec | Conflicts with "strictly separated" (decision D1). |
| Studio Agent (`POST /api/w/:w/ask`) | Keyword search with sources; says plainly that no AI is connected | Honest placeholder | Replace with the real intelligence layer. |
| AI Agents page | Says nothing is connected | Honest placeholder | Becomes the Agents module. |
| UI 0.4.0 | Top bar + Spaces panel; Today, Projects fan, project hero, Morning Pull hero, PIN; dark glow + light Sky | Built, **not committed** | Keep the visual language. Home is replaced by the combined home. |
| Older pages | Tasks, Library, Skills, Overview, Activity, Settings, Guide | Work; colour rule only, old layout | Folded into the new modules (see ARCHITECTURE.md, screen map). |
| Concepts (`docs/concepts/`) | 8 HTML mock-ups, including studio-flows.html (home A/B/C) | Reference | The new home combines A, B and C (`docs/concepts/home-os.html`). |

## 3. Incomplete (started, not finished)

- **0.4.0 not committed; 5 commits not pushed.** [Observed: git status, handoff]
- **Three review bugs, still open** (handoff, 4 Dec): "Lock after" takes effect only after the next unlock; the Morning timer can show "On" when `launchctl bootstrap` failed; Pull/Merge use GitHub's newest commit instead of the one the card showed. [Observed]
- **Older pages** never got the 0.4.0 layout. [Observed]
- **Backups** are copies that have never been restored. The restore steps are manual and in the README. Backups are not encrypted. [Observed]
- **Library** has 0 documents. Tasks: 22, all in Personal. [Observed] Anything that relies on typing will stay empty; the new modules must fill themselves from events. [Inference]
- **Indexing** reads only direct Markdown children, does not notice deletions, and runs synchronously. [Observed: `store.scan`]
- **Accessibility audit** (keyboard, screen reader, contrast in Sky mode): not done. [Observed: roadmap]
- **`.gitignore` lists configuration files one by one.** `system/configurations/remote-origin` (the live phone link) is not listed, so a commit made while a share runs could include it. [Observed] Ignore `system/configurations/*` as a whole before adding new configuration files.

## 4. Needs an architectural change

1. **Migrations.** Tables are created with `CREATE TABLE IF NOT EXISTS` plus `ALTER TABLE` when a column is missing, spread over three files. There is no schema version and no backup before a change. [Observed] Memory, events and jobs add about ten tables, so this needs one migration runner with numbered steps, `PRAGMA user_version`, a backup before each step, and a tested restore. [Inference, High]
2. **Two schedulers.** Morning Pull uses a LaunchAgent; the evening update uses a `setInterval` inside the app and does nothing while the app is closed. [Observed] Plan: one job engine inside one always-running service. [Inference, High]
3. **Polling.** The app fetches `/api/w/:w/state` every 10 seconds. That reply carries every project, task, document (full text), 80 activity rows, summaries and the Inbox. [Observed] Fine at today's sizes. It will not scale to an event log and memory. Plan: server-sent events plus small, paged reads. [Inference, High]
4. **Three Claude profiles.** Claude Code memory exists in three configuration folders on this Mac: the default `~/.claude` (19 memory folders) and two profile folders (2 and 4). My Studio reads only `~/.claude`, so 6 memory folders, including this project's, are invisible to it. Skills have the same gap. [Observed] Sources must be a list of approved roots, not a single folder. [Inference, High]
5. **No event model.** "What happened" is spread across `activity` (free text), `snapshots`, `deploys` and Morning day files in JSON. [Observed] Replay, briefings, memory and automation all need one append-only `events` table with source, workspace, time and a payload. [Inference, High]
6. **Credentials.** None are stored today, which is good. [Observed] The plan needs GitHub, maybe Figma, and KAIRO tokens. They must go in the macOS Keychain through a small native helper, not in files and not as command-line arguments (other processes can read those from the process list). [Research]
7. **Cross-workspace views.** All Projects, the global Inbox, Memory (every Claude project, Work and Personal mixed) and Morning Pull's single message all cross the workspace line today. [Observed] That is allowed for a read-only view the owner asked for, but it cannot carry over to AI context: a briefing for Personal must never be built from Work data. [Inference, High]

## 5. The master plan against today

| Plan item | Today | Gap |
| --- | --- | --- |
| One intelligent homepage (Showcase + Command Center + Today Stories) | Today Stories built; B and C exist only as mock-ups | New combined home; needs events and a briefing source |
| Modules: Projects, Agents, Skills, Memory, Automations, Replay, Research, Library, Growth, Settings | Projects, Skills, Memory (read-only), Library and Settings exist; Agents is a placeholder; Automations, Replay, Research and Growth do not exist | Five new modules, three rebuilt |
| Personal and Work strictly separated | Separate in SQL; crossed by 4 read-only views | Decision D1; AI context is always one workspace |
| KAIRO as voice and intelligence | A separate Python + Swift project. Built on Linux, **never compiled or run on this Mac**, no M2 measurements; Tamil and mixed-language control listed as not done in its own PROGRESS.md [Observed: My Studio's copy of KAIRO's notes] | KAIRO must pass its own Mac checklist before My Studio relies on it |
| Events from Codex and Claude Code | Claude Code: only the close-session report. Codex: nothing | Claude Code hooks and the Codex `notify` program, opted in per profile (§ INTEGRATIONS.md) |
| Searchable memory with source, time, scope, approval | Read-only view of Claude's notes, keyword search inside Library only | New memory store and lifecycle (DATA_MODEL.md) |
| Repeated corrections → skill proposals | Nothing | Correction detector + proposal queue; never auto-activate |
| Event engine + job scheduler | Two separate timers | Job engine (AUTOMATIONS.md) |
| Morning prep, GitHub checks, session context, session reports, daily replay, learning reviews, weekly summaries | Morning Pull (git only) and session reports exist | Five workflows new; GitHub API checks need a token (`gh` is not installed) [Observed] |
| Adapters for Codex, Claude Code, GitHub, Figma, Ollama, macOS | None (the macOS helpers are inline in `server/mac.js`) | Adapter contract and registry |
| BuildLadder as a curated source | **Not found** on this Mac or in My Studio's data [Observed: Spotlight name search, database] | Decision D5: what is it and where does it live? |
| M2, 8 GB | Mac: Apple M2, 8 GB, macOS 26.7. Studio service about 20–30 MB resident; Ollama running as an always-on service (about 10 MB idle, no model loaded); `qwen3:1.7b` (1.4 GB) installed; `whisper-cli` installed; free memory low during this session [Observed] | Resource governor; one model in memory at a time; nothing heavy always-on |
| Secure credentials, isolation, migrations, backups, tested recovery | None stored; isolation in SQL; ad-hoc migrations; untested backups | Phase 0 |
| Stronger remote auth | PIN only, behind a public quick tunnel | Decision D6 |

## 6. Contradictions in the brief (need your call)

- **"Ten modules" against "minimal navigation" and "no unnecessary names".** Ten top-level names is the opposite of minimal. **I disagree with ten destinations.** The engine can have ten modules, but the screen needs four places to go: Home, Projects, Knowledge (Library, Research, Memory, Skills) and Studio (Agents, Automations, Settings). Replay and Growth belong to Home and to a time control, not to their own pages. [Inference, Medium-High] See ARCHITECTURE.md §5.
- **"Strictly separated" against All Projects**, which you asked for on 6 Dec. Proposal: keep All Projects as a read-only view that you open on purpose; everything AI, memory and automation is always scoped to one workspace. (D1)
- **"Collect events from Claude Code" against "do not assume access to private session data".** Hooks are the supported way, but a prompt hook hands over your prompt text, and session transcripts hold everything. Proposal: by default collect only metadata (event type, folder, time, tool names, session id). Prompt text and transcripts only with an opt-in per workspace, and never for Work unless you say so. (D3)
- **"Identify repeated corrections" needs the text of corrections.** A safer first source already exists: Claude's own memory notes of type `feedback` are corrections that have already been condensed, with the reason attached. The design-direction note for this project is one. [Observed] Start there; read prompts only after D3.
- **KAIRO as "the central" interface on an 8 GB Mac.** Always-listening wake word + Whisper + a 1.7–4B model + Chrome + VS Code + Claude Code will press on 8 GB. [Inference, Medium] Proposal: push-to-talk first, models loaded on demand and unloaded after use, wake word only after measurements. (D4)

## 7. Open decisions

| # | Decision | My recommendation |
| --- | --- | --- |
| D1 | Workspaces: keep 5, or Personal + Work only? And does All Projects stay? | **Decided 6 Dec: Personal + Work; the 3 empty ones hidden (can be brought back). All Projects stays read-only, never AI context.** |
| D2 | Commit 0.4.0 on `studio-os` first, then fix the 3 review bugs? | **Decided 6 Dec: yes; commit locally on `studio-os`, then Phase 0.** |
| D3 | What may be collected from Claude Code and Codex? | **Decided 6 Dec: session details only (times, folder, tools, skills). Prompt text only by a later per-workspace opt-in; transcripts never.** |
| D4 | KAIRO: verify on the Mac first, push-to-talk first? | Yes to both. Wake word later, behind a measured budget. |
| D5 | BuildLadder: what is it (site, repository, course, notes), and where is it? | Need your answer. Treated as a read-only import until then. |
| D6 | Remote access: Tailscale, or a domain with Cloudflare Access, or a passkey in the app? | **Decided 6 Dec: Tailscale; a passkey later.** |
| D7 | Home page: which of the three combined variations in `docs/concepts/home-os.html`? | **Decided 6 Dec: variation 1 "Briefing".** |

## 8. Risks

- **Scope.** The plan is a multi-month programme for one person and their agents. Today's app took 11 days. [Observed: changelog] Each phase must ship on its own and be usable alone. [Inference]
- **Memory pressure** on 8 GB once models and voice are added. Measured budgets are acceptance tests, not hopes (ROADMAP.md).
- **Public repository.** Planning docs must keep Work project names, local data and personal details out, as these docs do. [Observed: memory rule]
- **Two Claude sessions in one folder** (seen today). Branch work needs the same care: small edits, new files, check before overwriting.
