// The voice child process (server/voice.js starts it to speak and ends it when idle). It loads Kokoro-82M only from
// the files Naveen Studio downloaded into system/models/kokoro; remote downloads are switched off, so it never goes online.
// Sentences are made one at a time, in the order they arrive.
import { env } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = process.env.STUDIO_VOICE_MODELS + '/';
const MODEL_ID = process.env.STUDIO_VOICE_MODEL_ID || 'onnx-community/Kokoro-82M-v1.0-ONNX';

let tts = null, queue = Promise.resolve();
async function load() {
    if (!tts) {
        const { KokoroTTS } = await import('kokoro-js');
        tts = await KokoroTTS.from_pretrained(MODEL_ID, { dtype: 'q8', device: 'cpu' });
    }
    return tts;
}

process.on('message', m => {
    if (m?.type !== 'gen') return;
    queue = queue.then(async () => {
        try {
            const a = await (await load()).generate(String(m.text), { voice: m.voice, speed: m.speed });
            process.send({ type: 'done', id: m.id, pcm: a.audio, rate: a.sampling_rate });
        } catch (e) {
            process.send({ type: 'error', id: m.id, message: String(e?.message || e).slice(0, 300) });
        }
    });
});
process.on('disconnect', () => process.exit(0));
