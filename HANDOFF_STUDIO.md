# Handoff — My Studio

Last session: 26–28 Nov 2026. Version 0.3.2, branch `main`.

## Status (28 Nov 2026)

- **App:** 0.3.2 works and is in daily use; no code changed since commit `9200db4`.
- **Next idea, not approved:** *My Studio MK II* concept (27 Nov) — a workshop-HUD home screen with morning briefing, loose-ends radar, live systems, deploy watch, resume + Claude context pack and holotable; 13 features in 5 phases. Only the home screen and palette would change; sidebar, Drawer cards and project pages stay. Concept page: `docs/concepts/my-studio-mk2.html` (also published privately on claude.ai). Waiting for the owner's go-ahead before building.
- **Git:** 0.3.2 and this status note are committed locally, not pushed to GitHub.

## Run

- **Use it:** double-click `Start My Studio.command`. It installs on first run, builds, starts the service and opens **http://127.0.0.1:4310** when it answers. Keep its Terminal window open.
- **Develop:** `npm run dev` → **http://127.0.0.1:5173** (Vite with live reload; the service still listens on 4310 and also serves the last build there).
- **Check:** `npm test` (37 unit/HTTP tests) · `npm run build` · `PLAYWRIGHT_CHANNEL=chrome npm run test:browser` (4 browser tests, uses the installed Chrome).

## What exists (built in this session, 0.2 → 0.3.2)

- **Review fixes** — unsaved-edit guard on every way out of the Library editor (`app/main.tsx` `leave()`, `app/Library.tsx`); 409 on saving over an outside change (`server/store.js` `save`); loopback Host check and Origin check (`server/app.js`).
- **End-of-day reports** — `bin/studio-report.mjs` + `reporter/collect.js` read one project folder (git with `GIT_OPTIONAL_LOCKS=0`, package.json, fixed doc list, Wrangler ND-JSON output, `--link`, full-page screenshot) and POST to `/api/ingest` with the key in `system/configurations/ingest-token`; outbox when the app is stopped. `server/drawer.js` validates (`cleanReport`), keeps the Inbox, folder links, snapshots, deploys, repo docs, screenshots, summaries (git health added up across a project's folders) and the activity series.
- **Evening auto-update** — `server/auto-update.js`, on by default at 19:00, Settings → on/off, time, Run now.
- **Interface** — sidebar shell, Overview (stat tiles, chart, needs attention, latest screens, recent reports), Drawer (feature cards, L/M/S), project pages (viewer with version scrubber, Timeline, Builds, Visuals compare, Docs, Notes), Tasks, Library, Activity, Settings, Guide. Charts are hand-written SVG (`app/Charts.tsx`). Font: Google Sans Flex (bundled).
- **Reliability (0.3.2)** — the app polls the service and reconnects by itself (retries every 3 s when unreachable), project pages/chart/docs retry their data, `PageBoundary` replaces a blank app with *Try again*; the service serves `dist/` at 4310 with a fallback for deep links; the launcher waits for the service before opening the browser.
- **Guide** — `docs/GUIDE.md`, shown in the app under *Guide*.
- **Projects imported** — the owner's local projects are linked in two workspaces (company and personal). Live links were added only where a project's own README or handoff note states one.

## Links

- Repository: https://github.com/Naveenkumar310/Naveen_Studio (public). No deployment: My Studio runs only on the owner's Mac.
- No Figma file, Vercel project or Cloudflare project for My Studio itself.

## Open questions for the owner

- Build MK II? If yes, which phase first?
- Push 0.3.2 to GitHub? (Offered; not yet answered.)
- The 0.4.0 "calm" redesign was reverted on request and kept in `git stash` (`0.4.0 calm redesign (reverted on request)`). Keep or drop it?
- Which parts of the current design still read as "AI"? Change small pieces, with screenshots first; do not replace the layout again unprompted.

## Not done

- **Not pushed:** 0.3.2 and the 28 Nov status/concept commit are local only, ahead of `origin/main`.
- **MK II:** concept only; nothing built.
- Cloudflare API access (needs a stored read-only token; the owner chose Wrangler output instead), Vercel API links, search across copied repo docs.
- Guided backup restore, screen-reader audit, a lighter `/state` payload for large libraries.
- The evening update runs only while My Studio is open.

## Do not

- Commit anything from `system/`, `workspaces/` or `backups/` (database, report key, copied docs, screenshots), or company project names and local paths — the repository is public.
- Change files in linked project folders: My Studio only reads them. Never link a folder to a project automatically; the owner does that in the Inbox.
