import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { cleanAgentEvent } from './events.js';

// Claude Code profiles and Codex on this Mac, and connecting them (docs/INTEGRATIONS.md §3). Connecting is the
// owner's choice, one profile at a time, in Settings. It adds Naveen Studio's own hook entries next to whatever is
// already there (a backup of the file is kept while connected) and gives that source its own key. Disconnecting
// removes exactly those entries; when nothing else changed meanwhile, the file is put back byte for byte.
// Naveen Studio never reads transcripts, session files, logs or credentials of either tool.
//
// Where Claude Code hooks go (found 7 Dec 2026, docs/AUDIT_2026-12-07_INTELLIGENCE.md): on this Mac Claude Code
// runs hooks only from the shared ~/.claude/settings.json, also in sessions started with CLAUDE_CONFIG_DIR set to
// another profile; hooks in a profile's own settings.json never ran. So every connected profile gets its entries in
// the shared file, each wrapped in a check of CLAUDE_CONFIG_DIR: in any other profile the shell skips it before
// Node even starts, and the hook checks the profile again itself (--profile). Entries an earlier version wrote into
// a profile's own file are taken out (that file goes back byte for byte) when the profile is connected or removed.
//
// Accounts, not folders (found 8 Dec 2026): chats in VS Code run from ~/.claude with no CLAUDE_CONFIG_DIR at all, and
// the profile switcher on this Mac only changes which account is signed in there (it mirrors transcripts into every
// ~/.claude-* folder). So a folder says nothing about whose session it is. Connecting a Claude folder now records the
// account signed in there at that moment, and the hook acts only while that account is signed in where the session
// runs (.claude.json in CLAUDE_CONFIG_DIR, else in the home folder): a fast text match in the shell, then an exact
// check in the hook (--account). Only oauthAccount's id and email name are read from that file, never anything else.
// A folder with no account (or a source connected before this) keeps the folder check.

const HOOK_SCRIPT = 'studio-hook.mjs';
const hashOf = s => crypto.createHash('sha256').update(s).digest('hex');
const shown = (full, home) => full.startsWith(home + path.sep) ? '~' + full.slice(home.length) : full;
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const quote = s => '"' + String(s).replace(/(["\\$`])/g, '\\$1') + '"';

/** The Claude account signed in for a Claude folder: its id and the name part of its email, or null. */
export function signedIn(dir, home = os.homedir()) {
    const file = dir.replace(/\/+$/, '') === path.join(home, '.claude') ? path.join(home, '.claude.json') : path.join(dir, '.claude.json');
    try {
        const a = JSON.parse(fs.readFileSync(file, 'utf8'))?.oauthAccount;
        const account = String(a?.accountUuid || '');
        if (!/^[0-9a-f][0-9a-f-]{7,63}$/i.test(account)) return null;
        return { account, who: String(a.emailAddress || '').split('@')[0].replace(/[^\w.+-]/g, '').slice(0, 40) };
    } catch { return null; }
}

/** Claude Code configuration folders (the default and any profile folders) and Codex, found on this Mac. */
export function findSources(home = os.homedir()) {
    const found = [];
    const claude = dir => { if (isDir(dir) && ['settings.json', 'projects', 'skills'].some(f => fs.existsSync(path.join(dir, f)))) found.push({ kind: 'claude-profile', location: dir, ...(signedIn(dir, home) || {}) }); };
    claude(path.join(home, '.claude'));
    let names = [];
    try { names = fs.readdirSync(home); } catch { }
    for (const n of names.sort()) if (/^\.claude-[\w.-]+$/.test(n)) claude(path.join(home, n));
    claude(path.join(home, 'Library/Application Support/Claude Profiles'));
    if (isDir(path.join(home, '.codex'))) found.push({ kind: 'codex', location: path.join(home, '.codex') });
    return found.map(s => ({ ...s, id: hashOf(s.kind + '\0' + s.location).slice(0, 12), label: shown(s.location, home) }));
}

function writeAtomic(file, text) {
    const mode = fs.existsSync(file) ? fs.statSync(file).mode & 0o777 : 0o600;
    const tmp = `${file}.my-studio-${process.pid}.tmp`;
    fs.writeFileSync(tmp, text, { mode });
    fs.renameSync(tmp, file);
}

/** Claude Code hooks in one profile's settings.json. */
export function claudeHooks(settingsFile, command, marker) {
    const backup = settingsFile + '.before-my-studio';
    const EVENTS = { SessionStart: null, SessionEnd: null, Stop: null, PostToolUse: '*' };
    const read = () => {
        if (!fs.existsSync(settingsFile)) return { text: null, data: {} };
        const text = fs.readFileSync(settingsFile, 'utf8');
        try { const data = JSON.parse(text || '{}'); if (data && typeof data === 'object' && !Array.isArray(data)) return { text, data }; } catch { }
        throw Object.assign(Error('This profile’s settings.json is not plain JSON, so Naveen Studio leaves it alone'), { status: 409 });
    };
    const ours = h => typeof h?.command === 'string' && h.command.includes(HOOK_SCRIPT) && h.command.includes(marker);
    const anyStudio = data => Object.values(data?.hooks || {}).flat().some(g => (g?.hooks || []).some(h => typeof h?.command === 'string' && h.command.includes(HOOK_SCRIPT)));
    const strip = data => {
        const out = structuredClone(data);
        if (!out.hooks || typeof out.hooks !== 'object') return out;
        for (const [event, groups] of Object.entries(out.hooks)) {
            if (!Array.isArray(groups)) continue;
            const kept = groups.map(g => Array.isArray(g?.hooks) ? { ...g, hooks: g.hooks.filter(h => !ours(h)) } : g).filter(g => !Array.isArray(g?.hooks) || g.hooks.length);
            if (kept.length) out.hooks[event] = kept; else delete out.hooks[event];
        }
        return out;
    };
    return {
        installed: () => { try { return Object.values(read().data.hooks || {}).flat().some(g => (g?.hooks || []).some(ours)); } catch { return false; } },
        install() {
            const { text, data } = read();
            if (!fs.existsSync(backup)) fs.writeFileSync(backup, text === null ? '' : text, { mode: 0o600 });
            const next = strip(data);
            next.hooks = next.hooks && typeof next.hooks === 'object' ? next.hooks : {};
            for (const [event, matcher] of Object.entries(EVENTS)) {
                const entry = { type: 'command', command, timeout: 5 };
                (next.hooks[event] ||= []).push(matcher === null ? { hooks: [entry] } : { matcher, hooks: [entry] });
            }
            fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
            writeAtomic(settingsFile, JSON.stringify(next, null, 2) + '\n');
        },
        uninstall() {
            const { text, data } = read();
            if (text === null) { fs.rmSync(backup, { force: true }); return; }
            const next = strip(data);
            if (next.hooks && !Object.keys(next.hooks).length) delete next.hooks;
            // Another connected profile still has entries in this (shared) file: take out only ours, keep the backup.
            if (anyStudio(next)) { if (!isDeepStrictEqual(next, data)) writeAtomic(settingsFile, JSON.stringify(next, null, 2) + '\n'); return; }
            const before = fs.existsSync(backup) ? fs.readFileSync(backup, 'utf8') : null;
            let original;
            try { original = before === null ? undefined : before === '' ? null : JSON.parse(before); } catch { original = undefined; }
            if (original === null && !Object.keys(next).length) fs.rmSync(settingsFile);   // the file did not exist before
            else if (original !== undefined && original !== null && isDeepStrictEqual(next, original)) writeAtomic(settingsFile, before);
            else writeAtomic(settingsFile, JSON.stringify(next, null, 2) + '\n');
            fs.rmSync(backup, { force: true });
        }
    };
}

/** Codex's notify program in config.toml (one top-level line, with a marker line above it). */
export function codexNotify(configFile, args, marker) {
    const backup = configFile + '.before-my-studio';
    const NOTE = '# Added by Naveen Studio (Settings → Claude Code and Codex); remove it there.';
    const OLD_NOTE = '# Added by My Studio (Settings → Claude Code and Codex); remove it there.'; // written before the rename
    const line = `notify = [${args.map(a => JSON.stringify(String(a))).join(', ')}]`;
    const read = () => fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : null;
    const ourLine = l => /^\s*notify\s*=/.test(l) && l.includes(HOOK_SCRIPT) && l.includes(marker);
    return {
        installed: () => (read() || '').split('\n').some(ourLine),
        install() {
            const text = read();
            const lines = (text || '').split('\n');
            if (lines.some(ourLine)) return;
            if (lines.some(l => /^\s*notify\s*=/.test(l))) throw Object.assign(Error('Codex already runs another notify program, so Naveen Studio leaves its settings alone'), { status: 409 });
            if (!fs.existsSync(backup)) fs.writeFileSync(backup, text === null ? '' : text, { mode: 0o600 });
            fs.mkdirSync(path.dirname(configFile), { recursive: true });
            // Top-level keys must come before any [table], so the line goes first.
            writeAtomic(configFile, `${NOTE}\n${line}\n${text || ''}`);
        },
        uninstall() {
            const text = read();
            if (text === null) { fs.rmSync(backup, { force: true }); return; }
            const lines = text.split('\n'), out = [];
            for (let i = 0; i < lines.length; i++) {
                if ((lines[i] === NOTE || lines[i] === OLD_NOTE) && ourLine(lines[i + 1] || '')) { i++; continue; }
                if (ourLine(lines[i])) continue;
                out.push(lines[i]);
            }
            const next = out.join('\n'), before = fs.existsSync(backup) ? fs.readFileSync(backup, 'utf8') : null;
            if (before === '' && !next.trim()) fs.rmSync(configFile);
            else writeAtomic(configFile, next);
            fs.rmSync(backup, { force: true });
        }
    };
}

export function sourcesManagement({ db, root, codeRoot, port = 4310, home = os.homedir(), node = process.execPath, events, now = () => new Date() }) {
    const keys = path.join(root, 'system/configurations/sources');
    const spool = path.join(root, 'system/outbox/events');
    const script = path.join(codeRoot, 'bin', HOOK_SCRIPT);
    const keyFile = id => path.join(keys, id + '.key');
    const marker = id => ` ${id} `;

    const rows = () => db.prepare('SELECT * FROM sources ORDER BY granted_at').all();
    const active = () => rows().filter(r => r.status === 'active');
    let tokens = new Map();
    const loadTokens = () => {
        tokens = new Map();
        for (const s of active()) { try { tokens.set(fs.readFileSync(keyFile(s.id), 'utf8').trim(), s); } catch { } }
    };
    loadTokens();

    const hookArgs = id => [node, script, null, id, '--root', root, '--port', String(port)];
    const shared = path.join(home, '.claude', 'settings.json');
    /** The hook entry for one profile: run only when the session's CLAUDE_CONFIG_DIR is that profile. */
    const guarded = (location, inner) => {
        const loc = location.replace(/\/+$/, ''), isDefault = loc === path.join(home, '.claude');
        const patterns = [...(isDefault ? ["''"] : []), quote(loc), quote(loc + '/')];
        return `case "$CLAUDE_CONFIG_DIR" in ${patterns.join('|')}) exec ${inner} ;; esac`;
    };
    /** The hook entry for one account: run only while that account is signed in where the session runs. An `if`
     *  (not `&&`) so a skipped hook still exits 0, which Claude Code shows as no error. */
    const accountGuarded = (account, inner) => `if grep -qsF -- ${quote(account)} "\${CLAUDE_CONFIG_DIR:-$HOME}/.claude.json"; then exec ${inner}; fi`;
    const claudeCommand = s => {
        const [n, sc, , id, ...rest] = hookArgs(s.id);
        const base = [quote(n), quote(sc), 'claude', id, ...rest.map((a, i) => i % 2 ? quote(a) : a)];
        if (s.account) return accountGuarded(s.account, [...base, '--account', quote(s.account)].join(' ')) + ' ';
        return guarded(s.location, [...base, '--profile', quote(s.location.replace(/\/+$/, ''))].join(' ')) + ' ';
    };
    /** Entries an earlier version wrote into the profile's own settings.json, where Claude Code never ran them. */
    const legacyFor = s => path.join(s.location, 'settings.json') === shared ? null : claudeHooks(path.join(s.location, 'settings.json'), '', marker(s.id));
    const adapterFor = s => {
        if (s.kind === 'claude-profile') {
            const hooks = claudeHooks(shared, claudeCommand(s), marker(s.id)), legacy = legacyFor(s);
            const tidyLegacy = () => { if (legacy && fs.existsSync(path.join(s.location, 'settings.json')) && legacy.installed()) legacy.uninstall(); };
            return {
                installed: () => hooks.installed(),
                install() { hooks.install(); tidyLegacy(); },
                uninstall() { hooks.uninstall(); tidyLegacy(); },
                relocate() { if (!hooks.installed()) hooks.install(); tidyLegacy(); },
            };
        }
        if (s.kind === 'codex') {
            const args = hookArgs(s.id); args[2] = 'codex';   // Codex adds its JSON as the last argument
            return codexNotify(path.join(s.location, 'config.toml'), args, s.id);
        }
        throw Error('Unknown source kind');
    };

    function overview() {
        const found = findSources(home), byLocation = new Map(rows().map(r => [r.kind + '\0' + r.location, r]));
        const list = found.map(c => {
            const r = byLocation.get(c.kind + '\0' + c.location);
            const connected = r?.status === 'active';
            // who: the account a connected source acts for, else the one signed in there now (shown next to the folder).
            const who = connected && r.account ? r.account_name : c.who || '';
            return { id: c.id, kind: c.kind, label: c.label, who, forAccount: !!(connected && r.account), connected, source: connected ? r.id : '', lastEvent: connected ? r.last_event_at : '', hooked: connected ? adapterFor(r).installed() : false };
        });
        return { sources: list, unfiled: events.unfiled() };
    }

    function connect(candidateId) {
        const c = findSources(home).find(x => x.id === candidateId);
        if (!c) throw Object.assign(Error('That profile is no longer on this Mac'), { status: 404 });
        let r = db.prepare('SELECT * FROM sources WHERE kind=? AND location=?').get(c.kind, c.location);
        if (r?.status === 'active') return overview();
        const id = r?.id || 'src' + crypto.randomBytes(6).toString('hex');
        fs.mkdirSync(keys, { recursive: true, mode: 0o700 });
        fs.writeFileSync(keyFile(id), crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
        const at = now().toISOString(), account = c.account || '', name = account ? c.who || '' : '';
        if (r) db.prepare("UPDATE sources SET status='active', granted_at=?, revoked_at='', account=?, account_name=? WHERE id=?").run(at, account, name, id);
        else db.prepare('INSERT INTO sources(id, kind, label, location, status, granted_at, account, account_name) VALUES(?,?,?,?,?,?,?,?)').run(id, c.kind, c.label, c.location, 'active', at, account, name);
        r = db.prepare('SELECT * FROM sources WHERE id=?').get(id);
        try { adapterFor(r).install(); }
        catch (e) { db.prepare("UPDATE sources SET status='revoked', revoked_at=? WHERE id=?").run(at, id); fs.rmSync(keyFile(id), { force: true }); loadTokens(); throw e; }
        loadTokens();
        return overview();
    }

    /** For a profile connected before the shared-file finding: move its entries to where Claude Code runs them. */
    function relocate(id) {
        const r = db.prepare("SELECT * FROM sources WHERE id=? AND status='active' AND kind='claude-profile'").get(String(id));
        if (!r) throw Object.assign(Error('Unknown source'), { status: 404 });
        adapterFor(r).relocate();
        return overview();
    }

    function disconnect(id) {
        const r = db.prepare('SELECT * FROM sources WHERE id=?').get(String(id));
        if (!r) throw Object.assign(Error('Unknown source'), { status: 404 });
        if (fs.existsSync(r.location)) adapterFor(r).uninstall();
        db.prepare("UPDATE sources SET status='revoked', revoked_at=? WHERE id=?").run(now().toISOString(), r.id);
        fs.rmSync(keyFile(r.id), { force: true });
        loadTokens();
        return overview();
    }

    /** The active source a key belongs to, compared in constant time. */
    function byToken(given) {
        const g = Buffer.from(String(given || ''));
        for (const [token, s] of tokens) {
            const t = Buffer.from(token);
            if (g.length === t.length && crypto.timingSafeEqual(g, t)) return s;
        }
        return null;
    }

    /** One event from a hook. */
    function receive(source, raw) {
        const clean = cleanAgentEvent(raw, now());
        const event = events.record({ source: source.id, actor: source.kind === 'codex' ? 'codex' : 'claude-code', kind: clean.kind, at: clean.at, folder: clean.folder, payload: clean.payload });
        db.prepare('UPDATE sources SET last_event_at=? WHERE id=?').run(event.at, source.id);
        return event;
    }

    /** Events a hook saved while Naveen Studio was not answering. */
    function importSpool() {
        let files = [];
        try { files = fs.readdirSync(spool).filter(f => f.endsWith('.json')); } catch { return 0; }
        let n = 0;
        for (const f of files) {
            const full = path.join(spool, f);
            try {
                const { source, event } = JSON.parse(fs.readFileSync(full, 'utf8'));
                const s = active().find(x => x.id === source);
                if (s) { receive(s, event); n++; }
                fs.rmSync(full);
            } catch { fs.renameSync(full, full + '.rejected'); }
        }
        return n;
    }

    /** Claude folders whose memory and skills are read: the default one, plus every connected profile. */
    function claudeDirs(defaultDir) {
        const dirs = [defaultDir];
        for (const s of active()) if (s.kind === 'claude-profile' && !dirs.includes(s.location)) dirs.push(s.location);
        return dirs;
    }

    return { overview, connect, disconnect, relocate, byToken, receive, importSpool, claudeDirs };
}
