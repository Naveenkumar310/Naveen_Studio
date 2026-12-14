import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { idleWorker, pinnedModel } from './models.js';

// Hearing: "Talk to KAIRO" in any browser, the phone included. The page records a few seconds after you press Talk,
// turns it into 16 kHz mono samples and sends them here; Whisper base.en (MIT, by OpenAI) writes the words on this
// Mac. Rules, as for the voices:
//  - the model is downloaded only when you press Download in Settings: one pinned revision, each file checked;
//  - it runs in a child process that is let go 2 minutes after the last question;
//  - it does not load when the Mac is very short of memory, and says so;
//  - the sound is never saved; the event log keeps how many seconds were heard, never the words;
//  - the words only fill in the question; nothing is approved or run because it was said.

export const HEAR_MODEL = {
    id: 'onnx-community/whisper-base.en',
    revision: '51eefc0af78b103839eda9e7e4f4186acc6517fe',
    files: [
        { path: 'config.json', size: 2197, sha256: 'c8a0de5ed8a083565a4319db29d0c210fda35b4d6076c2d711cae53ae00f3cb1' },
        { path: 'generation_config.json', size: 1556, sha256: '3479b1f44a07e41db799e22599222fee5816738036def94a39841cb9cdbb4120' },
        { path: 'preprocessor_config.json', size: 339, sha256: 'a6a76d28c93edb273669eb9e0b0636a2bddbb1272c3261e47b7ca6dfdbac1b8d' },
        { path: 'tokenizer.json', size: 2405679, sha256: '5eb60cec1e77aeeb6869a2bb5a8e01a84c3fe5d072d75369343021fe6f5310d0' },
        { path: 'tokenizer_config.json', size: 282662, sha256: '93879c3dccdd4b976f709acd85b44778873f30c275e67026f30ca1e4c975230c' },
        { path: 'onnx/encoder_model_quantized.onnx', size: 23201320, sha256: '6e8001198c490bbae018c0044f630c2915efb826bad957006ce36152d0ab2a10' },
        { path: 'onnx/decoder_model_merged_quantized.onnx', size: 53692803, sha256: 'dd4761a3f7add26afda3512abff4706920404c2517e85a9f2ff090b0c0987909' },
    ],
};
export const RATE = 16000;
export const MAX_SECONDS = 20;

const fail = (message, status = 400, code = '') => Object.assign(new Error(message), { status, ...(code ? { code } : {}) });

/** Whisper's words, tidied: no "[BLANK_AUDIO]" or "(music)" marks, single spaces. */
export function tidyHeard(text) {
    return String(text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
}

/** 16 kHz mono float samples from the raw request body (little-endian Float32), or an error a person can act on. */
export function samplesOf(buf) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw fail('Nothing was recorded. Try again and speak after the tone.');
    if (buf.length % 4) throw fail('The recording arrived broken. Try again.');
    if (buf.length / 4 > MAX_SECONDS * RATE) throw fail(`Keep it under ${MAX_SECONDS} seconds.`, 413);
    const pcm = new Float32Array(buf.length / 4);
    for (let i = 0; i < pcm.length; i++) { const v = buf.readFloatLE(i * 4); pcm[i] = Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; }
    return pcm;
}

export function hearingWorker({ modelDir, idleMs = 120000 }) {
    const worker = idleWorker({ script: fileURLToPath(new URL('./hearing-worker.js', import.meta.url)), env: { STUDIO_HEAR_MODELS: modelDir, STUDIO_HEAR_MODEL_ID: HEAR_MODEL.id }, idleMs, what: 'Speech recognition' });
    return { hear: pcm => worker.call({ type: 'hear', pcm }).then(m => String(m.text || '')), unload: worker.unload, loaded: worker.loaded };
}

export function hearingStudio({ root, events, machine = async () => ({}), audit = () => { }, engine: engineOverride, fetchImpl, spec = HEAR_MODEL, idleMs = 120000 }) {
    const modelDir = path.join(root, 'system/models/whisper');
    const engine = engineOverride || hearingWorker({ modelDir, idleMs });
    const files = pinnedModel({ spec, dir: modelDir, label: 'speech recognition', audit, ...(fetchImpl ? { fetchImpl } : {}), beforeRemove: () => engine.unload() });
    let busy = 0;
    const status = () => ({ model: files.state(), loaded: engine.loaded(), maxSeconds: MAX_SECONDS, rate: RATE, licence: 'Whisper base.en by OpenAI, MIT' });
    async function hear(w, body) {
        if (files.state().state !== 'ready') throw fail('Speech recognition is not downloaded yet. Settings → Voices.', 409, 'model');
        const pcm = samplesOf(body);
        // A second of near-silence is not worth waking the model for.
        let peak = 0; for (let i = 0; i < pcm.length; i++) { const a = Math.abs(pcm[i]); if (a > peak) peak = a; }
        if (pcm.length < RATE / 3 || peak < 0.01) return { text: '', seconds: pcm.length / RATE, quiet: true };
        if (busy >= 2) throw fail('Still working on the last question', 429);
        if (!engine.loaded()) {
            const m = await machine();
            if (m?.pressure === 'critical') throw fail('This Mac is very short of memory right now, so listening waits', 503, 'memory');
        }
        busy++;
        const started = Date.now();
        try {
            const text = tidyHeard(await engine.hear(pcm));
            events?.record({ source: 'voice', kind: 'voice.heard', workspace: w, actor: 'you', payload: { seconds: Math.round(pcm.length / RATE * 10) / 10, ms: Date.now() - started, words: text ? text.split(' ').length : 0 } });
            return { text, seconds: pcm.length / RATE, ms: Date.now() - started };
        } finally { busy--; }
    }
    return { status, hear, startDownload: files.start, removeModel: files.remove, model: files.state, unload: () => engine.unload(), close: () => engine.unload() };
}
