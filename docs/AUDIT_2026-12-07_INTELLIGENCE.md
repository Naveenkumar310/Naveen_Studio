# Audit, 7 Dec 2026: intelligence first

`docs/AUDIT.md` is the 6 Dec snapshot. This audit checks Naveen Studio against a new direction from the owner. The goal is no longer more screens, reports or PDFs. Naveen Studio should become the **knowledge and learning engine** behind the owner's AI agents. It should:

- understand projects as connected systems;
- learn from corrections and decisions, each at the right scope;
- keep skills in one versioned place;
- give each new agent session the right context without being asked.

Evidence comes from the code, the docs, row counts in the owner's database (no private rows were read) and the official Claude Code and Codex documentation. Work project names are left out on purpose, because this repository is public.

## 1. Built and working

- **Projects and reports:** the project registry, folder links, tasks and Inbox. Reports from project folders: 265 snapshots, 900 copied notes, 43 deploys.
- **Morning Pull:** a read-only git guard, fetch, incoming commits with author, time and subject, clash detection, Pull and Merge only on the owner's press, and a phone text with counts only.
- **Job engine:** schedules, history, retries, pausing after repeated failures, quiet mode and approvals.
- **Local AI:** Ollama with qwen3:1.7b behind a resource governor. Answers are grounded with numbered sources and an "I don't know" answer. An evaluation script exists (`bin/studio-eval.mjs`).
- **Skill proposals:** signals become a draft, then recorded tests, approval, install, and byte-for-byte rollback.
- **Security base:** loopback and host checks, PIN, per-source keys, CSP, and race-free reads.
- **Also built:** voices (speaking only), Home "Briefing", All Projects, the Flowcharts list, the Mac app and backups.

## 2. Partly built

| Area | Finding |
|---|---|
| Agent event spine | **No Claude Code session event has ever been stored.** Root cause, found on this Mac on 7 Dec: Claude Code took hooks only from the shared default `~/.claude/settings.json`, even in sessions started with `CLAUDE_CONFIG_DIR` set to another profile. Connect wrote its hooks into the profile's own `settings.json`, which was never used for hooks. Claude's own logs show 924 Stop-hook runs in that profile, and none ran the Studio hook. The server side works. |
| Memory | 186 suggestions and **0 kept**, so the memory full-text index is empty and the model has never received kept memory. Scope is per workspace only; the `project` column is filled but never read. `use_count` and `last_used` are never written. |
| Retrieval | Full-text search exists only for Library (0 documents) and memory (0 rows). The 900 copied project notes are searched with `LIKE`. |
| Continuity jobs | The session report has never run, because no events arrived. The day summary only runs if the Mac is awake between 23:30 and midnight. An event-triggered run is dropped, not queued, when the engine is busy. |
| Skills | Proposals install a copy into one profile. The same skill already exists as drifting copies in several profiles. There is no central version, no outcome signal and no replay test. |
| Morning data | Only commits waiting to be pulled on the current branch: no time window, no other branches, no line counts, no history. |

## 3. Only in docs or concepts

- **Context:** session context injection (INTEGRATIONS.md, AUTOMATIONS.md).
- **Planned tables:** `grants`, `agents`, `research` and `learning_items`.
- **Planned features:** an Agents module, GitHub token checks, a Research page, Growth, event retention, a daily replay job, a learning review job, and flows (a mock-up only).
- **Voice:** KAIRO listening.
- **Phone:** private access with a passkey.

## 4. Missing for the new direction

1. **No outbound path:** nothing reaches agent sessions. There is no MCP server, no hook output and no context.
2. **No project knowledge model:** no entities, relations, evidence or confidence, and no code understanding (routes, APIs, tables, components).
3. **No scoped learning:** nothing captures corrections, approvals or rejections from sessions, and there are no project, module, device, screen or temporary scopes.
4. **No continuity:** there are no checkpoints across sessions and tools.
5. **No design knowledge:** beyond rules kept in notes.
6. **No impact analysis:** changed files are not linked to modules, tasks or decisions.
7. **No measurement:** no intelligence metric is tracked.
8. **No proactive detection:** nothing beyond skill proposals.

## 5. Keep, simplify, postpone

- **Keep:** the event spine, job engine, memory store, proposal lifecycle, git guard, reporter, security, the local AI governor and its evaluation, and the voices as they are.
- **Simplify:**
  - Morning Pull becomes the *verified facts* layer of a morning briefing.
  - Memory review becomes automatic, scoped activation with a small weekly review. A queue of 186 waiting items with 0 kept shows that manual review does not happen.
  - Skills move to one central version.
- **Postpone:** All Projects v2 and the flowchart builder (flow *data* moves into the knowledge model), the Research page, Growth, Tamil and KAIRO listening, adaptive Home modes, GitHub token checks, and the tunnel move. Knowledge routes stay Mac-only while the phone link is public behind a PIN.
- **Drop:** daily PDFs, a Library document per day, and a command-line tool as the main bridge to agents.

## 6. Architecture: Naveen Studio remembers, agents reason, code verifies

Naveen Studio is a local knowledge server. Agent sessions pull context from it and push back what they learn. Naveen Studio does not call a cloud model itself.

- **Capture:** hook events, the reporter, the morning git check, the agents' own memory notes, handoff notes, and MCP writes.
- **Code indexer:** runs in a child process, one at a time, incremental by commit. It reads modules, routes, API calls, database tables, components and imports, with file:line evidence.
- **Knowledge:** SQLite tables for entities, relations (with confidence and status), evidence, scoped learnings, decisions and checkpoints, searched with FTS5. A relation or learning without evidence is never stored.
- **Retrieval (`context_for`):** finds the project from the working folder. It serves only workspaces granted to that source, and never the other workspace. It ranks without a model, by scope, recency, confidence and use. Budget: about 1,500 tokens at session start, under 300 ms.
- **The local model:** only short classifications and briefs built from facts, in the background, at normal memory pressure. Cross-module meaning, research and design review come from the owner's agent sessions.
- **KAIRO, ATLAS and LYRA** are three lenses on one engine (priorities and continuity; engineering; design), not three separate memories.

**Connection:** one Naveen Studio plugin (session hooks, MCP tools, central skills, the three lens agents), generated into a stable folder outside the repository. It is connected only to the profiles the owner chooses. Because of the hook finding above, hooks have to sit in the shared settings file. The hook checks which profile it runs in (`CLAUDE_CONFIG_DIR`) and does nothing in profiles the owner has not chosen.

**Learning:** agents report corrections, approvals and rejections through an MCP tool. Prompt text is never read (decision D3). Scope is set by rules first. A low-risk learning with evidence, scoped to a project or narrower, becomes active on 30-day probation; everything else goes to a short weekly review. Nothing is promoted to global by itself. A new correction that matches an active learning counts as a *repeat*, which measures a retrieval failure.

## 7. Roadmap

- **Phase 0, fix the foundation:**
  - hook placement and the profile allowlist;
  - a notes full-text index;
  - memory use counts;
  - queuing for event-triggered jobs;
  - day-summary catch-up;
  - correcting the docs that disagree with the code.
- **M1, "Never re-explain one project":** one Work module.
  - Knowledge tables, the code indexer, the MCP server, the session-start context, the plugin and the learning rules.
  - A baseline week, plus 20 golden questions.
  - Done when:
    - a new session continues from a checkpoint without explanation (3 of 3);
    - a scoped correction reaches the same module but not another module, device or workspace;
    - recall@5 is at least 80%, with no cross-workspace answers;
    - every code-derived relation has evidence;
    - the context is built in 300 ms or less and the service grows by 40 MB or less.
- **Phase 2:** the project graph across modules and flows (relations suggested by agents, confirmed by the owner), commit impact, and a morning briefing that separates verified facts from interpretation.
- **Phase 3:** design intelligence: device-, screen- and component-scoped design learnings, approved references, a deterministic design lint, and a design review tool.
- **Phase 4:** self-improving skills (central versions, outcome signals, replay evaluations with explicit approval), and research stored as knowledge.
- **Phase 5:** proactive detectors, Home modes by time of day, and voice questions through the same engine.
