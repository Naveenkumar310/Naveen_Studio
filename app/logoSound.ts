// The logo's sound: "Typewriter", the owner's pick on 8 Dec 2026 (docs/concepts/logo-sounds.html). It plays with the
// entrance after the PIN (app/Brand.tsx): a small motor hums while the dot writes the N and clicks at its two turns,
// the tile locks with a clunk, each letter of "naveen studio" is typed, and the blue dot rings a typewriter bell.
// Made in code with Web Audio, so there are no sound files. Browsers allow sound only after a tap or key, so it is
// primed on the PIN keypad; on the iPhone it follows the silent switch ("ambient"); a skipped entrance stops it; and it
// can be switched off in Settings → PIN lock (kept in this browser only, like the look).

const KEY = 'studio:logo-sound';
export const logoSoundOn = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch { return true; } };
export function setLogoSound(on: boolean) { try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* private mode */ } }

let ctx: AudioContext | null = null;
let room: ConvolverNode | null = null;

/** Call from a tap or key handler (the PIN keypad): opens the audio so the entrance can play its sound. */
export function primeLogoSound() {
    if (!logoSoundOn()) return;
    try {
        const nav = navigator as Navigator & { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'ambient';
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        ctx ??= new AC();
        if (ctx.state === 'suspended') ctx.resume().catch(() => { });
    } catch { ctx = null; }
}

/** Plays the sound with an entrance that starts now. Returns a function that stops it (for a skipped entrance). */
export function playLogoSound(mode: 'full' | 'short'): () => void {
    const c = ctx;
    if (!c || c.state === 'closed' || !logoSoundOn()) return () => { };
    if (c.state === 'suspended') c.resume().catch(() => { });
    const live: AudioScheduledSourceNode[] = [];
    const out = c.createGain(); out.gain.value = .7;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
    out.connect(comp).connect(c.destination);
    if (!room) {   // a small soft room, so the bell has air around it
        const len = Math.round(c.sampleRate * 1.6), ir = c.createBuffer(2, len, c.sampleRate);
        for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); }
        room = c.createConvolver(); room.buffer = ir;
    }
    const wet = c.createGain(); wet.gain.value = .22; room.connect(wet).connect(out);
    const bus = (rev: number) => { const g = c.createGain(); g.connect(out); const s = c.createGain(); s.gain.value = rev; g.connect(s).connect(room!); return g; };
    const keep = <T extends AudioScheduledSourceNode>(n: T) => { live.push(n); return n; };
    const noiseBuf = (() => { const b = c.createBuffer(1, c.sampleRate, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; })();
    const noise = () => { const s = keep(c.createBufferSource()); s.buffer = noiseBuf; return s; };
    const speed = (x: number) => (x < .5 ? 12 * x * x : 3 * (2 - 2 * x) ** 2) / 3;   // the pen's speed (the entrance's ease), 0 to 1

    const click = (t: number, gain = .12, freq = 3500, len = .006) => {
        const s = noise(), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
        g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(.0001, t + len + .02); s.connect(f).connect(g).connect(bus(.15)); s.start(t); s.stop(t + len + .03);
    };
    const thump = (t: number, gain = .3) => {
        const o = keep(c.createOscillator()), g = c.createGain(); o.frequency.setValueAtTime(160, t); o.frequency.exponentialRampToValueAtTime(70, t + .07);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .003); g.gain.exponentialRampToValueAtTime(.0001, t + .16); o.connect(g).connect(bus(.2)); o.start(t); o.stop(t + .2);
    };
    // a small servo: a buzzy tone whose pitch and level follow the pen's speed
    const motor = (t: number, dur: number, gain = .05) => {
        const o = keep(c.createOscillator()), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; f.type = 'bandpass'; f.Q.value = 2.5; f.frequency.value = 900;
        const N = 64, fr = new Float32Array(N), gs = new Float32Array(N);
        for (let i = 0; i < N; i++) { const v = speed(i / (N - 1)); fr[i] = 70 + 110 * v; gs[i] = gain * Math.min(1, .25 + v); }
        gs[0] = 0; gs[N - 1] = 0; g.gain.value = 0; g.gain.setValueCurveAtTime(gs, t, dur); o.frequency.setValueCurveAtTime(fr, t, dur);
        o.connect(f).connect(g).connect(bus(.1)); o.start(t); o.stop(t + dur + .02);
    };
    const beep = (t: number, freq: number, len: number, gain = .035) => {
        const o = keep(c.createOscillator()), lp = c.createBiquadFilter(), g = c.createGain(); o.type = 'square'; o.frequency.value = freq; lp.type = 'lowpass'; lp.frequency.value = 3000;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + .003); g.gain.setValueAtTime(gain, t + len - .01); g.gain.linearRampToValueAtTime(0, t + len);
        o.connect(lp).connect(g).connect(bus(.25)); o.start(t); o.stop(t + len + .02);
    };
    // a small typewriter bell (C7, bell-like partials), two copies a hair apart for a little shimmer
    const bell = (t: number, gain = .16) => {
        const b = bus(1.2);
        for (const [ratio, level, share] of [[1, 1, 1], [2.76, .5, .6], [5.4, .25, .4], [8.93, .1, .25]]) for (const cents of [-2.5, 2.5]) {
            const o = keep(c.createOscillator()), g = c.createGain(), end = t + 1.6 * share;
            o.frequency.value = 2093 * ratio; o.detune.value = cents;
            g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * level / 2, t + .004); g.gain.exponentialRampToValueAtTime(.0001, end);
            o.connect(g).connect(b); o.start(t); o.stop(end + .05);
        }
    };

    // The beats come from the entrance's own timings (app/Brand.tsx). A Bluetooth headset's delay is taken off, up to 90 ms.
    const t0 = c.currentTime - Math.min(.09, c.outputLatency || c.baseLatency || 0) + .01;
    if (mode === 'full') {
        click(t0 + .10, .1, 5000);                                         // the dot appears
        motor(t0 + .35, .71); click(t0 + .662, .12, 2600); click(t0 + .768, .12, 2600);   // it writes the N; its two turns
        click(t0 + 1.06, .08, 4200); beep(t0 + 1.10, 1318.5, .05);          // the hop up into the bite
        thump(t0 + 1.32, .32); click(t0 + 1.322, .22, 1800, .012); beep(t0 + 1.42, 1760, .06);   // the tile locks
        for (let i = 0; i < 12; i++) { const at = t0 + 1.44 + i * .026; click(at, .07 + Math.random() * .04, 2400 + Math.random() * 1400, .008); thump(at, .04); }  // the name is typed
        bell(t0 + 1.90);                                                    // the blue dot of "studio."
        motor(t0 + 2.08, .5, .035);                                         // the logo flies to the top bar
    } else {
        thump(t0 + .08, .26); click(t0 + .082, .18, 1800, .012);
        for (let i = 0; i < 6; i++) click(t0 + .14 + i * .03, .08, 2600 + Math.random() * 1200, .008);
        bell(t0 + .36, .1); motor(t0 + .56, .4, .03);
    }
    return () => {
        const now = c.currentTime;
        out.gain.setTargetAtTime(0, now, .015);
        for (const n of live) { try { n.stop(now + .08); } catch { /* already stopped */ } }
    };
}
