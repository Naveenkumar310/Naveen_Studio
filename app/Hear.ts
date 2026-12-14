// Talk to KAIRO in any browser (server/hearing.js): record from the microphone while you speak, stop by itself after
// about a second of quiet (or when you tap again), and hand back 16 kHz mono samples for the Mac to write down.
// The sound stays in this page's memory until it is sent; nothing is saved.

export const RATE = 16000;
export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';

export type Recording = { done: Promise<Float32Array>; stop: () => void; cancel: () => void };

/** Averages the input down to 16 kHz (the browser picks its own rate; Firefox refuses a 16 kHz context on a microphone). */
export function downsample(input: Float32Array, from: number, to = RATE) {
    if (from === to) return input;
    const ratio = from / to, out = new Float32Array(Math.floor(input.length / ratio));
    for (let i = 0; i < out.length; i++) {
        const a = Math.floor(i * ratio), b = Math.min(input.length, Math.floor((i + 1) * ratio));
        let sum = 0; for (let j = a; j < b; j++) sum += input[j];
        out[i] = b > a ? sum / (b - a) : input[a] || 0;
    }
    return out;
}

/**
 * Starts listening. `onLevel` gets 0–1 while it records (for the orb). Ends after `quietMs` of quiet once you have
 * spoken, after `waitMs` if you never speak, or at `maxMs`.
 */
export function record({ onLevel, maxMs = 15000, quietMs = 1100, waitMs = 7000 }: { onLevel?: (v: number) => void; maxMs?: number; quietMs?: number; waitMs?: number } = {}): Recording {
    let finish: (pcm: Float32Array) => void = () => { }, fail: (e: Error) => void = () => { };
    const done = new Promise<Float32Array>((res, rej) => { finish = res; fail = rej; });
    let stream: MediaStream | null = null, ctx: AudioContext | null = null, node: ScriptProcessorNode | null = null, ended = false;
    const chunks: Float32Array[] = [];
    let heard = false, lastLoud = 0, started = 0;
    function close() {
        node?.disconnect(); stream?.getTracks().forEach(t => t.stop()); void ctx?.close().catch(() => { });
        node = null; stream = null;
    }
    function end(keep: boolean) {
        if (ended) return; ended = true;
        const rate = ctx?.sampleRate || RATE;
        close(); onLevel?.(0);
        if (!keep) return fail(Object.assign(new Error('Stopped'), { name: 'AbortError' }));
        const all = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
        let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; }
        finish(heard ? downsample(all, rate) : new Float32Array(0));
    }
    (async () => {
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
            if (ended) { close(); return; }
            ctx = new AudioContext();
            if (ctx.state === 'suspended') await ctx.resume();
            const src = ctx.createMediaStreamSource(stream);
            node = ctx.createScriptProcessor(4096, 1, 1);
            started = performance.now();
            node.onaudioprocess = e => {
                if (ended) return;
                const data = new Float32Array(e.inputBuffer.getChannelData(0));
                chunks.push(data);
                let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
                const rms = Math.sqrt(sum / data.length), now = performance.now();
                onLevel?.(Math.min(1, rms * 8));
                if (rms > 0.02) { heard = true; lastLoud = now; }
                if (heard && now - lastLoud > quietMs) end(true);
                else if (!heard && now - started > waitMs) end(true);
                else if (now - started > maxMs) end(true);
            };
            src.connect(node); node.connect(ctx.destination);
        } catch (e) {
            ended = true; close();
            const name = (e as Error)?.name;
            fail(new Error(name === 'NotAllowedError' ? 'The microphone is blocked for Naveen Studio. Allow it in the browser’s site settings, then try again.'
                : name === 'NotFoundError' ? 'No microphone was found.' : 'The microphone could not start: ' + ((e as Error)?.message || name)));
        }
    })();
    return { done, stop: () => end(true), cancel: () => end(false) };
}
