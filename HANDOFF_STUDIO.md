# Handoff — My Studio

Last session: 26–28 Nov 2026 (closed 30 Nov). Version 0.3.3, branch `main`.

## Status (30 Nov 2026)

- **Skills page (0.3.3, built):** every skill in the workspace's linked folders (`.claude/skills`, `.agents/skills`) and in `~/.claude` (personal, claude.ai-synced, plugins), read live and read-only. Library layout: Sources/Kinds grouping, path bar, folder chips, folder cards, a generated glossy icon per skill (`app/skillArt.tsx`), and a skill page with anatomy, every copy (2 versions flagged) and the skill folder as a file tree whose text files open read-only. Code: `server/skills.js` (`GET /api/w/:w/skills`, `GET /api/w/:w/skills/:id/file`), `app/Skills.tsx`, `tests/skills.test.js`. The owner has not yet said whether the design is right.
- **Navigation (open, most important):** the owner wants **no side navigation** and something more interactive. The current code has a floating bottom dock (`app/Dock.tsx`; sidebar removed from `app/main.tsx`) — **rejected** by the owner ("not looking good, think different"). Three clickable directions are in **`docs/concepts/navigation-ideas.html`** (open it in a browser; switch with the pill at the bottom left or keys 1 2 3): **A Canvas** (a map of the studio with connected groups that zoom), **B Ask bar** (greeting, fanned cards, one bottom input that opens pages as sheets), **C Spaces** (full-screen spaces with a preview strip and an All-spaces grid). Ask which one, then build only that one and replace the dock.
- **MK II concept (27 Nov, not approved):** workshop-HUD home screen, `docs/concepts/my-studio-mk2.html`. Not built.
- **Git:** committed locally on 30 Nov, not pushed (see Not done).
- **Concept files are local HTML** in `docs/concepts/`; the owner does not want claude.ai artifacts for this. One artifact from 28 Nov ("My Studio navigation directions") still exists privately on claude.ai; delete it only if the owner says so.

## Run

- **Use it:** double-click `Start My Studio.command`. It installs on first run, builds, starts the service and opens **http://127.0.0.1:4310** when it answers. Keep its Terminal window open.
- **Develop:** `npm run dev` → **http://127.0.0.1:5173** (Vite with live reload; the service still listens on 4310 and also serves the last build there).
- **Check:** `npm test` (41 unit/HTTP tests) · `npm run build` · `PLAYWRIGHT_CHANNEL=chrome npm run test:browser` (4 browser tests, uses the installed Chrome).

## What exists (built in this session, 0.2 → 0.3.2)

- **Review fixes** — unsaved-edit guard on every way out of the Library editor (`app/main.tsx` `leave()`, `app/Library.tsx`); 409 on saving over an outside change (`server/store.js` `save`); loopback Host check and Origin check (`server/app.js`).
- **End-of-day reports** — `bin/studio-report.mjs` + `reporter/collect.js` read one project folder (git with `GIT_OPTIONAL_LOCKS=0`, package.json, fixed doc list, Wrangler ND-JSON output, `--link`, full-page screenshot) and POST to `/api/ingest` with the key in `system/configurations/ingest-token`; outbox when the app is stopped. `server/drawer.js` validates (`cleanReport`), keeps the Inbox, folder links, snapshots, deploys, repo docs, screenshots, summaries (git health added up across a project's folders) and the activity series.
- **Evening auto-update** — `server/auto-update.js`, on by default at 19:00, Settings → on/off, time, Run now.
- **Interface** — header + bottom dock (was a sidebar until 28 Nov), Overview (stat tiles, chart, needs attention, latest screens, recent reports), Drawer (feature cards, L/M/S), project pages (viewer with version scrubber, Timeline, Builds, Visuals compare, Docs, Notes), Tasks, Library, Skills, Activity, Settings, Guide. Charts are hand-written SVG (`app/Charts.tsx`). Font: Google Sans Flex (bundled).
- **Reliability (0.3.2)** — the app polls the service and reconnects by itself (retries every 3 s when unreachable), project pages/chart/docs retry their data, `PageBoundary` replaces a blank app with *Try again*; the service serves `dist/` at 4310 with a fallback for deep links; the launcher waits for the service before opening the browser.
- **Guide** — `docs/GUIDE.md`, shown in the app under *Guide*.
- **Projects imported** — the owner's local projects are linked in two workspaces (company and personal). Live links were added only where a project's own README or handoff note states one.

## Links

- Repository: https://github.com/Naveenkumar310/Naveen_Studio (public). No deployment: My Studio runs only on the owner's Mac.
- No Figma file, Vercel project or Cloudflare project for My Studio itself.

## Open questions for the owner

- Which navigation: A Canvas, B Ask bar or C Spaces (or a mix)?
- Is the Skills library design right?
- Build MK II? If yes, which phase first?
- Push 0.3.2 to GitHub? (Offered; not yet answered.)
- The 0.4.0 "calm" redesign was reverted on request and kept in `git stash` (`0.4.0 calm redesign (reverted on request)`). Keep or drop it?
- For any layout or navigation change: show 2–3 directions as a local HTML mock-up first, build only the chosen one.

## Not done

- **Not pushed:** 0.3.2, the 28 Nov status commit and the 30 Nov Skills/navigation commit are local only, ahead of `origin/main`.
- **Navigation:** the dock is a placeholder until the owner picks A, B or C.
- **MK II:** concept only; nothing built.
- Cloudflare API access (needs a stored read-only token; the owner chose Wrangler output instead), Vercel API links, search across copied repo docs.
- Guided backup restore, screen-reader audit, a lighter `/state` payload for large libraries.
- The evening update runs only while My Studio is open.

## Do not

- Commit anything from `system/`, `workspaces/` or `backups/` (database, report key, copied docs, screenshots), or company project names and local paths — the repository is public.
- Change files in linked project folders: My Studio only reads them. Never link a folder to a project automatically; the owner does that in the Inbox.
