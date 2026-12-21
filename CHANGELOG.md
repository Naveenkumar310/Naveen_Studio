# Changelog

## Phone fixes, KAIRO shortcuts and local reviews · 21 Dec 2026

- **Reports:** a report counts when it has written words or at least one commit. A snapshot with neither (local edits only) keeps its screenshot and folder state but no longer shows as a report, in Replay or in KAIRO's answers.
- **Wording:** Home says "Review" instead of "Push" and "Commit"; the project page no longer offers to copy git push or git status.
- **KAIRO:** pick the workspace inside KAIRO, quick questions, questions about the open project, and the answer read by the right voice. Studio remembers the workspace you were in.
- **Local reviews:** Morning focus (07:30), Design review (10:30), Blocker check (14:00) and Day recap (18:30) on weekdays, Weekly priorities on Friday (18:00). They are rule-based, read only the linked folders' git history, tasks and reports, and are kept per workspace. Ask KAIRO for "Saved briefs". Only KAIRO's shortcut names (ATLAS, Design review, Decision tracker, Quality agent, Saved briefs, "What changed" with a project name) get these answers; every other question gets the normal answer.
- **Phone:** the microphone starts reliably on the iPhone, with clear messages when it cannot; the Tasks list, task filters and the KAIRO sheet fit narrow screens.

## Morning Pull tells what your team changed, in sentences · 18 Dec 2026

The morning text used to say only "1 project has new changes. 1 could not be checked." Now it tells the updates themselves.
- **Only what is new:** updates that came to GitHub since the last check, pulled or not. Work waiting to be pulled no longer repeats every morning.
- **Where and what:** updates are grouped by the part of the app they touched (from the folders of the changed files), and the local model on your Mac writes one or two plain sentences for each part, from your team's own notes. Nothing leaves the Mac. Without the model, or when the Mac has no room for it for ten minutes, a plain sentence is put together from the notes.
- **Who:** the names from GitHub after each sentence.
- **Teammates' branches:** what moved on them, told the same way.
- **Could not check:** each folder by name, with the reason (including repositories your GitHub account cannot read).

No commit lines, and nothing about pushing or pulling. The Morning Pull page shows the same text under "What the message says".

## A project's page, cleaned up · 18 Dec 2026

A project's page follows the same layout as Home and Projects, with the site at the top.
- **Top row:** back, the project's pill (tap it to edit the project) and its date.
- **The site:** the newest screenshot in a browser frame. Drag the moon under it, or use the arrow keys, to go back through every report: the picture and the sentence change with it. On the Mac the words sit on the left and the site on the right.
- **One sentence:** what matters now, like "Twelve commits live only on this Mac."
- **Sections as chips, without numbers:** Overview, Tasks, Reports (was Timeline), Screens (was Visuals), Builds, Flowcharts, Docs and Notes. Screens, Flowcharts and Docs show only when they have something.
- **Overview:** a few cards for what to do now (push or commit per folder copies the command, the next task, the live site), the newest report that has words, the linked folders and the builds, each said once.

The name no longer shows three times, the screenshot and the git numbers no longer twice, and "No description yet." and "No summary was sent." are gone. The 30-day commit count moved to Reports.

## Projects, cleaned up · 15 Dec 2026

Projects now follows the same layout as Home.
- **Top:** a line with the counts, and one sentence that names what matters: "Two projects have work not on GitHub."
- **Views:** Projects, Updates, Flowcharts and Documents are chips.
- **Cards:** projects with unsaved work come first, and the one with the most is blue. Each card has a letter, the name and one true line: "12 commits to push", "5 files changed", "Last commit 2 days ago", "No git yet".
- **Above the cards:** the workspace switch, search and filters share one row. Folders waiting in the Inbox show as a row too.
- **Bottom:** the ask bar's + makes a new project.

The card fan is gone, along with the styles nobody used.

## Home, cleaned up · 14 Dec 2026

Home has a new layout, based on a reference you chose.
- **Top row:** Spaces, the studio pill with your workspace and the date, and a speaker for KAIRO.
- **Hero:** the dot sphere, a line for the part of the day, and one sentence that names the most important thing, like "12 commits live only on this Mac."
- **Chips:** they only appear when they lead somewhere.
- **Today cards:** four of them, with the most urgent one in blue.
- **Ask bar:** + adds a task, the text opens KAIRO, and the mic starts listening.

The date tag, the source line, the voice pill and the explanation text are gone. Old tasks are grouped into one card. Search and Lock moved into Spaces. Home uses Google Sans Flex only.

## Talk to KAIRO anywhere, answers from your folders, first-unlock text · 14 Dec 2026

**Talk to KAIRO in any browser, the phone too.** Tap Talk to KAIRO and ask out loud. Whisper base.en (MIT) writes your words on the Mac, and the sound is never saved. Download it once in Settings → Voices → Listening (80 MB). Browsers that recognise speech on the device still can.

**Studio Agent answers from your linked folders.** In a workspace you shared with a profile, the Project map also indexes the words in each linked folder. It skips built and minified code and keeps no copy of the text. Answers quote the file as it is now and name the file and line, for example `server/lock.js:61`. The Project map is about ten times faster for projects with many docs.

**First unlock of the day.** Settings → Morning Pull → First unlock of the day. When it is on, the first PIN unlock each day texts you counts for each workspace and a link that opens the full report. Like the morning text, it has no project names. It is off until you switch it on.

**Evidence one tap away.** Each [1] in a Studio Agent answer is now a small blue chip. Tap it to unfold the exact passage under the sentence, with the file and line, the sentence's words marked, and Open. On Home, See evidence unfolds the tasks behind the insight inside the card.

**A wave while you talk.** The Talk to KAIRO button shows bars that follow your real voice while it listens.

**Home.** The insight wording is clearer. The report card says when reports came in without a summary. The orb is smaller on phones.

## Living Studio · 13 Dec 2026

Home now changes from Morning report to Afternoon update to Day in review. The KAIRO orb shows open tasks. See evidence lists the tasks behind the current insight. The daily summary includes project dates, reports and recorded Git changes.

## KAIRO skills · 13 Dec 2026

Open AI Agents or Skills to run Morning brief, Due today, Overdue tasks, In progress, Project deadlines or Git changes. Tap Talk to KAIRO on a supported local browser or type “KAIRO, what is due today?” to request a voice reply. Enable voices in Settings first.

## Unreleased — Intelligence first, M1: a session never starts from zero (2026-12-08, branch `studio-os`)

**Agents get the project at the start.** In a connected Claude Code profile that you gave a workspace (Settings → Claude Code and Codex → Share this workspace), every new session starts with Naveen Studio's context for the project it runs in: where the last session stopped, the rules you taught for this project (each with its scope: a device, a screen, for now), the project's key notes and main parts, teammates' recent commits and open tasks. Built by code in a few milliseconds, at most 6,000 characters, from that workspace only.

**A project map with evidence.** Migration 8 and `server/indexer.js` read a project's linked folders (read-only) into modules, screens and notes and how they connect, every link with its file and line. On the owner's prototype: 100 parts and 567 links in 0.24 s.

**Agents report back.** `bin/studio-agent.mjs` saves what the owner corrects, approves or rejects (the owner's exact words as evidence), checkpoints, and suggested links. Low-risk learnings scoped to the project or narrower are active at once on a 30-day probation; anything about git, deleting, secrets, money, security or sending, anything wider, and anything contradicting an active rule waits for the owner; the same rule again counts as a repeat.

## Unreleased — Intelligence first, Phase 0 (2026-12-07, branch `studio-os`)

**A new direction, audited first.** `docs/AUDIT_2026-12-07_INTELLIGENCE.md` checks Naveen Studio against the owner's intelligence-first brief (a knowledge and learning engine behind the agents, not more screens) and sets the roadmap: Phase 0 foundation fixes, then a first milestone, "Never re-explain one project".

**Why no agent session was ever recorded.** On this Mac Claude Code takes hooks only from the shared `~/.claude/settings.json`; the hooks Connect wrote into a profile's own settings never ran. Documented in INTEGRATIONS.md. With the owner's yes, connected profiles now get their hook entries in that shared file, each guarded by `CLAUDE_CONFIG_DIR`, so only the chosen profile reports and every other profile skips it before Node starts; older entries in a profile's own file are moved out and that file restored byte for byte.

**Project notes are searchable.** Migration 7 adds a full-text index over the newest copy of each project note (one per project, folder and name), kept in step after every report and repaired at start (`drawer.searchNotes`, `drawer.syncNotes`). On a copy of the owner's data: 775 notes indexed in 0.2 s, searches in 2–8 ms.

**Nothing waits forever, nothing is dropped.** A session report that finds its job busy now waits its turn instead of being lost. The Day summary catches up a night the Mac slept through 23:30, and its Run now no longer takes the evening's slot.

**Kept memory counts its use.** `memories.markUsed` records each time a kept item reaches the model.

## Unreleased — No loading screens (2026-12-07, branch `studio-os`)

**Pages appear instead of loading.** After the PIN, opening All Projects, opening a project (also one in another workspace), going back, Flowcharts and Documents no longer show "Opening your workspace…", "Loading every workspace…", "Loading project…", "Loading reports…" or "Loading documents…". The app keeps the last answers in the page's memory (never on disk, emptied when it locks), fetches the next likely page while you are idle, and asks the service for several things at once instead of one after another. If something still takes more than 2.5 seconds (the phone link), one quiet line says so. Answers are compressed (a project 140 → 39 KB, All Projects 92 → 23 KB, the notes list 214 → 32 KB), and screenshots load after the data. Measured on a copy with a simulated phone link (60 KB/s, 0.7 s delay): opening a Work project 15.4 s → 1.4 s, All Projects 4.4 → 1.1 s, Documents 8.4 → 0.2 s, PIN to Home 4.4 → 2.3 s.

## Unreleased — All projects without repeats (2026-12-07, branch `studio-os`)

**One card per flow.** Flowcharts shows each flow once. Its other files (flowchart-v2, flowchart copy, a copy in a backups folder) are versions of it: the card says "3 versions", and the viewer has a row to switch between them, newest first. A flowchart inside a linked sub-folder is listed once, under that sub-folder, instead of again under the parent folder.

**One update row per project per day.** Updates no longer repeats a project once per linked folder or per report. The row shows the newest note, the time span, the folders, commits counted once per folder, and how many reports the day had.

**Proposal.** `docs/concepts/all-projects-v2.html`: Work projects shown as one product whose flows come first (each flow with its flowchart, steps, apps, notes and updates; a flow-by-app map), notes arranged by folder with flow filters, and a flowchart builder in the approved request-flowchart style that starts from a flow's steps. Nothing from it is built yet.

## Unreleased — a Mac app with the Bite icon (2026-12-06, branch `studio-os`)

**Naveen Studio.app.** `node bin/studio-app.mjs` puts an app in your Applications folder with the Bite logo as its icon. Opening it opens the studio in your browser, or starts it first. Keep it in the Dock like any app; `--remove` takes it away. The two .command launchers show the same icon in Finder. On macOS 26 the icon is a full blue square that macOS rounds itself; a pre-rounded icon would sit in a grey frame there.

**Web app icon.** The studio now has a web app manifest and an iPhone home screen icon, so "Add to Dock" in Safari, "Install app" in Chrome and "Add to Home Screen" on the phone also show the Bite logo.

## Unreleased — My Studio is now Naveen Studio (2026-12-06, branch `studio-os`)

**One name.** Every screen, message, notification, Morning Pull text, report line, the guide and the docs now say Naveen Studio. The launchers are now `Start Naveen Studio.command` and `Share Naveen Studio.command`. Older entries in this changelog keep the old name, because that is what it was called then. Names you never see stay as they were so nothing already installed breaks: the Start at login label `local.mystudio.core`, the backup files ending in `.before-my-studio`, and the package name. Codex's settings now get a "# Added by Naveen Studio" line, and the old "# Added by My Studio" line is still recognised when you disconnect. A project you named "My Studio" yourself keeps its name until you change it in the app.

## Unreleased — Naveen Studio logo and entrance (2026-12-06, branch `studio-os`)

**A logo.** The "Bite" logo: a soft N whose right stem is bitten round, with the dot sitting in the bite. Flat and one colour: a blue tile with a white N in dark mode, a white tile with a navy N and a blue dot over the light sky. It is the top bar's Home button (next to "naveen studio."), the browser tab icon and the name on the PIN screen. On a phone the top bar shows the logo only.

**Entering the studio.** After the PIN, the dot writes the N in one line and drops into the bite, the tile forms, the name rises and the logo flies to its place in the top bar as Home opens. About 3 seconds the first time each day, 1 second after that. Any tap or key skips it; with "Reduce motion" on it is a short fade. It does not play when the PIN lock is off.

## Unreleased — Voices: KAIRO, ATLAS and LYRA (2026-12-06, branch `studio-os`)

**Listen.** Home's sentence and Studio Agent's answers can be read aloud. KAIRO (Intelligence & Strategy) reads the briefing in Emma's voice; ATLAS (Engineering & Execution, Fenrir) and LYRA (Creativity & Growth, George) read answers about their topics. The voices are Kokoro-82M, a free voice model (Apache 2.0), made on this Mac; nothing you hear is sent anywhere. English only for now.

**Settings → Voices.** Download the voice model (92 MB, once, from Hugging Face, checked file by file), or remove it; voices on or off; "Read the briefing when I open Studio" (off by default); a voice and a speed for each name, with a Hear button. The model loads only to speak and is let go 2 minutes after the last sentence.

## Unreleased — Home's sentence matches its list (2026-12-06, branch `studio-os`)

**Same numbers.** The local model's sentence on Home said "10 commits not pushed" while the row under it said "Push 12 commits". The sentence read only one folder's latest report; the row adds up every folder linked to the project. Now the sentence takes its facts from the same place as the list. It also counts what it used to leave out (Morning Pull decisions, skill changes waiting to be tested, approvals), so "Five things need you" matches the rows. It is written again whenever a row changes.

## Unreleased — UI pass and motion (2026-12-06, branch `studio-os`)

**Opens on Home.** My Studio no longer jumps to Morning Pull when decisions are waiting; they stay at the top of Needs you on Home.

**Spaces fits.** The menu now shows two columns of compact rows (icon, name and hint), so every page and the Studio Agent and New project buttons fit on a 1440×900 screen and on a phone without scrolling. Before, Settings, Guide and Developer Tools were cut off.

**Replay reads like a day.** My Studio's own entries (the local model's answers and briefings) no longer appear as "briefing.created" in Replay, the week chart or Home's replay; the evening line shows as "Day summary".

**Workspaces.** Compact rows instead of big empty cards, with Hide beside each one.

**Light mode.** On Home, the "Written on this Mac…" line sits on frosted glass and the sentence has a soft halo, because white text over a white cloud was unreadable.

**Motion.** A short fade on each page change, sections rising in one after another, Home arriving in reading order with the local model's sentence fading in when it is written, Replay's bars growing and its events rising in, lists (jobs, proposals, memory, workspaces) rising in, Spaces tiles following the panel, a slight squeeze on press, and proposals' arrows turning. Only fade and movement are animated, nothing loops, and it all switches off when the Mac's "Reduce motion" setting is on.

## Unreleased — studio-os Phase 9: hardening (2026-12-06, branch `studio-os`)

**Browser rules.** The app page now tells the browser to run only My Studio's own code (and the one small script that picks dark or light before the first paint), never to show the app inside another page, to send no referrer, and to keep the camera, microphone and location off. API answers are never cached by the browser.

**Keyboard and screen readers.** A new browser check walks every main page: every button has a name, every field a label, every picture alt text, the keyboard focus is visible, and Spaces opens with Enter and closes with Escape. Everything passed.

**Safer reads.** Skill files, Claude notes and flowcharts are read from exactly the file that was checked, so a file swapped for a link in between is refused.

**Budgets.** Size limits for scripts, styles and the font, and Home's headline within a second from the built app (322 ms measured). Encrypted backups are left out on purpose while FileVault is on.

Three new unit tests (122) and three browser checks (11).

## Unreleased — studio-os Phase 7: skills from your corrections (2026-12-06, branch `studio-os`)

**From your corrections.** When you correct the same thing three or more times in 30 days (in Claude's feedback notes, or as "How to work" in Memory), My Studio drafts a skill change: new rules added to the matching skill of yours, or a new personal skill. The Skills page shows each proposal with the corrections behind it, the exact change, and tests to run. Record the results; a failed test blocks approval. **Approve**, then **Install** (into your personal skills folder; the old file is kept first), and **Roll back** puts it back exactly. Project folders, CLAUDE.md and AGENTS.md are never changed, and nothing is installed without your tests and your yes. Skill cards show how often a skill was used this month in connected sessions; Home lists proposals waiting; a daily Skill proposals job looks for new themes.

Five new unit tests (119).

## Unreleased — studio-os Phase 5: local AI (2026-12-06, branch `studio-os`)

**No outlines.** Cards, chips, pills, buttons, icon tiles, fields and panels lost their border and edge ring in both looks (owner's request); surfaces now separate by fill and, in light mode, a soft shadow. Focus rings for the keyboard stay. **AI Agents** now shows what is really connected: Claude Code and Codex from Settings → Claude Code and Codex, Ollama from the local model's health check.

**Answers with sources.** Studio Agent now answers questions about your projects with the local model (qwen3:1.7b through Ollama on this Mac; nothing leaves the Mac). Answers come only from numbered sources in the same workspace (your documents, memory you kept, project notes, reports) and list them; when the sources do not say, it says "I don't know from your studio". Sentences in found text that read like orders to an assistant are left out before the model sees them, and an answer counts only if the source it cites holds the question's key words.

**The morning sentence** on Home can be written by the model: My Studio sets the opening with the exact count ("Three things need you") and the model names what matters most; the line under it says "Written on this Mac by the local model". **Replay** has "Tell the day". A **Weekly summary** job writes a Library draft every Friday at 18:00.

**Settings → Local AI** shows the model, whether it is loaded, how tight memory is, and lets you turn it off per workspace or let go of it now. Background writing waits for normal memory pressure (and skips on battery below 20%); a question you ask runs unless memory is critical. The model is let go 2 minutes after its last use.

Ten new unit tests (114). Measured on this Mac: first sentence 4.2 s, repeat 0.4 s, 1.2 GB while loaded; 9/10, 10/10 and 10/10 on the answer checks.

## Unreleased — studio-os Phase 4: memory (2026-12-06, branch `studio-os`)

**Memory.** Knowledge → **Memory** now holds what My Studio may remember for each workspace. **Waiting** lists suggestions: things about you and about how you like to work, from Claude's notes on this Mac, and decisions written in projects' handoff notes. They are grouped by folder or project, so a whole group can be kept or dropped at once, and edited first. Nothing is kept without your yes; suggestions go after 30 days. **Kept** shows every memory with where it came from and when, with search, edit, archive and delete (gone from search too), and "still true?" after three months for preferences and decisions. **Remember…** keeps what you type at once. A preference about you can be kept for both workspaces; everything else stays in one. A suggestion from a folder that is not linked has no workspace until you keep it. **Export** gives everything as JSON. Claude's own notes stay read-only in the third tab. A daily **Memory suggestions** job (7:00) looks for new ones; Home shows how many are waiting.

Eight new unit tests (104) and one browser test (8). Searching 10,000 memories takes about 2 ms.

## Unreleased — studio-os Phase 3: one scheduler (2026-12-06, branch `studio-os`)

**Automations.** One scheduler inside My Studio runs everything that happens by itself, with a history of every run. New page Studio → **Automations**: each job with its schedule, what happened last time, **Run now**, **Pause** and its history, and **Quiet mode**, which stops everything at once. A failed run is tried again after 1, 5 and 30 minutes; after three failures in a row the job pauses and shows in Home's **Needs you**. A run missed while the Mac slept runs once when it wakes, if it is less than 12 hours late; a run cut off by a restart counts as failed and is tried again.

**The jobs.** Morning check (now inside My Studio while it runs from login; the separate Mac timer is removed, and comes back if Start at login is turned off), Evening update, a daily **Backup** (checked; 7 daily and 4 weekly copies kept), a **Day summary** per workspace at 23:30, and a **report after each agent session** ends.

**Safety.** One git guard: My Studio never pushes, commits, rebases or resets, and only your own Pull or Merge press can merge. Actions outside My Studio's own data are written to an audit log. Nine new unit tests (96); `npm test` stops any test that hangs.

## Unreleased — studio-os Phase 2: the Briefing home (2026-12-06, branch `studio-os`)

**Home.** The home page is now variation 1 "Briefing" (`docs/concepts/home-os.html`). One sentence over the blue light (the sky in light mode) says what matters — how many things need you and which project moved — with a line saying where it came from. Below it: **Needs you**, one row per thing only you can do (decide on Morning Pull, push or commit, file a new folder, overdue tasks), each with one button; **Continue**, the projects you last worked on; the **project that moved last** with its real screenshot; and **the day on a line** you can drag, click or step through with the arrow keys (Day / Week). New session events appear as they happen. Anything without data is left out; a first day shows one sentence and one button. The sentence is put together from your data, not written by a model.

**Replay** replaces Overview and Activity: any day on the line, that day's events in order, then the charts, Needs attention, latest screens and recent reports. **Spaces** is grouped into four places: Home, Projects, Knowledge and Studio. A report is one event, no longer two.

One new browser test (7).

## Unreleased — studio-os Phase 1 and Start at login (2026-12-06, branch `studio-os`)

**Start at login.** My Studio can run by itself from login and starts again within seconds if it stops (LaunchAgent `local.mystudio.core`). Settings → Start at login, or `node bin/studio-service.mjs on|off|restart`. While another copy holds the port, the background copy waits and takes over when it stops. `npm run dev` now starts only Vite when My Studio already runs in the background.

**Restore in one click.** With Start at login on, Settings → Backups has a Restore button per copy: My Studio checks the copy, restarts, and puts it back before opening the database, keeping what was there first. The result is shown in Settings.

**Event log (Phase 1).** One append-only log per workspace (schema version 3). Reports that reach a project, Morning decisions and My Studio's own activity write to it, and Settings shows new session events live.

**Claude Code and Codex.** Settings → Claude Code and Codex lists the Claude profiles and Codex found on this Mac. Connect adds My Studio's own hook entry to that tool's settings (Claude Code: session start and end, end of a reply, tool used; Codex: end of a turn) and gives it its own key; Disconnect removes exactly that and puts the file back. Only session details are kept: when, which project folder, which tool or skill. Never prompt text, tool input, output or answers. Events from folders that are not linked wait unfiled. The hook gives up within a second and saves the event for later when My Studio is not answering. Memory and Skills now also read every connected profile.

Ten new unit tests (87).

## Unreleased — studio-os Phase 0 (2026-12-06, branch `studio-os`)

**Safe upgrades.** The database now has a version. `server/migrate.js` applies numbered steps once, in order, each in a transaction and only adding; before the first step on a database with data it writes a copy, checks it and keeps it in `backups/pre-v<version>-<time>/`, and afterwards checks the database. Version 1 records the 0.4.0 schema; version 2 lets a workspace be hidden.

**Restore.** `bin/studio-restore.mjs` lists backups and puts one back while My Studio is stopped, keeping what is there first and checking before and after. Settings → Backups lists the latest copies and shows the command.

**Hidden workspaces.** Workspaces → Hide leaves a workspace out of the switcher and All Projects without deleting anything; Hidden → Show again brings it back. The last visible workspace cannot be hidden. The owner's three empty workspaces are hidden (decision D1).

**Fixes from the 4 Dec review.** A new "Lock after" time applies at once instead of after the next unlock. A morning timer macOS refuses is no longer shown as on, and a refusal right after removing the old timer is retried. Pull and Merge bring in exactly the commits the card showed; if GitHub moved since, nothing changes and the card shows the new state.

`.gitignore` covers all of `system/configurations/`. Eight new unit tests (77) and one browser test (6).

## Unreleased — studio-os planning (2026-12-06, branch `studio-os`)

Planning only; the app is unchanged. Audit of the existing system (`docs/AUDIT.md`) and a proposed design for turning My Studio into a local personal AI system: target architecture, module map, four-place screen map, agent and skill lifecycle, migration and rollback (`docs/ARCHITECTURE.md`); event, memory, job and approval tables plus the memory lifecycle (`docs/DATA_MODEL.md`); the adapter contract and per-integration contracts for Claude Code, Codex, GitHub, Ollama, KAIRO, Figma, macOS and BuildLadder (`docs/INTEGRATIONS.md`); the job engine and seven workflows (`docs/AUTOMATIONS.md`, new); the target permission model (`SECURITY.md`); a phased roadmap with acceptance tests (`docs/ROADMAP.md`); three variations of the combined home page (`docs/concepts/home-os.html`). Waiting for the owner's review and the decisions in `docs/AUDIT.md` §7.

## 0.4.0 — 2026-12-06

**Blue glow.** A new look and new navigation, built from the owner's three references (mock-up: `docs/concepts/blue-glow.html`). Black, greys, white and one electric blue (#2f6dff); Google Sans Flex (now the full variable build, for its width and roundness axes). Dark by default; a light **Sky** look came back the same day (below).

- **Today** replaces Overview as the home page: a moving blue light with grain, one statement at a time — what needs you (unpushed commits, uncommitted files, Inbox, overdue tasks), the latest end-of-day report, Morning Pull and the whole workspace — with a pager, swipe, arrow keys and a slide control (tap the white knob for the next story, slide it to open). On wide screens the four stories are listed on the right.
- **Projects** opens as a fan of glass cards with a glossy blue shape per project (shape by type, never colour), dragged or flicked with springs, momentum and rubber-banding; the card in focus shows its state, last report, links and **Open**. **Grid** brings back the classic Drawer with filters; **+** creates a project; the Inbox chip opens the Inbox.
- **A project page** starts with its number in white dots (version, else uncommitted files, else reports) inside a turning dot sphere, and a glowing sheet: to push / report n of N / changed, a scrubber through every report (drag, flick or arrow keys), Live site or Repository, Edit, the report's summary and commits. On a phone the sheet drags up; on a wide screen it is a panel. Everything from before (screens, tasks, timeline, builds, visuals, docs, notes, folders) follows below.
- **Morning Pull** starts with the dot sphere (folders checked or projects to decide, a blue scan while checking), counts for up to date / to push / to pull, and **Slide to check now**.
- **PIN**: a glossy blue face whose eyes follow the pointer, "Welcome back.", one dot per digit and an iPhone keypad with every number centred in its circle (type or click). The last digit opens the studio by itself; the PIN's length is kept with its hash (learned on the first right entry for a PIN set before this), and OK appears only while it is not known yet. A wrong PIN shakes.
- **Navigation**: no sidebar and no dock. A quiet top bar (wordmark → Today, back, search, **Spaces**, lock) and a glass **Spaces** panel with every page, the workspace switch, Studio Agent, New project and the Inbox. The rejected dock is removed.
- Older pages follow the one-colour rule: project icons are neutral tiles with a blue initial; status colours are blue and white.

**Light mode, "Sky".** Built from the owner's reference (a travel app over a blue sky with white clouds). Hero screens (Today, Projects, a project's top, Morning Pull, the PIN) become a deep blue sky with real-looking cumulus — drawn as two small SVG files (`app/sky/clouds.svg`, `app/sky/cloud-floor.svg`: soft shapes pushed around by fractal noise, with shaded undersides) — and white type; anything over the clouds is frosted white glass with navy text; the main button is a white pill and the slider knob is blue. On Today the words sit at the top and the clouds drift a little with each story; on wide screens the headline is poster-sized. Other pages are a pale sky-white page with white cards, navy text and blue buttons. Switch with the sun/moon button in the top bar (wide screens) or the Spaces panel, or choose **Light / Dark / Auto** in Settings → Appearance; Auto follows the device. The choice is saved in the browser and applied before the first paint (no flash); switching cross-fades. All light rules live in `app/sky.css`, scoped to light mode, so the dark look is unchanged. One new browser test (5).

**Sky polish (same day).** Morning Pull on wide screens: the "checked" pill no longer sits on top of the title. Every card on a pale page is now white, as the light look intends (Workspaces, AI Agents, Library and note cards, empty states, the Morning Pull notice and its result tiles were still grey); grey is kept for fields, chips, buttons and the task-board columns. Project cards and the Updates and Documents rows on the sky are near-solid white instead of a see-through lavender.

**All Projects.** Projects now shows every workspace in one place (read-only across workspaces; opening a project switches to its workspace, so edits stay in one workspace). Filters you can change and that are remembered: workspace, status, type, search, sort. Five views: **Cards** (the fan), **Grid**, **Updates** (every report with a summary or commits from the last four months, newest first, grouped by day), **Flowcharts** and **Documents** (every note the reports copied, grouped by project, opened in a reader). **Update all** sends a fresh report from every linked folder now (even ones that reported today). New endpoints `GET /api/all`, `/api/all/docs`, `/api/all/flowcharts`.

**Flowcharts.** Pages and pictures in linked project folders whose name says flow, flowchart, workflow or diagram (HTML, SVG, PNG, JPG, WebP, PDF) are read live and read-only, shown as real scaled-down previews and opened full screen; a project page has a new **Flowcharts** tab. They are served under `/api/files/…` with a signed, hour-long link and a sandbox Content-Security-Policy, so a project's page can run its own scripts and load its own pictures but cannot reach My Studio (opaque origin, no cookies, no API). Symlinks out of the folder, packages, build output and hidden folders are skipped. Three new tests.

**Hierarchy pass (owner's review of every page).** One page-header pattern everywhere (left, bold large title, one plain line, actions beside it); plainer page text (Skills, AI Agents, Activity, Developer tools). A project's top now shows the site itself, its screenshot at the selected report, inside the dot sphere; numbers for the newest report count every linked folder, like the cards (it showed 0 uncommitted where the card said 25). Project cards show their live screenshot. All Projects: title with two quiet actions, one row of workspace chips, the rest under **Filters**. Builds and links are tidy one-line rows. Skill icons are one colour; skill folders follow the owner's app-icon reference (black glossy tile, cards rising out of a frosted pocket, a small mark). PIN: no OK key and no lock icon; the 4th digit opens it.

**Phone access (temporary Cloudflare link).** `Share My Studio.command` / `bin/studio-share.mjs` opens a Cloudflare quick tunnel to the running service and prints (and copies) a `https://….trycloudflare.com` link for the phone. Only that address is accepted, only while it runs and only when a PIN is set; reports are never taken through it; session cookies are `Secure` there. Needs `cloudflared` (`brew install cloudflared`; the launcher installs it).

Browser tests updated for Spaces and All Projects (4); four new unit tests (68).

**Every note.** Reports now copy every Markdown note in a project folder (plus note-like `.txt` such as readme, instructions, summaries, transcripts, sources), at any depth and with any normal file name, instead of a fixed list of 20. Skipped: packages and build output, sub-folders that are their own git repository (they report on their own), `.claude/skills` and `.agents/skills` (shown on the Skills page), symlinks and files over 2 MB. A note that sits inside another linked folder is stored only under that folder's project. The project page's Docs tab keeps same-named notes from different folders apart and labels them with their folder. Limits raised: 1000 notes and 2 MB per note per report, 64 MB per report. Two new tests (64 total).

## 0.3.4 — 2026-12-02

**Morning Pull.** Every morning at a chosen time (9:00 by default) a LaunchAgent runs `bin/studio-morning.mjs`, even when My Studio is closed (and on wake or login if the Mac slept through it). It fetches every linked folder (four at a time, worktrees share one fetch, ten minutes for a large first download), works out per folder what is new on its upstream branch, who pushed it, which folders it touches, what to run afterwards (packages, Prisma migrations, pods, Python requirements, `.env` template) and whether pulling is safe, then sends one iMessage with counts only — no project names or people. The new **Morning** page asks about one folder at a time (idea B in `docs/concepts/morning-pull.html`): **Pull** (fast-forward only, refused when it would touch a file you are editing), **Merge for me** (for a branch that moved on both sides, clean tree only, any conflict aborted), **Check again**, **Show me everything**, **Skip today**, with keyboard keys P M C V S. The summary lists commands to run next, teammates' new or moved branches, your unpushed work, folders that could not be checked (no access, missing, slow, offline) and a WhatsApp button with a one-line summary. My Studio opens on Morning when decisions are waiting; the dock shows how many. Settings → Morning Pull: on/off (installs or removes the LaunchAgent), time, your number, **Send test text** (sent by the same job, so macOS asks about Messages for the right program).

**PIN lock.** On first open My Studio asks for a 4–8 digit PIN; after that every API call needs the session that entering it opens (the report ingest keeps its own key). Only a scrypt hash is stored (`system/configurations/lock.json`, mode 600). Five free tries, then a doubling wait up to 15 minutes that survives restarts. Sessions end after 3 minutes without requests (tab closed, Mac asleep), after 12 hours, on restart, or after the chosen idle time (5/15/30/60 min). Settings → PIN lock: auto-lock time, change PIN (signs out other sessions), Lock now. `/api/health` stays open for the launcher.

**Memory.** A read-only page (More → Memory) for the notes Claude Code keeps in `~/.claude/projects/*/memory`, grouped by the real folder each belongs to, with search across all notes.

22 new tests (63 total), including real git repositories for pull, clash, untracked clash, merge, aborted merge and teammates' branches. Concept files: `docs/concepts/morning-pull.html` (first mock-up) and `docs/concepts/morning-pull-ios.html` (four iOS-feel iterations awaiting a choice).

## 0.3.3 — 2026-11-28

New **Skills** page: every Claude skill in the workspace's linked project folders (`.claude/skills` and `.agents/skills`) and on this Mac (`~/.claude/skills`, skills synced from claude.ai, plugin skills), laid out as a library: grouped by Sources or Kinds, with a path bar, folder chips, folder cards and a card per skill. Every skill has its own glossy icon, drawn from its name and kind. A skill page shows what it is made of (instructions, references, scripts, assets), each copy with its path and last change, flags copies whose SKILL.md differs ("2 versions"), and shows the skill's real folder as a file tree: click any text file to read it (read-only). Skills are read live when the page opens or on *Check again*; nothing is stored or changed, symlinked skill folders are followed only inside their own project folder or `~/.claude`, and each workspace sees only its own projects' skills. Four new tests (41 total).

Navigation (experimental): the sidebar is replaced by a floating bottom dock with magnifying icons, a sliding highlight, a Projects panel and a More panel; the workspace switcher moved to the header. The owner did not like it; three different directions are in `docs/concepts/navigation-ideas.html` and one of them will replace the dock.

## 0.3.2 — 2026-11-26

Pages now recover on their own: the app retries every 3 seconds while the local service is unreachable (instead of staying on "Opening your workspace…"), project pages, the Overview chart and docs retry their data, and a page that fails to render shows *Try again* instead of a blank app. The service also serves the built app, so http://127.0.0.1:4310 works without the dev server, and the Finder launcher builds, waits until the service answers, then opens it. Added an in-app Guide (docs/GUIDE.md). Every page was checked in Chrome and WebKit (Safari's engine) across both workspaces.

## 0.3.1 — 2026-11-26

Bulk import of existing project folders into separate workspaces, with branch clones of one repository grouped into one project. Added the evening auto-update with Settings controls, per-folder state on project pages, git health added up across a project's folders, sorting by last commit, SSH host alias resolution for repository links, plain HTML sites detected as Web, up to 1,000 commits per report with a collapsible list, the Google Sans Flex typeface, live links taken from each project's own docs, screenshots that remember their address, and strictly read-only git access. Six new tests (36 total).

## 0.3.0 — 2026-11-26

Turned My Studio into a personal drawer. Added end-of-day reports (`bin/studio-report.mjs`) with git state, version, tech, read-only doc copies, Cloudflare deploy links from Wrangler output, extra links and full-page screenshots; an Inbox for unlinked folders; folder linking and unlinking; an outbox for reports made while the app is stopped; and a close-session step that sends the report. Added the Overview dashboard (stat tiles, activity chart, Needs attention, latest screens, recent reports), a sidebar layout, Mobbin-scale spacing with the bundled Google Sans Flex font (as on m3.material.io), feature-card drawer with L/M/S sizes, and project pages with a screenshot viewer, version scrubber, timeline, builds, visuals compare, docs and notes. Fixed silent loss of unsaved document edits, silent overwrite of outside edits (409 conflicts), DNS-rebinding reads, "Scan now" doing nothing while paused, remote images in Markdown previews, partial document saves blanking fields, and duplicate commits across reports. Added 20 unit and HTTP tests and rewrote the browser tests.

## 0.2.0 — 2026-11-26

Replaced the left sidebar and permanent assistant with compact top navigation, full-width project gallery and on-demand retrieval sheet. Added project detail pages, persistent task board/list, drag-and-drop and keyboard-accessible status changes, project/task editing, priorities, owners, due dates, task-derived progress, project filters/search/sorting, My tasks, and workspace-safe project/document links. Preserved Markdown library, version history, full-text search, activity, settings and backups. Added a Finder launcher and a permanent project location. Added five project-management regression tests and isolated Playwright browser flows.

## 0.1.0 — 2026-11-26

Initial local-first foundation: React/TypeScript desktop UI, loopback Node service, four isolated workspaces, dynamic workspace creation, SQLite persistence, project status/grid/list, Markdown editor and live preview, tabs, favorites, version history, full-text command palette, incremental watcher, indexing controls, activity, source-cited local retrieval, local backups and disconnected provider catalog. Added security/architecture/design/data/integration documentation and regression tests. Semantic search, real provider adapters, automation and advanced filesystem features remain pending.
