# Data model

**§1 is what exists today. §2–4 are proposed for `studio-os` and not built yet.** Every new table has a `workspace` column, and every query names one workspace (ARCHITECTURE.md §2).

## 1. Today

| Table | Purpose | Isolation |
| --- | --- | --- |
| workspaces | Stable ID and display name | Workspace root |
| projects | Name, description, status, priority, owner, due date, icon colour, type (`kind`), live and repository links, timestamps | workspace column |
| tasks | Project ID, title, description, status, priority, owner, due date, timestamps | workspace + project validation |
| project_documents | Library documents linked to a project | project and document must share the workspace |
| documents, files, versions, search | Markdown documents, filename mapping, previous versions, FTS5 index | workspace column; versions via their document |
| activity | Ordered free-text messages | workspace column |
| repo_links | A local folder linked to one project (your explicit choice in the Inbox) | workspace column; path unique |
| snapshots | One report: summary, source, branch, commit, remote, version, type, uncommitted and unpushed counts, new commits, tech, screenshot | workspace + project |
| deploys | Production, preview and other links | workspace + project |
| repo_docs | Read-only copies of a project's notes, one row per distinct content hash | workspace + project |
| inbox | Reports from unlinked folders, waiting for a project | global until filed |
| migrations | Schema version history: version, name, time, the checked copy taken before (`server/migrate.js`; also `PRAGMA user_version`) | — |

`workspaces.archived` (version 2) holds the time a workspace was hidden, or is empty. Hidden workspaces keep everything and are left out of the switcher and All Projects.

Outside the database: Morning Pull day files (`system/morning/*.json`), settings (`system/configurations/*.json`), the PIN hash, the report key. Skills, Claude memory notes and flowcharts are read live, not stored. Built so far: `events` and `sources` (version 3); `jobs`, `job_runs`, `approvals` and `audit_log` (version 4); `memory`, `memory_sources` and `memory_search` (version 5); `skill_proposals` (version 6; the draft is stored in the row); `entities`, `relations`, `evidence`, `checkpoints`, `grants`, `knowledge_search` and the memory columns `scope_level`, `scope_ref`, `origin`, `probation_until` (version 8: the project map with evidence, where sessions stopped, the owner's grants per profile and workspace, and where a learning applies); `notes_search` and `notes_index` (version 7: full-text search over the newest copy of each project note, one per project + folder + name; the index points at `repo_docs` rows, so the text is stored once, and `server/drawer.js` keeps it in step after each report and at start). Kept memory reaches the local model in answers and in the briefing's style preferences; each use bumps `use_count` and `last_used` (`memories.markUsed`). Since 6 Dec the schema has a version: start-up still creates the 0.4.0 tables, then `server/migrate.js` applies numbered, additive steps (AUDIT.md §4, ARCHITECTURE.md §8).

Voices (Phase 6a): settings in `system/configurations/voice.json` (on/off, read by itself, voice and speed per name); the model in `system/models/kokoro/` (downloaded on request, never committed); spoken sentences in `system/voice-cache/<workspace>/<hash>.wav`, deleted after 7 days. The event `voice.spoken` keeps who spoke, the number of characters and sentences, never the words; Home and the day story leave it out.

## 2. Proposed tables

| Table | Key columns | Notes |
| --- | --- | --- |
| **events** | id, uid (unique), workspace, project?, source, kind, at, actor, subject, payload (JSON), sensitivity (`meta` or `content`), dedupe_key (unique) | Append-only. Indexes on (workspace, at), (workspace, project, at), (kind, at). Every source writes here first. |
| **sources** | id, workspace, kind (`project-folder`, `claude-profile`, `codex`, `kairo`, `buildladder`), label, root fingerprint, status, granted_at, revoked_at | The approved places Naveen Studio may observe. Paths are kept as given by you, never typed in by a client. |
| **memory** | id, workspace, kind (`preference`, `decision`, `fact`, `correction`, `project-note`), text, status (`candidate`, `approved`, `archived`, `rejected`), confidence, created, approved_at, last_used, use_count, review_after, expires_at, supersedes | With `memory_search` (FTS5) and **memory_sources** (memory → event, many to many) so every item shows where it came from and when. |
| **approvals** | id, workspace, kind (`folder-link`, `memory`, `skill-proposal`, `job-action`, `outbound`), subject, payload, requested_by (run), requested_at, expires_at, decision, decided_at | One queue behind "Needs you". |
| **grants** | id, workspace, adapter, capabilities (JSON), scope (JSON: folders, repositories), granted_at, expires_at, revoked_at | What each adapter may do in one workspace. |
| **agents** | id, adapter, label, status, last_health (JSON), configured_at | The Agents module. |
| **jobs** | id, workspace, kind, label, schedule, trigger (event kind), enabled, paused_until, permissions (JSON), retry (JSON), next_run | The Automations module (AUTOMATIONS.md). |
| **job_runs** | id, job, workspace, attempt, status (`queued`, `running`, `waiting-approval`, `ok`, `failed`, `skipped`, `cancelled`), started, finished, error, output (JSON), resources (JSON) | Execution history. |
| **skill_proposals** | id, workspace, skill_key, title, draft_path, evidence (JSON), status (`draft`, `tested`, `approved`, `installed`, `rejected`, `rolled-back`), test_results (JSON), target, backup_path, created, decided | Skill lifecycle (ARCHITECTURE.md §7). |
| **research** | id, workspace, question, answer, sources (JSON), provider, created | Saved research with citations. |
| **learning_items** | id, workspace, source (`buildladder`, `correction`, `skill`, `manual`), title, ref, status, due, reviewed_at, interval_days | Growth and learning reviews (spaced intervals). |
| **audit_log** | id, at, actor (`you`, a job, an adapter), workspace, action, target, result | Append-only record of every permission decision and every action outside Naveen Studio's own data. |
| **migrations** | version, name, applied_at, backup_path | Schema history, next to `PRAGMA user_version`. |

The `activity` table stays during the change-over and becomes a view over `events` once the screens read events.

## 3. Memory lifecycle

```
capture ─► candidate ─► (you) approve / edit / reject ─► approved ─► used, counted ─► review ─► archived ─► deleted
  event       30-day          in Needs you, in batches        shown with source      every 90 days     not used      gone, with
              expiry                                          and date               or on conflict    as context    its search row
```

1. **Capture.** Everything starts as an event with its source and time.
2. **Candidate.** Rules first: your explicit "remember …" (typed or spoken), Claude's memory notes, decisions in handoff notes ("the owner chose …"). Model-based extraction comes later, behind the resource governor. A candidate carries its workspace, its source events and a confidence. Undecided candidates expire after 30 days.
3. **Approval.** Nothing becomes a memory without your yes. You can edit the text before approving. Approving in batches is the normal case.
4. **Use.** Only approved memory reaches the intelligence layer, only from the active workspace, and every answer lists the memories it used. Each use updates `last_used` and `use_count`.
5. **Review.** Preferences and decisions come back for review after 90 days, or straight away when a newer candidate contradicts them. The newer one then proposes to replace the older (`supersedes`).
6. **Archive.** No longer used as context; still searchable when you ask.
7. **Delete.** Removes the memory and its search entry. "Forget everywhere" also deletes the source events. Export everything as JSON at any time.

**Claude memory notes.** Mirrored read-only from every approved Claude profile, as source events. Naveen Studio never writes into a Claude profile. A note maps to a workspace only through a folder you already linked. Notes from folders you did not link wait unfiled, like the Inbox, and are never assigned automatically.

**Scope.** Memory belongs to exactly one workspace. A preference about you (for example "short answers", "reply in Tamil when I speak Tamil") can be marked for both workspaces only by you, and only `preference` items can be marked that way. Project content never crosses.

## 4. Retention and sensitivity

| Data | Kept | Note |
| --- | --- | --- |
| `meta` events (type, time, folder, tool names, counts) | 2 years, then summarised per week | Small. Replay and weekly summaries read these. |
| `content` events (prompt text, answers, transcribed voice) | 30 days unless promoted to memory | Only stored after the per-workspace opt-in (decision D3). Secrets are masked before storage (token-shaped strings, keys, `.env`-style lines). |
| Audio | Never stored by Naveen Studio | KAIRO deletes clips after recognition (its README). |
| job_runs | 90 days, failures 1 year | |
| audit_log | Never deleted automatically | |
| Backups | Last 7 daily, 4 weekly, plus every pre-migration backup until the next release | Encrypted archive once Phase 0 adds a Keychain-held key. |
