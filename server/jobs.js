import fs from 'node:fs';
import crypto from 'node:crypto';
import { dayKey, validTime } from './auto-update.js';

// The job engine (docs/AUTOMATIONS.md §1). One scheduler inside the service: each job is a row in `jobs`, each
// run a row in `job_runs`. A job says when it is due and what it does; the engine does the rest the same way for
// every job: history, at most two runs at once, retries after 1, 5 and 30 minutes, a pause (and one item in
// Needs you) after three failures in a row, a missed run done once on wake if it is less than 12 hours late, an
// event-triggered run that finds no free slot waiting its turn (up to 50) instead of being dropped, and
// Quiet mode, which stops everything at once. A run still marked running when Naveen Studio stopped counts as failed.

export const RETRY_MINUTES = [1, 5, 30];
export const MAX_FAILURES = 3;
const HOUR = 3600e3;

/** For a once-a-day job at HH:MM: 'run' when due, 'skip' when missed by more than `window` hours, else null. */
export function dailyDue(time, lastDay, now, window = 12) {
    if (!validTime(time) || lastDay === dayKey(now)) return null;
    const [h, m] = time.split(':').map(Number), at = new Date(now);
    at.setHours(h, m, 0, 0);
    if (now < at) return null;
    return now - at > window * HOUR ? 'skip' : 'run';
}

/** The finished day an end-of-day job at HH:MM is for: today once that time has passed, otherwise yesterday. */
export function summaryDay(now, time = '23:30') {
    const [h, m] = time.split(':').map(Number), at = new Date(now);
    at.setHours(h, m, 0, 0);
    if (now >= at) return dayKey(now);
    const y = new Date(now); y.setDate(y.getDate() - 1);
    return dayKey(y);
}

/** Small helpers kept with the engine: the audit log and the approvals behind Needs you. */
export function auditLog(db, now = () => new Date()) {
    return (actor, action, target = '', result = '', workspace = '') =>
        db.prepare('INSERT INTO audit_log(at, actor, workspace, action, target, result) VALUES(?,?,?,?,?,?)').run(now().toISOString(), actor, workspace, action, String(target).slice(0, 300), String(result).slice(0, 500));
}
export function approvals(db, now = () => new Date()) {
    return {
        open(kind, subject, payload, requestedBy, workspace = '') {
            const existing = db.prepare("SELECT id FROM approvals WHERE requested_by=? AND kind=? AND decision=''").get(requestedBy, kind);
            if (existing) { db.prepare('UPDATE approvals SET subject=?, payload=?, requested_at=? WHERE id=?').run(subject, JSON.stringify(payload), now().toISOString(), existing.id); return existing.id; }
            const id = crypto.randomUUID();
            db.prepare('INSERT INTO approvals(id, workspace, kind, subject, payload, requested_by, requested_at) VALUES(?,?,?,?,?,?,?)').run(id, workspace, kind, subject, JSON.stringify(payload), requestedBy, now().toISOString());
            return id;
        },
        resolve(requestedBy, decision) {
            db.prepare("UPDATE approvals SET decision=?, decided_at=? WHERE requested_by=? AND decision=''").run(decision, now().toISOString(), requestedBy);
        },
        list: (workspace = '') => db.prepare("SELECT * FROM approvals WHERE decision='' AND workspace IN ('', ?) ORDER BY requested_at DESC").all(workspace).map(a => ({ ...a, payload: JSON.parse(a.payload || '{}') })),
    };
}

export function jobEngine({ db, now = () => new Date(), audit = () => { }, asks, settingsFile, maxConcurrent = 2 }) {
    const defs = new Map();
    const running = new Map();   // job id → { runId, controller, promise }
    // Event-triggered runs that found no free slot wait here (oldest first) instead of being dropped.
    const pending = [];
    const MAX_PENDING = 50;
    let quiet = false;
    try { quiet = JSON.parse(fs.readFileSync(settingsFile, 'utf8')).quiet === true; } catch { }
    const row = id => db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    const iso = () => now().toISOString();

    function register(def) {
        defs.set(def.id, def);
        db.prepare('INSERT OR IGNORE INTO jobs(id, kind, workspace, label) VALUES(?,?,?,?)').run(def.id, def.kind || def.id, def.workspace || '', def.label);
        db.prepare('UPDATE jobs SET label=? WHERE id=?').run(def.label, def.id);
    }

    function finish(runId, id, status, { summary = '', error = '', permanent = false } = {}) {
        db.prepare('UPDATE job_runs SET status=?, finished=?, summary=?, error=? WHERE id=?').run(status, iso(), String(summary).slice(0, 500), String(error).slice(0, 500), runId);
        const def = defs.get(id);
        if (status === 'ok') {
            db.prepare("UPDATE jobs SET failures=0, retry_at='' WHERE id=?").run(id);
            if (def?.done) def.done(now()); else db.prepare('UPDATE jobs SET last_day=? WHERE id=?').run(dayKey(now()), id);
            asks?.resolve('job:' + id, 'recovered');
            return;
        }
        if (status !== 'failed') return;
        const failures = (row(id)?.failures || 0) + 1;
        db.prepare('UPDATE jobs SET failures=? WHERE id=?').run(failures, id);
        if (permanent || failures >= MAX_FAILURES) {
            const reason = permanent ? error : `Stopped after ${MAX_FAILURES} failed tries: ${error}`;
            db.prepare("UPDATE jobs SET paused=?, paused_reason=?, retry_at='' WHERE id=?").run(iso(), reason, id);
            asks?.open('job-failed', `${row(id).label} stopped`, { job: id, error }, 'job:' + id, def?.workspace || '');
            audit('engine', 'paused a job', row(id).label, reason);
        } else {
            db.prepare('UPDATE jobs SET retry_at=? WHERE id=?').run(new Date(now().getTime() + RETRY_MINUTES[failures - 1] * 60000).toISOString(), id);
        }
    }

    /** A run still marked running when Naveen Studio stopped did not finish: it failed, and the retry policy applies. */
    function recover() {
        for (const r of db.prepare("SELECT * FROM job_runs WHERE status='running'").all()) if (!running.has(r.job)) finish(r.id, r.job, 'failed', { error: 'Stopped when Naveen Studio stopped' });
    }

    function start(id, { trigger = 'schedule', input } = {}) {
        const def = defs.get(id);
        if (!def) return Promise.reject(Object.assign(Error('Unknown job'), { status: 404 }));
        if (quiet) return Promise.reject(Object.assign(Error('Quiet mode is on'), { status: 409 }));
        if (running.has(id)) return Promise.reject(Object.assign(Error('Already running'), { status: 409 }));
        const j = row(id);
        const runId = db.prepare('INSERT INTO job_runs(job, workspace, attempt, trigger, status, started) VALUES(?,?,?,?,?,?)').run(id, def.workspace || '', (j.failures || 0) + 1, trigger, 'running', iso()).lastInsertRowid;
        db.prepare("UPDATE jobs SET last_run=?, retry_at='' WHERE id=?").run(iso(), id);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort('timeout'), def.timeout || 15 * 60000);
        const promise = (async () => {
            try {
                // A run that ignores the signal is still let go of when it is stopped (Quiet mode, a timeout, shutting down).
                const stopped = new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(Error('Stopped')), { once: true }));
                const out = await Promise.race([def.run({ signal: controller.signal, now: now(), input, trigger }), stopped]);
                if (controller.signal.aborted) throw Object.assign(Error(controller.signal.reason === 'timeout' ? 'Took too long' : 'Stopped'), { aborted: controller.signal.reason });
                finish(runId, id, 'ok', { summary: out?.summary || '' });
            } catch (e) {
                const reason = controller.signal.aborted ? controller.signal.reason : '';
                if (reason === 'quiet' || reason === 'stop') finish(runId, id, 'cancelled', { error: reason === 'quiet' ? 'Stopped by Quiet mode' : 'Stopped' });
                else finish(runId, id, 'failed', { error: reason === 'timeout' ? 'Took too long' : (e?.message || String(e)), permanent: !!e?.permanent });
            } finally {
                clearTimeout(timer);
                if (running.get(id)?.runId === runId) running.delete(id);
                drain();
            }
            return db.prepare('SELECT * FROM job_runs WHERE id=?').get(runId);
        })();
        running.set(id, { runId, controller, promise });
        return promise;
    }

    /** Starts waiting event-triggered runs while there is a free slot (one run per job at a time). */
    function drain() {
        if (quiet) return;
        for (let i = 0; i < pending.length && running.size < maxConcurrent;) {
            const p = pending[i], j = row(p.id);
            if (!defs.has(p.id) || !j || j.paused) { pending.splice(i, 1); continue; }
            if (running.has(p.id)) { i++; continue; }
            pending.splice(i, 1);
            start(p.id, { trigger: 'event', input: p.e }).catch(() => { });
        }
    }

    /** One look at every job; the service calls this every 15 seconds. */
    function check() {
        if (quiet) return;
        drain();
        const t = now();
        for (const def of defs.values()) {
            if (running.size >= maxConcurrent) break;
            if (running.has(def.id)) continue;
            const j = row(def.id);
            if (!j || j.paused) continue;
            if (j.failures > 0) { if (j.retry_at && Date.parse(j.retry_at) <= t.getTime()) start(def.id, { trigger: 'retry' }).catch(() => { }); continue; }
            let due = null;
            try { due = def.due?.(j, t) || null; } catch { due = null; }
            if (due === 'skip') {
                db.prepare('INSERT INTO job_runs(job, workspace, trigger, status, started, finished, summary) VALUES(?,?,?,?,?,?,?)').run(def.id, def.workspace || '', 'schedule', 'skipped', t.toISOString(), t.toISOString(), 'Missed by more than 12 hours (the Mac was asleep or off)');
                if (def.done) def.done(t); else db.prepare('UPDATE jobs SET last_day=? WHERE id=?').run(dayKey(t), def.id);
            } else if (due === 'run') start(def.id).catch(() => { });
        }
    }

    /** Event-triggered jobs (for example a report after an agent session ends). */
    function onEvent(e) {
        if (quiet) return;
        for (const def of defs.values()) {
            if (!def.triggers?.includes(e.kind)) continue;
            const j = row(def.id);
            if (!j || j.paused || (def.wants && !def.wants(e))) continue;
            if (running.has(def.id) || running.size >= maxConcurrent) {
                pending.push({ id: def.id, e });
                if (pending.length > MAX_PENDING) pending.shift();
            } else start(def.id, { trigger: 'event', input: e }).catch(() => { });
        }
    }

    function setPaused(id, paused, actor = 'you') {
        const j = row(id);
        if (!j) throw Object.assign(Error('Unknown job'), { status: 404 });
        if (paused) db.prepare("UPDATE jobs SET paused=?, paused_reason='Paused by you', retry_at='' WHERE id=?").run(iso(), id);
        else { db.prepare("UPDATE jobs SET paused='', paused_reason='', failures=0, retry_at='' WHERE id=?").run(id); asks?.resolve('job:' + id, 'resumed'); }
        audit(actor, paused ? 'paused a job' : 'resumed a job', j.label);
    }

    function setQuiet(on, actor = 'you') {
        quiet = !!on;
        try { fs.writeFileSync(settingsFile, JSON.stringify({ quiet })); } catch { }
        if (quiet) { pending.length = 0; for (const r of running.values()) r.controller.abort('quiet'); }
        audit(actor, quiet ? 'turned Quiet mode on' : 'turned Quiet mode off');
    }

    function list() {
        return [...defs.values()].map(def => {
            const j = row(def.id);
            const last = db.prepare("SELECT * FROM job_runs WHERE job=? ORDER BY id DESC LIMIT 1").get(def.id) || null;
            return {
                id: def.id, label: def.label, about: def.about || '', schedule: def.schedule?.() || '', workspace: def.workspace || '',
                running: running.has(def.id), paused: !!j.paused, pausedReason: j.paused_reason, failures: j.failures, retryAt: j.retry_at,
                last: last && { status: last.status, started: last.started, finished: last.finished, summary: last.summary, error: last.error, trigger: last.trigger },
                manual: def.manual !== false && (def.canRun ? !!def.canRun() : true),
            };
        });
    }
    const runs = (id, limit = 20) => db.prepare('SELECT * FROM job_runs WHERE job=? ORDER BY id DESC LIMIT ?').all(id, Math.max(1, Math.min(100, limit)));
    function stop() { for (const r of running.values()) r.controller.abort('stop'); }
    /** Keeps 90 days of history, and failures for a year. */
    function tidy() {
        const day = 24 * HOUR;
        db.prepare("DELETE FROM job_runs WHERE status!='failed' AND started<?").run(new Date(now().getTime() - 90 * day).toISOString());
        db.prepare("DELETE FROM job_runs WHERE started<?").run(new Date(now().getTime() - 365 * day).toISOString());
    }

    return { register, start, check, onEvent, setPaused, setQuiet, isQuiet: () => quiet, list, runs, recover, stop, tidy, wait: id => running.get(id)?.promise, waiting: () => pending.length };
}
