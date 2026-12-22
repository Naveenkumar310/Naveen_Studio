import { brief, intent, registerBriefs, savedBriefs, shortcut } from './briefing.js';
import express from 'express';
import chokidar from 'chokidar';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { createStore } from './store.js';
import { projectManagement } from './projects.js';
import { drawerManagement } from './drawer.js';
import { autoUpdater, validTime, runReporter, dayKey } from './auto-update.js';
import { skillsManagement } from './skills.js';
import { globalSkills } from './globalskills.js';
import { collectMemory, memoryRoots } from './memorycollect.js';
import { pinLock } from './lock.js';
import { morningPull, morningJob, readSettings as morningSettings, readJSON, writeJSON, morningPaths } from './morning-pull.js';
import { memoryNotes, decodeMoved } from './memory.js';
import { flowcharts as flowchartFiles } from './flowcharts.js';
import { everywhere } from './everywhere.js';
import { migrate } from './migrate.js';
import { listBackups, requestRestore, lastRestore, autoBackup } from './restore.js';
import { jobEngine, dailyDue, summaryDay, auditLog, approvals } from './jobs.js';
import { memoryStore } from './memories.js';
import { proposalStore } from './proposals.js';
import { openChecked } from './safefs.js';
import { intelligence, ollama, governor, machineState } from './intelligence.js';
import { eventLog } from './events.js';
import { sourcesManagement } from './sources.js';
import { voiceStudio } from './voice.js';
import { hearingStudio } from './hearing.js';
import { coreService } from './mac.js';
import { knowledgeStore } from './knowledge.js';
import { readProject } from './indexer.js';
import { folderSearch } from './foldertext.js';
import { unlockSummary } from './unlock-summary.js';
import { learningRules } from './learning.js';
import { contextBuilder } from './context.js';
import { dailyCards } from './daily.js';

/** Reads the local report key, creating it on first start. Only processes on this Mac can read it. */
function reportKey(file) {
    try {
        const key = fs.readFileSync(file, 'utf8').trim();
        if (/^[0-9a-f]{64}$/.test(key)) return key;
    } catch { }
    const key = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(file, key, { mode: 0o600 });
    return key;
}

export function createStudio({ root, port = 4310, uiOrigins = [], watch = true, claudeDir = process.env.STUDIO_CLAUDE_DIR || path.join(os.homedir(), '.claude'), pin = true, morningAgent, morningActions, home = os.homedir(), service, exit, llm: llmOverride, allow: allowOverride, machine = machineState, voiceEngine, hearingEngine }) {
    const codeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    for (const dir of ['system/configurations', 'system/inbox', 'system/outbox', 'backups', 'workspaces']) {
        fs.mkdirSync(path.join(root, dir), { recursive: true });
    }
    const store = createStore(path.join(root, 'system'), path.join(root, 'workspaces'));
    const { db } = store;
    const pm = projectManagement(store);
    // Global skills (server/globalskills.js) follow folders as they are linked to projects and unlinked.
    let globals = null;
    const drawer = drawerManagement(store, pm, { inboxDir: path.join(root, 'system/inbox'),
        onLinked: () => { try { globals?.sync(); } catch (e) { console.error('Global skills:', e.message); } },
        onUnlinked: folder => { try { globals?.folderRemoved(folder); } catch (e) { console.error('Global skills:', e.message); } } });
    // Claude folders whose skills and memory are read: the default one plus every profile the owner connected.
    let sources = null;
    const claudeDirs = () => sources ? sources.claudeDirs(claudeDir) : [claudeDir];
    // Studio's own home folder (owner, 22 Dec 2026), e.g. ~/Studio: the skill library and a copy of every profile's memory
    // live there. Set in system/configurations/studio-home.json ({"home": "<absolute path>/Studio"}); without it, as before.
    // "moved": [{ "from", "to" }] says a parent folder moved (22 Dec 2026: ~/Projects into the Studio home), so Claude's
    // memory folders, still named after the old place, are matched to the folders at their new place.
    let studioHome = '', moves = [];
    try {
        const c = JSON.parse(fs.readFileSync(path.join(root, 'system/configurations/studio-home.json'), 'utf8'));
        if (typeof c.home === 'string' && path.isAbsolute(c.home)) studioHome = c.home;
        if (Array.isArray(c.moved)) moves = c.moved.filter(m => path.isAbsolute(String(m?.from || '')) && path.isAbsolute(String(m?.to || '')));
    } catch { }
    const skillLibrary = studioHome ? path.join(studioHome, 'skills') : path.join(root, 'system/skills/library');
    const skills = skillsManagement(store, { claudeDirs, home, globalDir: skillLibrary });
    const flows = flowchartFiles({ db });
    const all = everywhere({ db, drawer });
    // Numbered schema steps (server/migrate.js); a checked copy is taken first when the database holds data.
    const schema = migrate(db, { backupDir: path.join(root, 'backups') });
    drawer.syncNotes();
    // Phase 1: the event log. Naveen Studio's own activity, reports, Morning decisions and connected agents write here.
    const events = eventLog({ db });
    // A report already becomes its own event (with its summary), so its activity line is not logged twice.
    store.onLog((w, message) => { if (!message.startsWith('End-of-day report received')) events.record({ source: 'studio', kind: 'activity', workspace: w, subject: message }); });
    sources = sourcesManagement({ db, root, codeRoot, port, home, events });
    const core = service || coreService({ root, codeRoot, port });
    const quit = exit || (() => { stop(); process.exit(0); });
    // Phase 3: every action outside Naveen Studio's own data is written down; things waiting for the owner go to Needs you.
    const audit = auditLog(db);
    globals = globalSkills({ db, root, library: skillLibrary, audit });
    // Skills added to or removed from the library by hand reach the folders at the next start (only once switched on).
    if (watch) setImmediate(() => { try { globals.sync(); } catch (e) { console.error('Global skills:', e.message); } });
    // Every profile's memory, copied into <Studio home>/memory at start and every hour (server/memorycollect.js). Copy only.
    const memoryCopy = studioHome ? collectMemory({ home, studioHome, decode: name => decodeMoved(name, moves) }) : null;
    if (watch && memoryCopy) {
        const copy = () => { try { memoryCopy.run(); } catch (e) { console.error('Memory copy:', e.message); } };
        setTimeout(copy, 5000).unref?.();
        setInterval(copy, 60 * 60 * 1000).unref?.();
    }
    const asks = approvals(db);
    const engine = jobEngine({ db, audit, asks, settingsFile: path.join(root, 'system/configurations/automations.json') });
    // The engine runs the morning check only in the background copy (Start at login); otherwise the separate timer does.
    const byEngine = () => core.managed;
    // Phase 4: memory suggestions, kept items and their sources (server/memories.js).
    const memories = memoryStore({ db });
    const daily = dailyCards({ db, memories, events });
    // Phase 5: the local model (Ollama on this Mac), its resource guard, and what it is used for (server/intelligence.js).
    const llm = llmOverride || ollama();
    const allow = allowOverride || governor({ state: machine });
    // Home's sentence reads the same git health and waiting items as Home's list (morning and proposals are created
    // further down; these are only read when the sentence is asked for).
    const ai = intelligence({ db, store, memories, events, llm, allow, settingsFile: path.join(root, 'system/configurations/ai.json'),
        health: w => drawer.summaries(w),
        waiting: w => ({ approvals: asks.list(w), morning: morning.summary().pending, proposals: proposals.summary(w).open }),
        searchNotes: (w, q, o) => drawer.searchNotes(w, q, o), folders: (w, tokens) => folderText.search(w, tokens) });
    // Phase 6a: KAIRO, ATLAS and LYRA speak with Kokoro, made on this Mac (server/voice.js, docs/VOICE_PLAN.md).
    const voice = voiceStudio({ root, events, machine, audit, engine: voiceEngine });
    // Talk to KAIRO: Whisper base.en writes the words of a short recording on this Mac (server/hearing.js).
    const hearing = hearingStudio({ root, events, machine, audit, engine: hearingEngine });
    // Phase 7: skill changes proposed from repeated corrections; installed only into personal skills folders (server/proposals.js).
    const proposals = proposalStore({ db, claudeDirs, root, audit });
    // Intelligence plan M1: the project map with evidence, learnings with scope, checkpoints, grants, and the context a
    // connected agent session gets (server/knowledge.js, indexer.js, learning.js, context.js).
    const knowledge = knowledgeStore({ db });
    // Studio Agent's answers from the linked folders' own files (server/foldertext.js), filled by the Project map job.
    const folderText = folderSearch({ db });
    // The first unlock of the day texts you a short summary (server/unlock-summary.js); off until you switch it on.
    const firstUnlock = unlockSummary({ root, db, facts: w => ai.facts(w), audit, events, origin: () => remote() });
    const learning = learningRules({ db, memories, knowledge, events });
    const context = contextBuilder({ db, root, knowledge, learning, memories, events, codeRoot });
    /** Reads one project's linked folders (read-only) into the map; only for a workspace some profile was given. */
    const indexProject = (workspace, project) => {
        const folders = db.prepare('SELECT path, name FROM repo_links WHERE workspace=? AND project=?').all(workspace, project).filter(f => fs.existsSync(f.path));
        if (!folders.length) return { entities: 0, relations: 0, removed: 0 };
        const read = readProject(folders);
        const facts = knowledge.replaceCodeFacts(workspace, project, read);
        return { ...facts, parts: folderText.replace(workspace, project, read.chunks) };
    };
    /** A report is stored by drawer.js; a report that reached a project is also an event. */
    const fileReport = (result, workspace = undefined) => {
        const s = result?.snapshot && db.prepare('SELECT workspace, project, summary, branch FROM report_snapshots WHERE id=?').get(result.snapshot);
        if (s) events.record({ source: 'reporter', kind: 'report.received', workspace: s.workspace, project: s.project, subject: s.summary || '', payload: { branch: s.branch }, dedupe: 'report:' + result.snapshot });
        return result;
    };
    const key = reportKey(path.join(root, 'system/configurations/ingest-token'));
    const outbox = path.join(root, 'system/outbox');

    // Requests must name this service by its loopback address. This blocks DNS-rebinding pages,
    // which reach 127.0.0.1 under their own hostname and send no Origin header on GET.
    const origins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`, 'http://127.0.0.1:5173', 'http://localhost:5173', ...uiOrigins]);
    const hosts = new Set([...origins].map(o => new URL(o).host));
    // Phone access (bin/studio-share.mjs): the one fixed https address (Tailscale Funnel; earlier a Cloudflare
    // tunnel) is written to system/configurations/remote-origin and is accepted too, but only once a PIN is set.
    // Requests through it carry Tailscale or Cloudflare headers; they never get report ingest or Mac-only actions.
    const remoteFile = path.join(root, 'system/configurations/remote-origin');
    let remoteCache = { at: -1, value: '' };
    const remote = () => {
        try {
            const at = fs.statSync(remoteFile).mtimeMs;
            if (at !== remoteCache.at) {
                const value = fs.readFileSync(remoteFile, 'utf8').trim().toLowerCase();
                remoteCache = { at, value: /^https:\/\/[a-z0-9.-]+$/.test(value) ? value : '' };
            }
            return remoteCache.value;
        } catch { remoteCache = { at: -1, value: '' }; return ''; }
    };

    const app = express();
    app.disable('x-powered-by');
    app.use((req, res, next) => {
        const host = String(req.headers.host || '').toLowerCase(), shared = remote();
        // Tailscale Funnel and Serve add their own headers; with them a request is a phone visit whatever its Host says.
        const viaTunnel = (!!shared && host === new URL(shared).host) || !!req.headers['cf-ray'] || !!req.headers['cf-connecting-ip']
            || !!req.headers['tailscale-funnel-request'] || !!req.headers['tailscale-user-login'];
        if (viaTunnel) {
            if (!shared) return res.status(403).json({ error: 'Phone access is off' });
            const l = lock.status(req);
            if (!l.required || !l.configured) return res.status(403).json({ error: 'Phone access needs a PIN. Set one on the Mac first.' });
        } else if (!hosts.has(host)) return res.status(421).json({ error: 'Host denied' });
        const origin = req.headers.origin;
        const sandboxedFile = origin === 'null' && req.method === 'GET' && req.path.startsWith('/api/files/');
        if (origin && !origins.has(origin) && !(viaTunnel && origin === shared) && !sandboxedFile) return res.status(403).json({ error: 'Origin denied' });
        res.locals.remote = viaTunnel;
        next();
    });
    app.use('/api', (req, res, next) => { if (!req.path.startsWith('/files/') && !/^\/w\/[^/]+\/assets\//.test(req.path)) res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); next(); });
    const sessionCookie = (res, value) => res.setHeader('Set-Cookie', value + (res.locals.remote ? '; Secure' : ''));

    // End-of-day reports from bin/studio-report.mjs. Browsers always send Origin on POST, so any
    // request with one is refused; the key file must also match.
    app.post('/api/ingest', express.json({ limit: '64mb' }), (req, res, next) => {
        if (req.headers.origin) return res.status(403).json({ error: 'Reports cannot be sent from a browser' });
        if (res.locals.remote) return res.status(403).json({ error: 'Reports are only taken on this Mac' });
        const given = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
        const expected = Buffer.from(key);
        if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return res.status(401).json({ error: 'Invalid report key' });
        try { res.json(fileReport(drawer.ingest(req.body))); } catch (e) { next(e); }
    });
    // Events from connected Claude Code profiles and Codex (bin/studio-hook.mjs). Each source has its own key;
    // browsers and the phone link are refused, like report ingest. Only session details are kept (server/events.js).
    app.post('/api/events', express.json({ limit: '64kb' }), (req, res, next) => {
        if (req.headers.origin) return res.status(403).json({ error: 'Events cannot be sent from a browser' });
        if (res.locals.remote) return res.status(403).json({ error: 'Events are only taken on this Mac' });
        const source = sources.byToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
        if (!source) return res.status(401).json({ error: 'Unknown source key' });
        try { const e = sources.receive(source, req.body); res.json({ ok: true, filed: !!e.workspace }); } catch (err) { next(err); }
    });

    // Intelligence plan M1: what a connected agent session may ask and tell (bin/studio-hook.mjs at session start,
    // bin/studio-agent.mjs for the rest). Same guard as events: no browsers, not through the phone link, the source's
    // own key; and every answer needs the owner's grant for the workspace of the folder the session runs in.
    const agentRoute = handler => [express.json({ limit: '256kb' }), (req, res, next) => {
        if (req.headers.origin) return res.status(403).json({ error: 'Not from a browser' });
        if (res.locals.remote) return res.status(403).json({ error: 'Only on this Mac' });
        const source = sources.byToken(String(req.headers.authorization || '').replace(/^Bearer\s+/i, ''));
        if (!source) return res.status(401).json({ error: 'Unknown source key' });
        try { res.json(handler(source, req.body || {})); } catch (e) { next(e); }
    }];
    const staleMap = (workspace, project) => {
        const last = db.prepare("SELECT MAX(updated) t FROM entities WHERE workspace=? AND project=? AND origin='code'").get(workspace, project).t || '';
        const report = db.prepare('SELECT MAX(created) t FROM report_snapshots WHERE workspace=? AND project=?').get(workspace, project).t || '';
        return !last || report > last || Date.now() - Date.parse(last) > 6 * 3600e3;
    };
    const granted = (source, folder, capability) => {
        const place = context.where(folder);
        if (!place.workspace || !place.project) throw Object.assign(Error('This folder is not linked to a project in Naveen Studio'), { status: 404 });
        if (!knowledge.allowed(source.id, place.workspace, capability)) throw Object.assign(Error('This profile has not been given this workspace (Settings → Claude Code and Codex)'), { status: 403 });
        return place;
    };
    app.post('/api/agent/context', ...agentRoute((source, b) => {
        const out = context.contextFor({ source, folder: b.folder, task: String(b.task || '').slice(0, 300), budget: b.task ? 14000 : 6000 });
        if (out.ok && staleMap(out.workspace, out.project)) engine.start('knowledge-index', { trigger: 'event', input: { workspace: out.workspace, project: out.project } }).catch(() => { });
        return out;
    }));
    app.post('/api/agent/search', ...agentRoute((source, b) => context.searchFor({ source, folder: b.folder, q: String(b.q || '').slice(0, 300), drawer })));
    app.post('/api/agent/learn', ...agentRoute((source, b) => {
        const place = granted(source, b.folder, 'learn');
        return learning.record({ source, ...place, session: String(b.session || '').slice(0, 100), words: b.words, rule: String(b.rule || '').slice(0, 400), kind: b.kind, scope: b.scope, ref: String(b.ref || '').slice(0, 120), why: String(b.why || '').slice(0, 300) });
    }));
    app.post('/api/agent/checkpoint', ...agentRoute((source, b) => {
        const place = granted(source, b.folder, 'learn');
        const id = knowledge.checkpoint({ ...place, folder: b.folder, source: source.id, session: b.session, summary: b.summary, done: b.done, next: b.next, questions: b.questions });
        events.record({ source: 'agent', kind: 'checkpoint.saved', ...place, subject: String(b.summary || '').slice(0, 200), payload: { checkpoint: id, by: source.id } });
        return { ok: true, id };
    }));
    app.post('/api/agent/relate', ...agentRoute((source, b) => {
        const place = granted(source, b.folder, 'relate');
        const find = x => knowledge.search(place.workspace, String(x || ''), { project: place.project, limit: 1 })[0];
        const from = find(b.from), to = find(b.to);
        if (!from || !to) throw Object.assign(Error('Both parts must be in the project map; use search to find their names'), { status: 404 });
        const evidence = (Array.isArray(b.evidence) ? b.evidence : []).map(e => ({ kind: 'file', ref: String(e?.ref || ''), quote: String(e?.quote || '') }));
        const id = knowledge.relate({ workspace: place.workspace, src: from.id, dst: to.id, kind: b.kind, confidence: Math.min(0.8, Number(b.confidence) || 0.6), status: 'suggested', origin: 'agent', evidence });
        return { ok: true, id, from: from.key, to: to.key, status: 'suggested', note: 'Saved as a suggestion; the owner confirms it.' };
    }));

    app.use(express.json({ limit: '2mb' }));

    // PIN lock (server/lock.js). Health and the lock endpoints stay open; once a PIN is set, everything
    // else under /api needs the session that entering it opens.
    const lock = pinLock({ file: path.join(root, 'system/configurations/lock.json'), disabled: !pin });
    app.get('/api/health', (req, res) => res.json({ ok: true }));
    app.get('/api/lock', (req, res) => res.json(lock.status(req)));
    app.post('/api/lock/setup', (req, res) => { sessionCookie(res, lock.cookie(lock.setup(req.body?.pin))); res.json({ ok: true }); });
    app.post('/api/lock/unlock', (req, res) => { sessionCookie(res, lock.cookie(lock.unlock(req.body?.pin))); res.json({ ok: true }); firstUnlock.onUnlock(); });
    app.post('/api/lock/lock', (req, res) => { lock.lock(req); sessionCookie(res, lock.clearCookie); res.json({ ok: true }); });
    // Flowcharts from linked folders (server/flowcharts.js). The signed link replaces the session here, because
    // the sandboxed page that loads them has no cookies; the sandbox policy keeps it away from the API.
    app.get('/api/files/:w/:repo/:token/*', (req, res, next) => {
        try {
            const f = flows.file(req.params.w, req.params.repo, req.params.token, req.params[0]);
            // Streamed from the file that was checked (server/safefs.js), not reopened by its name.
            const { fd, stat } = openChecked(f.full, f.stat, f.limit);
            res.set({
                'Content-Type': f.type, 'Content-Length': String(stat.size), 'Content-Security-Policy': 'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox',
                'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'private, max-age=300',
            });
            fs.createReadStream(null, { fd, autoClose: true }).on('error', next).pipe(res);
        } catch (e) { next(e); }
    });
    // Answers go out compressed when they are bigger than one network packet: on the phone link (about 60 KB/s)
    // a project's 140 KB answer took over 2 seconds and now takes a fraction of that. Brotli at a low level is
    // fast enough to make per answer (a few milliseconds for the biggest one).
    app.use('/api', (req, res, next) => {
        const accepts = String(req.headers['accept-encoding'] || '');
        const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : '';
        if (!encoding) return next();
        const json = res.json.bind(res);
        res.json = body => {
            const raw = Buffer.from(JSON.stringify(body) ?? 'null');
            if (raw.length < 1400 || res.headersSent) return json(body);
            const packed = encoding === 'br' ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }) : zlib.gzipSync(raw, { level: 6 });
            res.set({ 'Content-Type': 'application/json; charset=utf-8', 'Content-Encoding': encoding, 'Vary': 'Accept-Encoding' });
            return res.send(packed);
        };
        next();
    });
    app.use('/api', (req, res, next) => lock.allowed(req) ? next() : res.status(401).json({ error: 'Naveen Studio is locked', locked: true }));
    app.post('/api/lock/change', (req, res) => { sessionCookie(res, lock.cookie(lock.change(req, req.body?.current, req.body?.pin))); res.json({ ok: true }); });
    app.post('/api/lock/auto', (req, res) => { lock.setAutoLock(req, Number(req.body?.minutes)); res.json(lock.status(req)); });

    const configPath = path.join(root, 'system/configurations/indexing.json');
    let config = { paused: false, interval: 30, autoUpdate: {} };
    try { config = { ...config, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) }; } catch { }
    if (![10, 30, 60, 300].includes(config.interval)) config.interval = 30;
    const autoSettings = { enabled: true, time: '19:00', lastRun: null, lastDay: '', lastResult: null, ...config.autoUpdate };
    if (!validTime(autoSettings.time)) autoSettings.time = '19:00';
    const sync = { schema: schema.to, paused: config.paused, interval: config.interval, lastScan: null, error: null, outbox: null, reporter: `node "${path.join(codeRoot, 'bin/studio-report.mjs')}"`, autoUpdate: autoSettings };
    const saveConfig = () => fs.writeFileSync(configPath, JSON.stringify({ paused: sync.paused, interval: sync.interval, autoUpdate: autoSettings }));
    const auto = autoUpdater({ db, root, port, settings: autoSettings, save: saveConfig });
    const morning = morningPull({ root, db, codeRoot, engine: byEngine, onEvent: e => { events.record({ source: 'morning', actor: 'you', ...e }); if (e.kind !== 'morning.skip') audit('you', e.kind === 'morning.merge' ? 'merged from GitHub' : 'pulled from GitHub', e.folder, e.subject); }, ...(morningAgent ? { agent: morningAgent } : {}), ...(morningActions ? { actions: morningActions } : {}) });
    const memory = memoryNotes({ claudeDirs, home, moreDirs: () => memoryRoots(home).map(r => path.dirname(r.dir)), moves });

    function importOutbox() {
        for (const file of fs.readdirSync(outbox, { withFileTypes: true })) {
            if (!file.isFile() || !file.name.endsWith('.json')) continue;
            const full = path.join(outbox, file.name);
            try {
                fileReport(drawer.ingest(JSON.parse(fs.readFileSync(full, 'utf8'))));
                fs.rmSync(full);
                sync.outbox = null;
            } catch (e) {
                fs.renameSync(full, full + '.rejected');
                sync.outbox = `A saved report could not be imported: ${e.message}`;
            }
        }
    }
    function scan(force = false) {
        try { importOutbox(); } catch (e) { sync.outbox = e.message; }
        try { sources.importSpool(); } catch (e) { sync.outbox = e.message; }
        if (sync.paused && !force) return;
        try {
            for (const w of db.prepare('SELECT id FROM workspaces').all()) store.scan(w.id);
            sync.lastScan = new Date().toISOString(); sync.error = null;
        } catch (e) { sync.error = e.message; }
    }
    let timer;
    const schedule = () => { clearInterval(timer); timer = setInterval(scan, sync.interval * 1000); };
    const watcher = watch
        ? chokidar.watch(path.join(root, 'workspaces'), { ignoreInitial: true, awaitWriteFinish: true, usePolling: true, interval: 1500 })
            .on('all', () => scan()).on('error', e => { sync.error = e.message; })
        : null;
    if (watch) schedule();
    // The jobs (docs/AUTOMATIONS.md §2). The engine checks them every 15 seconds; Settings and Automations show them.
    const agentFile = morningPaths(root).agent;
    engine.register({
        id: 'morning', label: 'Morning check', about: 'Checks GitHub for every linked folder and texts you the counts. Nothing changes until you choose.',
        schedule: () => { const m = morningSettings(root); return !m.enabled ? 'Off — switch Morning Pull on in Settings' : byEngine() ? `Every day at ${m.time}` : `Every day at ${m.time}, by the separate Mac timer`; },
        due: (j, t) => { const m = morningSettings(root); return byEngine() && m.enabled ? dailyDue(m.time, readJSON(agentFile, {}).lastScheduledDay, t) : null; },
        done: t => writeJSON(agentFile, { ...readJSON(agentFile, {}), lastScheduledDay: dayKey(t) }),
        canRun: () => morningSettings(root).enabled,
        // Up to 3 hours waiting for the internet (server/morning-pull.js waitForInternet), then up to 40 minutes checking.
        timeout: 4 * 60 * 60000, run: ({ now, signal }) => morningJob({ root, db, now, signal }),
    });
    engine.register({
        id: 'evening-update', label: 'Evening update', about: 'Every linked folder that has not reported today sends a fresh report.',
        schedule: () => autoSettings.enabled ? `Every day at ${autoSettings.time}` : 'Off — switch it on in Settings',
        due: (j, t) => autoSettings.enabled ? dailyDue(autoSettings.time, autoSettings.lastDay, t) : null,
        done: t => { autoSettings.lastDay = dayKey(t); saveConfig(); },
        timeout: 60 * 60000,
        run: async ({ now, input }) => {
            const r = await auto.runAll(now, { force: input?.force === true });
            if (r.busy) throw Error('An update was already running');
            if (r.failed.length && !r.updated) throw Error(`${r.failed.length} folder${r.failed.length === 1 ? '' : 's'} failed: ${r.failed[0].error}`);
            return { summary: `${r.updated} updated · ${r.skipped} had already reported · ${r.failed.length} failed` };
        },
    });
    engine.register({
        id: 'backup', label: 'Backup', about: 'A checked copy of the database and documents. Seven daily and four weekly copies are kept.',
        schedule: () => 'Every day after 2:00, or when the Mac is next awake',
        due: (j, t) => j.last_day !== dayKey(t) && t.getHours() >= 2 ? 'run' : null,
        timeout: 10 * 60000,
        run: async ({ now }) => { const r = await autoBackup({ db, root, now }); engine.tidy(); return { summary: `Saved and checked · ${r.kept} daily ${r.kept === 1 ? 'copy' : 'copies'} kept${r.removed ? `, ${r.removed} older removed` : ''}` }; },
    });
    // The Day summary is for a finished day: today once 23:30 has passed, otherwise yesterday, so a night the Mac
    // slept through 23:30 is caught up the next time it is awake. Run now summarises today so far and leaves the
    // evening's full summary free (it neither takes the day's slot nor marks the day done).
    let summaryFor = '';
    engine.register({
        id: 'day-summary', label: 'Day summary', about: 'At the end of the day, one line per workspace for Replay and the weekly summary. A night the Mac slept through is caught up when it wakes.',
        schedule: () => 'Every day at 23:30, or when the Mac is next awake',
        due: (j, t) => summaryDay(t) > (j.last_day || '') ? 'run' : null,
        done: () => { if (summaryFor) db.prepare('UPDATE jobs SET last_day=? WHERE id=?').run(summaryFor, 'day-summary'); },
        run: async ({ now, trigger }) => {
            const manual = trigger === 'manual';
            const day = manual ? dayKey(now) : summaryDay(now);
            summaryFor = manual ? '' : day;
            const [y, m, d] = day.split('-').map(Number);
            const since = new Date(y, m - 1, d), until = new Date(y, m - 1, d + 1);
            let n = 0;
            for (const w of db.prepare("SELECT id FROM workspaces WHERE archived=''").all()) {
                const list = events.list(w.id, { since: since.toISOString(), until: until.toISOString(), limit: 1000 }).filter(e => e.kind !== 'tool.used' && e.kind !== 'day.summary');
                if (!list.length) continue;
                const sessions = new Set(list.filter(e => e.payload.session).map(e => e.actor + e.payload.session)).size;
                const reports = list.filter(e => e.kind === 'report.received').length, decisions = list.filter(e => e.kind.startsWith('morning.')).length;
                const say = (k, one) => k ? `${k} ${one}${k === 1 ? '' : 's'}` : '';
                const line = [say(sessions, 'agent session'), say(reports, 'report'), say(decisions, 'Morning decision')].filter(Boolean).join(' · ') || say(list.length, 'event');
                events.record({ source: 'jobs', kind: 'day.summary', workspace: w.id, subject: manual ? `So far today: ${line}` : line, payload: { day, sessions, reports, decisions, events: list.length, partial: manual }, dedupe: manual ? null : `day:${w.id}:${day}` });
                n++;
            }
            const which = manual ? 'today so far' : day === dayKey(now) ? 'today' : day;
            return { summary: n ? `${n} workspace${n === 1 ? '' : 's'} summarised (${which})` : `Nothing happened (${which})` };
        },
    });
    engine.register({
        id: 'session-report', label: 'Session reports', about: 'When a connected agent session ends, its project folder sends a fresh report.', manual: false,
        schedule: () => 'After each connected agent session ends',
        triggers: ['session.end'], wants: e => !!e.workspace && typeof e.payload.folder === 'string',
        run: async ({ input, signal }) => {
            const folder = String(input.payload.folder);
            const link = db.prepare('SELECT * FROM repo_links').all().filter(l => folder === l.path || folder.startsWith(l.path.replace(/\/+$/, '') + '/')).sort((a, b) => b.path.length - a.path.length)[0];
            if (!link) return { summary: 'That folder is not linked to a project' };
            if (db.prepare('SELECT 1 FROM snapshots WHERE repo=? AND created>=?').get(link.path, new Date(Date.now() - 10 * 60000).toISOString())) return { summary: `${link.name} had just reported` };
            await runReporter(link.path, { root, port, source: 'session-end', signal });
            return { summary: `Reported ${link.name}` };
        },
    });
    engine.register({
        id: 'memory-suggestions', label: 'Memory suggestions', about: 'Looks through Claude’s notes and projects’ handoff notes for things worth remembering. Nothing is kept without your yes.',
        schedule: () => 'Every day at 7:00, and when you ask',
        due: (j, t) => dailyDue('07:00', j.last_day, t),
        run: async () => { const r = memories.collect({ notes: memory.allNotes() }); return { summary: `${r.added} new suggestion${r.added === 1 ? '' : 's'}${r.expired ? ` · ${r.expired} expired` : ''}` }; },
    });
    engine.register({
        id: 'weekly-summary', label: 'Weekly summary', about: 'Every Friday evening, a draft in the Library for each workspace: what moved, with a short opening by the local model when there is room.',
        schedule: () => 'Every Friday at 18:00',
        due: (j, t) => t.getDay() === 5 ? dailyDue('18:00', j.last_day, t) : null,
        run: async () => {
            const made = [];
            for (const w of db.prepare("SELECT id FROM workspaces WHERE archived=''").all()) { const r = await ai.weekSummary(w.id); if (r) made.push(r); }
            return { summary: made.length ? `${made.length} draft${made.length === 1 ? '' : 's'} in the Library${made.some(m => m.withModel) ? '' : ' (numbers only; no room for the model)'}` : 'Nothing happened this week' };
        },
    });
    engine.register({
        id: 'skill-proposals', label: 'Skill proposals', about: 'Looks for corrections you made three or more times in 30 days and drafts a skill change with the evidence. Nothing is installed without your tests and your yes.',
        schedule: () => 'Every day at 7:30, and when you ask',
        due: (j, t) => dailyDue('07:30', j.last_day, t),
        run: async () => { let n = 0; for (const w of db.prepare("SELECT id FROM workspaces WHERE archived=''").all()) n += proposals.build(w.id).added; return { summary: n ? `${n} new proposal${n === 1 ? '' : 's'}` : 'No new themes' }; },
    });
    engine.register({
        id: 'knowledge-index', label: 'Project map', about: 'Reads a project’s linked folders (read-only) into the map agents get: modules, screens, notes and how they connect, each with its file and line. Only for workspaces you gave a profile.', manual: false,
        schedule: () => 'When a connected session starts in a project whose map is missing or out of date',
        run: async ({ input }) => {
            const { workspace, project } = input || {};
            if (!workspace || !project || !db.prepare("SELECT 1 FROM grants WHERE workspace=? AND capability='context' AND revoked_at=''").get(workspace)) return { summary: 'Nothing to read' };
            const r = indexProject(workspace, project);
            return { summary: `${r.entities} parts, ${r.relations} links${r.removed ? `, ${r.removed} gone` : ''}${r.parts ? `, ${r.parts} text parts` : ''}` };
        },
    });
    engine.recover();
    const stopEvents = events.onAny(e => engine.onEvent(e));
    registerBriefs(db,engine,dailyDue);
    const engineTimer = watch ? setInterval(() => engine.check(), 15000) : null;
    // The background copy took over the morning check: the separate timer is no longer needed.
    if (watch && byEngine()) morning.dropTimer().then(done => done && audit('studio', 'removed the separate Morning Pull timer', 'local.mystudio.morning-pull', 'the morning check now runs inside Naveen Studio')).catch(() => { });
    scan();

    const workspaceList = () => db.prepare('SELECT id, name, archived FROM workspaces').all().map(w => ({ id: w.id, name: w.name, archived: !!w.archived }));
    app.get('/api/workspaces', (req, res) => res.json(workspaceList()));
    // Hiding keeps everything in the workspace; it only leaves the switcher and All Projects until shown again.
    app.post('/api/workspaces/:id/hidden', (req, res) => {
        const id = store.workspace(req.params.id), hidden = req.body?.hidden === true;
        if (hidden && !workspaceList().some(w => w.id !== id && !w.archived)) return res.status(400).json({ error: 'Keep at least one workspace visible' });
        db.prepare('UPDATE workspaces SET archived=? WHERE id=?').run(hidden ? new Date().toISOString() : '', id);
        store.log(id, hidden ? 'Workspace hidden' : 'Workspace shown again');
        res.json(workspaceList());
    });
    app.post('/api/workspaces', (req, res) => res.json(store.addWorkspace(req.body.name || 'New workspace')));
    app.get('/api/sync', (req, res) => res.json({ ...sync, autoRunning: auto.isRunning() }));
    app.post('/api/sync', (req, res) => {
        if (typeof req.body.paused === 'boolean') sync.paused = req.body.paused;
        if (req.body.interval !== undefined) {
            const interval = Number(req.body.interval);
            if (![10, 30, 60, 300].includes(interval)) return res.status(400).json({ error: 'Invalid scan interval' });
            sync.interval = interval; if (watch) schedule();
        }
        const a = req.body.autoUpdate;
        if (a !== undefined) {
            if (typeof a !== 'object' || a === null) return res.status(400).json({ error: 'Invalid auto-update settings' });
            if (a.enabled !== undefined) autoSettings.enabled = a.enabled === true;
            if (a.time !== undefined) { if (!validTime(a.time)) return res.status(400).json({ error: 'Invalid auto-update time' }); autoSettings.time = a.time; }
        }
        saveConfig();
        if (req.body.refresh) scan(true); // an explicit "Scan now" runs even while paused
        res.json({ ...sync, autoRunning: auto.isRunning() });
    });
    app.post('/api/auto-update/run', async (req, res, next) => {
        try { await engine.start('evening-update', { trigger: 'manual', input: { force: req.body?.force === true } }); res.json(autoSettings.lastResult); } catch (e) { next(e); }
    });
    // Automations (server/jobs.js): every job, its history, pause, run now, and Quiet mode.
    const automations = () => ({ quiet: engine.isQuiet(), jobs: engine.list() });
    app.get('/api/automations', (req, res) => res.json(automations()));
    app.post('/api/automations/quiet', (req, res) => { engine.setQuiet(req.body?.quiet === true); res.json(automations()); });
    app.get('/api/automations/:id/runs', (req, res) => res.json(engine.runs(req.params.id, Number(req.query.limit) || 20)));
    app.post('/api/automations/:id/pause', (req, res, next) => { try { engine.setPaused(req.params.id, req.body?.paused === true); res.json(automations()); } catch (e) { next(e); } });
    app.post('/api/automations/:id/run', (req, res, next) => {
        const job = engine.list().find(j => j.id === req.params.id);
        if (!job) return next(Object.assign(Error('Unknown job'), { status: 404 }));
        if (!job.manual) return next(Object.assign(Error('This job runs only after its event'), { status: 400 }));
        if (engine.isQuiet()) return next(Object.assign(Error('Quiet mode is on'), { status: 409 }));
        if (job.running) return next(Object.assign(Error('Already running'), { status: 409 }));
        engine.start(job.id, { trigger: 'manual' }).catch(() => { });
        audit('you', 'ran a job now', job.label);
        res.json(automations());
    });
    app.get('/api/approvals', (req, res) => res.json(asks.list(String(req.query.workspace || ''))));
    // All Projects: every workspace at once, read-only.
    app.get('/api/all', (req, res) => res.json(all.state(req.query.days)));
    app.get('/api/all/docs', (req, res) => res.json(all.docs()));
    app.get('/api/all/flowcharts', (req, res) => res.json(flows.listAll()));
    app.get('/api/w/:w/projects/:id/flowcharts', (req, res) => res.json(flows.list(req.params.w, req.params.id)));
    // Morning Pull (server/morning-pull.js): today's check, per-folder decisions, and its settings.
    app.get('/api/morning', (req, res) => res.json(morning.status()));
    app.get('/api/morning/summary', (req, res) => res.json(morning.summary()));
    app.post('/api/morning/check', (req, res) => res.json(morning.startCheck()));
    app.post('/api/morning/folders/:id/:action', async (req, res, next) => { try { res.json(await morning.act(req.params.id, req.params.action)); } catch (e) { next(e); } });
    app.post('/api/morning/settings', async (req, res, next) => { try { res.json(await morning.update(req.body || {})); } catch (e) { next(e); } });
    app.get('/api/unlock-summary', (req, res) => res.json({ ...firstUnlock.status(), preview: firstUnlock.text() }));
    app.post('/api/unlock-summary', (req, res, next) => { try { res.json(firstUnlock.update(req.body || {})); } catch (e) { next(e); } });
    app.post('/api/morning/test', async (req, res, next) => { try { res.json(await morning.test()); } catch (e) { next(e); } });
    // Claude's memory notes, read-only.
    app.get('/api/memory', (req, res) => res.json(memory.list()));
    app.get('/api/memory/:folder/:file', (req, res) => res.json(memory.read(req.params.folder, req.params.file)));
    app.get('/api/inbox', (req, res) => res.json(drawer.inbox()));
    app.post('/api/inbox/:id/assign', (req, res) => res.json(fileReport(drawer.assign(req.params.id, String(req.body.workspace || ''), req.body))));
    app.post('/api/inbox/:id/dismiss', (req, res) => { drawer.dismiss(req.params.id); res.json({ ok: true }); });

    app.use('/api/w/:w', (req, res, next) => {
        try { store.workspace(req.params.w); next(); } catch (e) { res.status(404).json({ error: e.message }); }
    });
    app.get('/api/w/:w/state', (req, res) => {
        const w = req.params.w;
        res.json({
            projects: db.prepare('SELECT * FROM projects WHERE workspace=? ORDER BY created DESC').all(w),
            tasks: db.prepare('SELECT * FROM tasks WHERE workspace=? ORDER BY created DESC').all(w),
            links: db.prepare('SELECT * FROM project_documents WHERE workspace=?').all(w),
            documents: db.prepare('SELECT * FROM documents WHERE workspace=? ORDER BY updated DESC').all(w),
            activity: db.prepare("SELECT * FROM activity WHERE workspace=? AND message NOT LIKE 'End-of-day report received%' ORDER BY id DESC LIMIT 80").all(w),
            drawer: drawer.summaries(w),
            repos: drawer.repos(w),
            inbox: drawer.inbox()
        });
    });
    app.post('/api/w/:w/projects', (req, res) => res.json(pm.saveProject(req.params.w, req.body)));
    app.patch('/api/w/:w/projects/:id', (req, res) => res.json(pm.saveProject(req.params.w, req.body, req.params.id)));
    app.get('/api/w/:w/activity', (req, res) => res.json(drawer.activity(req.params.w, req.query.days)));
    // Home (direction A): the day folders, one day's reports for the reader, and Close the day's pick for tomorrow.
    // The pick is an event ("day.pick"), so it also shows in Replay; empty text clears it. Nothing else is changed.
    app.get('/api/w/:w/days', (req, res) => res.json(drawer.days(req.params.w, req.query.n)));
    app.get('/api/w/:w/days/:day', (req, res) => res.json(drawer.day(req.params.w, req.params.day)));
    // Home, daytime (phase 2): one waiting memory a day, and the newest rule an agent learned from the owner's words.
    app.get('/api/w/:w/home/memory', (req, res) => res.json(daily.memoryToday(req.params.w, { more: req.query.more === '1' })));
    app.post('/api/w/:w/home/memory', (req, res) => res.json(daily.answerMemory(req.params.w, String(req.body?.id || ''), String(req.body?.decision || ''))));
    app.get('/api/w/:w/home/rule', (req, res) => res.json({ rule: daily.ruleToday(req.params.w) }));
    app.post('/api/w/:w/home/rule', (req, res) => res.json({ rule: daily.answerRule(req.params.w, String(req.body?.id || ''), String(req.body?.action || ''), String(req.body?.text || '')) }));
    app.post('/api/w/:w/tomorrow', (req, res) => {
        const w = req.params.w, text = String(req.body?.text || '').replace(/\s+/g, ' ').trim().slice(0, 200), day = String(req.body?.day || ''), task = String(req.body?.task || '');
        if (!db.prepare('SELECT 1 FROM workspaces WHERE id=?').get(w)) return res.status(404).json({ error: 'Unknown workspace' });
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return res.status(400).json({ error: 'Expected the day it is for, as YYYY-MM-DD' });
        const known = task && text ? db.prepare('SELECT project FROM tasks WHERE workspace=? AND id=?').get(w, task) : null;
        if (task && text && !known) return res.status(400).json({ error: 'That task is not in this workspace' });
        res.json(events.record({ source: 'studio', kind: 'day.pick', workspace: w, project: known?.project || '', subject: text, payload: text ? { day, ...(known ? { task } : {}) } : { day, cleared: true } }));
    });
    // Memory of one workspace (server/memories.js): kept, archived, waiting; search; keep or drop; remember; export.
    app.get('/api/w/:w/memory', (req, res) => res.json(memories.list(req.params.w, String(req.query.status || 'approved'))));
    app.get('/api/w/:w/memory/summary', (req, res) => res.json(memories.summary(req.params.w)));
    app.get('/api/w/:w/memory/search', (req, res) => res.json(memories.search(req.params.w, String(req.query.q || ''))));
    app.get('/api/w/:w/memory/export', (req, res) => { res.set('Content-Disposition', `attachment; filename="memory-${req.params.w}.json"`); res.json({ exported: new Date().toISOString(), workspace: req.params.w, memory: memories.exportAll(req.params.w) }); });
    app.post('/api/w/:w/memory', (req, res) => res.json(memories.remember(req.params.w, req.body?.text, req.body?.kind || 'fact')));
    app.post('/api/w/:w/memory/decide', (req, res) => res.json({ done: memories.decide(req.params.w, Array.isArray(req.body?.ids) ? req.body.ids : [], req.body?.decision, req.body?.edits || {}), summary: memories.summary(req.params.w) }));
    app.patch('/api/w/:w/memory/:id', (req, res) => res.json(memories.update(req.params.w, req.params.id, req.body || {})));
    app.post('/api/w/:w/memory/:id/delete', (req, res) => { memories.remove(req.params.w, req.params.id); res.json({ ok: true, summary: memories.summary(req.params.w) }); });
    // Skill proposals of one workspace (server/proposals.js): test, approve, install (personal skills only), roll back.
    app.get('/api/w/:w/proposals', (req, res) => res.json(proposals.list(req.params.w, req.query.all !== '1')));
    app.get('/api/w/:w/proposals/summary', (req, res) => res.json(proposals.summary(req.params.w)));
    app.get('/api/w/:w/skills/usage', (req, res) => res.json(proposals.usage(req.params.w)));
    app.get('/api/skill-roots', (req, res) => res.json(proposals.roots().map(r => ({ path: r, label: r.startsWith(home + path.sep) ? '~' + r.slice(home.length) : r }))));
    app.post('/api/w/:w/proposals/:id/test', (req, res) => res.json(proposals.test(req.params.w, req.params.id, Number(req.body?.index), String(req.body?.result || ''), req.body?.note || '')));
    app.post('/api/w/:w/proposals/:id/approve', (req, res) => res.json(proposals.approve(req.params.w, req.params.id)));
    app.post('/api/w/:w/proposals/:id/drop', (req, res) => res.json(proposals.drop(req.params.w, req.params.id)));
    app.post('/api/w/:w/proposals/:id/install', localOnly, (req, res) => res.json(proposals.install(req.params.w, req.params.id, String(req.body?.root || ''))));
    app.post('/api/w/:w/proposals/:id/rollback', localOnly, (req, res) => res.json(proposals.rollback(req.params.w, req.params.id)));
    // The event log of one workspace: newest first, and live as server-sent events (only this workspace's events).
    app.get('/api/w/:w/events', (req, res) => res.json(events.list(req.params.w, { limit: req.query.limit, project: String(req.query.project || ''), since: String(req.query.since || ''), until: String(req.query.until || '') })));
    app.get('/api/w/:w/events/stream', (req, res) => {
        res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.flushHeaders();
        res.write(': connected\n\n');
        const off = events.subscribe(req.params.w, e => res.write(`event: studio\ndata: ${JSON.stringify(e)}\n\n`));
        const ping = setInterval(() => res.write(': ping\n\n'), 25000);
        req.on('close', () => { off(); clearInterval(ping); });
    });
    app.get('/api/w/:w/projects/:id/drawer', (req, res) => res.json(drawer.projectDrawer(req.params.w, req.params.id)));
    app.post('/api/w/:w/projects/:id/links', (req, res) => res.json(drawer.addLink(req.params.w, req.params.id, req.body)));
    app.post('/api/w/:w/projects/:id/links/:link/remove', (req, res) => { drawer.removeLink(req.params.w, req.params.id, req.params.link); res.json({ ok: true }); });
    app.post('/api/w/:w/projects/:id/tasks', (req, res) => res.json(pm.saveTask(req.params.w, req.params.id, req.body)));
    app.patch('/api/w/:w/projects/:id/tasks/:task', (req, res) => res.json(pm.saveTask(req.params.w, req.params.id, req.body, req.params.task)));
    app.post('/api/w/:w/projects/:id/documents/:document', (req, res) => { pm.linkDocument(req.params.w, req.params.id, req.params.document, req.body.linked === true); res.json({ ok: true }); });
    // Read live, read-only: skill folders of this workspace's linked folders, plus the user's ~/.claude.
    app.get('/api/w/:w/skills', (req, res) => res.json(skills.list(req.params.w)));
    // Global skills: Studio's library linked into every linked folder (server/globalskills.js). Changes folders: Mac only.
    app.get('/api/skills/global', (req, res) => res.json(globals.status()));
    app.post('/api/skills/global/sync', localOnly, (req, res) => { const o = globals.sync({ enable: true }); audit('you', 'linked global skills', `${o.skills.length} skills`, `${o.folders.linked} of ${o.folders.total} folders`); res.json(o); });
    app.post('/api/skills/global/unlink', localOnly, (req, res) => res.json(globals.unlinkAll()));
    app.post('/api/w/:w/skills/:id/global', localOnly, (req, res) => { const f = skills.folderOf(req.params.w, req.params.id); if (f.scope === 'global') return res.status(409).json({ error: 'That skill is already global' }); res.json(globals.add(f.real, f.name)); });
    app.post('/api/skills/global/:name/remove', localOnly, (req, res) => res.json(globals.remove(req.params.name)));
    app.get('/api/w/:w/skills/:id/file', (req, res) => res.json(skills.file(req.params.w, req.params.id, String(req.query.path || ''))));
    app.get('/api/w/:w/repo-docs/:id', (req, res) => res.json(drawer.repoDoc(req.params.w, req.params.id)));
    app.post('/api/w/:w/repos/:id/unlink', (req, res) => { drawer.unlink(req.params.w, req.params.id); res.json({ ok: true }); });
    app.get('/api/w/:w/assets/:name', (req, res) => res.sendFile(drawer.asset(req.params.w, req.params.name), { headers: { 'Cache-Control': 'private, max-age=31536000, immutable' } }));
    app.post('/api/w/:w/documents', (req, res) => res.json(store.save(req.params.w, req.body, req.body.approved === true)));
    app.get('/api/w/:w/search', (req, res) => res.json(store.search(req.params.w, String(req.query.q || ''))));
    app.get('/api/w/:w/documents/:id/versions', (req, res) => res.json(db.prepare('SELECT versions.* FROM versions JOIN documents ON documents.id=versions.document WHERE documents.workspace=? AND documents.id=? ORDER BY version DESC').all(req.params.w, req.params.id)));
    app.post('/api/w/:w/documents/:id/favorite', (req, res) => { db.prepare('UPDATE documents SET favorite=1-favorite WHERE id=? AND workspace=?').run(req.params.id, req.params.w); res.json({ ok: true }); });
    // Questions (Studio Agent): an answer from this workspace's sources only, or "I don't know from your studio".
    app.post('/api/w/:w/ask', async (req,res,next)=>{
        try {
            const w=req.params.w, q=String(req.body?.question||'').slice(0,500);
            // Only KAIRO's named shortcuts get the local review; every other question goes to the normal answer below.
            const names=db.prepare('SELECT name FROM projects WHERE workspace=?').all(w).map(p=>p.name);
            if(!shortcut(q,names)) return next();
            const mode=intent(q), saved=/^(?:(?:today|yesterday)(?:['’]s)? )?saved briefs?(?: (?:for )?(?:today|yesterday))?[?.!]*$/i.test(q);
            if(!db.prepare("SELECT 1 FROM workspaces WHERE id=? AND archived=''").get(w)) return res.sendStatus(404);
            const answer=saved ? savedBriefs(db,w,q) : await brief(db,w,mode,q);
            const who=mode==='design'?'lyra':mode==='quality'||mode==='blockers'||/^atlas\b/i.test(q)?'atlas':'kairo';
            res.json({answer,who,localBrief:true,sources:[{kind:'studio',id:'today',title:'Local workspace · '+(mode||'Saved briefs'),excerpt:'Project history, reports and tasks'}]});
        }catch(e){next(e);}
    });
    app.post('/api/w/:w/ask', async (req, res, next) => { try { res.json(await ai.answer(req.params.w, String(req.body?.question || '').slice(0, 1000))); } catch (e) { next(e); } });
    app.get('/api/w/:w/briefing', (req, res) => res.json(ai.briefing(req.params.w)));
    app.post('/api/w/:w/replay/story', async (req, res, next) => { try { res.json(await ai.dayStory(req.params.w, String(req.body?.day || new Date().toISOString()))); } catch (e) { next(e); } });
    // Settings → Local AI: is it there, what is loaded, how the Mac is doing, and on or off per workspace.
    app.get('/api/ai', async (req, res) => res.json({
        model: llm.model, health: await llm.health(), loaded: await llm.loaded(), machine: await machine(),
        workspaces: db.prepare("SELECT id, name FROM workspaces WHERE archived=''").all().map(w => ({ ...w, enabled: ai.enabled(w.id) })),
    }));
    app.post('/api/ai', (req, res, next) => { try { store.workspace(String(req.body?.workspace || '')); ai.setEnabled(req.body.workspace, req.body?.enabled === true); audit('you', req.body?.enabled === true ? 'turned the local model on' : 'turned the local model off', req.body.workspace); res.json({ ok: true }); } catch (e) { next(e); } });
    app.post('/api/ai/unload', async (req, res) => res.json({ ok: await llm.unload() }));
    // Voices: status and settings; the model is downloaded or removed only from the Mac itself; sentences are made in order.
    app.get('/api/voice', async (req, res) => res.json({ ...voice.status(), hearing: hearing.status(), machine: await machine() }));
    app.post('/api/voice', (req, res, next) => { try { audit('you', 'changed voice settings'); res.json(voice.update(req.body || {})); } catch (e) { next(e); } });
    app.post('/api/voice/model', localOnly, (req, res) => res.json(voice.startDownload()));
    app.delete('/api/voice/model', localOnly, (req, res, next) => { try { res.json(voice.removeModel()); } catch (e) { next(e); } });
    app.post('/api/voice/unload', (req, res) => res.json({ ok: voice.unload() }));
    app.post('/api/w/:w/voice/say', (req, res, next) => { try { res.json(voice.say(req.params.w, req.body || {})); } catch (e) { next(e); } });
    app.get('/api/hearing', (req, res) => res.json(hearing.status()));
    app.post('/api/hearing/model', localOnly, (req, res) => res.json(hearing.startDownload()));
    app.delete('/api/hearing/model', localOnly, (req, res, next) => { try { res.json(hearing.removeModel()); } catch (e) { next(e); } });
    // The recording itself: raw 16 kHz mono Float32 samples, at most 20 seconds; the sound is not kept.
    app.post('/api/w/:w/voice/hear', express.raw({ type: 'application/octet-stream', limit: '1400kb' }), async (req, res, next) => { try { res.json(await hearing.hear(req.params.w, req.body)); } catch (e) { next(e); } });
    app.post('/api/w/:w/voice/stop', (req, res) => res.json(voice.stop(req.params.w, Array.isArray(req.body?.ids) ? req.body.ids.slice(0, 200).map(String) : [])));
    app.get('/api/w/:w/voice/audio/:id', async (req, res, next) => { try { res.type('audio/wav').sendFile(await voice.audio(req.params.w, req.params.id)); } catch (e) { next(e); } });
    app.get('/api/backups', (req, res) => res.json({ backups: listBackups(root), canRestore: core.managed, last: lastRestore(root) }));
    function localOnly(req, res, next) { return res.locals.remote ? res.status(403).json({ error: 'Only on the Mac itself' }) : next(); }
    // One-click restore: check the backup, leave a request, restart; the new process restores before opening the database.
    app.post('/api/backups/:name/restore', localOnly, (req, res, next) => {
        if (!core.managed) return res.status(409).json({ error: 'Restoring from here needs Start at login, so Naveen Studio can restart itself. Or stop Naveen Studio and run node bin/studio-restore.mjs.' });
        try { requestRestore(root, req.params.name); audit('you', 'asked to restore a backup', req.params.name); } catch (e) { return next(e); }
        res.json({ ok: true, restarting: true });
        setTimeout(quit, 300);
    });
    // Start at login (LaunchAgent local.mystudio.core).
    const serviceStatus = () => ({ installed: core.installed(), managed: core.managed });
    app.get('/api/service', (req, res) => res.json(serviceStatus()));
    app.post('/api/service', localOnly, async (req, res, next) => {
        try {
            if (req.body?.enabled === true) { if (!core.installed()) { await core.install(); audit('you', 'turned Start at login on', 'local.mystudio.core'); } return res.json(serviceStatus()); }
            if (req.body?.enabled === false) {
                const self = core.managed;
                // The separate timer takes the morning check back before the background copy stops.
                await morning.fallbackTimer().catch(() => { });
                audit('you', 'turned Start at login off', 'local.mystudio.core');
                res.json({ installed: false, managed: self, stopping: self });
                return void setTimeout(() => core.uninstall().catch(() => { }), self ? 300 : 0);
            }
            res.status(400).json({ error: 'Say enabled: true or false' });
        } catch (e) { next(e); }
    });
    app.post('/api/service/restart', localOnly, (req, res) => {
        if (!core.managed) return res.status(409).json({ error: 'Naveen Studio is not running from Start at login' });
        res.json({ ok: true, restarting: true });
        setTimeout(() => core.restart().catch(quit), 300);
    });
    // Claude Code and Codex: which are on this Mac, which are connected; connecting adds Naveen Studio's hook entries.
    const withGrants = o => ({ ...o, sources: o.sources.map(s => ({ ...s, grants: s.connected ? [...new Set(knowledge.grantsOf(s.source).map(g => g.workspace))] : [] })) });
    app.get('/api/sources', (req, res) => res.json(withGrants(sources.overview())));
    // The owner's yes per profile and workspace: that profile's sessions get this workspace's knowledge and may report back.
    app.post('/api/sources/:id/grants', localOnly, (req, res) => {
        const w = store.workspace(String(req.body?.workspace || '')), on = req.body?.on === true;
        const o = sources.overview(), s = o.sources.find(x => x.source === req.params.id && x.connected);
        if (!s) return res.status(404).json({ error: 'Connect the profile first' });
        if (on) knowledge.grant(s.source, w); else knowledge.revoke(s.source, w);
        audit('you', on ? 'gave a profile a workspace’s knowledge' : 'took a workspace’s knowledge back', s.label, w, w);
        res.json(withGrants(sources.overview()));
    });
    app.post('/api/sources/:id/connect', localOnly, (req, res, next) => { try { const o = sources.connect(req.params.id); audit('you', 'connected a source', o.sources.find(s => s.id === req.params.id)?.label || req.params.id, 'hook entry added to its settings'); res.json(o); } catch (e) { next(e); } });
    app.post('/api/sources/:id/disconnect', localOnly, (req, res, next) => { try { const o = sources.disconnect(req.params.id); audit('you', 'disconnected a source', req.params.id, 'hook entry removed'); res.json(o); } catch (e) { next(e); } });
    app.post('/api/backup', (req, res, next) => {
        const target = path.join(root, 'backups', `studio-${Date.now()}`);
        try {
            fs.mkdirSync(target, { recursive: true });
            fs.cpSync(path.join(root, 'workspaces'), path.join(target, 'workspaces'), { recursive: true });
            db.backup(path.join(target, 'studio.sqlite')).then(() => res.json({ path: target })).catch(next);
        } catch (e) { next(e); }
    });
    app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
    // The built app (npm run build) is served from the same address, so http://127.0.0.1:<port>/ works
    // without the Vite dev server. Any other path falls back to the app so reloads never 404.
    const dist = path.join(codeRoot, 'dist');
    // Phase 9: the app page may load only its own scripts, styles, fonts, pictures and data, plus the one inline
    // script in index.html (it sets dark or light before the first paint), allowed by its hash.
    let policy = { at: -1, value: '' };
    const pagePolicy = index => {
        const at = fs.statSync(index).mtimeMs;
        if (policy.at !== at) {
            const html = fs.readFileSync(index, 'utf8');
            const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => `'sha256-${crypto.createHash('sha256').update(m[1]).digest('base64')}'`);
            policy = { at, value: ["default-src 'self'", `script-src 'self' ${inline.join(' ')}`.trim(), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:", "connect-src 'self'", "frame-src 'self'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'"].join('; ') };
        }
        return policy.value;
    };
    // Phone visits take a long road (Tailscale Funnel enters in Paris), so the app's code and styles go out compressed
    // (Brotli or gzip, made once per build and kept in memory), and everything in /assets/ is kept by the browser for a
    // year: Vite puts a content hash in every name there, so a new build always has new names.
    const yearly = 'public, max-age=31536000, immutable';
    const packed = new Map(); // name → { at, br, gzip } (promises)
    app.get(/^\/assets\/[\w.-]+\.(?:js|css)$/, (req, res, next) => {
        const accepts = String(req.headers['accept-encoding'] || '');
        const encoding = /\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : '';
        const name = path.basename(req.path), file = path.join(dist, 'assets', name);
        let at;
        try { at = fs.statSync(file).mtimeMs; } catch { return next(); }
        if (!encoding) return next();
        let entry = packed.get(name);
        if (!entry || entry.at !== at) { entry = { at }; packed.set(name, entry); }
        entry[encoding] ||= fs.promises.readFile(file).then(raw => new Promise((resolve, reject) => encoding === 'br'
            ? zlib.brotliCompress(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }, (e, b) => e ? reject(e) : resolve(b))
            : zlib.gzip(raw, { level: 9 }, (e, b) => e ? reject(e) : resolve(b))));
        entry[encoding].then(body => {
            res.set({ 'Content-Encoding': encoding, 'Vary': 'Accept-Encoding', 'Cache-Control': yearly, 'X-Content-Type-Options': 'nosniff', 'Content-Length': String(body.length) })
                .type(path.extname(name));
            res.end(req.method === 'HEAD' ? undefined : body);
        }, () => { packed.delete(name); next(); });
    });
    app.use(express.static(dist, { index: false, maxAge: '1h', setHeaders: (res, file) => res.set({ 'X-Content-Type-Options': 'nosniff', ...(path.basename(path.dirname(file)) === 'assets' ? { 'Cache-Control': yearly } : {}) }) }));
    app.get('*', (req, res) => {
        const index = path.join(dist, 'index.html');
        if (!fs.existsSync(index)) return res.status(503).type('text').send('Naveen Studio has not been built yet. Run "npm run build", or use Start Naveen Studio.command.');
        res.set({ 'Cache-Control': 'no-cache', 'Content-Security-Policy': pagePolicy(index), 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'Cross-Origin-Opener-Policy': 'same-origin', 'Permissions-Policy': 'camera=(), microphone=(self), geolocation=()' }).sendFile(index);
    });
    app.use((err, req, res, next) => res.status(err.status || 400).json({ error: err.message, ...(err.wait !== undefined ? { wait: err.wait } : {}), ...(err.locked ? { locked: true } : {}) }));

    function stop() {
        voice.close();
        hearing.close();
        clearInterval(timer);
        clearInterval(engineTimer);
        engine.stop();
        stopEvents();
        watcher?.close();
        db.close();
    }
    return { app, store, drawer, key, stop, engine };
}
