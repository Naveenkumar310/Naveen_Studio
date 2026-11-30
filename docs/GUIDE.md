# My Studio guide

My Studio is your personal drawer for every project on this Mac. It shows what is happening in each project — commits, branches, uncommitted work, live links, docs and screenshots — next to your tasks and notes. It only reads your project folders. It never changes them, and nothing leaves your Mac.

## 1. Start and stop

1. Double-click **Start My Studio.command** in the My Studio folder.
2. The first start installs what it needs. After that it builds the app, starts it and opens **http://127.0.0.1:4310** in your browser.
3. Keep the Terminal window open while you use My Studio. Press **Control-C** in it (or close it) to stop.

If a page says *My Studio’s local service isn’t answering*, the service is starting or stopped. The page retries by itself every few seconds; if it does not recover, open **Start My Studio.command** again.

## 2. The screen

There is no sidebar (this navigation is still being decided; see `docs/concepts/navigation-ideas.html`).

- **Top bar:** ✳ goes to Overview; the workspace pill switches workspace (each keeps its projects, reports, tasks and documents separate); the magnifier opens search (⌘K).
- **Dock at the bottom:** Overview, Drawer, Tasks, Library, Skills, Activity; **Projects** (your recent projects as cards); Search; Inbox (when a folder is waiting); **More** (Studio Agent, Workspaces, AI Agents, Settings, this Guide, Developer Tools, dark mode). On a phone, Library and Activity move into More.

## 3. Overview — what moved this week

- **Commits, Reports, Deploys, Open tasks:** this week’s numbers, with the last 7 days as small bars and a comparison with last week. Hover a bar to read a day.
- **Chart:** choose Commits, Reports, Deploys or Tasks, and 7, 30 or 90 days. Hover or use the arrow keys to read each day; *Show as table* lists every value.
- **Needs attention:** commits not pushed, uncommitted files, overdue tasks, and folders waiting in the Inbox. Click a row to open it.
- **Latest screens** and **Recent reports:** the newest screenshots and end-of-day notes.

## 4. Drawer — every project

- Each card shows the project’s latest live-site screenshot (hover to scroll through the page), its status, type and stack.
- Filter by type (Web, Mobile, Tool, Other) and status; search; sort by latest work, name or due date; switch card size with **L / M / S**.
- **New project** creates one by hand. Most projects arrive through reports (section 6).

## 5. A project page

- **Header:** status, type, priority, owner, due date; **Live** and **Repo** buttons when the project has them; **Edit**.
- **Overview:** the screenshot viewer (drag the slider to see older versions, *Full screen* to read it), details (version, branch, commit, pushed, uncommitted, live link, linked folders with their own branch and state), a 30-day commit sparkline, and the latest end-of-day note.
- **Tasks:** a board (drag cards between columns) or a list.
- **Timeline:** every report, newest first, with its note, commits and links.
- **Builds:** production and preview links from Cloudflare, reports, and links you add (**Add link**).
- **Visuals:** all screenshots, or **Compare** two of them with a slider.
- **Docs:** read-only copies of the project’s README, CHANGELOG, handoff notes and `docs/*.md`.
- **Notes:** Library documents linked to the project.

## 6. How projects stay up to date

- **End of a session:** when you say *close session* in Claude Code, close-session commits your work and sends that project’s report to My Studio.
- **Every evening:** at 7 pm (Settings → Evening auto-update) My Studio reads every linked folder that has not reported that day. My Studio must be open for this.
- **First report from a folder:** it waits in the **Inbox**. Choose a project (or *New project*) once; after that its reports go straight there. You can **Unlink** a folder on its project page or in Settings.
- **By hand:** in a project folder, run the command shown in Settings → End-of-day reports.

A report contains: branch, latest commit, commits since the last report, unpushed and uncommitted counts, version, stack, copies of the project’s docs, deploy links, and a screenshot of the live link. Live links are shown only when a project has one — from its own README or handoff note, from Cloudflare deploy output, or added by you.

## 7. Tasks, Library and Activity

- **Tasks:** every task in the workspace with Open, Due today, Overdue, Done and All filters.
- **Library:** Markdown documents with a live preview. Saving an existing document asks first and keeps the previous version in **History**. If the file changed outside the editor, you choose which version to keep.
- **Activity:** a log of changes made in My Studio.

## 8. Skills

- Every Claude skill this workspace's projects have (in their `.claude/skills` or `.agents/skills` folder), plus the skills on this Mac that every project can use: **Personal** (`~/.claude/skills`), **Claude.ai** (synced from your claude.ai account) and **Plugins**.
- Group by **Sources** (where skills live) or **Kinds** (Design, Motion, Images, Documents, Workflow, Build). Click a folder card to go in; the path bar (All skills › On this Mac › Personal) takes you back, and the folder chips switch to any other folder in one click.
- Each skill has its own icon, always the same for that skill. **2 versions** means its copies are not the same, for example a project that still has an older copy of a global skill.
- Click a skill to see what it is made of, every copy (path, files, last change; copy the path or open the project), and its **Structure**: the skill's folder as a tree. Click any text file to read it; SKILL.md opens first.
- The page reads the folders when it opens; press **Check again** after adding or changing a skill. My Studio never changes or runs a skill. Switch workspace to see the other workspace's project skills.

## 9. Settings

Appearance · Indexing (scan interval, pause, scan now) · Evening auto-update (on/off, time, run now) · End-of-day reports (the report command and linked folders) · Backups (a copy of the database, Markdown and screenshots in `backups/`).

## 10. Privacy

- Everything stays on this Mac, in `system/`, `workspaces/` and `backups/` inside the My Studio folder. These are never uploaded to GitHub.
- My Studio and its reporter only read project folders: no commits, no pushes, no file changes, not even git’s own index.
- Web pages cannot read or send data to My Studio; only this Mac can.

## 11. If something looks wrong

| You see | Do this |
| --- | --- |
| *Local service isn’t answering* | Wait a few seconds; if it stays, open **Start My Studio.command**. |
| *This page couldn’t be shown* | Press **Try again**; if it repeats, **Reload My Studio**. |
| A project page says it couldn’t load reports | It retries by itself; press **Retry now** to try at once. |
| A project has no screenshot | It has no live link yet. Add one with **Edit → Live link** or **Builds → Add link**; the evening update takes a screenshot. |
| A folder moved or was renamed | Its next report waits in the Inbox; choose the same project again. |
| A report was made while My Studio was closed | It is kept and imported the next time My Studio starts. |
