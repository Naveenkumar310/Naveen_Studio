# Automations

**Built (Phase 3, 6 Dec; Phases 5 and 7):** the engine (`server/jobs.js`) and eight jobs — Morning check, Evening update, Backup, Day summary, Session reports, Memory suggestions, Weekly summary, Skill proposals — shown in Studio → Automations. **Still planned:** GitHub checks (need the owner's read-only tokens) and learning reviews. While Start at login is on, the Morning check runs inside Naveen Studio and its separate LaunchAgent is removed; turning Start at login off reinstalls it, so the check never stops.

## 1. Job engine

**A job** has: an id, one workspace (or `system` for maintenance), a trigger (schedule, event or by hand), steps, the capabilities it needs, a retry policy, a timeout and a pause state. Jobs are rows in `jobs`; every run is a row in `job_runs` (DATA_MODEL.md).

**Run states:** `queued → running → (waiting-approval) → ok | failed | skipped | cancelled`.

| Rule | Value |
| --- | --- |
| Concurrency | At most 2 jobs at once; at most 1 heavy step (screenshot, model call, large fetch) at once; never two runs of the same job |
| Resource check | Before each heavy step the governor checks memory pressure and battery; on "warn" or below 20% battery the step waits up to 30 minutes, then the run is `skipped` with the reason |
| Retries | 3 attempts, waiting 1, 5 and 30 minutes. No retry for permission refused, missing credential or invalid input |
| Repeated failure | 3 failed runs in a row pause the job and put one item in Needs you, with the last error in plain words |
| Missed runs | After sleep, a run missed by less than 12 hours runs once on wake; older ones are recorded as `skipped`. The Day summary is always for a finished day, so a night the Mac slept through 23:30 is summarised when it next wakes; its Run now gives "today so far" and leaves the evening's summary free |
| Event-triggered runs | A run whose job is busy, or that finds both slots taken, waits its turn (oldest first, up to 50) instead of being dropped; Quiet mode empties the queue |
| Approvals | A step marked "ask" creates an approval and the run waits. Unanswered by the end of the day → `skipped`, never done by default |
| Pause | Per job (until a time, or until resumed), and **Quiet mode**, which pauses every job at once |
| Timeouts | Per step; default 2 minutes, fetches 10 minutes (as Morning Pull today) |
| History | Every run keeps start, end, result, error, a short output and the resources seen; 90 days, failures 1 year |
| Permissions | A job runs with the grants of its workspace, nothing more. `act-project` and `act-external` steps always ask; the never-allowed list in INTEGRATIONS.md §2 applies to every job |

## 2. Workflows

Times are defaults you can change. Each workflow runs separately for Personal and for Work, and never mixes their data.

### Morning preparation, daily 8:45
| | |
| --- | --- |
| Steps | 1. Morning Pull check (fetch every linked folder, as today). 2. GitHub reads, if a token is granted: reviews requested, failed checks, assigned issues. 3. Overnight events. 4. Tasks due today. 5. Build Home: Needs you, Continue, briefing. The briefing is written by the local model if the governor allows, otherwise by a fixed template, never left empty. 6. The text to your phone (counts only, as today), if on. |
| Needs | observe (fetch), read (GitHub), act-local; act-external for the text (already approved in Settings) |
| Output | `briefing.created`, Morning decisions in Needs you |
| On failure | Each step on its own: a folder that cannot be fetched is listed as "could not check", the rest continue |

### GitHub checks, every 2 hours from 9:00 to 19:00, and by hand
| | |
| --- | --- |
| Steps | Pull requests needing your review, failed checks on your branches, new upstream commits on linked folders |
| Needs | read (GitHub token for that workspace) |
| Output | events; a failed check on your branch goes to Needs you |
| On failure | Rate limit → wait until the reset time; expired token → job paused, one Needs you item |

### Session context loading, on Claude Code session start (opt-in per workspace)
| | |
| --- | --- |
| Steps | Find the project from the working folder (linked folders only) → up to 2 KB: last report summary, unfinished items, open decisions, approved memories for that project → returned to the hook |
| Needs | context |
| Output | `session.context.provided` (what was given, not the session's content) |
| On failure | Nothing is added if Naveen Studio does not answer within 300 ms. Claude Code is never slowed or blocked |

### Session reports, on Claude Code session end, plus the existing close-session step
| | |
| --- | --- |
| Steps | Collect the session's meta events (length, tools, skills used) → run the reporter for that folder → link to the project → one report per folder per session (a second report from close-session for the same session is merged) |
| Needs | observe, act-local |
| Output | `report.received`, `session.ended` |
| On failure | Reporter output goes to the outbox, as today |

### Daily replay, daily 19:00 (replaces the evening update)
| | |
| --- | --- |
| Steps | 1. Run the reporter for folders that have not reported today (as the evening update does now). 2. Build the day per workspace from events: sessions, commits, reports, deploys, decisions, memories approved, skills used. 3. Optional short narrative by the local model. |
| Needs | observe, act-local |
| Output | `replay.day` shown on Home the next morning and in Replay |
| On failure | The replay is built from whatever arrived; missing folders are named |

### Learning review, daily with morning preparation
| | |
| --- | --- |
| Steps | Items due today (intervals of 1, 3, 7, 14 and 30 days) → new candidates from repeated corrections (3 or more on one theme in 30 days) and from BuildLadder imports → one item on Home |
| Needs | act-local |
| Output | `learning.due`; finishing a review moves the item to its next interval |

### Weekly summary, Friday 18:00
| | |
| --- | --- |
| Steps | Per workspace: projects that moved, commits, deploys, hours in agent sessions, decisions, most common corrections, skills used, learning done, skill proposals waiting |
| Needs | act-local |
| Output | A Library document marked as a draft. It is not sent anywhere |

### Maintenance (system)
| Job | When | What |
| --- | --- | --- |
| Backup | daily 02:00, or on the next wake | Online database backup + `workspaces/`; keep 7 daily and 4 weekly |
| Integrity | weekly | `PRAGMA integrity_check`; restore test on the newest backup in a temporary folder |
| Retention | weekly | Applies DATA_MODEL.md §4 |
| Adapter health | hourly, cheap calls only | Updates the status shown in Studio → Agents |

## 3. What automations never do

Commit, push, merge on a remote, delete branches or files in project folders, link a folder to a project, approve a memory or a skill, install a skill, edit agent instructions, or send anything to anyone but you. These are either your own actions or approvals waiting in Needs you.

## 4. Local reviews (21 Dec 2026)

Morning focus (weekdays 07:30), Design review (10:30), Blocker check (14:00), Day recap (18:30) and Weekly priorities (Friday 18:00). Each runs separately for every workspace that is not hidden, reads the linked folders' git history (read-only), open tasks and reports, and saves a short rule-based summary in `local_briefs`. Ask KAIRO for "Saved briefs". Pause each one in Automations like any other job.
