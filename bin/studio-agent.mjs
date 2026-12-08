#!/usr/bin/env node
// What a connected agent session tells Naveen Studio, and asks it (docs/AUDIT_2026-12-07_INTELLIGENCE.md §6).
// The session-start context gives the exact command line, with this profile's source id. It works only on this Mac,
// with that source's key, in the profile or for the account it was connected for, and for a workspace the owner gave it.
//
//   studio-agent.mjs --source <id> learn --words "<owner's exact words>" [--rule "<one line>"] [--kind correction|approval|rejection|preference|method]
//                                        [--scope screen|module|device|temporary|project|workspace|personal] [--ref <name>] [--why "<reason>"]
//   studio-agent.mjs --source <id> checkpoint --summary "<what was done>" [--done "<item>"]… [--next "<step>"]… [--question "<open question>"]…
//   studio-agent.mjs --source <id> context [--task "<what you are about to do>"]
//   studio-agent.mjs --source <id> search "<words>"
//   studio-agent.mjs --source <id> relate --from "<part>" --to "<part>" --kind uses|calls|reads|writes|depends_on|implements|affects --evidence "<file:line>" [--quote "<the line>"]
// Options for every command: --folder <dir> (default: the current folder), --root <Naveen Studio data>, --port <n>.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const many = name => argv.flatMap((a, i) => a === name && argv[i + 1] !== undefined ? [argv[i + 1]] : []);
const one = name => many(name)[0];
const flags = new Set(['--source', '--root', '--port', '--folder', '--profile', '--account', '--words', '--rule', '--kind', '--scope', '--ref', '--why', '--summary', '--done', '--next', '--question', '--task', '--from', '--to', '--evidence', '--quote', '--session']);
const positional = argv.filter((a, i) => !flags.has(a) && !flags.has(argv[i - 1]));
const [command, ...rest] = positional;
const out = (text, code = 0) => { process.stdout.write(text.endsWith('\n') ? text : text + '\n'); process.exit(code); };

const source = one('--source') || '';
const root = one('--root') || process.env.STUDIO_DATA_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(one('--port') || process.env.STUDIO_PORT || 4310);
const folder = path.resolve(one('--folder') || process.cwd());
if (!/^[\w-]{1,40}$/.test(source)) out('Naveen Studio: give --source <id> (it is in the context at the top of this session).', 2);
let key = '';
try { key = fs.readFileSync(path.join(root, 'system/configurations/sources', source + '.key'), 'utf8').trim(); } catch { out('Naveen Studio: this profile is not connected (no key on this Mac).', 2); }
const profile = one('--profile');
const trim = p => String(p).replace(/\/+$/, '');
if (profile && trim(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude')) !== trim(profile)) out('Naveen Studio: not available in this profile.', 2);
// --account: only while that Claude account is signed in where this session runs (server/sources.js).
const account = one('--account');
const signedIn = () => {
    const dir = process.env.CLAUDE_CONFIG_DIR;
    try { return String(JSON.parse(fs.readFileSync(dir ? path.join(dir, '.claude.json') : path.join(os.homedir(), '.claude.json'), 'utf8'))?.oauthAccount?.accountUuid || ''); } catch { return ''; }
};
if (account !== undefined && signedIn() !== account) out('Naveen Studio: not available for the account signed in now.', 2);

const call = async (route, body) => {
    try {
        const r = await fetch(`http://127.0.0.1:${port}/api/agent/${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: JSON.stringify({ folder, session: one('--session') || '', ...body }), signal: AbortSignal.timeout(5000) });
        const data = await r.json().catch(() => ({}));
        if (!r.ok) out(`Naveen Studio: ${data.error || `refused (${r.status})`}`, 1);
        return data;
    } catch { out('Naveen Studio is not answering on this Mac right now; nothing was saved.', 1); }
};

if (command === 'learn') {
    const r = await call('learn', { words: one('--words'), rule: one('--rule'), kind: one('--kind') || 'correction', scope: one('--scope') || '', ref: one('--ref') || '', why: one('--why') || '' });
    out(`Naveen Studio: ${r.status === 'repeat' ? 'already known here (counted as a repeat)' : r.status === 'active' ? 'saved and active' : 'saved; waits for the owner'} · scope ${r.scope?.level}${r.scope?.ref ? ` (${r.scope.ref})` : ''}. ${r.note || ''}`);
} else if (command === 'checkpoint') {
    await call('checkpoint', { summary: one('--summary'), done: many('--done'), next: many('--next'), questions: many('--question') });
    out('Naveen Studio: checkpoint saved; the next session in this project starts from it.');
} else if (command === 'context') {
    const r = await call('context', { task: one('--task') || '' });
    out(r.ok ? r.text : `Naveen Studio: ${r.reason}`, r.ok ? 0 : 1);
} else if (command === 'search') {
    const r = await call('search', { q: rest.join(' ') || one('--task') || '' });
    out(r.ok ? r.text : `Naveen Studio: ${r.reason}`, r.ok ? 0 : 1);
} else if (command === 'relate') {
    const r = await call('relate', { from: one('--from'), to: one('--to'), kind: one('--kind'), evidence: many('--evidence').map((ref, i) => ({ ref, quote: many('--quote')[i] || '' })) });
    out(`Naveen Studio: ${r.from} ${one('--kind')} ${r.to} saved as a suggestion for the owner to confirm.`);
} else out('Naveen Studio commands: learn, checkpoint, context, search, relate (see the top of bin/studio-agent.mjs).', 2);
