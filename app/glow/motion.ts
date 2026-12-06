// Motion helpers for the blue-glow screens, after Apple's "Designing Fluid Interfaces" (WWDC 2018):
// springs described by response (seconds) and damping ratio, momentum projection and rubber-banding.

export const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Where a flick would come to rest, in px, for a release velocity in px/s. */
export const project = (v: number, d = 0.998) => (v / 1000) * d / (1 - d);
/** Resistance past an edge: the further past, the less it follows. */
export const rubber = (o: number, dim = 300, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o));

type To = { velocity?: number; response?: number; damping?: number; onRest?: () => void };

/** Interruptible spring: new targets start from the current value and keep the current velocity. */
export class Spring {
    x: number; v = 0; t: number;
    private raf = 0; private last = 0; private k = 0; private c = 0; private done: (() => void) | null = null;
    constructor(x: number, private o: { response?: number; damping?: number; precision?: number; onUpdate: (x: number) => void }) { this.x = this.t = x; }
    set(x: number) { this.stop(); this.x = this.t = x; this.v = 0; this.o.onUpdate(x); }
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; }
    to(t: number, o: To = {}) {
        this.t = t;
        if (o.velocity != null) this.v = o.velocity;
        const r = o.response ?? this.o.response ?? 0.4, z = o.damping ?? this.o.damping ?? 1;
        this.k = (2 * Math.PI / r) ** 2; this.c = 4 * Math.PI * z / r; this.done = o.onRest || null;
        if (reduced()) { this.set(t); const d = this.done; this.done = null; d?.(); return; }
        if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.step); }
    }
    private step = (now: number) => {
        let dt = Math.min(0.064, (now - this.last) / 1000); this.last = now;
        const h = 1 / 240, p = this.o.precision ?? 0.1;
        while (dt > 0) { const s = Math.min(h, dt); const a = -this.k * (this.x - this.t) - this.c * this.v; this.v += a * s; this.x += this.v * s; dt -= s; }
        if (Math.abs(this.v) < p * 2 && Math.abs(this.x - this.t) < p) {
            this.x = this.t; this.v = 0; this.raf = 0; this.o.onUpdate(this.x);
            const d = this.done; this.done = null; d?.(); return;
        }
        this.o.onUpdate(this.x);
        this.raf = requestAnimationFrame(this.step);
    };
}

/** Velocity from the last 100 ms of pointer positions (px/s). */
export function tracker() {
    let pts: [number, number][] = [];
    return {
        add(x: number, t: number) { pts.push([x, t]); while (pts.length > 2 && t - pts[0][1] > 100) pts.shift(); },
        v() { if (pts.length < 2) return 0; const a = pts[0], b = pts[pts.length - 1]; const dt = (b[1] - a[1]) / 1000; return dt > 0 ? (b[0] - a[0]) / dt : 0; },
    };
}
