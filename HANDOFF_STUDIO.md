# Handoff — Naveen Studio

Last session: 22 Dec 2026. Branch `studio-os`; `main` = `studio-os` = 0ef5d34 on GitHub (run `git status -sb` to see whether this Mac is ahead). **Start with `memory/MEMORY.md`**: the project memory (local only, not in git).

## Status (22 Dec 2026) — QA run, two fixes

- **On GitHub (`main` = `studio-os` = 0ef5d34), live on this Mac.** A 25-minute QA run without a browser (throwaway server over a copy of the data; details in `memory/sessions/2026-12-22-qa.md`) passed everything except two bugs, now fixed: day folders count only reports with words, each once, so Home's "N reports" matches the reader; the local reviews skip linked folders without git instead of listing them under "Could not check".
- **Owner can check:** on Home, tap "Yesterday" or "Done today": the reader shows as many reports as the card says (if it opens empty, the service was not restarted). Ask KAIRO "Saved briefs" after tomorrow's 07:30 review: no "Could not check" line for document folders like Files or Enrichment Brochure.
- **Pending (for the owner to pick; do not start unasked):** look at the screens on phone and Mac; Cloudflare build for main 0ef5d34; the reviews still show commit titles with codes (sentences instead?); KAIRO shortcuts take up to ~1.6 s under heavy load; `local_briefs` outside the migrations; a no-screenshot mode for the report script; the iPhone microphone on a real phone; the next pages on the structure (Tasks, Morning Pull, Settings).

Next session: PRESENT the pending items to the owner and WAIT for their command.

## Status (21 Dec 2026) — ChatGPT's changes reviewed; good parts kept

- **On GitHub (`main` = `studio-os` = 7961622), live on this Mac.** ChatGPT had changed the app without a commit. Kept: iPhone microphone fixes, phone CSS for Tasks/filters/KAIRO sheet (`app/responsive.css`), the KAIRO sheet (workspace picker, quick questions, project questions), "Review" instead of Push/Commit, five scheduled local reviews (`server/briefing.js`, kept by the owner). Undone: phone dock, its project page, Home and Projects changes, Spaces reshuffle, outlines. Fixed: a report = written words or any commit (`report_snapshots`); the Inbox lists every folder; only KAIRO's shortcut names get the local review.
- **Owner can check:** open a project with an evening report written after an earlier one the same day: both show under Reports (if only one shows, the server was not restarted). Ask KAIRO "What changed in the login flow?": you get a normal answer, not a list of commits (if you get "Open task ·" lines, the old route is live). On the iPhone, tap Talk to KAIRO: "Listening… Speak now" appears (if it stays on "Starting microphone…", allow the microphone). Phones show the ask bar at the bottom, no five-button dock.
- **Checks:** 183/183 unit tests; screens not looked at (no Chrome); Cloudflare Workers build for main 7961622 not checked. The end-of-day report was not filed: `bin/studio-report.mjs` takes a screenshot with Chrome, which the guard blocks.
- **Pending (for the owner to pick; do not start unasked):** look at Home, a project page and KAIRO on the phone; Cloudflare build result; `local_briefs` is created outside the migrations (move into a migration?); the report script needs a no-screenshot mode to work without Chrome; the next pages on the structure (Tasks, Morning Pull, Settings); the unexplained Memory browser test.

Next session: PRESENT the pending items to the owner and WAIT for their command.

## Status (18 Dec 2026) — Home, Projects and a project's page on one structure; Morning Pull in sentences

- **On GitHub (`main` = `studio-os` = 2ea850a), live on this Mac:** Home A (3d6fa30), Projects (7ed4b7b) and a project's page with the site at the top (f8f43ba) share `app/Shell.tsx` + `app/shell.css`. The Morning Pull text now tells what the team changed since the last check, one or two sentences per part of the app written by the local model, with who did it; no commit lines and nothing about pushing (2ea850a, `server/morning-story.js`).
- **Checks:** 179/179 unit tests. No browser may be started on this Mac (owner rule), so the browser specs were updated but not re-run, and screens since the last small fixes were not looked at.
- **Pending (for the owner to pick; do not start unasked):** the owner looks at a project page on phone and Mac; the first morning text in sentences (next morning run); Cloudflare Workers build for main 2ea850a (not checked); the next pages on the structure (Tasks, Morning Pull, Settings); the unexplained Memory browser test.

Next session: PRESENT the pending items to the owner and WAIT for their command.

## Status (9 Dec 2026) — Home by the clock

- **Home, direction A "Today, by the clock"** (7a7dffa, 64d7b5f, 047c139, 123f0a0), live and on GitHub: the top sentence is written from the data (no AI); morning Start with, daytime Live now + Rule I learned + One memory a day (`server/daily.js`), evening Close the day; Your days shelf and the Reader; Next date on Home and Set a date on projects and tasks (`app/Dates.tsx`). Details and open questions: `memory/MEMORY.md`.
- **Open:** should the Next date card show the number of days (built) or the day in words? Not built yet: the Friday review, Where you stopped (needs checkpoints), asking by voice. Next date shows only when a project or task has a date in the next 14 days.

## Status (8 Dec 2026, evening) — account hooks, the phone link on the owner's domain, phone UI, skills, logo sound

- **All live and on GitHub** (`main` = `studio-os` = 123f0a0, pushed 9 Dec). Tests 163/163 unit, 13/13 browser. Run: `npm run build` then `node bin/studio-service.mjs restart` for server changes (UI-only changes need no restart); http://127.0.0.1:4310.
- **Hooks act for the signed-in Claude account, not a folder** (84011b3). On this Mac, chats in the VS Code extension run from `~/.claude` with no `CLAUDE_CONFIG_DIR`, and a profile switcher only swaps the signed-in account there, so the folder guard never matched and no session event was ever stored. Migration 9 adds `sources.account` and `account_name`; the shared hook entry is `if grep -qsF -- "<account id>" "${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json"; then exec … --account <id>; fi`, and `bin/studio-hook.mjs` / `bin/studio-agent.mjs` check `oauthAccount.accountUuid` exactly. Settings shows who is signed in next to each Claude folder. Events now arrive; the owner shares two workspaces and sessions get the project context (M1 works end to end).
- **Phone link:** a named Cloudflare tunnel on the owner's own domain (`app.<domain>`, `bin/studio-share.mjs`); Tailscale Funnel is switched off. The Guide says so (b7542c2).
- **Phone UI from the owner's screenshots** (32e94fe): any popup holds the page behind it still (`html:has(<backdrop>) { overflow: hidden }` in `app/home.css`: add new popup backdrops to that list); Spaces: Settings and Guide are cards, the look is a full-width "Light mode" switch card, no numbers on any card and no dot on the Spaces button; Settings rows fit a phone card (`.card`, `.source-list` use `minmax(0, 1fr)`); All Projects chips and tabs without numbers; Home Screen tags.
- **Edge to edge on iPhone** (1bb0e39): `viewport-fit=cover` + `black-translucent`; `--safe-top` / `--safe-bottom` (`app/glow.css`) on every top offset and bottom-pinned panel. Any new fixed or sticky element must add them.
- **Skills page** (d26ab9b): lists only skills that run: installed plugins (`plugins/installed_plugins.json`, not the plugin catalog in `plugins/marketplaces` or the trash) and the signed-in account's claude.ai skills.
- **Logo sound "Typewriter"** (acf1232, `app/logoSound.ts`): Web Audio, no files, timed to the entrance in `app/Brand.tsx`; primed on the PIN keypad; the iPhone silent switch mutes it; a skip stops it; Settings → PIN lock switch. Options and reasoning: `docs/concepts/logo-sounds.html`.
- **Open for the owner:** does the band behind the iPhone clock go after reopening the Home Screen app; All Projects shows name and status twice (hide on the centre card?); Cloudflare Workers build results after the pushes to `main` (not checked from here); the "App Store quality" pass (directions first).

## Status (8 Dec 2026) — intelligence first: audit, Phase 0, M1

- **New direction (owner, 7 Dec):** Naveen Studio becomes the knowledge and learning engine behind the owner's agents; UI polish, reports and PDFs wait. Audit and roadmap: `docs/AUDIT_2026-12-07_INTELLIGENCE.md`. Paused by the owner: All Projects v2 picks and the flowchart builder; the Cloudflare move (so all agent and knowledge routes stay Mac-only).
- **Live since 8 Dec ~10:11 IST (database version 8), on GitHub since 8 Dec night:**
  - Phase 0 (ebc01fd): notes full-text search (migration 7, `drawer.searchNotes`); event-triggered jobs queue instead of being dropped; the Day summary catches up after sleep; kept-memory use counts.
  - Hooks (a5de66d): on this Mac Claude Code runs hooks only from the shared `~/.claude/settings.json`, so Connect writes there, each entry guarded by `CLAUDE_CONFIG_DIR`; only the connected profile acts. Older entries in a profile's own file are moved out byte for byte. *(8 Dec evening: the guard is now the signed-in account, 84011b3.)*
  - M1 (57cda9a): `server/knowledge.js` (entities, links with evidence, checkpoints, grants), `server/indexer.js` (linked folders read-only → modules, screens, notes, links with file and line), `server/learning.js` (scope, risk, repeat, conflict; 30-day probation), `server/context.js` (session-start context, no model, ≤6,000 characters), Mac-only `/api/agent/*`, job "Project map", `bin/studio-agent.mjs` (learn, checkpoint, context, search, relate), Settings switch "Share this workspace". a8ceb2e (other session): answers and the briefing count the kept memory they use.
- **Measured on a data copy:** a Work prototype read into 100 parts / 567 links in 0.24 s; context built in 2 ms; notes index 775 notes in 0.2 s, searches 2–8 ms. Tests 158/158 (three runs in a row).
- **Done 8 Dec evening:** "Share this workspace" is on and the context arrives (after the account fix in the section above). Then: sort the waiting memory suggestions through the learning rules, a baseline week, 20 golden questions.
- **Not done:** MCP server and plugin (it is not yet known where each profile reads its MCP list on this Mac); Phase 2 graph across the backend; design intelligence; skill versions. Old harmless warning: Morning Pull's internet wait adds a listener per retry.

## Status (7 Dec 2026, evening) — Spaces direction B, a Studio Agent that sees the work

- **Live and on GitHub studio-os (da8b8df); `main` not updated (715d0d8).**
- **Spaces panel = direction B "Daily four"** (`docs/concepts/spaces-v2.html`): workspace switch as the header (+ opens Workspaces), four big tiles (Home, Morning Pull, Projects, Tasks) with one live line each, six compact rows, Settings / Guide / light-dark as quiet text, an "Ask Studio Agent…" bar and a blue + for a new project. Developer tools moved into Settings → "Workspaces and files". Code: `app/Spaces.tsx` (`SpacesSheet`, `useWaiting`, `needsCount`), `app/main.tsx` (`SPACES` as `[Page, Icon, tier]`, `spaceHint`), `.g-sp-*` in `app/home.css` + `app/sky.css`.
- **Studio Agent** (`server/intelligence.js`): work questions get a live "Your studio today" source first (`studioToday`: what needs you, tasks, each project's git state, recent end-of-day reports). The citation check accepts the ways a small model writes numbers (`citesIn`) and otherwise checks each sentence against one source (`attribute`). Off-topic questions still never wake the model. Limit: the 1.7B model sometimes mixes today and yesterday.
- **8 Dec, a8ceb2e (live, not pushed):** kept memory that an answer cites, and the briefing's preferences, count as used (`memories.markUsed`).
- **Pushed** (8 Dec): `main` = `studio-os`. Possible next: the Agent's note search could use `drawer.searchNotes` (notes full-text search from ebc01fd).

## Status (7 Dec 2026) — voices, Morning Pull, phone link

- **Voices work live:** the real app had never downloaded the voice model; a checked copy was put in place. Until the model is there, Listen shows as "Set up voices · one-time download" and opens Settings → Voices (f477295). ATLAS now reads Morning Pull, and LYRA reads Library documents and a project's Docs (27cd608). `.gitignore` covers `system/models/` and `system/voice-cache/`.
- **Morning Pull waits for the internet** (4a333c9): on 7 Dec the Mac had no internet at 08:30, and the text failed quietly while the app recorded "sent". The job now waits up to 3 hours, and checks again just before texting.
- **Phone link:** temporary trycloudflare links are retired (the owner wants the same link every time). Tailscale Funnel gave one fixed address (b44f178). But on this Mac's network (an IPv6 phone hotspot that carries IPv4 through a translator and drops IPv4 packets above 1280 bytes), some requests hang for 26–56 s. Done: /assets compressed and cached for a year; a smaller Latin font copy (1,402 → 298 KB, pixel-identical); the first visit is 582 KB instead of 2,274 KB (dd3ecd1). A keep-awake didn't help and was removed (82d65c1). Don't set `TS_DEBUG_MTU`: it broke every connection.
- **Cloudflare tunnel (done 8 Dec, see the evening section):** the owner bought their own .in domain. `node bin/studio-share.mjs --setup app.<domain>` created a named tunnel (http2, connected to Mumbai and Delhi) and the LaunchAgent `local.naveenstudio.cloudflared`. Waiting for the registrar's KYC review (up to 24 h). Then: the owner points the nameservers at Cloudflare; `node bin/studio-share.mjs` switches over (it refuses until the new address reaches this Mac); then Tailscale Funnel goes off (`tailscale funnel reset`, and the LaunchAgent `local.naveenstudio.tailscaled` is removed). `docs/GUIDE.md` and `docs/AUDIT.md` still describe Funnel; update them at the switch.
- **This Mac's DNS** is Cloudflare 1.1.1.1 and Google 8.8.8.8, because the hotspot's DNS didn't know new ts.net names. Undo with `networksetup -setdnsservers Wi-Fi empty`.

## Status (7 Dec 2026) — All Projects repeats, no loading screens

- **Live since 7 Dec 16:30** (e0cb2dc; `main` = `studio-os` on GitHub).
- **One card per flow:** `flowKey` and `groupVersions` in `server/flowcharts.js` treat flowchart-v2, copies and files in backup folders as versions of one flow (`versions` on each item); the viewer has a version row (`app/Flowcharts.tsx`). A parent folder skips linked sub-folders, so a file shows once. Lists answer from the last scan and are re-read in the background.
- **Updates:** one row per project per day (`groupUpdates` in `app/AllProjects.tsx`).
- **No loading screens:** `app/cache.ts` keeps the last answers in page memory only (cleared on lock) and prefetches when idle (other workspaces and All Projects after login; a project when the pointer reaches its card; the notes list). `app/Pending.tsx` shows nothing, then one quiet line after 2.5 s. The PIN gate opens the app right after a good PIN without asking again (`app/Lock.tsx`); first requests run side by side (`app/main.tsx`). JSON answers over 1,400 bytes are Brotli/gzip-compressed (`server/app.js`). Measured on a data copy with a simulated phone link: opening a Work project 15.4 → 1.4 s, Documents 8.4 → 0.2 s, no loading text.
- **Waiting on the owner:** a pick in the local mock-up `docs/concepts/all-projects-v2.html` (kept out of git on purpose): Work projects as one product with its flows first (A, recommended), a flow-by-app map (B), or a flows/apps switch (C); notes by folder with flow filters; a flowchart builder that starts from a flow's steps.
- **Tests:** `npm test` 144/144. Browser tests 10/11: "project lifecycle" fails in the full run on the old code too (the accessibility spec leaves data behind); it passes alone.

## Status (6 Dec 2026, late night)

- **Name:** the product is now **Naveen Studio** (was My Studio). Internal ids (`local.mystudio.*`, the package name) are unchanged.
- **Built on `studio-os`:** phases 0, 1, 2, 3, 4, 5, 6a (voices: KAIRO, ATLAS, LYRA), 7 and 9; UI pass with motion (`app/motion.css`); the "Bite" logo with the "Write" entrance after the PIN; Home's AI sentence now uses the same facts as the Needs you list.
- **Run:** the live app is http://127.0.0.1:4310 (Start at login). After changes: `npm run build`, then `node bin/studio-service.mjs restart`. Tests: `npm test` (136) and `PLAYWRIGHT_CHANNEL=chrome npx playwright test` (11).
- **Several sessions share this folder.** Building ships everyone's uncommitted UI, so check `git status` first, and commit only your own lines. How: `memory/notes/coordination.md`.
- **Logo and entrance:** `app/Brand.tsx` + `app/brand.css` (BiteLogo, BrandWord, Entrance). The entrance plays only after a correct PIN: the full one on the first unlock of the day, a 1-second one after that; any tap or key skips it; it never plays when the lock is off. Designs the owner chose from: `docs/concepts/studio-logo.html`, `docs/concepts/studio-mark.html`.
- **Mac app (462e906, in `main` too):** `node bin/studio-app.mjs` makes `~/Applications/Naveen Studio.app` with the Bite icon (it opens the studio, or starts it first) and gives the two .command launchers the same icon; `--remove` undoes it. It is installed on the owner's Mac. `node bin/studio-icons.mjs` redraws the icons (`bin/mac/*.icns`, `public/`). The app icon is a full-bleed square because macOS 26 puts pre-rounded app icons in a grey frame.
- **Voices (Phase 6a, a37a89d):** KAIRO (Emma), ATLAS (Fenrir) and LYRA (George, speed 1.05) read Home's sentence and Studio Agent's answers aloud. Kokoro-82M (free, Apache 2.0) is made on this Mac by `server/voice.js` + `server/voice-worker.js` (a child process, let go after 2 minutes); UI in `app/Voice.tsx` + `app/voice.css`. To use it: Settings → Voices → Download (92 MB, only from the Mac itself), then Listen. English only; Tamil waits for the owner to listen to Jaya (Indic Parler-TTS). Not tested on the phone. Plan and decisions: `docs/VOICE_PLAN.md`.
- **Open from 6 Dec:** Urgent and Overdue are still red (switch to blue with an alert icon?); the Projects card fan overlaps the "Personal" label at 1440 px; on the phone the Tasks table cuts off the Status column. Phone: one fixed Tailscale Funnel address since 7 Dec; a Cloudflare tunnel on the owner's own domain was being set up by another session on 7 Dec.
- **Cloudflare:** the owner's Workers project `naveen-studio` builds this repository on every push (Workers Builds) and hosts only the built screens. The data lives on the Mac, so the hosted copy shows no data. Settings: `wrangler.jsonc` (the name must match the dashboard), `.npmrc` (skips onnxruntime's Linux CUDA download, which returned 404) and `.node-version` (22, which has a ready-made better-sqlite3 build).
- **Project memory:** `memory/` holds what every session needs (project, design rules, owner decisions, session logs). The `/close-session` skill updates it, in place of Claude's own memory.

## Status (6 Dec 2026, night) — studio-os

- **Branch `studio-os`** (made from main a4c8080; main untouched; nothing pushed). Commit 0977719 = 0.4.0 + Sky + All Projects + the studio-os plan. Phase 0 is the commit after it (owner OK, not pushed).
- **Plan:** docs/AUDIT.md (decisions in §7), ARCHITECTURE.md, DATA_MODEL.md, INTEGRATIONS.md, AUTOMATIONS.md, SECURITY.md (target section), ROADMAP.md (phases 0–9 with acceptance tests), AGENTS.md (branch rules). Home = variation 1 "Briefing" in docs/concepts/home-os.html. Keep the dot sphere with the dot-matrix number (owner).
- **Decided:** D1 Personal + Work (3 empty workspaces hidden), D2 commit + Phase 0, D3 session details only, D6 Tailscale later, D7 home variation 1. **Open:** D4 KAIRO (test on the Mac first, push-to-talk first?), D5 BuildLadder (what and where?).
- **Phase 0 built:** `server/migrate.js` (real database now version 2; checked copy in `backups/pre-v2-…`), `server/restore.js` + `bin/studio-restore.mjs` + Settings list, hidden workspaces, the three review fixes. Tests 77/77, build, browser 6/6.
- **Start at login is ON** on the owner's Mac (`local.mystudio.core`): Naveen Studio always answers at http://127.0.0.1:4310 (built app). After server or UI changes: `npm run build` then `node bin/studio-service.mjs restart`. `npm run dev` starts only Vite while it runs. One-click restore is in Settings → Backups.
- **Phase 1 built (committed after Phase 0):** event log (schema 3), Claude Code / Codex connections in Settings (session details only). **No profile connected yet**: the owner presses Connect for the ones they want.
- **Phase 2 built (committed after Phase 1):** Home = variation 1 "Briefing" (`app/Home.tsx`, `app/home.css`), Replay page (day line + former Overview), Spaces in four places. Live on 4310 after a rebuild. Learn stays hidden until Phase 8.
- **Phase 3 built (committed after Phase 2):** job engine + Automations page (Studio → Automations); Morning check, Evening update, Backup, Day summary, Session reports. The separate morning LaunchAgent was removed on the owner's Mac (the engine sends tomorrow's 08:30 text; turning Start at login off brings the timer back). Schema 4.
- **Phase 4 built (committed after Phase 3):** Memory (schema 5): Waiting (180 suggestions on the owner's data, grouped), Kept, Claude's notes; daily Memory suggestions job at 7:00. Not yet used by any AI (Phase 5).
- **Phase 5 built (committed after Phase 4, with the no-outline look):** local AI with qwen3:1.7b (answers with sources, Home sentence, Tell the day, weekly summary draft, Settings → Local AI). Measured: 4.2 s first / 0.4 s repeat; 9/10 · 10/10 · 10/10. The Mac is at the memory warning level while working, so background writing mostly waits.
- **Phase 7 built (committed after Phase 5):** skill proposals from repeated corrections (schema 6); 3 waiting on the owner's data (Skills → From your corrections). Install only into personal skills folders, after tests and approval; rollback byte for byte.
- **Phase 9 built (committed after Phase 7):** CSP and security headers, keyboard/screen-reader check (all passed), checked reads, size and speed budgets. Backup encryption skipped while FileVault is on (owner's call).
- **Waiting on the owner:** verdict on Home; review the memory suggestions; test the 3 skill proposals; backup encryption yes/no; whether to try qwen3:4b (2.5 GB download); connect Claude Code profiles; for Phase 3b a read-only GitHub token per workspace, and Tailscale installed + signed in on Mac and phone.


- **Blue glow (0.4.0, built):** the owner sent three references (dark paywall with fanned glass cards and glossy characters; breathing test with a dot sphere, dot-matrix number and glowing sheet; running app with one blue light, grain and a slide control) and asked for “app of the year” level. They chose: **blue** as the one colour (orange is gone), **iPhone + Mac**, **mock-up first**. Mock-up: `docs/concepts/blue-glow.html` (keys 1–5, D). Then “Ok implement”.
- **What changed in the app:** `app/Today.tsx` (home), `app/Deck.tsx` (Projects cards; Grid = old Drawer), `app/ProjectHero.tsx` (top of every project page; old tabs below), Morning Pull hero in `app/Morning.tsx`, keypad PIN in `app/Lock.tsx`, `app/Spaces.tsx` (top bar + Spaces panel; `app/Dock.tsx` deleted), shared pieces in `app/glow/` (springs, dot-matrix, dot sphere, slider, orb, face), styles in `app/glow.css`. Dark by default; a light **Sky** look (blue sky, SVG clouds, frosted glass) was added the same day in `app/sky.css` + `app/theme.tsx` + `app/sky/*.svg` (Settings → Appearance: Light / Dark / Auto; sun/moon button in the top bar and Spaces). Not committed. Font import switched to the full variable build.
- **Checked:** two throwaway servers (empty data on 4312, PIN-enabled on 4313), phone 393×852 and Mac 1440×900, all gestures; `npm test` 64/64, build, browser tests 4/4 (updated for Spaces). The owner's own service on 4310 serves the new build after a reload.
- **Phone access (owner's request “deploy in Cloudflare”, real app):** Naveen Studio can't run on Cloudflare (needs this Mac). The Wrangler login on this Mac is a different Cloudflare account from the one in the owner's dashboard link; the owner chose the signed-in one. No domains on that login, so the owner chose a **temporary trycloudflare link** (no Cloudflare login in front; only the PIN). Built `bin/studio-share.mjs` + `Share Naveen Studio.command`; `server/app.js` accepts only the shared address (file `system/configurations/remote-origin`), only with a PIN, no ingest through it, Secure cookies. `brew install cloudflared` done (2026.12.0). Verified through the tunnel: app 200, locked 401 without PIN, ingest 403. The link changes on each share; it was started from Claude's session on 6 Dec, so it stops when that session ends; use the .command afterwards. Better later: a domain on Cloudflare + named tunnel + Cloudflare Access (email code), or Tailscale.
- **All Projects (owner's request):** Projects shows all workspaces with remembered filters (workspace, status, type, search, sort) and views Cards / Grid / Updates / Flowcharts / Documents, plus **Update all** (forced auto-update of every linked folder). Flowcharts are read live from linked folders (`server/flowcharts.js`, name has flow/flowchart/workflow/diagram; 19 found on the owner's data) and shown sandboxed; project pages have a Flowcharts tab. Code: `app/AllProjects.tsx`, `app/Flowcharts.tsx`, `app/Deck.tsx` (now only the fan), `server/everywhere.js`, `server/flowcharts.js`, routes in `server/app.js`. Since 7 Dec, old copies in `backups/` folders show as versions inside their flow's card.
- **Next:** the owner tries 0.4.0 on their real data and says what to change; then give Tasks, Library, Skills, Overview and Settings the same treatment.

## Status (4 Dec 2026)

- **Review of the unpushed commits (3 Dec):** safe to push — no secrets, company names or local paths; tests pass. Three small bugs found, **not fixed yet**: (1) “Lock after” in Settings only takes effect after the next unlock (`app/Lock.tsx` Gate timer vs `LockSettings`); (2) the Morning timer can look “On” when `launchctl bootstrap` fails right after `bootout` (`server/mac.js` `install`, `installed()` only checks the file); (3) Pull/Merge use GitHub's newest commit, not the one the card showed (`server/morning.js` `pull`/`merge`). Minor: decisions can be lost with two tabs open, the check lock counts as stale after 10 min, one key (M) merges, Memory accepts `..` as a folder name.
- **Every note (built, tests 64/64):** reports now copy every Markdown note in a folder at any depth (plus note-like `.txt`), skipping packages, build output, nested repositories and `.claude/skills` / `.agents/skills`; a note inside another linked folder is stored only under that folder's project; the Docs tab labels notes by folder. Code: `reporter/collect.js` `readDocs`, `server/drawer.js` (`DOC_NAME`, `LIMITS`, `attach`, `projectDrawer`), `server/app.js` (ingest limit 64 MB), `app/Drawer.tsx`.
- **All projects imported (owner's request, 3 Dec):** every folder under `~/Projects` is linked (39 folders, 24 projects, Inbox empty); every folder sent a fresh report; 937 of 937 notes on disk verified stored. Database backup from before the import: `backups/studio-before-import-*` (not committed).
- **Skills (owner's request):** 20 skills copied from GitHub into `~/.claude/skills` (apple-design, improve-animations, shadcn, libraries-dev, and the 16 jakubkrehel skills). They live outside this repo.
- **iPhone/iPad navigation concept:** `docs/concepts/ios-navigation.html` — A Home Screen (widgets that zoom open), B Ask (bottom search, pages as sheets), C Spaces (Today-style cards with a sheet). One accent colour (orange), Apple system greys, Google Sans Flex only; screen-top glow and a large regular-weight headline with one accent word (owner's reference). Keys 1 2 3, D device, T theme. **Waiting for the owner to pick A, B or C.**

## Status (3 Dec 2026)

- **PIN set:** the owner set their PIN on first open (3 Dec). Morning Pull is still **off**: no number saved, no LaunchAgent installed.
- **Waiting on the owner:** pick an iOS direction (A Deck, B Feed or C Sheet) and say yes or no to the PIN keypad; then set up Morning Pull in Settings (number, switch on, Send test text, allow “node” → Messages).
- **Next build steps (after the pick):** build the chosen direction and the keypad, then a less “AI-looking” pass over the other pages, then Morning items in Overview's “Needs attention”.

## Status (2 Dec 2026)

- **Morning Pull (0.3.4, built and verified):** daily GitHub check of every linked folder by a LaunchAgent (`server/mac.js`, label `local.mystudio.morning-pull`, installed only while switched on in Settings), `bin/studio-morning.mjs` (`--scheduled` for the timer, `--check` by hand), git logic in `server/morning.js`, day files and decisions in `server/morning-pull.js`, page `app/Morning.tsx` (idea B: one project at a time), settings `app/MorningSettings.tsx`. The text is counts only (owner's choice: no names on the lock screen). Verified end to end on a throwaway demo (pull, merge, clash, skip, undo) and with a real fetch-only check of the owner's folders (about 10 s once each repo has been fetched once; a first large fetch can take minutes, so the fetch limit is 10 min and a timeout is reported as "slow"). **Not yet switched on**: the owner enters their number, switches it on and sends a test text (macOS then asks once whether “node” may control Messages).
- **PIN lock (built):** `server/lock.js`, `app/Lock.tsx`. The owner sets it on first open (done 3 Dec). Never ask the owner for the PIN or their number in chat; both are typed into Naveen Studio only.
- **Memory page (built):** `server/memory.js`, `app/Memory.tsx`, read-only.
- **iOS feel (open, most important for the UI):** the owner finds the current pages “AI-looking” and wants an iOS-app feel with the same font and style. Four clickable iterations in **`docs/concepts/morning-pull-ios.html`** (keys 1–4, T for light/dark): **A Deck** (fanned cards, two-line headline, one pill), **B Feed** (avatar row with status dots, one big dotted card), **C Sheet** (iOS sheet over the app with a segmented control and grouped lists), **PIN** (iPhone passcode keypad). Ask which one; build only that one.
- **To-do list:** in Naveen Studio's own Tasks, project *Naveen Studio* (Personal workspace): owner “Naveen” = their side (tasks starting “Confirm:” need their OK), owner “Claude” = next build steps, Backlog = ideas (What's new from Anthropic, skill suggestions, Friday review, references board, unused-skills cleanup).
- **Deploying on a public domain:** the owner asked; advised against (Naveen Studio needs this Mac's folders, git keys and Messages, and would expose company projects and Claude's memory behind only a PIN). Offered Tailscale for private phone access instead; waiting for their answer.

## Earlier status (30 Nov 2026)

- **Skills page (0.3.3, built):** every skill in the workspace's linked folders (`.claude/skills`, `.agents/skills`) and in `~/.claude` (personal, claude.ai-synced, plugins), read live and read-only. Library layout: Sources/Kinds grouping, path bar, folder chips, folder cards, a generated glossy icon per skill (`app/skillArt.tsx`), and a skill page with anatomy, every copy (2 versions flagged) and the skill folder as a file tree whose text files open read-only. Code: `server/skills.js` (`GET /api/w/:w/skills`, `GET /api/w/:w/skills/:id/file`), `app/Skills.tsx`, `tests/skills.test.js`. The owner has not yet said whether the design is right.
- **Navigation (open, most important):** the owner wants **no side navigation** and something more interactive. The current code has a floating bottom dock (`app/Dock.tsx`; sidebar removed from `app/main.tsx`) — **rejected** by the owner ("not looking good, think different"). Three clickable directions are in **`docs/concepts/navigation-ideas.html`** (open it in a browser; switch with the pill at the bottom left or keys 1 2 3): **A Canvas** (a map of the studio with connected groups that zoom), **B Ask bar** (greeting, fanned cards, one bottom input that opens pages as sheets), **C Spaces** (full-screen spaces with a preview strip and an All-spaces grid). Ask which one, then build only that one and replace the dock.
- **MK II concept (27 Nov, not approved):** workshop-HUD home screen, `docs/concepts/my-studio-mk2.html`. Not built.
- **Git:** committed locally on 30 Nov, not pushed (see Not done).
- **Concept files are local HTML** in `docs/concepts/`; the owner does not want claude.ai artifacts for this. One artifact from 28 Nov ("Naveen Studio navigation directions") still exists privately on claude.ai; delete it only if the owner says so.

## Run

- **Use it:** double-click `Start Naveen Studio.command`. It installs on first run, builds, starts the service and opens **http://127.0.0.1:4310** when it answers. Keep its Terminal window open. Same thing by hand: `npm run build && npm start`.
- **Mock-ups:** open `docs/concepts/*.html` in a browser, or serve the folder (`python3 -m http.server 4399 --bind 127.0.0.1 --directory docs/concepts`) and open http://localhost:4399/morning-pull-ios.html.
- **Develop:** `npm run dev` → **http://127.0.0.1:5173** (Vite with live reload; the service still listens on 4310 and also serves the last build there).
- **Check:** `npm test` (136 unit/HTTP tests on 6 Dec) · `npm run build` · `PLAYWRIGHT_CHANNEL=chrome npm run test:browser` (11 browser tests, uses the installed Chrome).

## What exists (built in this session, 0.2 → 0.3.2)

- **Review fixes** — unsaved-edit guard on every way out of the Library editor (`app/main.tsx` `leave()`, `app/Library.tsx`); 409 on saving over an outside change (`server/store.js` `save`); loopback Host check and Origin check (`server/app.js`).
- **End-of-day reports** — `bin/studio-report.mjs` + `reporter/collect.js` read one project folder (git with `GIT_OPTIONAL_LOCKS=0`, package.json, fixed doc list, Wrangler ND-JSON output, `--link`, full-page screenshot) and POST to `/api/ingest` with the key in `system/configurations/ingest-token`; outbox when the app is stopped. `server/drawer.js` validates (`cleanReport`), keeps the Inbox, folder links, snapshots, deploys, repo docs, screenshots, summaries (git health added up across a project's folders) and the activity series.
- **Evening auto-update** — `server/auto-update.js`, on by default at 19:00, Settings → on/off, time, Run now.
- **Interface** — header + bottom dock (was a sidebar until 28 Nov), Overview (stat tiles, chart, needs attention, latest screens, recent reports), Drawer (feature cards, L/M/S), project pages (viewer with version scrubber, Timeline, Builds, Visuals compare, Docs, Notes), Tasks, Library, Skills, Activity, Settings, Guide. Charts are hand-written SVG (`app/Charts.tsx`). Font: Google Sans Flex (bundled).
- **Reliability (0.3.2)** — the app polls the service and reconnects by itself (retries every 3 s when unreachable), project pages/chart/docs retry their data, `PageBoundary` replaces a blank app with *Try again*; the service serves `dist/` at 4310 with a fallback for deep links; the launcher waits for the service before opening the browser.
- **Guide** — `docs/GUIDE.md`, shown in the app under *Guide*.
- **Projects imported** — the owner's local projects are linked in two workspaces (company and personal). Live links were added only where a project's own README or handoff note states one.

## Links

- Repository: https://github.com/Naveenkumar310/Naveen_Studio (public). No deployment: Naveen Studio runs only on the owner's Mac.
- No Figma file, Vercel project or Cloudflare project for Naveen Studio itself.

## Open questions for the owner

- D4, the KAIRO voice assistant: test it on the Mac first, with push-to-talk first? D5, BuildLadder: what is it, and where does it live?
- Voices: a Tamil voice (is Jaya good enough?); not yet tried on the phone. (Ask style A, "Ask anyone", is built.)
- Home with real data: does it work? Review the waiting memory suggestions and test the skill proposals; connect Claude Code profiles in Settings.
- Phase 3b: a read-only GitHub token per workspace. Phone address: the owner's own domain through a Cloudflare tunnel (decided 7 Dec). Waiting for the registrar's KYC, then for the nameservers to point at Cloudflare.
- For any layout or navigation change: show 2–3 directions as a local HTML mock-up first, and build only the chosen one.

## Not done

- **Phases 3b, 6 (KAIRO listening), 8 (BuildLadder):** waiting on the owner (see above).
- **Voices:** English only; Tamil not chosen; not tested on the phone.
- **Morning Pull:** on (texts by iMessage every morning). Delivery can't be confirmed from the app; Messages reports failures only in its own database.
- **Cloudflare:** the build after the fix (cd3be6d) is not confirmed yet, and the workers.dev link isn't known here. It is `naveen-studio.<account subdomain>.workers.dev`; the subdomain is set in the owner's dashboard (Workers & Pages → Settings → Subdomain).
- Cloudflare API access (needs a stored read-only token; the owner chose Wrangler output instead), Vercel API links, search across copied repo docs, a lighter `/state` payload for large libraries.
- The 0.4.0 "calm" redesign is still in `git stash` (reverted on request): keep or drop?

## Do not

- Switch Morning Pull on, or press Pull or Merge, in a copy of Naveen Studio used for testing: the LaunchAgent label is global, and Pull or Merge changes real folders. Test with `STUDIO_DATA_DIR` pointing at a throwaway folder and throwaway git repositories.
- Commit `studio-starter-kit.zip` (an older untracked file, not part of this work), or anything from `system/`, `workspaces/` or `backups/` (database, report key, copied docs, screenshots), or company project names and local paths — the repository is public.
- Change files in linked project folders, except through Morning Pull's Pull or Merge when the owner presses them. Never link a folder to a project automatically; the owner does that in the Inbox.
