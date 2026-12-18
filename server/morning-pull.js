import fs from 'node:fs';
import path from 'node:path';
import { inspect, pull, merge } from './morning.js';
import { cleanRecipient, sendText, launchAgent, whatsappInstalled } from './mac.js';
import { dayKey, validTime } from './auto-update.js';
import { groupUpdates, plainSentence, tellUpdates } from './morning-story.js';
import { ollama, governor } from './intelligence.js';

/** The local model for the morning sentences, when the Mac has room for it and Ollama is there; otherwise none. */
export async function storyChat({ llm = ollama(), gate = governor(), waitMs = 10 * 60000, everyMs = 60000 } = {}) {
    try {
        if (!(await llm.health()).ok) return null;
        // Background work waits for room in memory (server/intelligence.js); the morning text waits up to ten minutes.
        for (let waited = 0; !(await gate('background')).ok; waited += everyMs) {
            if (waited >= waitMs) return null;
            await new Promise(r => setTimeout(r, everyMs));
        }
        return llm.chat;
    } catch { return null; }
}
/** Writes the day's sentences into the check, so the text and the app say the same; the check stays as it was on any trouble. */
export async function withStory(root, check, story = storyChat) {
    try { const told = await tellUpdates(check, { chat: await story() }); writeJSON(morningPaths(root).check(check.day), told); return told; }
    catch { return check; }
}

// Morning Pull's files, all under system/ and never committed:
//   configurations/morning.json   on/off, time, the number to text
//   morning/check-<day>.json      what the day's check found, per linked folder
//   morning/decisions-<day>.json  what the owner chose per folder (pull, merge, skip)
//   morning/branches.json         remote branches seen last time, to spot teammates' new ones
//   morning/agent.json            what the timer job did last (day it ran, last text sent)
//   morning/request.json          a one-off request from the app to the timer job (send a test text)

export const readJSON = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
export function writeJSON(file, data) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
    fs.renameSync(tmp, file);
}
export function morningPaths(root) {
    const dir = path.join(root, 'system/morning');
    return {
        dir, settings: path.join(root, 'system/configurations/morning.json'),
        check: day => path.join(dir, `check-${day}.json`), decisions: day => path.join(dir, `decisions-${day}.json`),
        branches: path.join(dir, 'branches.json'), agent: path.join(dir, 'agent.json'), request: path.join(dir, 'request.json'), lock: path.join(dir, 'check.lock')
    };
}
export function readSettings(root) {
    const s = { enabled: false, time: '09:00', phone: '', ...readJSON(morningPaths(root).settings, {}) };
    if (!validTime(s.time)) s.time = '09:00';
    return s;
}
export const pastTime = (time, now) => { const [h, m] = time.split(':').map(Number); return now.getHours() * 60 + now.getMinutes() >= h * 60 + m; };

export function watchedFolders(db) {
    return db.prepare(`SELECT l.path, l.name AS folder, l.workspace, w.name AS workspaceName, l.project, p.name AS projectName, p.color
        FROM repo_links l LEFT JOIN projects p ON p.id = l.project LEFT JOIN workspaces w ON w.id = l.workspace
        ORDER BY w.name, p.name, l.name`).all();
}

function takeLock(file) {
    try {
        const old = readJSON(file, null);
        const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
        if (old && (Date.now() - Date.parse(old.at) > 10 * 60000 || !alive(old.pid))) fs.rmSync(file, { force: true });
        fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), { flag: 'wx' });
        return true;
    } catch { return false; }
}
async function pool(items, size, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]); } }));
    return out;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Checks every linked folder (fetch, then look). Retries when GitHub could not be reached at all, e.g. right after the Mac wakes. */
export async function runCheck({ root, folders, now = new Date(), concurrency = 4, retries = 0, retryDelay = 30000, inspectFn = inspect, onProgress = () => { } }) {
    const p = morningPaths(root);
    fs.mkdirSync(p.dir, { recursive: true });
    if (!takeLock(p.lock)) throw Object.assign(Error('A check is already running'), { status: 409 });
    try {
        const previous = readJSON(p.branches, {});
        let results;
        for (let attempt = 0; ; attempt++) {
            const fetched = new Map();
            let done = 0;
            onProgress(0, folders.length);
            results = await pool(folders, concurrency, async f => {
                const r = await inspectFn(f.path, { fetched, previous: previous[f.path] || null, nowMs: now.getTime() });
                onProgress(++done, folders.length);
                return r;
            });
            const reached = results.some(r => !['offline'].includes(r.status) && r.status !== 'missing' && r.status !== 'not-git' && r.status !== 'no-remote');
            if (reached || attempt >= retries || !results.some(r => r.status === 'offline')) break;
            await sleep(retryDelay);
        }
        const snapshot = { ...previous };
        const stored = results.map((r, i) => {
            const { branchSnapshot, ...rest } = r;
            if (branchSnapshot) snapshot[r.path] = branchSnapshot;
            const f = folders[i];
            return { ...rest, folder: f.folder, project: f.project, projectName: f.projectName || f.folder, workspaceName: f.workspaceName || '', color: f.color || 'lilac' };
        });
        writeJSON(p.branches, snapshot);
        const check = { day: dayKey(now), at: now.toISOString(), finished: new Date().toISOString(), folders: stored };
        writeJSON(p.check(check.day), check);
        return check;
    } finally { fs.rmSync(p.lock, { force: true }); }
}

const changedFolders = check => (check?.folders || []).filter(f => f.status === 'ok' && f.behind > 0);
const TROUBLE = { offline: 'GitHub could not be reached', slow: 'GitHub was too slow', 'fetch-failed': 'the check failed', 'no-access': 'your GitHub account cannot read it' };
/** A block's sentences: the ones written at check time (server/morning-story.js), or plain ones put together now. */
function storyLines(story, updates, total) {
    const parts = story || groupUpdates(updates || []).map(g => ({ part: g.name, who: g.who, count: g.updates.length, text: plainSentence(g.updates) }));
    const out = parts.map(x => `• ${x.part === 'Also' ? '' : `${x.part}: `}${x.text}${x.who?.length ? ` (${x.who.slice(0, 3).join(', ')}${x.who.length > 3 ? ' and others' : ''})` : ''}`);
    const read = (updates || []).length;
    if (total > read) out.push(`• And ${total - read} more update${total - read === 1 ? '' : 's'} like these.`);
    return out;
}

/**
 * The morning text: the updates themselves (owner, 18 Dec 2026: "I want the updates itself, I don't want commit and
 * push from Studio"). For each repository, what teammates put on GitHub since the last check, in their own words,
 * grouped New / Fixed / Other, then what moved on their other branches, then folders that could not be checked.
 * No counts of what waits to be pulled, nothing about the owner's own unpushed work. Only to the owner's own number.
 */
export function messageText(check, now = new Date()) {
    const folders = check?.folders || [];
    const trouble = folders.filter(f => TROUBLE[f.status]);
    const reached = folders.some(f => f.status === 'ok' || f.status === 'no-access');
    if (!reached && trouble.length) return '☀️ Morning Pull could not reach GitHub this morning. Open Naveen Studio and press Check now.';
    const day = now.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

    // One block per repository and branch (several folders can share one); teammates' branches once per repository.
    const blocks = [], seenBranch = new Set(), seenRepo = new Set();
    for (const f of folders.filter(f => f.status === 'ok')) {
        const repo = f.remoteUrl || f.path, name = f.projectName || f.folder;
        const body = [];
        if (f.freshTotal > 0 && f.upstream && !seenBranch.has(repo + '|' + f.upstream)) {
            seenBranch.add(repo + '|' + f.upstream);
            body.push(`On ${f.branch}:`, ...storyLines(f.story, f.fresh, f.freshTotal));
        }
        if (!seenRepo.has(repo) && f.branches?.some(b => b.updates?.length)) {
            seenRepo.add(repo);
            const moved = f.branches.filter(b => b.updates?.length);
            for (const b of moved.slice(0, 4)) body.push('', `${b.kind === 'new' ? 'New branch' : 'Branch'} ${b.name}:`, ...storyLines(b.story, b.updates, b.newCommits || b.updates.length));
            if (moved.length > 4) body.push('', `${moved.length - 4} more branch${moved.length - 4 === 1 ? '' : 'es'} moved.`);
        }
        const twin = folders.some(o => o !== f && o.status === 'ok' && (o.projectName || o.folder) === name);
        if (body.length) blocks.push('', `▸ ${name.toUpperCase()}${twin && f.folder !== name ? ` (${f.folder})` : ''}`, ...(body[0] === '' ? body.slice(1) : body));
    }
    const out = [blocks.length ? `☀️ Morning Pull · ${day}\nWhat your team changed on GitHub since the last check.` : `☀️ Morning Pull · ${day}: no new updates on GitHub since the last check.`, ...blocks];
    if (trouble.length) out.push('', 'COULD NOT CHECK', ...trouble.map(f => `· ${f.projectName || f.folder}${f.projectName && f.projectName !== f.folder ? ` (${f.folder})` : ''}: ${TROUBLE[f.status]}`));
    return out.join('\n');
}
export const TEST_TEXT = '✅ Naveen Studio: this is a test. Morning Pull will text you here every morning.';
const decided = (f, decisions) => { const d = decisions[f.id]; return !!d && d.upstreamHead === f.upstreamHead; };
export const pendingCount = (check, decisions) => changedFolders(check).filter(f => !decided(f, decisions)).length;

/** Removes day files older than a month. */
export function tidy(root, now = new Date()) {
    const { dir } = morningPaths(root);
    const cutoff = dayKey(new Date(now.getTime() - 31 * 86400000));
    for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        const m = name.match(/^(check|decisions)-(\d{4}-\d{2}-\d{2})\.json$/);
        if (m && m[2] < cutoff) fs.rmSync(path.join(dir, name), { force: true });
    }
}

/** What the app uses: today's check and decisions, actions per folder, and the settings (which install or remove the timer). */
/** Is the internet there? GitHub answering at all, with any status, counts. */
export async function internetUp(fetchImpl = (...a) => fetch(...a)) {
    try { await fetchImpl('https://github.com', { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(10000) }); return true; }
    catch { return false; }
}
/**
 * Waits until the internet is there: checks now, then every `everyMs`, at most `tries` more times. On 7 Dec 2026 the
 * Mac had no internet at 08:30 (it uses a phone hotspot): every folder came back "GitHub could not be reached", and the
 * text Messages accepted was never delivered. So the morning check waits for the internet instead of running offline.
 */
export async function waitForInternet({ online = internetUp, everyMs = 60000, tries = 180, signal } = {}) {
    const pause = ms => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); });
    for (let i = 0; ; i++) {
        if (await online()) return true;
        if (i >= tries || signal?.aborted) return false;
        await pause(everyMs);
    }
}

/**
 * The daily morning check as a job of the engine (server/jobs.js), used while Naveen Studio runs by itself (Start at
 * login). Same steps as bin/studio-morning.mjs --scheduled, which the LaunchAgent runs otherwise: mark the day
 * first (so a second wake-up never sends a second text), wait for the internet (up to 3 hours), check with retries,
 * make sure the internet is still there, send the counts-only text, tidy up.
 */
export async function morningJob({ root, db, now = new Date(), signal, send = sendText, online = internetUp, everyMs = 60000, tries = 180, story = storyChat }) {
    const p = morningPaths(root), s = readSettings(root);
    fs.mkdirSync(p.dir, { recursive: true });
    writeJSON(p.agent, { ...readJSON(p.agent, {}), lastScheduledDay: dayKey(now) });
    if (!(await waitForInternet({ online, everyMs, tries, signal }))) {
        if (signal?.aborted) return { summary: 'Stopped while waiting for the internet' };
        writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: new Date().toISOString(), ok: false, kind: 'morning', error: 'No internet this morning' } });
        return { summary: `No internet for ${Math.round(tries * everyMs / 60000)} minutes after ${s.time}, so no check and no text today` };
    }
    let check = null, lastError = null;
    for (let attempt = 0; attempt < 3 && !check && !signal?.aborted; attempt++) {
        try { check = await runCheck({ root, folders: watchedFolders(db), now, retries: 3, retryDelay: 30000 }); }
        catch (e) {
            lastError = e;
            if (e.status !== 409) break;
            await new Promise(r => setTimeout(r, 60000));   // a check from the app is running; use its result
            check = readJSON(p.check(dayKey(now)), null);
        }
    }
    if (!check) { writeJSON(p.agent, { ...readJSON(p.agent, {}), lastScheduledDay: '' }); throw lastError || Error('The check did not finish'); }
    if (signal?.aborted) return { summary: `${check.folders.length} folders checked; no text (stopped)` };
    check = await withStory(root, check, story);
    let sent = 'no number set, so no text';
    if (s.phone) {
        // Messages accepts a text even offline and then fails it quietly, so the internet must still be there now.
        if (!(await waitForInternet({ online, everyMs, tries: 30, signal }))) {
            writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: new Date().toISOString(), ok: false, kind: 'morning', error: 'The internet went away before the text' } });
            return { summary: `${check.folders.length} folders checked · the internet went away, so no text` };
        }
        try { await send(s.phone, messageText(check)); sent = 'text sent'; writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: new Date().toISOString(), ok: true, kind: 'morning' } }); }
        catch (e) { writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: new Date().toISOString(), ok: false, kind: 'morning', error: e.message } }); throw Object.assign(Error('Checked, but the text failed: ' + e.message), { permanent: /not allowed|not signed in/i.test(e.message) }); }
    }
    tidy(root, now);
    const pending = pendingCount(check, readJSON(p.decisions(dayKey(now)), {}));
    return { summary: `${check.folders.length} folders checked · ${pending ? `${pending} to decide` : 'nothing to decide'} · ${sent}` };
}

export function morningPull({ root, db, codeRoot, agent = launchAgent({ root, codeRoot }), now = () => new Date(), actions = { pull, merge, inspect }, onEvent = () => { }, engine = () => false }) {
    const p = morningPaths(root);
    let checking = null, checkError = null, progress = null;
    const busy = new Set();

    function today() {
        const day = dayKey(now());
        return { day, check: readJSON(p.check(day), null), decisions: readJSON(p.decisions(day), {}) };
    }
    function status() {
        const s = readSettings(root), t = today(), a = readJSON(p.agent, {});
        return {
            settings: { ...s, installed: engine() ? s.enabled : agent.installed(), byEngine: engine() }, day: t.day, check: t.check, decisions: t.decisions,
            checking: !!checking, progress, checkError, busy: [...busy], lastSend: a.lastSend || null, lastRunDay: a.lastScheduledDay || '',
            pending: t.check ? pendingCount(t.check, t.decisions) : 0, message: t.check ? messageText(t.check) : '', whatsappApp: whatsappInstalled()
        };
    }
    function startCheck() {
        if (checking) return status();
        checkError = null;
        checking = runCheck({ root, folders: watchedFolders(db), now: now(), onProgress: (done, total) => { progress = { done, total }; } })
            .catch(e => { checkError = e.message; })
            .finally(() => { checking = null; progress = null; });
        return status();
    }
    async function act(id, action) {
        if (!['pull', 'merge', 'skip', 'undo', 'recheck'].includes(action)) throw Object.assign(Error('Unknown action'), { status: 400 });
        const t = today();
        const f = t.check?.folders.find(x => x.id === id);
        if (!f) throw Object.assign(Error('This folder is not in today’s check'), { status: 404 });
        if (busy.has(id)) throw Object.assign(Error('Already working on this folder'), { status: 409 });
        const at = now().toISOString();
        let result = { ok: true, message: '' };
        if (action === 'skip') t.decisions[id] = { action: 'skip', at, upstreamHead: f.upstreamHead };
        else if (action === 'undo') delete t.decisions[id];
        else {
            busy.add(id);
            try {
                // The card showed f.upstreamHead; pull or merge exactly that, or nothing if GitHub moved since.
                result = action === 'pull' ? await actions.pull(f.path, { expect: f.upstreamHead }) : action === 'merge' ? await actions.merge(f.path, { expect: f.upstreamHead })
                    : { ok: true, message: 'Checked again', inspect: await actions.inspect(f.path) };
            } finally { busy.delete(id); }
            const fresh = readJSON(p.check(t.day), t.check);
            const i = fresh.folders.findIndex(x => x.id === id);
            if (i >= 0 && result.inspect) {
                const { branchSnapshot, ...seen } = result.inspect;
                fresh.folders[i] = { ...fresh.folders[i], ...seen, branches: fresh.folders[i].branches || [] };
                writeJSON(p.check(t.day), fresh);
            }
            if (action !== 'recheck' && result.ok && result.pulled)
                t.decisions[id] = { action: result.merged ? 'merge' : 'pull', at, upstreamHead: f.upstreamHead, pulled: result.pulled, message: result.message, hints: result.hints || [] };
        }
        writeJSON(p.decisions(t.day), t.decisions);
        if (action === 'skip' || ((action === 'pull' || action === 'merge') && result.ok && result.pulled))
            try { onEvent({ kind: action === 'skip' ? 'morning.skip' : result.merged ? 'morning.merge' : 'morning.pull', folder: f.path, subject: result.message || 'Skipped today', payload: { pulled: result.pulled || 0 } }); } catch { }
        return { result: { ok: result.ok, message: result.message, conflicted: result.conflicted || [] }, status: status() };
    }
    async function update(patch = {}) {
        const s = readSettings(root);
        if (patch.phone !== undefined) s.phone = cleanRecipient(patch.phone);
        if (patch.time !== undefined) { if (!validTime(patch.time)) throw Object.assign(Error('Invalid time'), { status: 400 }); s.time = patch.time; }
        if (patch.enabled !== undefined) s.enabled = patch.enabled === true;
        if (engine()) {
            // Naveen Studio runs by itself, so its job engine does the morning check; the separate timer is not needed.
            const a = readJSON(p.agent, {});
            if (s.enabled && (patch.enabled !== undefined || patch.time !== undefined) && pastTime(s.time, now()) && a.lastScheduledDay !== dayKey(now())) writeJSON(p.agent, { ...a, lastScheduledDay: dayKey(now()) });
            if (agent.installed()) await agent.uninstall();
        } else if (s.enabled && (patch.enabled !== undefined || patch.time !== undefined || !agent.installed())) {
            // The timer also runs when it is loaded. If today's time has already passed, count today as done,
            // so switching on (or moving the time) does not send a text straight away.
            const a = readJSON(p.agent, {});
            if (pastTime(s.time, now()) && a.lastScheduledDay !== dayKey(now())) writeJSON(p.agent, { ...a, lastScheduledDay: dayKey(now()) });
            await agent.install(s.time);
        } else if (!s.enabled && agent.installed()) await agent.uninstall();
        writeJSON(p.settings, s);
        return status();
    }
    /** The test text goes through the timer job, so macOS asks about Messages for the program that will send every morning. */
    async function test() {
        const s = readSettings(root);
        if (!s.phone) throw Object.assign(Error('Add your number first'), { status: 400 });
        if (!s.enabled || (!engine() && !agent.installed())) throw Object.assign(Error('Switch Morning Pull on first'), { status: 400 });
        if (engine()) {
            // Sent by the same background process that sends every morning, so macOS asks about Messages for it.
            try { await sendText(s.phone, TEST_TEXT); writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: now().toISOString(), ok: true, kind: 'test' } }); }
            catch (e) { writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: { at: now().toISOString(), ok: false, kind: 'test', error: e.message } }); throw Object.assign(e, { status: 400 }); }
            return status();
        }
        writeJSON(p.request, { action: 'test', at: now().toISOString() });
        await agent.kick();
        return status();
    }
    function summary() {
        const t = today();
        return { day: t.day, checked: !!t.check, checking: !!checking, pending: t.check ? pendingCount(t.check, t.decisions) : 0 };
    }
    /** Start at login turned off: the separate timer takes the morning check back (if Morning Pull is on). */
    async function fallbackTimer() {
        const s = readSettings(root);
        if (!s.enabled || agent.installed()) return false;
        const a = readJSON(p.agent, {});
        if (pastTime(s.time, now()) && a.lastScheduledDay !== dayKey(now())) writeJSON(p.agent, { ...a, lastScheduledDay: dayKey(now()) });
        await agent.install(s.time);
        return true;
    }
    /** The engine took over: remove the separate timer. */
    async function dropTimer() { if (!agent.installed()) return false; await agent.uninstall(); return true; }
    return { status, summary, startCheck, act, update, test, fallbackTimer, dropTimer, isChecking: () => !!checking };
}

export { sendText };
