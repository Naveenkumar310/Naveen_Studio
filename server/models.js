import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';

// Shared by the voices (server/voice.js, Kokoro) and hearing (server/hearing.js, Whisper): a model is one pinned
// Hugging Face revision, downloaded only when you press Download in Settings, each file checked by size and SHA-256;
// it runs in a child process that ends when idle, which frees all its memory.

const fail = (message, status = 400, code = '') => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

/** The files of one pinned model in `dir`: their state, the checked download, and removal. */
export function pinnedModel({ spec, dir, label, audit = () => { }, fetchImpl = (...a) => fetch(...a), beforeRemove = () => { } }) {
    const total = spec.files.reduce((n, f) => n + f.size, 0);
    const fileOf = f => path.join(dir, spec.id, f.path);
    let download = null; // { loaded, error } while downloading or after a failed one
    const have = () => spec.files.every(f => { try { return fs.statSync(fileOf(f)).size === f.size; } catch { return false; } });
    function state() {
        if (download && !download.error) return { state: 'downloading', loaded: download.loaded, total };
        if (have()) return { state: 'ready', total };
        return { state: 'missing', total, ...(download?.error ? { error: download.error } : {}) };
    }
    async function fetchFile(f) {
        const url = `https://huggingface.co/${spec.id}/resolve/${spec.revision}/${f.path}`;
        const r = await fetchImpl(url, { redirect: 'follow' });
        if (!r.ok || !r.body) throw new Error(`Hugging Face answered ${r.status} for ${f.path}`);
        const dest = fileOf(f), part = dest + '.part';
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const hash = crypto.createHash('sha256'), out = fs.createWriteStream(part);
        let size = 0;
        try {
            for await (const chunk of r.body) {
                size += chunk.length; download.loaded += chunk.length;
                if (size > f.size) throw new Error(`${f.path} is larger than expected`);
                hash.update(chunk);
                if (!out.write(chunk)) await new Promise(res => out.once('drain', res));
            }
            await new Promise((res, rej) => out.end(e => e ? rej(e) : res()));
            if (size !== f.size || hash.digest('hex') !== f.sha256) throw new Error(`${f.path} did not match its checksum`);
            fs.renameSync(part, dest);
        } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
    }
    function start() {
        if (download && !download.error) return state();
        if (have()) return state();
        download = { loaded: 0 };
        audit('you', `started downloading the ${label} model`, `${spec.id}@${spec.revision.slice(0, 7)}`);
        (async () => {
            for (const f of spec.files) {
                try { if (fs.statSync(fileOf(f)).size === f.size) { download.loaded += f.size; continue; } } catch { }
                await fetchFile(f);
            }
        })().then(() => { download = null; audit('you', `downloaded the ${label} model`, spec.id, 'ok'); },
            e => { download = { loaded: 0, error: e.message }; audit('you', `downloaded the ${label} model`, spec.id, 'failed: ' + e.message); });
        return state();
    }
    function remove() {
        if (download && !download.error) throw fail('Wait for the download to finish first', 409);
        beforeRemove();
        fs.rmSync(dir, { recursive: true, force: true });
        download = null;
        audit('you', `removed the ${label} model`, spec.id);
        return state();
    }
    return { state, start, remove, have, total };
}

/**
 * A child process started on the first request and ended `idleMs` after the last one. Requests are messages
 * { id, ...msg }; the child answers { id, type: 'done', ...result } or { id, type: 'error', message }.
 */
export function idleWorker({ script, env = {}, idleMs = 120000, what = 'The model' }) {
    let child = null, idle = null, seq = 0;
    const waiting = new Map();
    function start() {
        child = fork(script, [], { execArgv: [], serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { ...process.env, ...env } });
        let err = '';
        child.stderr.on('data', d => { err = (err + d).slice(-2000); });
        child.on('message', m => { const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); m.type === 'done' ? w.res(m) : w.rej(fail(m.message || `${what} did not answer`, 500)); });
        const me = child;
        child.on('exit', code => {
            if (child === me) child = null;
            for (const [id, w] of waiting) { waiting.delete(id); w.rej(fail(code ? `${what} stopped (${(err.trim().split('\n').pop() || code)})` : `${what} stopped`, 500)); }
        });
    }
    function unload() { clearTimeout(idle); if (!child) return false; child.kill(); child = null; return true; }
    function arm() { clearTimeout(idle); idle = setTimeout(unload, idleMs); idle.unref?.(); }
    return {
        call(msg) {
            clearTimeout(idle);
            if (!child) start();
            const id = ++seq;
            return new Promise((res, rej) => { waiting.set(id, { res, rej }); child.send({ ...msg, id }); })
                .finally(() => { if (!waiting.size) arm(); });
        },
        unload,
        loaded: () => !!child,
    };
}
