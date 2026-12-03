# Security and privacy

## Implemented boundaries

- Services bind to 127.0.0.1. No cloud synchronisation, remote AI calls or remote fonts.
- **PIN lock:** once a PIN is set, every `/api` route except `/api/health`, `/api/lock*` and the key-protected `/api/ingest` needs a session cookie (HttpOnly, SameSite=Strict) that only the correct PIN opens. The PIN is stored as a salted scrypt hash in `system/configurations/lock.json` (mode 600). Five free tries, then a doubling wait (30 s to 15 min) persisted across restarts. Sessions live in memory and end after 3 idle minutes, 12 hours, a restart, Lock now, or the chosen auto-lock time. The PIN is a gate for the app; the Mac login protects the files themselves.
- **Morning Pull:** checks run `git fetch` (remote-tracking refs only) with prompts disabled (`BatchMode`, no askpass). Files change only on an explicit Pull (`git merge --ff-only`, refused when a file being edited is touched) or Merge (`git merge --no-edit`, clean tree only, aborted on conflict). Nothing is pushed. The daily text goes through Messages via `osascript`, with the text and number passed as arguments, not inside the script, and contains counts only. The number and day files live in `system/` (mode 600), never committed. The LaunchAgent (`~/Library/LaunchAgents/local.mystudio.morning-pull.plist`) exists only while Morning Pull is switched on.
- **Memory:** `~/.claude/projects/*/memory/*.md` is read live and read-only: safe names only, no symlinked notes or folders, real path inside the memory folder, at most 256 KB.
- Requests must use a loopback Host header (blocks DNS rebinding); browser Origins other than the local UI are refused.
- End-of-day reports need the local key file (mode 600) and are refused from browsers. Payloads are validated: absolute folder paths, http(s) links only with credentials stripped, safe document names, size limits, and JPEG/PNG signatures for screenshots.
- A folder's reports reach a project only after the user files its first report from the Inbox. The reporter reads only the folder it runs in and never `.env` files or source code. Apart from Morning Pull (above), the app reads project folders in two ways only, both read-only: the evening auto-update, which runs the same reporter for folders the user linked (it can be switched off in Settings), and the Skills page, which reads `.claude/skills` and `.agents/skills` inside linked folders and the user's `~/.claude`. Skill folder symlinks that point outside their folder are skipped. Files inside a skill are read one at a time on request, only as text (text file types, at most 256 KB, no hidden files, no `..`, real path inside the skill folder); Markdown renders without HTML or images, other files as plain text. Nothing is run.
- Four workspace datasets are isolated by server-scoped SQL queries and separate folders. Unknown workspace IDs are rejected; clients cannot supply filesystem paths.
- Symlinked documents, docs and screenshot files are skipped or refused; workspace and asset folders may not be symlinks.
- Saving an existing document requires approval and the version the edit started from; a newer version returns 409 instead of overwriting. Previous content is kept in version history.
- Markdown renders without raw HTML and without loading images. Retrieved instructions are never executed.
- SQL parameters and quoted FTS tokens prevent query injection.

## Current limits

This is a single-user local app, not a hardened multi-user service. Any process running as you can read the database and the report key. Backups are not encrypted. Document approval is a UX gate, not authentication. Symlink checks are not race-free sandboxing. Filesystem writes and SQLite commits are not atomic together. Scans read only direct Markdown children and do not reconcile deletions. The Inbox is shared across workspaces until a report is filed. Do not store highly sensitive production information here until further hardening is complete.

Never link company repositories or personal folders without deciding to. Future provider adapters must require explicit authorisation before sending any workspace content.
