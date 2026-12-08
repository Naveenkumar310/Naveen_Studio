# Integrations

**§1 is what is connected today. §2–3 are proposed contracts for `studio-os`; none of them is built.** Rule for all of them: a supported, documented interface; a real health check before anything is shown as connected; credentials only in the macOS Keychain; grants per workspace (ARCHITECTURE.md §6–7).

## 1. Today

| Source | Status | Notes |
| --- | --- | --- |
| close-session (Claude Code skill) | One-way reports | Runs `bin/studio-report.mjs` after committing. Naveen Studio never runs Claude Code. |
| Git | Read by the reporter in the project folder | Branch, commit, today's commits, unpushed/uncommitted counts, remote URL without credentials. |
| GitHub | `git fetch` over SSH by Morning Pull | No API, no token. `gh` is not installed. |
| Cloudflare (Wrangler) | Deploy links from Wrangler's output file | Needs `WRANGLER_OUTPUT_FILE_DIRECTORY` at deploy time. No token stored. |
| Messages | Morning Pull's text via `osascript` | Counts only, to your own number. |
| Vercel, Figma, other links | `--link "Name=URL"` or added on the Builds tab | No API access. |
| Claude Code (hooks) and Codex (notify) | Built; connect per profile in Settings | Session details only (§3). Nothing is connected until the owner presses Connect. |
| Ollama (local model) | Built (Phase 5) | qwen3:1.7b on this Mac; Settings → Local AI; on or off per workspace. |
| Claude Code or Codex execution, KAIRO, custom agents | Not connected | Shown as not connected. |

## 2. Adapter contract

```
id, kind            stable id; one of git, github, claude-code, codex, ollama, kairo, figma, macos, buildladder
capabilities        observe · read · propose · context · act-local · act-project · act-external
health()            → { ok, checkedAt, detail }        a real call; the result is stored and shown with its time
observe(sink)       optional; turns the source's own signals into events
call(action, input, ctx)                               ctx = { workspace, grant, runId, dryRun }
                    → { ok, output, events[], durationMs }
limits              timeout, max concurrent, retries, max payload size
credentials         Keychain item names only
```

`call` is refused when the workspace's grant lacks the capability. Every call made by a job is recorded in `job_runs`; every `act-*` call is also written to `audit_log`.

| Capability | Means | Default |
| --- | --- | --- |
| observe | receive events the source pushes (hooks, notify) | off until you approve the source |
| read | fetch data from the source (API reads) | off |
| propose | create drafts and approvals; changes nothing | off |
| context | hand context to an agent session (e.g. a SessionStart hook) | off |
| act-local | change Naveen Studio's own data | on for Naveen Studio's own jobs |
| act-project | change a linked project folder (Pull, Merge) | asks every time |
| act-external | send or write outside this Mac (message, API write) | asks every time; some actions never allowed (below) |

**Never allowed for any adapter, with or without approval in a job:** commit, push, merge on a remote, delete branches, delete files in project folders, rewrite agent instructions (CLAUDE.md, AGENTS.md, skills). These stay things you do yourself; Naveen Studio may prepare them as drafts.

## 3. Proposed integrations

### Claude Code (observe, later context)

- **Interface:** hooks in Claude Code's `settings.json` (documented). Each hook receives JSON on stdin with the event name, session id, working folder and event-specific fields. [Research]
- **How:** a small `bin/studio-hook.mjs` keeps only allowed fields and posts them to `POST /api/events` with that source's token. It always exits 0: it waits at most 400 ms for an answer, spools to `system/outbox/events/` if the service does not answer, and quits within 1.5 seconds whatever happens, so it can never hold Claude up.
- **Collected by default (meta):** SessionStart, SessionEnd, Stop, PostToolUse tool names (including which skill was used), working folder, times. **Not collected by default:** prompt text (UserPromptSubmit), tool inputs and outputs. They are added only with the per-workspace opt-in (decision D3), and secrets are masked first.
- **Never:** reading transcript files or Claude's private session storage.
- **Profiles:** this Mac has several Claude configuration folders (`~/.claude` and `~/.claude-*`). You choose which ones; the installer adds Naveen Studio's entries next to existing hooks (another app already registers hooks for every event), keeps a backup and removes only its own entries on uninstall.
- **Finding, 7 Dec 2026 (AUDIT_2026-12-07_INTELLIGENCE.md):** on this Mac Claude Code took hooks only from the shared `~/.claude/settings.json`, also in sessions started with `CLAUDE_CONFIG_DIR` pointing at another profile. Hooks written into a profile's own `settings.json` never ran (Claude's own Stop-hook records show the shared file's hooks only), so no agent session event has been stored yet. Running sessions do carry `CLAUDE_CONFIG_DIR` in their environment, so since 7 Dec (owner's yes) every connected profile's entries sit in the shared file, each wrapped in `case "$CLAUDE_CONFIG_DIR" in <profile>) exec <hook> … --profile <profile> ;; esac`: in any other profile the shell skips it before Node starts (no cost per tool call), and the hook checks the profile again itself. Entries an earlier version wrote into a profile's own file are taken out, and that file goes back byte for byte (`server/sources.js`).
- **Finding, 8 Dec 2026: accounts, not folders.** The folder check above still let nothing through: chats in the VS Code extension run from `~/.claude` with no `CLAUDE_CONFIG_DIR` at all, and the profile switcher on this Mac only changes which account is signed in there (it also mirrors transcripts into every `~/.claude-*` folder, so a folder's transcripts prove nothing). Since then, connecting a Claude folder records the account signed in there (`oauthAccount.accountUuid` in `.claude.json`: `$CLAUDE_CONFIG_DIR/.claude.json`, else `~/.claude.json`), and its entries read `if grep -qsF -- "<account id>" "${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json"; then exec <hook> … --account <account id>; fi`. The text match skips other accounts before Node starts and exits 0; the hook then checks `oauthAccount.accountUuid` exactly (another account's id can stay cached elsewhere in that file). Only that id and the name part of the email are read. Settings shows who is signed in next to each folder. A folder without an account, or a source connected before this, keeps the folder check.
- **Health:** a test event from the installed hook arrives within 2 seconds.
- **Context (built 8 Dec, per profile and workspace):** once the owner switches on "Share this workspace" for a connected profile (Settings), the SessionStart hook of that profile prints Claude Code's `additionalContext`: at most 6,000 characters built by `server/context.js` without a model in a few milliseconds — where the last session stopped (checkpoints from any session), the rules that apply here with their scope, the project's key notes and most connected parts (read by `server/indexer.js`, each link with its file and line), teammates' recent commits from the morning check, open tasks, and the exact `bin/studio-agent.mjs` commands to report back (learn, checkpoint, search, relate). It is framed as information, not instructions. The session's own linked folder comes first. The project map is read when a session starts in a project whose map is missing or older than its latest report (job "Project map"). An MCP server can wrap the same routes later, once it is known where each profile reads its MCP list on this Mac.
- **Execution:** none. Starting Claude Code needs a supported interface (the Agent SDK with an API key, or the headless CLI) and your explicit authorisation (CLAUDE.md).

### Codex (observe)

- **Interface:** the `notify` program in Codex's `config.toml`, which Codex runs with a JSON argument when a turn completes. [Research, Medium: check the installed version's payload first] Connected through Settings on 6 Dec: Naveen Studio's marked `notify` line sits at the top of `~/.codex/config.toml`. [Observed]
- **Collected by default:** event type, thread id, working folder, time. The payload also contains the input and the last answer; those are dropped unless the opt-in is on.
- **Never:** reading Codex's session files, logs, memories or `auth.json`.
- **Execution:** none. The Codex CLI is not on the PATH. [Observed]

### Git (observe, act-project on request)

- Unchanged reporter, read-only (`GIT_OPTIONAL_LOCKS=0`). New: its output becomes events (`report.received`, `commit.new`, `folder.dirty`, `folder.unpushed`).
- Pull and Merge stay Morning Pull's two actions, run only when you press them.

### GitHub (read)

- **Interface:** GitHub REST API with a **fine-grained personal access token, read-only**, one per workspace (a Work token never sees Personal repositories, and the other way round), limited to the repositories you pick.
- **Reads:** pull requests that need your review, checks and Actions status on your branches, issues assigned to you, new commits on upstream branches.
- **Never:** merge, comment, push, close.
- **Health:** `GET /user` plus one listed repository. Rate limit and token expiry are shown in Studio → Agents.

### Ollama (local model)

- **Interface:** HTTP on 127.0.0.1:11434 (`/api/chat`, `/api/tags`, `/api/ps`). Already running as a Homebrew service; `qwen3:1.7b` is installed. [Observed]
- **Rules:** one request at a time, `keep_alive` of 2 minutes or less, timeouts, and no request when the governor says the memory pressure is high. Embedding models only after they pass the Phase 5 budget.
- **Health:** `/api/tags` lists the configured model; a 10-token test answer works.

### Kokoro voices (built, Phase 6a)

- **Interface:** `kokoro-js` 1.2.1 (Apache 2.0) in a child process of the service (`server/voice-worker.js`), CPU only, the q8 model. Remote downloads are switched off inside it; it reads only `system/models/kokoro/`. [Observed: zero network calls while speaking]
- **Download:** only when you press Download in Settings → Voices, and only from the Mac itself: four files from `huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX` at revision `1939ad2`, each checked by size and SHA-256 (92 MB). Remove deletes the folder.
- **Rules:** one sentence at a time; the process ends 2 minutes after the last sentence; not loaded when memory pressure is critical; speech is the text on screen; a spoken "yes" approves nothing.
- **Health:** `GET /api/voice` (model missing, downloading or ready; loaded or not).

### KAIRO (voice)

- **Today:** KAIRO has no API for other programs; it is a voice service with its own command router. It has never run on this Mac. [Observed: KAIRO's notes as copied by the reporter]
- **Proposed contract (needs a small change in the KAIRO repository; that change needs your approval):**
  - KAIRO → Naveen Studio: `POST /api/voice/utterance` `{ text, lang: "en" | "ta" | "mixed", confidence, at }` → `{ speak, lang, actions: [{ id, label, needsConfirm }], followUp }`; then `POST /api/voice/confirm` `{ actionId, confirmed }`.
  - Naveen Studio → KAIRO: `POST /speak` `{ text, lang }`, `POST /listen` (push to talk from the voice button), `GET /health` `{ micReady, recogniser, model }`.
  - Both directions on 127.0.0.1 with a token from the Keychain.
- **Who does what:** KAIRO owns the microphone, recognition and the voice. Naveen Studio owns knowledge, permissions and actions. Device commands KAIRO already has (open an app, Music) stay in KAIRO.
- **English, Tamil and mixed:** KAIRO's multilingual Whisper model detects the language. Naveen Studio first matches a fixed phrase table for the 20 most-used commands in English, Tamil script and romanised Tamil, then falls back to the local model. Accuracy is measured on 50 phrases you record (ROADMAP.md, Phase 6).

### Figma (read)

- **Interface:** Figma REST API with a personal access token in the Keychain: file versions and comments for files you list per project, shown on the project page.
- **Not:** reusing Claude's Figma connector. Its sign-in belongs to Claude, not to Naveen Studio.

### macOS

- Keychain (a small Swift helper using the Security framework; secrets never passed as command-line arguments), notifications, Messages (existing), LaunchAgents (`launchctl`), power and memory state (`pmset`, `memory_pressure`).

### BuildLadder (curated knowledge)

- **Status:** not found on this Mac or in Naveen Studio's data (decision D5). [Observed]
- **Contract regardless of form:** a source you approve, imported on demand or by a weekly job into `learning_items` and Library knowledge, read-only, treated as untrusted text. Naveen Studio works the same when it is missing; it is never needed at runtime.

### Phone access

- Today: one fixed Tailscale Funnel address, public, PIN only (SECURITY.md). A named Cloudflare tunnel on the owner's domain is prepared but paused by the owner (7 Dec). Proposed: Tailscale Serve, or Cloudflare Access, plus a passkey in the app (decision D6, SECURITY.md §Target). Knowledge routes for agents stay Mac-only while the link is public.
