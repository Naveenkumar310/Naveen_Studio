#!/usr/bin/env node
// Claude Code hook and Codex notify program → one Naveen Studio event (docs/INTEGRATIONS.md §3).
// Sends session details only (decision D3): what happened, the session id, the folder, and the tool or skill
// name. Never prompt text, tool input or output. At session start it also prints the project's context for Claude
// Code (only in the connected profile, only for a workspace the owner gave it). It always exits 0 and stops within
// 1.5 seconds (3 at session start), so it can never block the agent; when Naveen Studio does not answer, the event is saved in system/outbox/events/ instead.
//   claude:  node studio-hook.mjs claude <source> --root <dir> --port <n> [--profile <dir>]   (the hook's JSON on stdin)
//            With --profile it does nothing unless the session runs in that Claude profile (CLAUDE_CONFIG_DIR, or
//            ~/.claude when unset): every profile reads the same shared settings file (server/sources.js).
//            With --account <id> it does nothing unless that Claude account is signed in where the session runs.
//   codex:   node studio-hook.mjs codex <source> --root <dir> --port <n> <json>   (Codex adds the JSON)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const quit = () => process.exit(0);
// Every hook stops within 1.5 s; the one at session start that hands over context may take up to 3 s (Claude Code
// allows 5), once per session, so a slow start under memory pressure does not lose the context.
let deadline = setTimeout(quit, 1500); deadline.unref();
process.on('uncaughtException', quit);
process.on('unhandledRejection', quit);

const argv = process.argv.slice(2);
const [agent, source] = argv;
const option = name => { const i = argv.indexOf(name); return i > 1 ? argv[i + 1] : undefined; };
const root = option('--root') || process.env.STUDIO_DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(option('--port') || process.env.STUDIO_PORT || 4310);
const text = v => typeof v === 'string' ? v : '';

const CLAUDE = { SessionStart: 'session.start', SessionEnd: 'session.end', Stop: 'turn.end', PostToolUse: 'tool.used' };
function pick(raw) {
    const at = new Date().toISOString();
    if (agent === 'claude') {
        const kind = CLAUDE[text(raw.hook_event_name)];
        if (!kind) return null;
        const e = { kind, at, folder: text(raw.cwd), session: text(raw.session_id) };
        if (kind === 'session.start') e.reason = text(raw.source);
        if (kind === 'session.end') e.reason = text(raw.reason);
        if (kind === 'tool.used') { e.tool = text(raw.tool_name); if (e.tool === 'Skill') e.skill = text(raw.tool_input?.skill); }
        return e;
    }
    if (agent === 'codex') {
        if (text(raw.type) !== 'agent-turn-complete') return null;
        return { kind: 'turn.end', at, folder: text(raw.cwd), session: text(raw['thread-id'] || raw.thread_id || raw['turn-id'] || raw.turn_id) };
    }
    return null;
}

async function stdin() {
    if (process.stdin.isTTY) return '';
    let s = '';
    for await (const chunk of process.stdin) { s += chunk; if (s.length > 1_000_000) break; }
    return s;
}

if (!/^[\w-]{1,40}$/.test(source || '')) quit();
const profile = option('--profile'), account = option('--account');
const trim = p => String(p).replace(/\/+$/, '');
if (profile && trim(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) !== trim(profile)) quit();
// --account: act only while that Claude account is signed in where this session runs (server/sources.js).
const signedIn = () => {
    const dir = process.env.CLAUDE_CONFIG_DIR;
    try { return String(JSON.parse(fs.readFileSync(dir ? path.join(dir, '.claude.json') : path.join(os.homedir(), '.claude.json'), 'utf8'))?.oauthAccount?.accountUuid || ''); } catch { return ''; }
};
if (account !== undefined && (!account || signedIn() !== account)) quit();
let raw = {};
try { raw = JSON.parse(agent === 'codex' ? argv.at(-1) : (await stdin()) || '{}'); } catch { quit(); }
const event = pick(raw || {});
if (!event) quit();
let key = '';
try { key = fs.readFileSync(path.join(root, 'system/configurations/sources', source + '.key'), 'utf8').trim(); } catch { quit(); }   // disconnected

// At session start in a chosen profile, also ask for the project's context (only for a workspace the owner gave this
// profile) and hand it to Claude Code as additionalContext. Nothing is printed when there is none.
const wantsContext = agent === 'claude' && (profile || account) && event.kind === 'session.start' && event.folder;
if (wantsContext) { clearTimeout(deadline); deadline = setTimeout(quit, 3000); deadline.unref(); }
const contextReq = wantsContext
    ? fetch(`http://127.0.0.1:${port}/api/agent/context`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify({ folder: event.folder }), signal: AbortSignal.timeout(2500),
    }).then(r => r.ok ? r.json() : null).catch(() => null)
    : Promise.resolve(null);
// A pipe on macOS may be written asynchronously, so exit only once the text is out.
const say = c => new Promise(done => c?.ok && c.text ? process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: c.text } }), () => done()) : done());
try {
    const r = await fetch(`http://127.0.0.1:${port}/api/events`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(event), signal: AbortSignal.timeout(400),
    });
    if (r.status < 500) { await say(await contextReq); quit(); }   // stored, or refused for good (a key that no longer counts)
} catch { }
await say(await contextReq);
try {
    const dir = path.join(root, 'system/outbox/events');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, `${Date.now()}-${process.pid}.json`), JSON.stringify({ source, event }), { mode: 0o600 });
} catch { }
quit();
