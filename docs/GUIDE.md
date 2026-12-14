# Naveen Studio guide

Naveen Studio is your personal drawer for every project on this Mac. It shows what is happening in each project — commits, branches, uncommitted work, live links, docs and screenshots — next to your tasks and notes. Every morning it checks GitHub and asks you, project by project, whether to pull what your teammates pushed. It changes a project folder only when you press **Pull** or **Merge** for it, and nothing leaves your Mac except the short morning text to your own phone.

## 1. Start and stop

1. Double-click **Start Naveen Studio.command** in the Naveen Studio folder.
2. The first start installs what it needs. After that it builds the app, starts it and opens **http://127.0.0.1:4310** in your browser.
3. The first time, set a **PIN** (4 to 8 digits). After that Naveen Studio asks for it every time you open it.
4. Keep the Terminal window open while you use Naveen Studio. Press **Control-C** in it (or close it) to stop.

**On your phone:** Naveen Studio has one phone address that never changes, on your own domain: `https://app.<your domain>` (a Cloudflare tunnel, through Cloudflare's servers in India). Bookmark it on your phone and enter your PIN. The tunnel runs in the background by itself, so it works whenever the Mac is on and awake, with no window open, and comes back by itself after sleep or a restart. (Until 8 Dec 2026 the address was a Tailscale Funnel link; it is switched off.) Double-click **Share Naveen Studio.command** to switch it on or see the address; `node bin/studio-share.mjs --off` switches it off. Anyone who has the link sees your PIN screen, so keep it to yourself. Without a PIN it refuses to start.

If a page says *Naveen Studio’s local service isn’t answering*, the service is starting or stopped. The page retries by itself every few seconds; if it does not recover, open **Start Naveen Studio.command** again.

## 2. The screen

Naveen Studio has two looks: **Dark** (black, greys and one blue light) and **Light** (a blue sky with clouds and frosted glass). Switch with the sun/moon button in the top bar or in Spaces, or pick Light, Dark or Auto (follows your Mac or phone) in Settings → Appearance; each browser remembers its own choice. There is no sidebar and no dock.

- **Top bar:** **studio.** goes Home; ← goes back (from a project or a document); the magnifier opens search (⌘K); the grid button opens **Spaces**; the lock locks Naveen Studio at once.
- **Spaces:** every page in four places — **Home** (Home, Replay), **Projects** (Projects, Morning Pull, Tasks), **Knowledge** (Library, Memory, Skills) and **Studio** (AI Agents, Workspaces, Settings, this Guide, Developer Tools) — the workspace switch (each workspace keeps its projects, reports, tasks and documents separate), Studio Agent, New project and the Inbox. A blue dot on the grid button means something is waiting.
- **Home:** Home highlights your saved pick, deadlines and other work that needs attention. Morning report starts at 5 am and includes yesterday’s reports. Afternoon update starts at noon and Day in review starts at 6 pm. Both show reports for the current work day. Select See evidence to inspect the tasks behind an insight. Tap the KAIRO orb to ask about this workspace. The orb counts open tasks. While Claude or Codex is working, a bar on top shows where and for how long (tap it for the last step). In the evening, **Close the day** lists what got done, what is not committed or pushed yet, and lets you pick one thing to start with tomorrow; the next morning that pick is the first card (**Start with**: Start, Done or Not today). **Read full reports** opens the day's reports in a reader: read them, or press Listen and KAIRO reads them aloud. Then **Needs you** — one row per thing only you can do, each with one button — **Next date** (the nearest date on a project or task in the next two weeks, counted down in days, with the one thing to do before it; on the day it says TODAY; tap the date to move it), **Continue** (the projects you last worked on), **Your days** (one folder per day with its screenshots; tap one to open that day in Replay), and the day on a line: drag it, click it or use ← → to see what happened when; Day / Week switches the range. Anything with nothing to show is left out. To give a project or task a date, press **Set a date** (on the project's page, at the top left of its hero or next to its status, and on every task in Tasks): Today, Tomorrow, Friday, Next week, In two weeks, or another day.

## 3. Morning Pull — what your teammates pushed

- **Every morning** at the time you choose (Settings → Morning Pull, 9:00 by default) your Mac checks GitHub for every linked folder, even when Naveen Studio is closed. If the Mac is asleep, it checks as soon as it wakes. Checking only looks; your files and branches stay as they are.
- **The text:** you get one iMessage, for example *4 projects have new changes (1 needs you)*. It never contains project names or people, so a lock screen shows nothing private. Enter your number in Settings and press **Send test text** once; macOS asks whether “node” may control Messages — click **OK**.
- **The Morning page** asks about one project at a time:
  - **Safe to pull** — your own work is committed and nothing clashes. **Pull** (P) brings the changes in as a fast-forward.
  - **Clashes with your work** — you are still editing a file that also changed on GitHub. Studio will not pull; finish and commit that file, then **Check again** (C).
  - **Needs a merge** — you and GitHub both have new commits. **Merge for me** (M) combines them on your Mac; if anything clashes it undoes everything and tells you. Nothing is ever pushed.
  - **Show me everything** (V) lists every change; **Skip today** (S) asks again tomorrow.
- **When you are done** you see what to run next (for example `npm install` after new packages, or the migrate command after a database migration), your teammates’ new branches, your own work that is not on GitHub yet, and folders that could not be checked. **Send to WhatsApp** opens WhatsApp with a one-line summary.
- **Slide to check now** (at the top of the page) runs the check at any time; the dots show how many folders were checked, or how many projects wait for you. Naveen Studio opens on the Morning page when decisions are waiting.

## 4. Memory — what Claude remembers

Under **Spaces → Memory**: the notes Claude Code keeps on this Mac (`~/.claude/projects/*/memory`), grouped by the folder they belong to, with search across all of them. Read-only; Naveen Studio never changes them.

## 5. Replay — day by day, and what moved this week

- **The day:** the arrows step from day to day; the line shows agent sessions as bars, reports as blue diamonds and Morning decisions as rings; the list below gives every event of that day in order.

- **Commits, Reports, Deploys, Open tasks:** this week’s numbers, with the last 7 days as small bars and a comparison with last week. Hover a bar to read a day.
- **Chart:** choose Commits, Reports, Deploys or Tasks, and 7, 30 or 90 days. Hover or use the arrow keys to read each day; *Show as table* lists every value.
- **Needs attention:** commits not pushed, uncommitted files, overdue tasks, and folders waiting in the Inbox. Click a row to open it.
- **Latest screens** and **Recent reports:** the newest screenshots and end-of-day notes.

## 6. All Projects — every workspace in one place

- **Filters** (remembered): workspace chips (All, Personal, Work…), search, status, type, and sort (latest work or name). **Clear filters** shows everything again.
- **Cards:** drag or flick the glass cards (or use ← →); the card in the middle shows its workspace, state, last update and how many updates, documents and flowcharts it has. Tap it, or **Open**, to open the project (Naveen Studio switches to that project's workspace).
- **Grid:** every project as a tile with its latest screenshot.
- **Updates:** every end-of-day report from the last four months, newest first: summary, commits, what is not pushed or not committed. Tap one to open its project.
- **Flowcharts:** every page or picture in your project folders whose name says flow, flowchart, workflow or diagram (for example `flowchart.html`), with a live preview. Tap one to open it full screen; **New tab** opens it on its own. They are read straight from the folders, never changed.
- **Documents:** every note (Markdown) the reports copied, grouped by project. Tap one to read it.
- **Update all** asks every linked folder for a fresh report now. **+** creates a project; the Inbox chip appears when a folder is waiting.

## 7. A project page

- **Top:** the project's number in white dots (its version; otherwise uncommitted files; otherwise the number of reports) and a blue sheet with what is not pushed and not committed. Drag the white moon along the line to go back through every report (or use ← →); the number, the date, the summary and the commits change with it. **Live site** or **Repository** opens the link; the pencil edits the project. On a phone, drag the sheet up for the summary. Scroll down (or press the arrow) for everything below.
- **Flowcharts** (tab): that project's flowcharts, as in All Projects.
- **Details:** status, type, priority, owner, due date; **Live** and **Repo** buttons when the project has them; **Edit**.
- **Overview:** the screenshot viewer (drag the slider to see older versions, *Full screen* to read it), details (version, branch, commit, pushed, uncommitted, live link, linked folders with their own branch and state), a 30-day commit sparkline, and the latest end-of-day note.
- **Tasks:** a board (drag cards between columns) or a list.
- **Timeline:** every report, newest first, with its note, commits and links.
- **Builds:** production and preview links from Cloudflare, reports, and links you add (**Add link**).
- **Visuals:** all screenshots, or **Compare** two of them with a slider.
- **Docs:** read-only copies of every note (Markdown) in the project’s folders, labelled by folder when a project has several.
- **Notes:** Library documents linked to the project.

## 8. How projects stay up to date

- **End of a session:** when you say *close session* in Claude Code, close-session commits your work and sends that project’s report to Naveen Studio.
- **Every evening:** at 7 pm (Settings → Evening auto-update) Naveen Studio reads every linked folder that has not reported that day. Naveen Studio must be open for this.
- **First report from a folder:** it waits in the **Inbox**. Choose a project (or *New project*) once; after that its reports go straight there. You can **Unlink** a folder on its project page or in Settings.
- **By hand:** in a project folder, run the command shown in Settings → End-of-day reports.

A report contains: branch, latest commit, commits since the last report, unpushed and uncommitted counts, version, stack, copies of the project’s docs, deploy links, and a screenshot of the live link. Live links are shown only when a project has one — from its own README or handoff note, from Cloudflare deploy output, or added by you.

## 8b. Automations

Studio → **Automations** lists what Naveen Studio does by itself: the Morning check, the Evening update, a daily Backup, the Day summary and a report after each agent session. Each shows when it runs and how the last run went; **Run now** starts it, **Pause** stops it until you resume, and **History** lists the last runs. **Quiet mode** stops everything at once. If a job fails three times in a row it pauses and appears under **Needs you** on Home. Naveen Studio never pushes, commits or merges by itself.

## 8c. Memory

Knowledge → **Memory** is what Naveen Studio may remember for this workspace. **Waiting** has suggestions from Claude's notes (about you and how you like to work) and from decisions in projects' handoff notes, grouped by where they came from: tick a group or single items, edit if needed, then **Keep** or **Drop**. Nothing is kept without your yes, and suggestions go after 30 days. **Kept** shows each memory with its source and date; you can search, edit, archive or delete it. **Remember…** keeps what you type straight away. **Export** downloads everything as a file. Claude's own notes are in the third tab, read-only.

## 8d. Asking, and the local model

**Studio Agent** (in Spaces) answers questions about your projects with a small AI model that runs on this Mac; nothing leaves the Mac. It answers only from your documents, the memory you kept, project notes and reports in the current workspace, and lists them; when they do not say, it says "I don't know from your studio". The same model can tell a day on Replay ("Tell the day") and write a weekly summary draft on Fridays. **Settings → Local AI** shows whether it is ready, how tight memory is, and lets you switch it off per workspace or let go of it now. When memory is tight, background writing waits; questions you ask still run.

## 8e. Skills from your corrections

When you correct Claude about the same thing three or more times in a month, the Skills page shows a proposal under **From your corrections**: the corrections behind it, the exact rules it would add (to one of your skills, or as a new personal skill), and two tests. Try it, press **Passed** or **Failed** for each test, then **Approve** and **Install**. The old skill is kept, and **Roll back** puts it back exactly. Project folders, CLAUDE.md and AGENTS.md are never changed. You can add a correction yourself in Memory → Remember… → How to work.

## 9. Tasks and Library

- **Tasks:** every task in the workspace with Open, Due today, Overdue, Done and All filters.
- **Library:** Markdown documents with a live preview. Saving an existing document asks first and keeps the previous version in **History**. If the file changed outside the editor, you choose which version to keep.

## 10. Skills

- Every Claude skill this workspace's projects have (in their `.claude/skills` or `.agents/skills` folder), plus the skills on this Mac that every project can use: **Personal** (`~/.claude/skills`), **Claude.ai** (synced from your claude.ai account) and **Plugins**.
- Group by **Sources** (where skills live) or **Kinds** (Design, Motion, Images, Documents, Workflow, Build). Click a folder card to go in; the path bar (All skills › On this Mac › Personal) takes you back, and the folder chips switch to any other folder in one click.
- Each skill has its own icon, always the same for that skill. **2 versions** means its copies are not the same, for example a project that still has an older copy of a global skill.
- Click a skill to see what it is made of, every copy (path, files, last change; copy the path or open the project), and its **Structure**: the skill's folder as a tree. Click any text file to read it; SKILL.md opens first.
- The page reads the folders when it opens; press **Check again** after adding or changing a skill. Naveen Studio never changes or runs a skill. Switch workspace to see the other workspace's project skills.

## 11. Settings

Morning Pull (on/off, time, your number, test text) · PIN lock (auto-lock time, change PIN, lock now) · Appearance · Indexing (scan interval, pause, scan now) · Evening auto-update (on/off, time, run now) · End-of-day reports (the report command and linked folders) · Backups (a copy of the database, Markdown and screenshots in `backups/`; Naveen Studio also keeps a copy before every upgrade. To put one back, stop Naveen Studio and run `node bin/studio-restore.mjs`, which lists them).

Workspaces you do not use can be hidden on the Workspaces page (Hide). Nothing in them is deleted; Hidden → Show again brings one back.

## 12. Privacy

- Everything stays on this Mac, in `system/`, `workspaces/` and `backups/` inside the Naveen Studio folder. These are never uploaded to GitHub.
- Naveen Studio and its reporter read project folders. The only changes it makes are the ones you ask for in Morning Pull: **Pull** (a fast-forward) or **Merge** (a local merge commit). The morning check fetches, which updates git’s hidden record of GitHub but not your files or branches. Nothing is ever pushed.
- **PIN:** Naveen Studio asks for it on every open and locks again after the minutes you choose without use, when you close the tab or when the Mac sleeps. Only a scrambled copy is kept. Forgot it? Delete `system/configurations/lock.json` in the Naveen Studio folder and set a new one.
- Your number and the morning check results stay in `system/` on this Mac. The text is sent by the Messages app; it contains only counts.
- Web pages cannot read or send data to Naveen Studio; only this Mac can.

## 13. If something looks wrong

| You see | Do this |
| --- | --- |
| *Local service isn’t answering* | Wait a few seconds; if it stays, open **Start Naveen Studio.command**. |
| *This page couldn’t be shown* | Press **Try again**; if it repeats, **Reload Naveen Studio**. |
| A project page says it couldn’t load reports | It retries by itself; press **Retry now** to try at once. |
| A project has no screenshot | It has no live link yet. Add one with **Edit → Live link** or **Builds → Add link**; the evening update takes a screenshot. |
| A folder moved or was renamed | Its next report waits in the Inbox; choose the same project again. |
| A report was made while Naveen Studio was closed | It is kept and imported the next time Naveen Studio starts. |
| No morning text arrived | Settings → Morning Pull: is it **On**, is your number saved? Press **Send test text**; if macOS asked about Messages, allow it (System Settings → Privacy & Security → Automation → node → Messages). |
| A folder says *GitHub took too long* | Its first download was large. Press **Check now**; later checks only fetch what is new. |
| A folder says *Your GitHub account can’t read it* | Ask the repository’s owner to add you, or unlink the folder. |
