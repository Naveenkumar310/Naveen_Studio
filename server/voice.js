import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Voices (docs/VOICE_PLAN.md, Phase 6a): KAIRO, ATLAS and LYRA speak with Kokoro-82M (Apache 2.0), made on this Mac by
// a short-lived child process, so the page security rules stay unchanged and a phone only plays the sound. Rules:
//  - the voice model is downloaded only when you press Download in Settings: one pinned version, each file checked by
//    size and SHA-256; after that nothing leaves the Mac;
//  - the model is loaded only to speak and let go 2 minutes after the last sentence (the child process ends);
//  - it does not load when the Mac is very short of memory, and says so;
//  - speech says the words on the screen and nothing else; a spoken "yes" never approves anything;
//  - the event log keeps who spoke and how much, never the words; saved sound is deleted after 7 days.

export const MODEL = {
    id: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    revision: '1939ad2a8e416c0acfeecc08a694d14ef25f2231',
    files: [
        { path: 'config.json', size: 44, sha256: 'df34b4f930b23447cd4dc410fabfb42eb3f24e803e6c3f97d618fb359380a36f' },
        { path: 'tokenizer.json', size: 3497, sha256: '77a02c8e164413299b4b4c403b14f8e0e1c1b727db4d46a09d6327b861060a34' },
        { path: 'tokenizer_config.json', size: 113, sha256: 'be1cb066d6ef6b074b3f15e6a6dd21ac88ff3cdaedf325f0aaed686c70f75d20' },
        { path: 'onnx/model_quantized.onnx', size: 92361116, sha256: 'fbae9257e1e05ffc727e951ef9b9c98418e6d79f1c9b6b13bd59f5c9028a1478' },
    ],
};
export const MODEL_BYTES = MODEL.files.reduce((n, f) => n + f.size, 0);

/** The three names, as the owner chose them on 6 Dec 2026, with the voices they picked. */
export const PEOPLE = {
    kairo: { name: 'KAIRO', role: 'Intelligence & Strategy', about: 'Your primary personal assistant. Planning, memory, decisions and daily briefing.', voice: 'bf_emma', speed: 1 },
    atlas: { name: 'ATLAS', role: 'Engineering & Execution', about: 'Development, Git, agents, automation and technical problem-solving.', voice: 'am_fenrir', speed: 1 },
    lyra: { name: 'LYRA', role: 'Creativity & Growth', about: 'Design, aesthetic direction, research, inspiration and personal learning.', voice: 'bm_george', speed: 1.05 },
};

/** Kokoro's English voices with the overall grades from its model card (VOICES.md), best first. */
export const VOICES = [
    ['af_heart', 'Heart', 'female', 'American', 'A'], ['af_bella', 'Bella', 'female', 'American', 'A-'], ['af_nicole', 'Nicole', 'female', 'American, soft', 'B-'], ['bf_emma', 'Emma', 'female', 'British', 'B-'],
    ['af_aoede', 'Aoede', 'female', 'American', 'C+'], ['af_kore', 'Kore', 'female', 'American', 'C+'], ['af_sarah', 'Sarah', 'female', 'American', 'C+'], ['af_alloy', 'Alloy', 'female', 'American', 'C'],
    ['af_nova', 'Nova', 'female', 'American', 'C'], ['bf_isabella', 'Isabella', 'female', 'British', 'C'], ['af_sky', 'Sky', 'female', 'American', 'C-'],
    ['am_fenrir', 'Fenrir', 'male', 'American', 'C+'], ['am_michael', 'Michael', 'male', 'American', 'C+'], ['am_puck', 'Puck', 'male', 'American', 'C+'],
    ['bm_fable', 'Fable', 'male', 'British', 'C'], ['bm_george', 'George', 'male', 'British', 'C'],
    ['bm_lewis', 'Lewis', 'male', 'British', 'D+'], ['af_jessica', 'Jessica', 'female', 'American', 'D'], ['af_river', 'River', 'female', 'American', 'D'], ['bf_alice', 'Alice', 'female', 'British', 'D'], ['bf_lily', 'Lily', 'female', 'British', 'D'],
    ['am_echo', 'Echo', 'male', 'American', 'D'], ['am_eric', 'Eric', 'male', 'American', 'D'], ['am_liam', 'Liam', 'male', 'American', 'D'], ['am_onyx', 'Onyx', 'male', 'American', 'D'], ['bm_daniel', 'Daniel', 'male', 'British', 'D'],
    ['am_santa', 'Santa', 'male', 'American', 'D-'], ['am_adam', 'Adam', 'male', 'American', 'F+'],
].map(([id, name, gender, accent, grade]) => ({ id, name, gender, accent, grade }));
const VOICE_IDS = new Set(VOICES.map(v => v.id));

const fail = (message, status = 400, code = '') => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

/** What is read aloud: the words on the screen without citation numbers, Markdown marks or links. */
export function speakable(text) {
    return String(text || '')
        .replace(/\[(\d+(?:\s*,\s*\d+)*)\]/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/https?:\/\/\S+/g, 'a link')
        .replace(/[*_`#>]+/g, '')
        .replace(/\s+/g, ' ')
        .replace(/\s+([.,!?;:…])/g, '$1')
        .trim();
}

/** Sentences of at most about 240 characters (longer ones are cut at a comma, then at a space). */
export function sentences(text) {
    const out = [];
    for (const raw of String(text).match(/[^.!?…]+(?:[.!?…]+["”’)\]]*|$)/g) || []) {
        let s = raw.trim();
        while (s.length > 240) {
            const cut = Math.max(s.lastIndexOf(', ', 240), s.lastIndexOf('; ', 240));
            const at = cut > 80 ? cut + 1 : (s.lastIndexOf(' ', 240) > 80 ? s.lastIndexOf(' ', 240) : 240);
            out.push(s.slice(0, at).trim()); s = s.slice(at).trim();
        }
        if (s) out.push(s);
    }
    return out.filter(s => /[\p{L}\p{N}]/u.test(s));
}

/** Who answers (choice A, "Ask anyone"): what the question and the answer's sources are about decide the name. */
export function speakerFor(question = '', sources = []) {
    const q = String(question).toLowerCase();
    const score = { kairo: 0, atlas: 0, lyra: 0 };
    const words = {
        atlas: /\b(build|builds|test|tests|git|commit|commits|branch|pull|push|merge|deploy|server|servers|bug|error|code|agent|agents|claude|codex|session|automation|automations|repo|repository)\b/g,
        lyra: /\b(design|designs|idea|ideas|inspiration|reference|references|research|learn|learning|skill|skills|library|document|documents|doc|docs|look|style|colour|color|font)\b/g,
        kairo: /\b(task|tasks|plan|plans|today|tomorrow|week|remind|reminder|decide|decision|decisions|memory|remember|pending|due|briefing|morning|priority|priorities)\b/g,
    };
    for (const [who, re] of Object.entries(words)) score[who] += 2 * (q.match(re) || []).length;
    for (const s of sources || []) {
        if (s.kind === 'memory') score.kairo += 1;
        else if (s.kind === 'document') score.lyra += 1;
        else if (s.kind === 'report' || s.kind === 'note') score.atlas += 1;
    }
    const best = Math.max(score.atlas, score.lyra);
    return best > score.kairo ? (score.atlas >= score.lyra ? 'atlas' : 'lyra') : 'kairo';
}

/** 16-bit mono WAV from the model's float samples. */
export function wav(pcm, rate) {
    const n = pcm.length, buf = Buffer.alloc(44 + n * 2);
    buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
    buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
    buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i] || 0)) * 32767), 44 + i * 2);
    return buf;
}

/** The real engine: a child process that loads Kokoro to speak and is ended when idle, which frees all its memory. */
export function workerEngine({ modelDir, idleMs = 120000 }) {
    let child = null, idle = null, seq = 0;
    const waiting = new Map();
    const script = fileURLToPath(new URL('./voice-worker.js', import.meta.url));
    function start() {
        child = fork(script, [], { serialization: 'advanced', stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { ...process.env, STUDIO_VOICE_MODELS: modelDir, STUDIO_VOICE_MODEL_ID: MODEL.id } });
        let err = '';
        child.stderr.on('data', d => { err = (err + d).slice(-2000); });
        child.on('message', m => { const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); m.type === 'done' ? w.res({ pcm: m.pcm, rate: m.rate }) : w.rej(fail(m.message || 'The voice could not be made', 500)); });
        const me = child;
        child.on('exit', code => {
            if (child === me) child = null;
            for (const [id, w] of waiting) { waiting.delete(id); w.rej(fail(code ? `The voice process stopped (${(err.trim().split('\n').pop() || code)})` : 'The voice process stopped', 500)); }
        });
    }
    function unload() { clearTimeout(idle); if (!child) return false; child.kill(); child = null; return true; }
    function arm() { clearTimeout(idle); idle = setTimeout(unload, idleMs); idle.unref?.(); }
    return {
        generate(text, voice, speed) {
            clearTimeout(idle);
            if (!child) start();
            const id = ++seq;
            return new Promise((res, rej) => { waiting.set(id, { res, rej }); child.send({ type: 'gen', id, text, voice, speed }); })
                .finally(() => { if (!waiting.size) arm(); });
        },
        unload,
        loaded: () => !!child,
    };
}

export function voiceStudio({ root, events, machine, audit = () => { }, engine: engineOverride, fetchImpl = (...a) => fetch(...a), now = () => new Date(), idleMs = 120000, keepDays = 7, spec = MODEL }) {
    const total = spec.files.reduce((n, f) => n + f.size, 0);
    const modelDir = path.join(root, 'system/models/kokoro');
    const modelPath = f => path.join(modelDir, spec.id, f.path);
    const cacheRoot = path.join(root, 'system/voice-cache');
    const settingsFile = path.join(root, 'system/configurations/voice.json');
    const engine = engineOverride || workerEngine({ modelDir, idleMs });
    let settings = { enabled: true, autoRead: false, people: {} };
    try { const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); settings = { ...settings, ...s, people: { ...(s.people || {}) } }; } catch { }
    const save = () => { fs.mkdirSync(path.dirname(settingsFile), { recursive: true }); fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2)); };

    // ---- the model files ----
    let download = null; // { loaded, total, error } while downloading or after a failed one
    const haveModel = () => spec.files.every(f => { try { return fs.statSync(modelPath(f)).size === f.size; } catch { return false; } });
    function model() {
        if (download && !download.error) return { state: 'downloading', loaded: download.loaded, total: total };
        if (haveModel()) return { state: 'ready', total: total };
        return { state: 'missing', total: total, ...(download?.error ? { error: download.error } : {}) };
    }
    async function fetchFile(f) {
        const url = `https://huggingface.co/${spec.id}/resolve/${spec.revision}/${f.path}`;
        const r = await fetchImpl(url, { redirect: 'follow' });
        if (!r.ok || !r.body) throw new Error(`Hugging Face answered ${r.status} for ${f.path}`);
        const dest = modelPath(f), part = dest + '.part';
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
    function startDownload() {
        if (download && !download.error) return model();
        if (haveModel()) return model();
        download = { loaded: 0 };
        audit('you', 'started downloading the voice model', `${spec.id}@${spec.revision.slice(0, 7)}`);
        (async () => {
            for (const f of spec.files) {
                try { if (fs.statSync(modelPath(f)).size === f.size) { download.loaded += f.size; continue; } } catch { }
                await fetchFile(f);
            }
        })().then(() => { download = null; audit('you', 'downloaded the voice model', spec.id, 'ok'); },
            e => { download = { loaded: 0, error: e.message }; audit('you', 'downloaded the voice model', spec.id, 'failed: ' + e.message); });
        return model();
    }
    function removeModel() {
        if (download && !download.error) throw fail('Wait for the download to finish first', 409);
        engine.unload();
        fs.rmSync(modelDir, { recursive: true, force: true });
        download = null;
        audit('you', 'removed the voice model', spec.id);
        return model();
    }

    // ---- who speaks with which voice ----
    function person(who) {
        const p = PEOPLE[who];
        if (!p) throw fail('Unknown name');
        const mine = settings.people[who] || {};
        return { id: who, ...p, voice: VOICE_IDS.has(mine.voice) ? mine.voice : p.voice, speed: typeof mine.speed === 'number' ? mine.speed : p.speed };
    }
    function update(body = {}) {
        if (typeof body.enabled === 'boolean') { settings.enabled = body.enabled; if (!body.enabled) engine.unload(); }
        if (typeof body.autoRead === 'boolean') settings.autoRead = body.autoRead;
        if (body.people && typeof body.people === 'object') {
            for (const [who, v] of Object.entries(body.people)) {
                if (!PEOPLE[who] || !v || typeof v !== 'object') continue;
                const cur = { ...(settings.people[who] || {}) };
                if (v.voice !== undefined) { if (!VOICE_IDS.has(v.voice)) throw fail('Unknown voice'); cur.voice = v.voice; }
                if (v.speed !== undefined) { const s = Number(v.speed); if (!(s >= 0.8 && s <= 1.25)) throw fail('Speed must be between 0.8 and 1.25'); cur.speed = Math.round(s * 100) / 100; }
                settings.people[who] = cur;
            }
        }
        save();
        return status();
    }
    function status() {
        return { enabled: settings.enabled, autoRead: settings.autoRead, model: model(), loaded: engine.loaded(), people: Object.keys(PEOPLE).map(person), voices: VOICES, licence: 'Kokoro-82M by hexgrad, Apache 2.0' };
    }

    // ---- making sentences: one at a time, in order; finished sound is kept in the workspace's cache folder ----
    const jobs = new Map(); // `${w}/${id}` → { promise, cancelled, started }
    let chain = Promise.resolve();
    const fileFor = (w, id) => path.join(cacheRoot, w, id + '.wav');
    function queue(w, id, text, voice, speed) {
        const key = `${w}/${id}`, file = fileFor(w, id);
        const cur = jobs.get(key);
        if (cur && !cur.failed) { cur.cancelled = false; return; }
        if (fs.existsSync(file)) return;
        const job = { cancelled: false, started: false, failed: false };
        job.promise = chain.then(async () => {
            if (job.cancelled) throw fail('Stopped', 409, 'stopped');
            job.started = true;
            if (!engine.loaded()) {
                const m = await machine();
                if (m?.pressure === 'critical') throw fail('This Mac is very short of memory right now, so the voice waits', 503, 'memory');
            }
            const { pcm, rate } = await engine.generate(text, voice, speed);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file + '.tmp', wav(pcm, rate));
            fs.renameSync(file + '.tmp', file);
            return pcm.length / rate;
        });
        job.promise.then(() => jobs.delete(key), () => { job.failed = true; setTimeout(() => { if (jobs.get(key) === job) jobs.delete(key); }, 30000).unref?.(); });
        chain = job.promise.catch(() => { });
        jobs.set(key, job);
    }
    function say(w, body = {}) {
        if (!settings.enabled) throw fail('Voices are off in Settings', 409, 'off');
        if (model().state !== 'ready') throw fail('The voice model is not downloaded yet. Settings → Voices.', 409, 'model');
        // who: 'auto' is choice A ("Ask anyone"): the question and the kinds of the answer's sources decide the name.
        const who = body.who === 'auto' ? speakerFor(String(body.question || '').slice(0, 1000), Array.isArray(body.sources) ? body.sources.slice(0, 50).map(s => ({ kind: String(s?.kind || '') })) : []) : String(body.who || '');
        const p = person(who);
        const text = speakable(String(body.text || '').slice(0, 4000));
        const items = sentences(text).map(s => ({ id: crypto.createHash('sha256').update(`${spec.revision}|${p.voice}|${p.speed}|${s}`).digest('hex').slice(0, 32), text: s }));
        if (!items.length) throw fail('Nothing to read');
        for (const it of items) queue(w, it.id, it.text, p.voice, p.speed);
        events?.record({ source: 'voice', kind: 'voice.spoken', workspace: w, actor: p.id, payload: { chars: text.length, sentences: items.length } });
        return { who: p.id, name: p.name, voice: p.voice, items };
    }
    /** The sound file for one sentence, once it is made (waits up to a minute). */
    async function audio(w, id) {
        if (!/^[a-f0-9]{32}$/.test(id)) throw fail('Not found', 404);
        const file = fileFor(w, id);
        const job = jobs.get(`${w}/${id}`);
        if (job) {
            let timer;
            try { await Promise.race([job.promise, new Promise((_, rej) => { timer = setTimeout(() => rej(fail('The voice is taking too long', 504)), 60000); })]); }
            finally { clearTimeout(timer); }
        }
        if (!fs.existsSync(file)) throw fail('Not found', 404);
        return file;
    }
    /** Stop: sentences not started yet are dropped. */
    function stop(w, ids = []) {
        let dropped = 0;
        for (const id of ids) { const job = jobs.get(`${w}/${String(id)}`); if (job && !job.started) { job.cancelled = true; dropped++; } }
        return { dropped };
    }
    // Saved sound older than keepDays is deleted (at start, then every hour).
    function sweep() {
        const cutoff = now().getTime() - keepDays * 864e5;
        let removed = 0;
        for (const w of fs.existsSync(cacheRoot) ? fs.readdirSync(cacheRoot) : []) {
            const dir = path.join(cacheRoot, w);
            if (!fs.statSync(dir).isDirectory()) continue;
            for (const f of fs.readdirSync(dir)) { const p = path.join(dir, f); try { if (fs.statSync(p).mtimeMs < cutoff) { fs.rmSync(p, { force: true }); removed++; } } catch { } }
        }
        return removed;
    }
    function forget(w) { fs.rmSync(path.join(cacheRoot, String(w).replace(/[^\w-]/g, '')), { recursive: true, force: true }); }
    try { sweep(); } catch { }
    const sweeper = setInterval(() => { try { sweep(); } catch { } }, 3600e3); sweeper.unref?.();
    return { status, update, say, audio, stop, sweep, forget, startDownload, removeModel, model, unload: () => engine.unload(), close() { clearInterval(sweeper); engine.unload(); } };
}
