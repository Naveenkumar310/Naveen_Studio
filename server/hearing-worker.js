// The hearing child process (server/hearing.js starts it for "Talk to KAIRO" and ends it when idle). It loads
// Whisper base.en only from the files Naveen Studio downloaded into system/models/whisper; remote downloads are
// switched off, so it never goes online. One recording at a time, in the order they arrive.
import { env, pipeline } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = process.env.STUDIO_HEAR_MODELS + '/';
const MODEL_ID = process.env.STUDIO_HEAR_MODEL_ID || 'onnx-community/whisper-base.en';

let asr = null, queue = Promise.resolve();
const load = async () => asr ||= await pipeline('automatic-speech-recognition', MODEL_ID, { dtype: 'q8', device: 'cpu' });

process.on('message', m => {
    if (m?.type !== 'hear') return;
    queue = queue.then(async () => {
        try {
            const out = await (await load())(m.pcm);
            process.send({ type: 'done', id: m.id, text: String(out?.text || '') });
        } catch (e) {
            process.send({ type: 'error', id: m.id, message: String(e?.message || e).slice(0, 300) });
        }
    });
});
process.on('disconnect', () => process.exit(0));
