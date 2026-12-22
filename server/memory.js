import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { readChecked } from './safefs.js';

// Claude's memory notes, read live and read-only: ~/.claude/projects/<folder>/memory/*.md, one folder per
// place Claude Code was used. Nothing is copied or changed. Shown only behind the PIN.

const LIMIT = 256 * 1024;
const entries = dir => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const SAFE_DIR = /^[A-Za-z0-9._-]{1,240}$/, SAFE_FILE = /^[A-Za-z0-9._ -]{1,200}\.md$/;

/** Claude Code names a project folder after its path with every other character turned into "-". This finds the real path. */
export function decodeProjectDir(name, start = '/') {
    let dir = start, rest = name;
    for (let guard = 0; rest && guard < 40; guard++) {
        let best = null;
        for (const e of entries(dir)) {
            if (!e.isDirectory() && !(e.isSymbolicLink() && isDir(path.join(dir, e.name)))) continue;
            const enc = '-' + e.name.replace(/[^A-Za-z0-9]/g, '-');
            if ((rest === enc || rest.startsWith(enc + '-')) && (!best || enc.length > best.enc.length)) best = { name: e.name, enc };
        }
        if (!best) return null;
        dir = path.join(dir, best.name); rest = rest.slice(best.enc.length);
    }
    return rest ? null : dir;
}

/** Like decodeProjectDir, but a folder that moved with a whole parent folder (`moves`: [{ from, to }] absolute paths)
 *  is found at its new place: Claude Code keeps the old name for its memory folder. */
export function decodeMoved(name, moves = []) {
    const found = decodeProjectDir(name);
    if (found) return found;
    for (const m of moves) {
        const from = String(m?.from || '').replace(/[^A-Za-z0-9]/g, '-'), to = String(m?.to || '').replace(/[^A-Za-z0-9]/g, '-');
        if (from.length > 1 && to.length > 1 && (name === from || name.startsWith(from + '-'))) { const moved = decodeProjectDir(to + name.slice(from.length)); if (moved) return moved; }
    }
    return null;
}

function frontMatter(text) {
    const m = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---/);
    const get = key => m?.[1].match(new RegExp(`^\\s*${key}:\\s*(.+)$`, 'm'))?.[1].trim().replace(/^["']|["']$/g, '') || '';
    return { title: get('name'), description: get('description'), type: get('type'), body: m ? text.slice(m[0].length).trimStart() : text };
}

export function memoryNotes({ claudeDir = path.join(os.homedir(), '.claude'), claudeDirs = () => [claudeDir], home = os.homedir(), moreDirs = () => [], moves = [] } = {}) {
    // The default Claude folder keeps plain folder ids; a connected profile's folders get "<key>.<name>"
    // (Claude Code's folder names never contain a dot).
    // `moreDirs`: other profiles' folders (and the Claude Profiles app) whose memory is shown too, but never turned into
    // memory suggestions (allNotes reads the connected ones only). Added after them, so the connected ids stay as before.
    const real = d => { try { return fs.realpathSync(d); } catch { return d; } };
    const profiles = (more = false) => {
        const base = claudeDirs(), seen = new Set(base.map(real));
        return [...base, ...(more ? moreDirs().filter(d => !seen.has(real(d)) && seen.add(real(d))) : [])].map((dir, i) => ({ dir, key: i ? 'p' + crypto.createHash('sha256').update(dir).digest('hex').slice(0, 8) : '', label: dir.startsWith(home + path.sep) ? '~' + dir.slice(home.length) : dir }));
    };
    const locate = id => {
        const dot = id.indexOf('.'), key = dot > 0 ? id.slice(0, dot) : '', name = dot > 0 ? id.slice(dot + 1) : id;
        const profile = profiles(true).find(p => p.key === key);
        if (!profile || !SAFE_DIR.test(name)) throw Object.assign(Error('Not found'), { status: 404 });
        return path.join(profile.dir, 'projects', name);
    };
    const label = (name, real) => {
        if (real) return real.startsWith(home) ? '~' + real.slice(home.length) : real;
        const user = home.replace(/[^A-Za-z0-9]/g, '-');
        return (name.startsWith(user + '-') ? '~/' + name.slice(user.length + 1) : name).replace(/-+/g, ' ').trim() + ' (folder moved or deleted)';
    };
    function memoryDir(id) {
        if (!SAFE_DIR.test(id)) throw Object.assign(Error('Not found'), { status: 404 });
        const dir = path.join(locate(id), 'memory');
        if (!fs.existsSync(dir) || fs.lstatSync(dir).isSymbolicLink()) throw Object.assign(Error('Not found'), { status: 404 });
        return dir;
    }
    return {
        list() {
            const folders = [];
            for (const profile of profiles(true)) for (const p of entries(path.join(profile.dir, 'projects'))) {
                const projects = path.join(profile.dir, 'projects');
                if (!p.isDirectory() || !SAFE_DIR.test(p.name)) continue;
                const dir = path.join(projects, p.name, 'memory');
                const files = [];
                for (const f of entries(dir)) {
                    if (!f.isFile() || !SAFE_FILE.test(f.name)) continue;
                    const full = path.join(dir, f.name);
                    const st = fs.statSync(full);
                    if (st.size > LIMIT) continue;
                    const fm = frontMatter(fs.readFileSync(full, 'utf8'));
                    files.push({ name: f.name, title: fm.title || f.name.replace(/\.md$/, ''), description: fm.description, type: f.name === 'MEMORY.md' ? 'index' : fm.type, size: st.size, updated: st.mtime.toISOString() });
                }
                if (!files.length) continue;
                files.sort((a, b) => (a.name === 'MEMORY.md' ? -1 : b.name === 'MEMORY.md' ? 1 : b.updated.localeCompare(a.updated)));
                const real = decodeMoved(p.name, moves);
                folders.push({ id: profile.key ? `${profile.key}.${p.name}` : p.name, label: label(p.name, real) + (profile.key ? ` · ${profile.label}` : ''), exists: !!real, files, updated: files.reduce((m, f) => f.updated > m ? f.updated : m, '') });
            }
            return { folders: folders.sort((a, b) => b.updated.localeCompare(a.updated)) };
        },
        /** Every note with its text and the real folder it belongs to (for memory suggestions, server/memories.js). */
        allNotes() {
            const out = [];
            for (const profile of profiles()) for (const p of entries(path.join(profile.dir, 'projects'))) {
                if (!p.isDirectory() || !SAFE_DIR.test(p.name)) continue;
                const dir = path.join(profile.dir, 'projects', p.name, 'memory');
                if (!isDir(dir) || fs.lstatSync(dir).isSymbolicLink()) continue;
                const real = decodeMoved(p.name, moves), folderId = profile.key ? `${profile.key}.${p.name}` : p.name;
                for (const f of entries(dir)) {
                    if (!f.isFile() || !SAFE_FILE.test(f.name)) continue;
                    const full = path.join(dir, f.name), st = fs.statSync(full);
                    if (st.size > LIMIT) continue;
                    const fm = frontMatter(fs.readFileSync(full, 'utf8'));
                    out.push({ key: `${folderId}/${f.name}`, file: f.name, realPath: real || '', folderLabel: label(p.name, real), title: fm.title || f.name.replace(/\.md$/, ''), description: fm.description, type: fm.type, body: fm.body, updated: st.mtime.toISOString() });
                }
            }
            return out;
        },
        read(id, name) {
            const dir = memoryDir(id);
            if (!SAFE_FILE.test(name)) throw Object.assign(Error('Not found'), { status: 404 });
            const full = path.join(dir, name);
            if (!fs.existsSync(full) || fs.lstatSync(full).isSymbolicLink() || path.dirname(fs.realpathSync(full)) !== fs.realpathSync(dir)) throw Object.assign(Error('Not found'), { status: 404 });
            const st = fs.statSync(full);
            if (st.size > LIMIT) throw Object.assign(Error('This note is too large to show'), { status: 413 });
            const fm = frontMatter(readChecked(full, st, LIMIT).text);
            return { name, title: fm.title || name.replace(/\.md$/, ''), description: fm.description, type: name === 'MEMORY.md' ? 'index' : fm.type, updated: st.mtime.toISOString(), content: fm.body };
        }
    };
}
