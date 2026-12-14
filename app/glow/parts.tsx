import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { Spring, clamp, project, rubber, tracker, reduced } from './motion';
import { initials } from '../model';

// Shared pieces of the blue-glow design (docs/concepts/blue-glow.html): dot-matrix numbers, the dot sphere,
// the slide control, glossy orbs and the studio face.

const GL: Record<string, string[]> = {
    '0': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'], '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
    '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'], '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
    '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'], '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
    '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'], '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
    '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'], '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
    '.': ['0', '0', '0', '0', '0', '0', '1'], '-': ['000', '000', '000', '111', '000', '000', '000'],
};
/** A number drawn in white dots (5×7 per digit). Letters other than digits, "." and "-" are dropped. */
export function DotMatrix({ value, label, animate = true }: { value: string | number; label?: string; animate?: boolean }) {
    const text = [...String(value)].filter(c => GL[c]).join('').slice(0, 7) || '-';
    return <div className="g-dm" role="img" aria-label={label || String(value)}>
        <div className={'g-dm-row' + (animate ? ' anim' : '')} key={animate ? text : 'still'}>
            {[...text].map((ch, n) => <span key={n} className="g-dm-g" style={{ '--cols': GL[ch][0].length } as CSSProperties}>
                {GL[ch].join('').split('').map((b, i) => <i key={i} className={b === '1' ? 'on' : ''} style={b === '1' && animate ? { '--dl': `${(i * 37 + n * 53) % 180}ms` } as CSSProperties : undefined} />)}
            </span>)}
        </div>
    </div>;
}

const smooth = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** A slowly turning sphere of dots, lit from the top left, with an empty middle for a number (`hollow`, the default;
 *  Home A draws it full). `scanning` sweeps a blue band. */
export function DotSphere({ scanning = false, n = 640, hollow = true }: { scanning?: boolean; n?: number; hollow?: boolean }) {
    const ref = useRef<HTMLCanvasElement>(null);
    const scan = useRef(scanning); scan.current = scanning;
    useEffect(() => {
        const cv = ref.current!, ctx = cv.getContext('2d'); if (!ctx) return;
        const ga = Math.PI * (3 - Math.sqrt(5)), pts: [number, number, number][] = [];
        for (let i = 0; i < n; i++) { const y = 1 - (i / (n - 1)) * 2, r = Math.sqrt(1 - y * y), t = ga * i; pts.push([Math.cos(t) * r, y, Math.sin(t) * r]); }
        const L = [-0.55, -0.65, 0.55], m = Math.hypot(...L), [lx, ly, lz] = L.map(v => v / m);
        let w = 0, h = 0, a = 0.6, last = performance.now(), raf = 0, band = -1.4, visible = true;
        const size = () => {
            w = cv.clientWidth; h = cv.clientHeight; const dpr = Math.min(2, window.devicePixelRatio || 1);
            cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        const draw = () => {
            ctx.clearRect(0, 0, w, h);
            const R = Math.min(w, h) * 0.45, cx = w / 2, cy = h / 2, ca = Math.cos(a), sa = Math.sin(a), ct = Math.cos(-0.38), st = Math.sin(-0.38);
            const sweeping = scan.current || band > -1.4;
            for (const [x, y, z] of pts) {
                const x1 = x * ca + z * sa, z1 = -x * sa + z * ca, y2 = y * ct - z1 * st, z2 = y * st + z1 * ct;
                let al: number, r: number;
                if (z2 < 0) { al = 0.03 + 0.05 * (1 + z2); r = 0.8; }
                else { al = (0.1 + 0.9 * Math.pow(Math.max(0, x1 * lx + y2 * ly + z2 * lz), 1.4)) * (hollow ? 0.1 + 0.9 * smooth(0.3, 0.82, Math.hypot(x1, y2)) : 1); r = (0.9 + 1.5 * z2) * (hollow ? 1 : R / 95); }
                let k = 0;
                if (sweeping) { k = Math.exp(-((y2 - band) ** 2) / 0.012); if (k > 0.02) { al = Math.max(al, k * 0.95); r += k * 0.8; } else k = 0; }
                ctx.fillStyle = k ? `rgba(${Math.round(255 - 160 * k)},${Math.round(255 - 100 * k)},255,${al})` : `rgba(255,255,255,${al})`;
                ctx.beginPath(); ctx.arc(cx + x1 * R, cy + y2 * R, r, 0, 6.2832); ctx.fill();
            }
        };
        const frame = (t: number) => {
            const dt = t - last; last = t;
            a += dt * 0.00014;
            if (scan.current || band > -1.4) { band += dt * 0.0011; if (band > 1.4) band = scan.current ? -1.4 : -1.5; }
            if (visible) draw();
            raf = requestAnimationFrame(frame);
        };
        size(); draw();
        const ro = new ResizeObserver(() => { size(); draw(); }); ro.observe(cv);
        const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(cv);
        if (!reduced()) raf = requestAnimationFrame(frame);
        return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
    }, [n, hollow]);
    return <canvas ref={ref} className="g-sphere" aria-hidden="true" />;
}

/** White knob in a glass track. Tap the knob for `onTap`; slide it (or tap the label) to commit. */
export function Slider({ label, onCommit, onTap, hold = 420, disabled }: { label: string; onCommit: () => void; onTap?: () => void; hold?: number; disabled?: boolean }) {
    const track = useRef<HTMLDivElement>(null), knob = useRef<HTMLButtonElement>(null), text = useRef<HTMLButtonElement>(null);
    const sp = useRef<Spring | null>(null);
    const travel = () => (track.current?.clientWidth || 0) - (knob.current?.offsetWidth || 0) - 12;
    if (!sp.current) sp.current = new Spring(0, { response: 0.35, precision: 0.2, onUpdate: x => {
        if (knob.current) knob.current.style.transform = `translateX(${x}px)`;
        if (text.current) text.current.style.opacity = String(clamp(1 - x / (Math.max(1, travel()) * 0.55), 0, 1));
    } });
    useEffect(() => () => sp.current?.stop(), []);
    const latest = useRef({ onCommit, onTap, hold }); latest.current = { onCommit, onTap, hold };
    const commit = (v = 0) => sp.current!.to(travel(), { velocity: v, damping: 1, onRest: () => { latest.current.onCommit(); setTimeout(() => sp.current!.to(0, { response: 0.5 }), latest.current.hold); } });
    const g = useRef<{ x: number; s: number; m: boolean; tr: ReturnType<typeof tracker> } | null>(null);
    const nudge = () => sp.current!.to(36, { response: 0.25, onRest: () => sp.current!.to(0, { damping: 0.6, response: 0.45 }) });
    return <div className={'g-track' + (disabled ? ' off' : '')} ref={track}>
        <button className="g-knob" ref={knob} aria-label={onTap ? 'Next' : label} disabled={disabled} style={{ transform: 'translateX(0px)' }}
            onPointerDown={e => { if (disabled) return; e.currentTarget.setPointerCapture(e.pointerId); sp.current!.stop(); g.current = { x: e.clientX, s: sp.current!.x, m: false, tr: tracker() }; g.current.tr.add(e.clientX, e.timeStamp); }}
            onPointerMove={e => {
                const G = g.current; if (!G) return; const dx = e.clientX - G.x;
                if (!G.m && Math.abs(dx) > 5) G.m = true; if (!G.m) return;
                const T = travel(); let x = G.s + dx; if (x < 0) x = -rubber(-x, 120); if (x > T) x = T + rubber(x - T, 120);
                sp.current!.set(x); G.tr.add(e.clientX, e.timeStamp);
            }}
            onPointerUp={() => {
                const G = g.current; g.current = null; if (!G) return;
                if (!G.m) { if (latest.current.onTap) latest.current.onTap(); else nudge(); return; }
                const v = G.tr.v(); if (sp.current!.x + project(v, 0.99) > travel() * 0.62) commit(v); else sp.current!.to(0, { velocity: v, damping: 0.78 });
            }}
            onPointerCancel={() => { g.current = null; sp.current!.to(0); }}
            onClick={e => { if (e.detail === 0) { if (latest.current.onTap) latest.current.onTap(); else commit(); } }}>
            <ArrowRight size={22} />
        </button>
        <button className="g-track-label" ref={text} disabled={disabled} onClick={() => commit()}><span>{label}</span><span className="g-chev" aria-hidden="true"><ChevronRight size={16} /><ChevronRight size={16} /></span></button>
    </div>;
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
/** Shape tells kinds apart; colour stays the one blue. */
export const shapeOf = (kind: string, name: string) => kind === 'Web' ? 'squircle' : kind === 'Mobile' ? 'capsule' : kind === 'Tool' ? 'ring' : (['circle', 'blob', 'diamond'] as const)[hash(name) % 3];
export function Orb({ name, kind, size = 96, label }: { name: string; kind: string; size?: number; label?: string }) {
    const shape = shapeOf(kind, name);
    return <span className={'g-orb ' + shape} style={{ '--s': size + 'px' } as CSSProperties} aria-hidden={label ? undefined : true} aria-label={label}>
        <span className="g-mono">{initials(name).slice(0, 2)}</span>
    </span>;
}

/** The studio face: a glossy blue squircle whose eyes follow the pointer and blink. */
export function Face({ size = 84, mood = 'idle', look }: { size?: number; mood?: 'idle' | 'happy' | 'sad'; look?: [number, number] | null }) {
    const ref = useRef<HTMLSpanElement>(null);
    const [eyes, setEyes] = useState<[number, number]>([0, 0]);
    const [blink, setBlink] = useState(false);
    useEffect(() => {
        if (look) return;
        const move = (e: PointerEvent) => {
            const r = ref.current?.getBoundingClientRect(); if (!r) return;
            const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), m = Math.hypot(dx, dy) || 1, k = Math.min(1, m / 220);
            setEyes([dx / m * k * size * 0.1, dy / m * k * size * 0.07]);
        };
        window.addEventListener('pointermove', move);
        return () => window.removeEventListener('pointermove', move);
    }, [look, size]);
    useEffect(() => {
        if (reduced()) return;
        let t = 0;
        const next = () => { t = window.setTimeout(() => { setBlink(true); window.setTimeout(() => setBlink(false), 130); next(); }, 2400 + Math.random() * 2600); };
        next(); return () => clearTimeout(t);
    }, []);
    const [x, y] = look || eyes;
    return <span ref={ref} className={`g-orb squircle g-face ${mood}${blink && mood === 'idle' ? ' blink' : ''}`} style={{ '--s': size + 'px' } as CSSProperties} aria-hidden="true">
        <span className="g-eyes" style={{ transform: `translate(${x}px, ${y}px)` }}><i /><i /></span>
    </span>;
}

/** The light behind Today: soft blue blobs that move to a new place for each story. */
export function Glow({ scene = 0 }: { scene?: number }) {
    return <div className="g-glow" data-scene={scene % 4} aria-hidden="true"><i className="b4" /><i className="b1" /><i className="b2" /><i className="b3" /><span className="g-grain" /><span className="g-fade" /></div>;
}
