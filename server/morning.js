import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Morning Pull: once a day, look at GitHub for every linked project folder and work out, per folder,
// what is new and whether pulling it is safe. Checking only fetches (git's hidden remote records change;
// files and branches don't). Files change only through pull() and merge(), and only when the owner asks:
//   pull  — fast-forward only, refused when it would touch a file the owner is still editing;
//   merge — for a branch that moved on both sides, with a clean working tree; any conflict is undone.

const BASE_ENV = {
    GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '/usr/bin/false', SSH_ASKPASS: '/usr/bin/false',
    GIT_MERGE_AUTOEDIT: 'no', LC_ALL: 'C', LANG: 'C'
};
const SSH = 'ssh -o BatchMode=yes -o ConnectTimeout=15';

// What Naveen Studio may ask git to do. Checking only reads (and fetches remote-tracking refs). Nothing ever pushes,
// commits, rebases, resets or deletes; a merge happens only for the owner's own Pull or Merge press (owner: true).
// Scheduled jobs reach git only through inspect(), which never passes owner, so a job cannot change a folder.
const READ_ONLY = new Set(['fetch', 'rev-parse', 'symbolic-ref', 'remote', 'status', 'rev-list', 'log', 'diff', 'for-each-ref', 'config']);
export function gitAllowed(args, { owner = false } = {}) {
    const sub = String(args[0] || '');
    if (sub === 'config') return args.length === 2 && !args[1].startsWith('-') || args.some(a => ['--get', '--get-all', '--get-regexp', '--list'].includes(a));
    if (READ_ONLY.has(sub)) return true;
    return owner && sub === 'merge';
}

export function git(cwd, args, { timeout = 30000, env = {}, owner = false } = {}) {
    if (!gitAllowed(args, { owner })) return Promise.resolve({ ok: false, stdout: '', stderr: `Naveen Studio does not run "git ${args[0]}"`, timedOut: false, refused: true });
    return new Promise(resolve => {
        execFile('git', ['-c', 'core.quotePath=false', ...args], {
            cwd, timeout, maxBuffer: 32 * 1024 * 1024,
            env: { ...process.env, ...BASE_ENV, GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || SSH, ...env }
        }, (error, stdout, stderr) => resolve({
            ok: !error, stdout: String(stdout), stderr: String(stderr), timedOut: !!error?.killed
        }));
    });
}
const lines = s => s.split('\n').map(l => l.trim()).filter(Boolean);
const lastLine = s => lines(s).filter(l => !/^hint:/.test(l)).pop() || '';
export const repoId = p => crypto.createHash('sha1').update(p).digest('hex').slice(0, 12);

/** Why a fetch failed, in words the page can show. */
export function fetchProblem(stderr, timedOut) {
    const s = String(stderr);
    if (timedOut) return { status: 'slow', error: 'GitHub took too long — probably a big download. Press Check now to try again.' };
    if (/timed out|Could not resolve host|nodename nor servname|Network is unreachable|Connection refused|Failed to connect|no route to host|Temporary failure|Connection reset/i.test(s))
        return { status: 'offline', error: 'GitHub could not be reached' };
    if (/Repository not found|not found|Could not read from remote|Permission denied|Authentication failed|403|could not read Username|terminal prompts disabled/i.test(s))
        return { status: 'no-access', error: 'Your GitHub account cannot read this repository' };
    return { status: 'fetch-failed', error: lastLine(s).slice(0, 200) || 'git fetch failed' };
}

/** git status --porcelain -z: tracked changes (staged or not) and untracked paths ("dir/" for whole folders). */
export function parseStatus(z) {
    const parts = z.split('\0');
    const tracked = [], untracked = [];
    for (let i = 0; i < parts.length; i++) {
        const entry = parts[i];
        if (entry.length < 4) continue;
        const xy = entry.slice(0, 2), file = entry.slice(3);
        if (xy === '??') untracked.push(file);
        else if (xy !== '!!') { tracked.push(file); if (xy[0] === 'R' || xy[0] === 'C') i++; }
    }
    return { tracked, untracked };
}

/** Files that changed upstream, with A(dded) / M / D / R(enamed, new path) status. */
export function parseNameStatus(text) {
    return lines(text).map(l => {
        const [status, ...files] = l.split('\t');
        return { status: status[0], file: files[files.length - 1], old: files.length > 1 ? files[0] : '' };
    });
}

/** Files the owner is editing that the incoming changes also touch, so a pull would overwrite them. */
export function clashes(changed, { tracked, untracked }) {
    const touched = new Set(changed.flatMap(c => [c.file, c.old].filter(Boolean)));
    const added = changed.filter(c => c.status === 'A' || c.status === 'R').map(c => c.file);
    const out = new Set(tracked.filter(f => touched.has(f)));
    for (const u of untracked) {
        if (u.endsWith('/')) { for (const a of added) if (a.startsWith(u)) out.add(a); }
        else if (added.includes(u)) out.add(u);
    }
    return [...out].sort();
}

/** What to run after pulling, from the files that changed. */
export function hintsFor(changed, exists = () => false) {
    const files = changed.map(c => c.file);
    const hints = [];
    const pkgDirs = [...new Set(files.filter(f => /(^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/.test(f)).map(f => path.posix.dirname(f)))];
    for (const dir of pkgDirs.slice(0, 2)) {
        const at = rel => (dir === '.' ? rel : `${dir}/${rel}`);
        const tool = exists(at('pnpm-lock.yaml')) ? 'pnpm install' : exists(at('yarn.lock')) ? 'yarn install' : 'npm install';
        hints.push({ kind: 'packages', text: dir === '.' ? 'Packages changed' : `Packages changed in ${dir}`, cmd: dir === '.' ? tool : `cd ${dir} && ${tool}` });
    }
    if (files.some(f => /(^|\/)prisma\/(migrations\/|schema\.prisma$)/.test(f)))
        hints.push({ kind: 'database', text: 'Database migration came in', cmd: 'npx prisma migrate deploy' });
    if (files.some(f => /(^|\/)requirements[^/]*\.txt$/.test(f)))
        hints.push({ kind: 'packages', text: 'Python packages changed', cmd: 'pip install -r requirements.txt' });
    if (files.some(f => /(^|\/)Podfile(\.lock)?$/.test(f)))
        hints.push({ kind: 'packages', text: 'iOS pods changed', cmd: 'cd ios && pod install' });
    if (files.some(f => /(^|\/)\.env\.(example|sample|template)$/.test(f)))
        hints.push({ kind: 'settings', text: 'The .env template changed — compare it with your .env', cmd: '' });
    return hints;
}

/** Where most of the changes are: up to three folders. */
export function areasOf(changed) {
    const count = new Map();
    for (const { file } of changed) {
        const parts = file.split('/');
        const key = parts.length > 2 ? parts.slice(0, 2).join('/') : parts.length === 2 ? parts[0] : file;
        count.set(key, (count.get(key) || 0) + 1);
    }
    const isDir = k => changed.some(c => c.file.startsWith(k + '/'));
    const ranked = [...count].sort((a, b) => b[1] - a[1] || Number(isDir(b[0])) - Number(isDir(a[0])) || b[0].split('/').length - a[0].split('/').length).map(([k]) => k);
    const dirs = ranked.filter(isDir);
    const picked = (dirs.length ? dirs : ranked).filter((k, _, all) => !all.some(o => o !== k && o.startsWith(k + '/')));
    return picked.slice(0, 3);
}

const SEP = '\x1f', REC = '\x1e';
/** The updates in a range (newest first, merges left out, at most `max`), and how many there are in all. */
async function updatesIn(dir, range, max = 30) {
    const [log, count] = await Promise.all([
        git(dir, ['log', '--no-merges', '-n', String(max), `--format=${REC}%H${SEP}%an${SEP}%ct${SEP}%s`, '--name-only', ...range]),
        git(dir, ['rev-list', '--no-merges', '--count', ...range])]);
    const list = log.ok ? log.stdout.split(REC).map(r => r.trim()).filter(Boolean).map(r => {
        const [head, ...files] = r.split('\n');
        const [sha, author, time, subject] = head.split(SEP);
        return { sha, author, when: new Date(Number(time) * 1000).toISOString(), subject: subject || '', files: files.filter(Boolean).slice(0, 40) };
    }) : [];
    return { list, total: count.ok ? Number(count.stdout.trim()) || list.length : list.length };
}
function parseLog(text, selfEmail) {
    return text.split(REC).map(r => r.trim()).filter(Boolean).map(r => {
        const [head, ...rest] = r.split('\n');
        const [sha, author, email, time, subject] = head.split(SEP);
        return { sha, author, self: !!selfEmail && email?.toLowerCase() === selfEmail, when: new Date(Number(time) * 1000).toISOString(), subject: subject || '', files: rest.filter(Boolean).length };
    });
}

/**
 * Looks at one folder. With `fetch`, first fetches its remote (shared between worktrees through `fetched`).
 * `previous` is the remote branch → commit map from the last check, to spot teammates' new branches.
 */
export async function inspect(dir, { fetch = true, fetched = new Map(), previous = null, nowMs = Date.now() } = {}) {
    const base = { path: dir, id: repoId(dir) };
    if (!fs.existsSync(dir)) return { ...base, status: 'missing', error: 'The folder is no longer on this Mac' };
    const top = await git(dir, ['rev-parse', '--show-toplevel', '--git-common-dir']);
    if (!top.ok) return { ...base, status: 'not-git', error: 'Not a git folder' };
    const commonDir = path.resolve(dir, lines(top.stdout)[1] || '.git');
    const branchR = await git(dir, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
    const branch = branchR.ok ? branchR.stdout.trim() : '';
    const remotes = lines((await git(dir, ['remote'])).stdout);
    if (!remotes.length) return { ...base, status: 'no-remote', error: 'This folder is not connected to GitHub', branch };
    const upR = branch ? await git(dir, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{u}']) : { ok: false };
    const upstream = upR.ok ? upR.stdout.trim() : '';
    const tracked = branch ? lines((await git(dir, ['config', '--get', `branch.${branch}.remote`])).stdout)[0] : '';
    const remote = remotes.includes(tracked) ? tracked : remotes.includes('origin') ? 'origin' : remotes[0];
    const url = lines((await git(dir, ['remote', 'get-url', remote])).stdout)[0] || '';
    const common = { ...base, repoKey: commonDir, remote, remoteUrl: displayUrl(url), branch, upstream };

    if (fetch) {
        const key = commonDir + '\0' + remote;
        // Ten minutes: the first fetch of a repository with large images can be a few hundred MB.
        if (!fetched.has(key)) fetched.set(key, git(dir, ['fetch', '--quiet', remote], { timeout: 600000 }));
        const f = await fetched.get(key);
        if (!f.ok) return { ...common, ...fetchProblem(f.stderr, f.timedOut) };
    }
    const head = (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim();
    const selfEmail = (await git(dir, ['config', 'user.email'])).stdout.trim().toLowerCase();
    const branches = await remoteBranches(dir, remote, upstream, previous, nowMs);
    const status = await git(dir, ['status', '--porcelain=v1', '-z'], { env: { GIT_OPTIONAL_LOCKS: '0' } });
    const dirty = parseStatus(status.stdout);
    const out = { ...common, status: 'ok', head, dirtyCount: dirty.tracked.length + dirty.untracked.length, branches: branches.list, branchSnapshot: branches.snapshot };
    if (!branch) return { ...out, state: 'detached', ahead: 0, behind: 0 };
    if (!upstream) return { ...out, state: 'no-upstream', ahead: 0, behind: 0 };

    const upstreamHead = (await git(dir, ['rev-parse', '@{u}'])).stdout.trim();
    // What is new on GitHub since the last check, pulled or not (the morning text reports these; owner, 18 Dec).
    const seen = previous?.[upstream.slice(remote.length + 1)];
    const fresh = seen === upstreamHead ? { list: [], total: 0 }
        : await updatesIn(dir, seen && (await git(dir, ['rev-parse', '--verify', '--quiet', `${seen}^{commit}`])).ok ? [`${seen}..@{u}`] : ['@{u}', `--since=${Math.floor(nowMs / 1000) - 86400}`], 60);
    const [ahead, behind] = (await git(dir, ['rev-list', '--left-right', '--count', 'HEAD...@{u}'])).stdout.trim().split(/\s+/).map(Number);
    const result = { ...out, upstreamHead, ahead: ahead || 0, behind: behind || 0, fresh: fresh.list, freshTotal: fresh.total, commits: [], authors: [], areas: [], hints: [], clash: [] };
    if (!result.behind) return { ...result, state: result.ahead ? 'ahead' : 'up-to-date' };

    const log = await git(dir, ['log', 'HEAD..@{u}', '-n', '100', `--format=${REC}%H${SEP}%an${SEP}%ae${SEP}%ct${SEP}%s`, '--name-only']);
    const commits = parseLog(log.stdout, selfEmail);
    const changed = parseNameStatus((await git(dir, ['diff', '--name-status', '-M', 'HEAD...@{u}'])).stdout);
    const tally = new Map();
    for (const c of commits) { const k = c.self ? 'You' : c.author; tally.set(k, (tally.get(k) || 0) + 1); }
    const clash = clashes(changed, dirty);
    const toplevel = lines(top.stdout)[0];
    let state;
    if (!result.ahead) state = clash.length ? 'clash' : 'safe';
    else state = dirty.tracked.length ? 'diverged-dirty' : 'diverged';
    return {
        ...result, state, clash, commits, changedCount: changed.length,
        authors: [...tally].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
        areas: areasOf(changed), hints: hintsFor(changed, rel => fs.existsSync(path.join(toplevel, rel))),
        editingOthers: dirty.tracked.length > 0 && !clash.length
    };
}

/** Teammates' branches on GitHub that are new or moved since the last check (or, the first time, changed in the last day). */
async function remoteBranches(dir, remote, upstream, previous, nowMs) {
    const r = await git(dir, ['for-each-ref', `--format=%(refname)${SEP}%(objectname)${SEP}%(committerdate:unix)${SEP}%(authorname)`, `refs/remotes/${remote}/`]);
    const prefix = `refs/remotes/${remote}/`;
    const snapshot = {}, list = [];
    for (const line of lines(r.stdout)) {
        const [ref, sha, time, author] = line.split(SEP);
        const name = ref.slice(prefix.length);
        if (!name || name === 'HEAD') continue;
        snapshot[name] = sha;
        if (`${remote}/${name}` === upstream) continue;
        const when = Number(time) * 1000;
        if (previous) {
            if (!(name in previous)) {
                const u = await updatesIn(dir, upstream ? [`${upstream}..${sha}`] : [sha, `--since=${Math.floor(nowMs / 1000) - 86400}`], 6);
                list.push({ name, author, when: new Date(when).toISOString(), kind: 'new', updates: u.list, newCommits: u.total });
            } else if (previous[name] !== sha) {
                const u = await updatesIn(dir, [`${previous[name]}..${sha}`], 6);
                list.push({ name, author, when: new Date(when).toISOString(), kind: 'moved', newCommits: u.total, updates: u.list });
            }
        } else if (nowMs - when < 86400000) list.push({ name, author, when: new Date(when).toISOString(), kind: 'recent' });
    }
    list.sort((a, b) => b.when.localeCompare(a.when));
    return { snapshot, list: list.slice(0, 8) };
}

/** github.com/owner/repo from any remote form, without credentials. */
export function displayUrl(url) {
    const s = String(url).trim();
    const scp = s.match(/^(?:[^@/]+@)?([^:/]+):(?!\/)(.+?)(?:\.git)?\/?$/);
    if (scp && !/^[a-z]+:\/\//i.test(s)) return `${/^github-/.test(scp[1]) ? 'github.com' : scp[1]}/${scp[2]}`;
    try { const u = new URL(s); return `${u.host}${u.pathname.replace(/\.git\/?$/, '').replace(/\/$/, '')}`; } catch { return ''; }
}

/** When the card the owner decided on showed an older GitHub commit than the one there now, nothing is changed. */
function movedSince(now, expect) {
    if (!expect || !now.upstreamHead || now.upstreamHead === expect) return null;
    return { ok: false, moved: true, message: 'GitHub has newer changes than the ones shown. Look again before pulling', inspect: now };
}

/** Brings in what is new — only as a fast-forward, and only when nothing the owner is editing is touched. */
export async function pull(dir, { expect } = {}) {
    const before = await inspect(dir);
    if (before.status !== 'ok') return { ok: false, message: before.error || 'Could not check this folder', inspect: before };
    const moved = movedSince(before, expect);
    if (moved) return moved;
    if (before.state === 'up-to-date' || before.state === 'ahead') return { ok: true, pulled: 0, message: 'Already up to date', inspect: before };
    if (before.state !== 'safe') return { ok: false, message: before.state === 'clash' ? 'You are editing files that also changed on GitHub' : 'Your branch and GitHub have both moved; this needs a merge', inspect: before };
    const r = await git(dir, ['merge', '--ff-only', before.upstreamHead], { timeout: 120000, owner: true });
    if (!r.ok) return { ok: false, message: lastLine(r.stderr) || 'git refused to pull', inspect: await inspect(dir, { fetch: false }) };
    return { ok: true, pulled: before.behind, from: before.head, hints: before.hints, message: `Pulled ${before.behind} change${before.behind === 1 ? '' : 's'}`, inspect: await inspect(dir, { fetch: false }) };
}

/** Combines both sides with a merge commit. Needs a clean working tree; a conflict is aborted so nothing is left half-done. */
export async function merge(dir, { expect } = {}) {
    const before = await inspect(dir);
    if (before.status !== 'ok') return { ok: false, message: before.error || 'Could not check this folder', inspect: before };
    const moved = movedSince(before, expect);
    if (moved) return moved;
    if (before.state === 'safe') return pull(dir, { expect: before.upstreamHead });
    if (before.state === 'diverged-dirty') return { ok: false, message: 'Commit your unfinished changes first, then merge', inspect: before };
    if (before.state !== 'diverged') return { ok: true, pulled: 0, message: 'Nothing to merge', inspect: before };
    const r = await git(dir, ['merge', '--no-edit', before.upstreamHead], { timeout: 120000, owner: true });
    if (!r.ok) {
        const conflicted = lines((await git(dir, ['diff', '--name-only', '--diff-filter=U'])).stdout);
        const merging = (await git(dir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).ok;
        if (merging) await git(dir, ['merge', '--abort'], { owner: true });
        return {
            ok: false, conflicted,
            message: conflicted.length ? `They clash in ${conflicted.length} file${conflicted.length === 1 ? '' : 's'} — undone, nothing changed` : (lastLine(r.stderr) || 'git refused to merge') + (merging ? ' — undone' : ''),
            inspect: await inspect(dir, { fetch: false })
        };
    }
    return { ok: true, pulled: before.behind, merged: true, hints: before.hints, message: `Merged ${before.behind} change${before.behind === 1 ? '' : 's'} with your ${before.ahead} commit${before.ahead === 1 ? '' : 's'}`, inspect: await inspect(dir, { fetch: false }) };
}
