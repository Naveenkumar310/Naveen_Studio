# Progress — 2026-11-26









## 2026-12-06 — Naveen Studio logo and entrance

Owner: a logo and an animated "naveen Studio" entrance like their reference (black squircle, geometric N, small dot). The first, glossy concepts were rejected as looking AI-made; flat variations drawn from the owner's references are in `docs/concepts/studio-logo.html` (chosen: 1 "Bite"), the entrances in `docs/concepts/studio-mark.html` (chosen: 1 "Write"). Built `app/Brand.tsx` (BiteLogo, BrandWord, Entrance, entranceMode) and `app/brand.css`; small edits in `app/Lock.tsx` (the Gate plays the entrance after a correct PIN or a new PIN), `app/Spaces.tsx` (top bar) and `index.html` (title, favicon). Found and fixed on the way: while the app mounted underneath, the browser's animations started late and fell out of step with the pen, so every part now runs on one clock that starts on the first painted frame. Checked on a throwaway server with a real PIN: full, short, skip, light, 390 px. `npm test` 136/136 (with another session's voice work in the tree), build, browser tests 11/11 with Vite's file watching off (other sessions' edits were reloading the test page). Built and restarted the service.

## 2026-12-06 — UI pass and motion

Owner: "Fix the UI first", then "Also animations and all". Screenshotted all 14 pages, Spaces and a project page in both looks at 1440×900 and 390×844 on a throwaway copy of the owner's data (ports 4312/5180), and fixed what they showed. (1) The app opens on Home: removed the jump to Morning Pull (`app/main.tsx`). (2) Spaces was 955 px tall in an 804 px panel, so Settings, Guide, Developer Tools and the footer were cut off. Now two columns of compact rows, 500 px wide on wide screens (`app/home.css`); it ends at 808 px on a 900 px screen. (3) Replay showed raw "briefing.created": `shown()` in `app/Home.tsx` hides `tool.used`, `ai.answer` and `briefing.created` from the track, the list, the week chart and Home's replay; `day.summary` reads "Day summary". (4) Workspaces uses compact rows (`.ws-list`). (5) Light Home: the source line goes on frosted glass and the sentence gets a halo (white on cloud was unreadable). Motion lives in `app/motion.css`, imported last: page fade (opacity only, so fixed sheets never shift), staggered section rise, Home in reading order, the sentence crossfades (`key` on `.l2`), Replay bars grow, lists rise, Spaces tiles stagger, presses squeeze; `backwards` fill so nothing stays transformed afterwards. Measured in Chrome: 20 animations on Home and 14 on a page change, none running after 1 s, and none with reduced motion. `npm test` 122/122, build, browser tests 11/11 (`PLAYWRIGHT_CHANNEL=chrome`; Playwright's own headless browser isn't downloaded on this Mac). Built and restarted the service.

## 2026-12-06 — Phase 9: hardening

Owner: "start Phase 9". Added the page's Content-Security-Policy and security headers (`server/app.js`), checked reads (`server/safefs.js`, used by skills, memory notes and flowcharts), `tests/browser/a11y.spec.ts` (names, labels, alt text, focus, Escape; CSP violations and Home speed on the built app), `tests/budgets.test.js`, `tests/safefs.test.js`. FileVault is on, so backup encryption was not added (owner's call). Measured on a copy of the owner's data: every data request under 50 ms. `npm test` 122/122, browser tests 11/11; the live service sends the new headers.
## 2026-12-06 — Phase 7: skill proposals

Owner: "start Phase 7". Built `server/proposals.js` (schema 6), routes and the Skill proposals job in `server/app.js`, `app/Proposals.tsx` on the Skills page, use counts on skill cards, "How to work" in Memory's Remember, and a Home row. On the owner's data the first pass made 3 proposals (all additions to existing personal skills); no skill file changed. `npm test` 119/119, build, browser tests 8/8; the Skills page checked on a throwaway copy at 1440 light and 390 dark.
## 2026-12-06 — Named assistants with a voice (concept only)

The owner asked for male and female assistant voices and "two or three agents with proper names". Nothing built in the app. Concept page `docs/concepts/assistants.html` (dark and Sky, Mac and phone): three names on one brain (Nila: your day; Aadhi: your builds; Arivu: your knowledge), each with jobs, what needs your yes, sample lines, a voice and a speed; a scripted morning with hand-offs; two ways to ask (A Ask anyone, recommended; B Pick a name). The owner rejected the Mac's built-in voices and asked for the best free voices from the internet, so the page now uses **Kokoro-82M** (Apache 2.0) through kokoro-js 1.2.1, run in a background worker: on the graphics chip (WebGPU, full model, about 330 MB) or else the processor (q8, about 92 MB). Measured in Chrome on this Mac: first visit downloads in about 15 s and speaks after about 20 s; with the model kept by the browser, the first line speaks after about 4 s and later lines after about 2 s; the page stays responsive; the half-size WebGPU model gave silent (NaN) audio, so it is not used. Kokoro is English only (best voices: Heart A and Bella A- female; male voices C+ at best). Tamil is not playable on the page: the free option is Indic Parler-TTS (AI4Bharat, Apache 2.0, gated download, Tamil voices Jaya and Kavitha); Azure's free tier (Tamil male and female) is the cloud fallback. ElevenLabs dropped: its free plan can't use shared voices through the API. Waiting for the owner: names, English voices, whether Jaya is good enough, A or B.

## 2026-12-06 — Phase 5: local AI

Owner: "start Phase 5". Built `server/intelligence.js` (Ollama adapter, guard, answers, morning sentence, day story, weekly summary), routes and the Weekly summary job in `server/app.js`, the answer panel and Local AI card (`app/main.tsx`, `app/Sources.tsx`), the model's sentence on Home and "Tell the day" in Replay (`app/Home.tsx`), `bin/studio-bench.mjs` and `bin/studio-eval.mjs`. What the real model showed and what changed: it miscounted the things that need you (now My Studio writes the count), renamed "My Studio" to "Your Studio" and added advice (now one sentence, names restored), repeated a planted instruction and borrowed another project's fact (now found text is cleaned and answers must be backed by their source). Final: 9/10, 10/10, 10/10. The Mac sat at the macOS memory-pressure warning level before any model ran. `npm test` 114/114, browser tests 8/8.
## 2026-12-06 — Phase 4: memory

Owner: "start Phase 4". Built `server/memories.js` (schema 5), `allNotes()` in `server/memory.js`, memory routes and the Memory suggestions job in `server/app.js`, `app/Memories.tsx` (Kept, Waiting, Claude's notes) and a Needs you row on Home. Fixed on the way: the Markdown cleaner removed `#` and `_` inside words. On the owner's data the first pass gave 375 suggestions, half of them project status notes; those are no longer suggested, leaving 180 grouped by folder or project. Verified: `npm test` 104/104, build, browser tests 8/8; the page checked on a throwaway copy with sample notes at 1440 dark and 390 light.
## 2026-12-06 — Phase 3: the job engine

Owner: "start Phase 3". Built `server/jobs.js` (engine, audit log, approvals; schema 4), five jobs in `server/app.js`, `morningJob` and engine mode in `server/morning-pull.js`, `runReporter` in `server/auto-update.js`, `autoBackup` in `server/restore.js`, the git guard in `server/morning.js`, `app/Automations.tsx`, and stopped jobs in Home's Needs you. Found and fixed on the way: a stuck run could not be stopped (now let go of on Quiet mode, timeout or shutdown). Verified: `npm test` 96/96, build, browser tests 7/7; Automations and Home checked on a throwaway copy at 1440 dark and 390 light. On the owner's Mac: schema 4, first backup done and checked, the separate morning timer removed (audited), today's text not repeated. Not done (owner steps first): GitHub checks with read-only tokens; Tailscale plus passkey for the phone.
## 2026-12-06 — Phase 2: the Briefing home

Owner: "start Phase 2". Built `app/Home.tsx` + `app/home.css` (Home and Replay), four-place Spaces (`app/Spaces.tsx`, `app/main.tsx`), events by time window (`server/events.js`), Overview embedded in Replay; `app/Today.tsx` removed. Checked on throwaway copies through Vite (sample personal projects with a screenshot, an Inbox report, an overdue task and agent sessions; and an empty copy) at 390/768/1440 in dark and light: no console errors, no sideways scroll; fixed on the way: the glow's fade sat over the content, the phone column did not shrink, the hint was unreadable on clouds, reports showed twice in Replay. `npm test` 87/87, build, browser tests 7/7. The owner's background copy was rebuilt and restarted.
## 2026-12-06 — Start at login, one-click restore, Phase 1 event log

Owner: "yes do both, start Phase 1". Built Start at login (`server/mac.js` coreService, `bin/studio-service.mjs`, waiting for the port in `server/index.js`, `bin/dev.mjs`), one-click restore (`server/restore.js` request + apply at start), the event log (`server/events.js`, schema 3) and Claude Code / Codex connections (`server/sources.js`, `bin/studio-hook.mjs`, Settings cards in `app/Sources.tsx`). Verified: `npm test` 87/87, build, browser tests 6/6; hook median 63 ms; Settings checked on a throwaway copy with a fake home folder at 1440 dark and 390 light. On the owner's Mac: Start at login switched on, the background copy took over port 4310, upgraded the database to version 3 (copy in `backups/pre-v3-…`), came back 0.3 s after a forced quit, 64 MB. No Claude or Codex profile was connected: the owner chooses in Settings.
## 2026-12-06 — studio-os Phase 0 (branch `studio-os`)

Owner's decisions: commit 0.4.0 on `studio-os` and start Phase 0 (D2), Personal + Work only (D1), session details only (D3), Tailscale for the phone later (D6), home variation 1 (D7); keep the dot sphere. Committed 0.4.0 + plan locally (0977719) after replacing work names and account details in the docs. Built: schema versions with a checked copy first (`server/migrate.js`), restore command and Settings list (`server/restore.js`, `bin/studio-restore.mjs`), hidden workspaces, and the three review fixes (lock time, morning timer, pull/merge exactly what was shown). Verified: `npm test` 77/77, `npm run build`, browser tests 6/6; a copy of the real database upgraded 0 → 2 with the same row counts in all 14 tables, then the real one (copy kept in `backups/pre-v2-…`); Workspaces and Settings checked on a throwaway server at 1440 (dark, light) and 390 (light) with no console errors or sideways scroll. Open in Phase 0: one-click restore and starting the service at login.
## 2026-12-06 — Sky light mode, polish pass

Owner: continue the light ("white") theme. Checked every page in light mode on a throwaway server (4 sample projects with reports and screenshots, tasks, a document, an Inbox item) at 1440×900 and 390×844, and the changed pages in dark. Fixed in `app/sky.css` only: the Morning Pull status pill overlapping its title on wide screens (a light-only `position: relative` let a wide-screen `bottom: 64px` move it); grey cards on pale pages turned white (Workspaces, AI Agents, Library, notes, empty states, Morning Pull notice and tiles); cards and rows on the sky made near-solid white. Dark unchanged. `npm test` 69/69, `npm run build`, browser tests 5/5 (with the dev server set to ignore doc saves: another session was writing docs at the time, and every saved file reloads Vite pages, which broke the long browser test).

## 2026-12-06 — Sky light mode

Owner: "now dark mode is there; the white mode has to be designed like these" (a travel-app reference over a blue sky with clouds). Built a light look, "Sky", next to the dark one: sky and SVG clouds on the hero screens, white type, frosted glass on the clouds, a white pill button, pale pages with white cards; Light / Dark / Auto in Settings and a sun/moon button in the top bar and Spaces. Verified on a throwaway server with four sample projects at 390×844 and 1440×900 in Chrome: Today, Spaces, Projects (Cards, Grid, Updates, Documents, reader), a project page and its details, Morning Pull, the PIN screen, Settings, Tasks with a form, Skills; dark mode unchanged; switching, reload and Auto work with no console errors; load and scroll cost the same as dark. `npm test` 69/69, `npm run build`, browser tests 5/5.

## 2026-12-06 — All Projects, flowcharts, phone access

Owner: “show it all in one place, give me filters, show all updates, with flowcharts and documents”. All Projects reads every workspace (24 projects: 7 Personal, 17 Work) with remembered filters and Cards, Grid, Updates, Flowcharts and Documents views; a project page has a Flowcharts tab. On the owner's data (read-only count): 19 flowcharts (15 Work, 4 Personal), 726 notes, 78 updates in 120 days; scanning every linked folder takes about half a second. Verified on a throwaway server with two workspaces, a sample flowchart and notes at 1440×900 and 393×852: no console errors; preview, full-screen viewer, reader, workspace filter and opening a project in another workspace all work. `npm test` 68/68, browser tests 4/4. Phone access: temporary Cloudflare link via `Share My Studio.command` (PIN only).

## 2026-12-06 — 0.4.0 blue glow

The owner sent three references and asked for an "app of the year" look; after a clickable mock-up (`docs/concepts/blue-glow.html`, iPhone and Mac) they said to implement it. Built: Today home page (stories from real workspace data), Projects as a fan of cards (classic grid kept), a dot-sphere hero with a report scrubber and a draggable sheet on every project page, a Morning Pull hero with Slide to check, a keypad PIN screen with a face, and a top bar with a Spaces panel instead of the dock. Verified on separate test instances (empty data plus two real reports of this repository, and a lock-enabled instance with a test PIN) at 393×852 and 1440×900 in Chrome: no console errors; swipe, slide, scrub, sheet drag, wrong and right PIN all work. `npm test` 64/64, `npm run build`, browser tests 4/4.

## 2026-12-03 — every note

Reports copy every note in a linked folder (any depth; packages, build output, nested repositories and skill folders skipped), each stored under the project of the folder closest to it. Verified on the owner's Mac: every note found on disk was stored with identical content, none left out by the size limit.

## Permanent installation

Project folder: this repository. UI: http://127.0.0.1:5173/ — API: http://127.0.0.1:4310/. Double-click `Start My Studio.command` to reopen it later; keep its Terminal window open.

## 0.3.0 — Personal drawer

- **Review fixes.** Unsaved Library edits are guarded on every way out (sidebar, breadcrumb, ⌘K, Studio Agent, workspace switch, browser close). Saving over an outside change returns 409; the editor follows outside changes when there are no local edits and offers keep-or-load when there are. Requests with a non-loopback Host are refused (DNS rebinding).
- **End-of-day reports.** `bin/studio-report.mjs` collects git state, version, tech, docs, Cloudflare deploy links from Wrangler output, extra links and a full-page screenshot, and sends them with a local key. First reports wait in the Inbox; filing one links the folder. Reports made while the app is stopped go to the outbox. The `close-session` skill (in `~/.claude/skills`, edited with the user's permission) now runs the reporter after committing.
- **Drawer and project pages.** Mobbin-scale spacing and feature cards, Google Sans Flex type with m3.material.io weights; L/M/S card sizes; hover-scrolling screenshots; project Overview with version scrubber, browser frame, full screen, details and commit sparkline; Timeline, Builds (with manual links), Visuals (grid and before/after compare), Docs (read-only copies) and Notes.
- **Overview dashboard.** Stat tiles with seven-day trends, activity chart with metric and range filters, crosshair tooltip and table view, Needs attention, latest screens and recent reports. Sidebar navigation with a project list; phone menu.

## 0.3.3 — Skills page (2026-11-28)

- Request: gather the skills from every project into My Studio. The owner chose a read-only Skills page with active skills only (a removed-skills backup folder in one project is not shown).
- `server/skills.js` reads skill folders live: `.claude/skills` and `.agents/skills` of the workspace's linked folders, and `~/.claude` (personal, claude.ai-synced and plugin skills). A `.claude/skills` entry that links to `.agents/skills` counts once; links that leave the folder are skipped; identical synced copies are folded; SKILL.md files over 256 KB are listed without their text. `GET /api/w/:w/skills`; nothing is written to the database.
- `app/Skills.tsx`: filters (All, Projects, Personal, Claude.ai, Plugins), search, *Check again*, one row per skill name with location chips and a version warning; a skill page with every copy (path, files, last change, copy path, open project) and the SKILL.md rendered safely.
- Redesign the same day, from the owner's references (a knowledge-base layout, tool cards, glossy app icons): a library with a Sources/Kinds tree and count badges, folder cards with the first skills peeking out, a card per skill with its own generated icon (`app/skillArt.tsx`: symbol from the name, colour from the kind, shade and highlight from a hash), and a skill page with an anatomy row, copies, and the skill's real folder as a file tree whose text files open read-only (`GET /api/w/:w/skills/:id/file`).
- Navigation experiment (28 Nov): the owner asked for no side navigation at all. The sidebar and the Skills tree were replaced by a floating bottom dock (`app/Dock.tsx`) and a Skills path bar; the owner rejected this too. Three clickable directions (A Canvas map, B Ask bar, C Spaces) are in `docs/concepts/navigation-ideas.html`, waiting for a choice.
- Verified: 41/41 Node tests (including file reading refusals: `../`, hidden files, binary files, links out of the skill folder, another workspace), 4/4 Playwright tests, build passed. On the real data the page lists every active skill found by a manual scan, separated by workspace, and flags two project copies that differ from the global ones. Checked at 375, 768 and 1440 px in light and dark with no sideways scrolling and no console errors.

## 0.3.2 — Reliable loading and guide (2026-11-26)

- Report: "some pages are not loading". A crawl of every page and project tab (171 in each engine) found no broken page in Chrome or WebKit; the blank screens came from the service restarting while pages were open, which the app did not recover from. It now reconnects by itself and never blanks.
- The built app is served at http://127.0.0.1:4310; the launcher builds, waits for the service and opens it.
- In-app Guide from docs/GUIDE.md.
- Verified: 37/37 Node tests, 4/4 Playwright tests (including an outage-and-recovery test), build passed; 176/176 pages at 4310 in Chrome.

## 0.3.1 — Projects imported (2026-11-26)

- The owner's local projects were imported into two workspaces: company work separate from personal work. Branch clones of one repository were grouped into one project; backup copies were skipped. Project names are deliberately kept out of this public file.
- Status was set from git activity (commits in 30 days → In progress, otherwise On hold); folders without git are Planned.
- Live links were added only where a project's own README or handoff note states one, each labelled with its source file; those projects have live-site screenshots. Other projects have no link.
- My Studio only reads projects: git runs with `GIT_OPTIONAL_LOCKS=0` so not even `.git/index` is refreshed, and the close-session step is told never to change project files for My Studio.
- Evening auto-update is on at 19:00. Verified: 36/36 Node tests, 3/3 Playwright tests, build passed; real workspaces show their commit history and list unpushed and uncommitted work under Needs attention.

## Verified

- 30/30 Node tests (`npm test`): storage, projects, drawer (inbox, linking, isolation, de-duplication, validation, screenshots, links, unlinking), HTTP (host and origin checks, report key and browser refusal, key file mode 600, 409 conflict, outbox import, JSON 404) and reporter (remote credential stripping, Wrangler parsing, link labels, git/docs/tech collection without secrets, folder containment, type detection).
- 3/3 Playwright tests with the installed Chrome (`PLAYWRIGHT_CHANNEL=chrome npm run test:browser`): project and task lifecycle, drag to Done, list view, Library save with approval, unsaved-edit prompt, notes linking, workspace isolation; report → Inbox → project → Timeline/Docs → Needs attention; 390 px menu without sideways scroll.
- `npm run build` (TypeScript and Vite) passed. `npm audit`: 0 known vulnerabilities.
- A separate demo instance with temporary data and throwaway git repositories was inspected in light and dark at 375, 768 and 1440 px with no sideways scrolling.
- The real instance was restarted on 5173/4310 with the new code; its workspaces still contain no projects or reports.

## Environment

npm uses `/private/tmp/my-studio-npm-cache`. Polling watchers avoid the macOS EMFILE limit. Playwright's bundled Chromium is not downloaded; tests and report screenshots use the installed Google Chrome. Cloudflare links require `WRANGLER_OUTPUT_FILE_DIRECTORY` at deploy time.

## Pending

Cloudflare API access (read-only token in the Keychain), Vercel API, search across copied repo docs, real AI execution, semantic search, nested folders, deletion reconciliation, guided recovery, screen-reader and contrast audits, a lighter `/state` payload for large libraries, and serving the production build from the API. See ROADMAP.md.
