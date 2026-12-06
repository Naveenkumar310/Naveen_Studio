import crypto from 'node:crypto';
import { readChecked } from './safefs.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Skills are folders with a SKILL.md that Claude Code (and other agents) load. The Skills page
// reads them live, read-only, from two places only:
//   - `.claude/skills` and `.agents/skills` inside folders the user linked to a project, and
//   - the user's own Claude folder (~/.claude): personal skills, skills synced from claude.ai, plugin skills.
// A skill folder that is a symlink is followed only while its real location stays inside that
// project folder (or inside ~/.claude). Nothing is stored or changed; SKILL.md text is data, never run.

export const SKILL_LIMIT = 256 * 1024;
const PER_FOLDER = 100;
const TEXT_FILE = /\.(md|markdown|mdx|txt|json|jsonc|ya?ml|toml|ini|cfg|csv|tsv|xml|svg|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|py|rb|go|rs|swift|kt|java|sh|bash|zsh|sql|lua|php)$/i;
const PLAIN_NAMES = /^(LICENSE|NOTICE|README|Makefile|Dockerfile)$/;
const FRONT = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

const entries = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const inside = (root, p) => { const r = path.relative(root, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const posix = p => p.split(path.sep).join('/');

/** Name and description from SKILL.md front matter (the small YAML subset skills use). */
export function parseSkill(text) {
    const m = String(text).match(FRONT);
    const fields = {};
    if (m) {
        const lines = m[1].split(/\r?\n/);
        for (let i = 0; i < lines.length; i++) {
            const kv = lines[i].match(/^([A-Za-z][\w-]*):[ \t]*(.*)$/);
            if (!kv) continue;
            let value = kv[2].trim();
            const more = [];
            while (i + 1 < lines.length && (/^\s+\S/.test(lines[i + 1]) || !lines[i + 1].trim())) more.push(lines[++i].trim());
            if (/^[>|][+-]?$/.test(value)) value = more.join(value[0] === '>' ? ' ' : '\n').trim();
            else if (more.some(Boolean)) value = [value, ...more].filter(Boolean).join(' ');
            if (value.length > 1 && /^["']/.test(value) && value.endsWith(value[0])) value = value.slice(1, -1);
            fields[kv[1]] = value;
        }
    }
    return { name: fields.name || '', description: fields.description || '' };
}

const TREE_LIMIT = 300;
/** The files of one skill folder, for its Structure view: relative paths and sizes. Dot files, symlinks and node_modules are left out. */
function listFiles(dir) {
    const tree = [];
    let files = 0, dirs = 0;
    const walk = (rel, depth) => {
        if (files >= 500 || dirs++ >= 200) return;
        const list = entries(path.join(dir, rel)).filter(e => !e.name.startsWith('.') && e.name !== 'node_modules')
            .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
        for (const e of list) {
            const child = rel ? `${rel}/${e.name}` : e.name;
            if (e.isDirectory()) { if (depth < 6) walk(child, depth + 1); continue; }
            if (!e.isFile()) continue;
            files++;
            if (tree.length < TREE_LIMIT) {
                let size = 0;
                try { size = fs.statSync(path.join(dir, child)).size; } catch { }
                tree.push({ path: child, size });
            }
        }
    };
    walk('', 0);
    return { files: Math.min(files, 500), tree }; // 500 is shown as "500+"
}

/** One skill folder `rel` under `root` (a real path). Null when it is not a readable skill inside `root`. */
export function readSkill(root, rel) {
    let real;
    try { real = fs.realpathSync(path.join(root, rel)); } catch { return null; }
    if (!inside(root, real)) return null;
    const file = path.join(real, 'SKILL.md');
    let stat;
    try { stat = fs.lstatSync(file); } catch { return null; }
    if (!stat.isFile()) return null;
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch { return null; }
    const folder = path.basename(rel);
    const meta = parseSkill(text);
    return {
        real, folder, name: (meta.name || folder).slice(0, 100), description: meta.description.slice(0, 1000),
        content: stat.size > SKILL_LIMIT ? '' : text, hash: hash(text), size: stat.size,
        ...listFiles(real), updated: stat.mtime.toISOString()
    };
}

/**
 * Skills inside one project folder. `.claude/skills` is read first, so when a `.claude/skills` entry links
 * to `.agents/skills` (as the skills installer does) the skill is listed once, under the path Claude Code reads.
 */
export function projectSkills(folder) {
    let root;
    try { root = fs.realpathSync(folder); } catch { return null; } // folder missing or unreadable
    const byReal = new Map();
    for (const [base, agent] of [['.claude/skills', 'claude'], ['.agents/skills', 'agents']]) {
        for (const e of entries(path.join(root, base))) {
            if (byReal.size >= PER_FOLDER) break;
            if (e.name.startsWith('.') || !(e.isDirectory() || e.isSymbolicLink())) continue;
            const rel = `${base}/${e.name}`;
            const skill = readSkill(root, rel);
            if (!skill || byReal.has(skill.real)) continue;
            const target = posix(path.relative(root, skill.real));
            byReal.set(skill.real, { ...skill, rel, target: target === rel ? '' : target, agent });
        }
    }
    return [...byReal.values()];
}

/** Skills in the user's Claude folder: personal ones, ones synced from claude.ai, and plugin skills. */
export function userSkills(claudeDir) {
    let root;
    try { root = fs.realpathSync(claudeDir); } catch { return []; }
    const found = [];
    const add = (rel, scope, group = '') => { const s = readSkill(root, rel); if (s) found.push({ ...s, rel, scope, group }); };
    for (const e of entries(path.join(root, 'skills'))) {
        if (e.name.startsWith('.')) continue;
        if (e.name !== 'synced') { add(`skills/${e.name}`, 'personal'); continue; }
        for (const account of entries(path.join(root, 'skills/synced'))) {
            if (account.name.startsWith('.') || !account.isDirectory()) continue;
            for (const s of entries(path.join(root, 'skills/synced', account.name))) if (!s.name.startsWith('.')) add(`skills/synced/${account.name}/${s.name}`, 'claude.ai');
        }
    }
    // Plugins keep skills at <plugin>/skills/<name>/SKILL.md, a few folders below ~/.claude/plugins.
    const walk = (rel, depth) => {
        for (const e of entries(path.join(root, rel))) {
            if (!e.isDirectory() || e.name.startsWith('.') || e.name === 'node_modules') continue;
            const child = `${rel}/${e.name}`;
            if (e.name === 'skills') {
                const plugin = path.basename(rel).replace(/~g\d+$/, '');
                for (const s of entries(path.join(root, child))) if (!s.name.startsWith('.')) add(`${child}/${s.name}`, 'plugin', plugin);
            } else if (depth < 5) walk(child, depth + 1);
        }
    };
    walk('plugins', 0);
    // The same skill synced to several accounts, or kept in two plugin generations, is listed once.
    const unique = new Map();
    for (const s of found) {
        const key = s.scope === 'personal' ? s.rel : `${s.scope}\0${s.group}\0${s.name}\0${s.hash}`;
        const seen = unique.get(key);
        if (seen) seen.copies++; else unique.set(key, { ...s, copies: 1 });
    }
    return [...unique.values()];
}

const shown = (full, home = os.homedir()) => inside(home, full) && home !== '/' ? '~' + full.slice(home.length) : full;
const id = (...parts) => hash(parts.join('\0')).slice(0, 16);

const fail = (message, status) => Object.assign(Error(message), { status });

export function skillsManagement(store, { claudeDir, claudeDirs = () => [claudeDir] }) {
    const { db, workspace } = store;
    /** Every skill for one workspace: its linked folders' skills plus the user's own (shown in every workspace). */
    function scan(w) {
        workspace(w);
        const links = db.prepare(`SELECT l.id, l.path, l.name, l.project, p.name AS projectName FROM repo_links l
            JOIN projects p ON p.id=l.project AND p.workspace=l.workspace WHERE l.workspace=? ORDER BY p.name, l.name`).all(w);
        const perProject = new Map();
        for (const l of links) perProject.set(l.project, (perProject.get(l.project) || 0) + 1);
        const skills = [];
        let missing = 0, withSkills = 0;
        for (const l of links) {
            const found = projectSkills(l.path);
            if (found === null) { missing++; continue; }
            if (found.length) withSkills++;
            const where = perProject.get(l.project) > 1 ? `${l.projectName} · ${l.name}` : l.projectName;
            for (const s of found) skills.push({ ...s, id: id('project', l.id, s.rel), scope: 'project', group: '', where, project: l.project, folder: l.name, path: shown(path.join(l.path, s.rel)), copies: 1 });
        }
        const labels = { personal: 'Personal', 'claude.ai': 'Claude.ai', plugin: 'Plugin' };
        // The default Claude folder first (its skill ids stay as before), then every connected profile.
        claudeDirs().forEach((dir, k) => {
            for (const s of userSkills(dir)) {
                const where = (s.scope === 'plugin' ? `Plugin · ${s.group}` : labels[s.scope]) + (k ? ` · ${shown(dir)}` : '');
                skills.push({ ...s, id: k ? id('user', dir, s.rel) : id('user', s.rel), where, project: '', folder: '', target: '', agent: 'claude', path: shown(path.join(dir, s.rel)) });
            }
        });
        skills.sort((a, b) => a.name.localeCompare(b.name) || a.scope.localeCompare(b.scope) || a.where.localeCompare(b.where));
        return { skills, folders: { linked: links.length, withSkills, missing } };
    }
    /** The list sent to the page: details and folder structure, without file text or real paths. */
    function list(w) {
        const { skills, folders } = scan(w);
        return { skills: skills.map(({ real, content, ...s }) => s), folders, claudeDir: shown(claudeDirs()[0]), checked: new Date().toISOString() };
    }
    /** One text file inside a skill folder this workspace can see (SKILL.md, references, scripts…), as text. */
    function file(w, skillId, rel) {
        const skill = scan(w).skills.find(s => s.id === skillId);
        if (!skill) throw fail('Skill not found in this workspace', 404);
        if (typeof rel !== 'string' || !rel || rel.length > 400 || rel.includes('\\') || rel.split('/').some(p => !p || p === '.' || p === '..' || p.startsWith('.'))) throw fail('Invalid file path', 400);
        if (!TEXT_FILE.test(rel) && !PLAIN_NAMES.test(path.basename(rel))) throw fail('Only text files can be shown', 415);
        let real;
        try { real = fs.realpathSync(path.join(skill.real, rel)); } catch { throw fail('File not found', 404); }
        if (!inside(skill.real, real)) throw fail('File not found', 404);
        const stat = fs.statSync(real);
        if (!stat.isFile()) throw fail('File not found', 404);
        if (stat.size > SKILL_LIMIT) throw fail('This file is larger than 256 KB, so it is not shown', 413);
        // Read from the file that was checked, never from whatever the path points at a moment later.
        return { path: rel, size: stat.size, updated: stat.mtime.toISOString(), content: readChecked(real, stat, SKILL_LIMIT).text };
    }
    return { list, file };
}
