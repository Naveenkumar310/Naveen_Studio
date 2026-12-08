import { useId, useLayoutEffect, useRef } from 'react';
import './brand.css';
import { playLogoSound } from './logoSound';

// The Naveen Studio brand: the "Bite" logo (a soft N whose right stem is bitten round, with the dot sitting
// in the bite), the "naveen studio." wordmark, and the "Write" entrance that plays after the PIN: the dot
// writes the N in one line, hops into the bite, the tile forms, the name rises, and the logo flies to the
// top bar. Designs: docs/concepts/studio-logo.html (logo) and docs/concepts/studio-mark.html (entrance). Its sound,
// "Typewriter", is app/logoSound.ts (docs/concepts/logo-sounds.html).

const CORE = '33.5,66.5 33.5,33.5 39.5,33.5 61.5,60.4 61.5,33.5 66.5,33.5 66.5,66.5 60.5,66.5 38.5,39.6 38.5,66.5';
const BITE = { cx: 64, cy: 34, r: 10.5 };
const DOT = { cx: 64, cy: 34, r: 6 };
const WRITE = 'M36 74V28L64 72V34'; // the order you would write it: up, down the diagonal, up into the bite
const GS = 1.1;                     // the letter's size inside the tile
const SQ = (() => {                 // iOS-like squircle (superellipse, n = 5)
    const N = 120, n = 5; let d = '';
    for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        d += (i ? 'L' : 'M') + (50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n)).toFixed(2) + ' ' + (50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n)).toFixed(2);
    }
    return d + 'Z';
})();

/** The Bite logo. Colours come from --logo-tile, --logo-ink and --logo-dot (blue tile, white N and dot by default). */
export function BiteLogo({ className = '', write = false }: { className?: string; write?: boolean }) {
    const id = useId().replace(/[^\w-]/g, '');
    return <svg className={'bite' + (className ? ' ' + className : '')} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
        <path className="bite-tile" d={SQ} />
        <g className="bite-glyph" transform={`translate(50 50) scale(${GS}) translate(-50 -50)`}>
            <mask id={`bb${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
                <rect width="100" height="100" fill="#fff" /><circle cx={BITE.cx} cy={BITE.cy} r={BITE.r} fill="#000" />
            </mask>
            {write && <mask id={`bw${id}`} maskUnits="userSpaceOnUse" x="-20" y="-20" width="140" height="140">
                <path className="bite-pen" d={WRITE} fill="none" stroke="#fff" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
            </mask>}
            <g mask={`url(#bb${id})`}><g mask={write ? `url(#bw${id})` : undefined}>
                <polygon className="bite-n" points={CORE} strokeWidth="7" strokeLinejoin="round" />
            </g></g>
            <circle className="bite-dot" cx={DOT.cx} cy={DOT.cy} r={DOT.r} />
        </g>
    </svg>;
}

/** "naveen studio." — letters can be split for the entrance. */
export function BrandWord({ className = '', split = false }: { className?: string; split?: boolean }) {
    const chars = (s: string) => split ? [...s].map((c, i) => <span key={i} className="ch">{c}</span>) : s;
    return <span className={'brand-word' + (className ? ' ' + className : '')}><b>{chars('naveen')}</b><em>{chars('studio')}</em><i>{chars('.')}</i></span>;
}

export type EntranceMode = 'full' | 'short';

/** The full entrance the first time each day, a short one after that. */
export function entranceMode(): EntranceMode {
    const today = new Date().toLocaleDateString('en-CA');
    try {
        if (localStorage.getItem('studio:entrance') === today) return 'short';
        localStorage.setItem('studio:entrance', today);
    } catch { /* private mode: always the full one */ }
    return 'full';
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const easeIO = (t: number) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a: string, b: string, p: number) => { const x = rgb(a), y = rgb(b); return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * p)).join(',')})`; };

/** Full-screen entrance over the app. Any tap or key skips it; Reduce Motion makes it a short fade. */
export function Entrance({ mode, done }: { mode: EntranceMode; done: () => void }) {
    const root = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = root.current!, html = document.documentElement;
        const light = html.dataset.theme === 'light', reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
        const $ = <T extends Element>(s: string) => el.querySelector(s) as T;
        const logo = $<SVGSVGElement>('.ent-logo'), word = $<HTMLElement>('.ent-word'), lockup = $<HTMLElement>('.ent-lockup');
        const tile = $<SVGPathElement>('.bite-tile'), glyph = $<SVGGElement>('.bite-glyph'), n = $<SVGPolygonElement>('.bite-n'), dot = $<SVGCircleElement>('.bite-dot');
        const anims: Animation[] = [];
        let raf = 0, ended = false, flown = false, stopSound: (() => void) | null = null;
        // One clock for everything: it starts on the first painted frame (the app mounting underneath can keep
        // the browser busy for a moment), and every animation is paused and moved to that clock's time each frame.
        let start = -1;
        const seq = (target: Element | null, pts: [number, Keyframe, string?][]) => {
            if (!target) return;
            const t0 = pts[0][0], dur = Math.max(1, pts[pts.length - 1][0] - t0);
            const a = target.animate(pts.map(([t, k, e]) => ({ ...k, offset: (t - t0) / dur, easing: e || 'linear' })), { delay: t0, duration: dur, fill: 'both' });
            a.pause(); a.currentTime = 0; anims.push(a);
        };
        const ink = light ? '#0b1a3a' : '#ffffff', dotEnd = light ? '#2f6dff' : '#ffffff', tileEnd = light ? '#ffffff' : '#2f6dff';
        tile.style.fill = tileEnd;
        html.classList.add('studio-entering');

        // skipped: the sound stops with the picture; at the natural end its last notes ring out
        const finish = (skipped = false) => {
            if (ended) return;
            ended = true; cancelAnimationFrame(raf);
            if (skipped) stopSound?.();
            el.style.visibility = 'hidden'; // hide first, so cancelling the animations can't flash a frame
            anims.forEach(a => a.cancel());
            html.classList.remove('studio-entering');
            done();
        };
        const skip = (e: Event) => { if (e instanceof KeyboardEvent && (e.metaKey || e.ctrlKey || e.altKey)) return; finish(true); };
        window.addEventListener('pointerdown', skip, true);
        window.addEventListener('keydown', skip, true);

        // Timings (ms). Full: the dot writes the N. Short: the finished logo appears and goes straight up.
        const full = mode === 'full' && !reduced;
        const T = reduced ? { fly: 0, out: 380, end: 620 } : full ? { fly: 2100, out: 2160, end: 2860 } : { fly: 560, out: 600, end: 1180 };

        let drawFrame = (_t: number) => { };
        if (full) {
            const pen = $<SVGPathElement>('.bite-pen'), L = pen.getTotalLength(), reveal = L - 6;
            pen.style.strokeDasharray = `${L} ${L}`;
            // the dot is the pen: it writes the N, then hops up into the bite; colours settle as the tile arrives
            drawFrame = t => {
                const p = easeIO(clamp((t - 350) / 710)), hop = clamp((t - 1060) / 260), q = clamp((t - 1060) / 300);
                pen.style.strokeDashoffset = String(L - p * reveal);
                const pt = pen.getPointAtLength(Math.max(.01, p * reveal + hop * 6));
                dot.setAttribute('cx', String(pt.x)); dot.setAttribute('cy', String(pt.y - Math.sin(hop * Math.PI) * 2.2));
                const pop = clamp((t - 100) / 220);
                dot.setAttribute('r', String(DOT.r * (t < 100 ? 0 : pop < 1 ? easeOut(pop) * 1.2 : 1 + .2 * (1 - q))));
                dot.style.fill = mix(light ? '#0b1a3a' : '#2f6dff', dotEnd, q);
                n.style.fill = n.style.stroke = light ? mix('#ffffff', ink, q) : ink;
            };
            drawFrame(0);
            const shift = (lockup.getBoundingClientRect().width - logo.getBoundingClientRect().width) / 2;
            seq(lockup, [[0, { transform: `translateX(${shift}px)` }], [1380, { transform: `translateX(${shift}px)` }, 'cubic-bezier(.65,0,.25,1)'], [2000, { transform: 'translateX(0px)' }]]);
            seq(tile, [[0, { opacity: 0, transform: 'scale(.62)' }], [1040, { opacity: 0, transform: 'scale(.62)' }, 'cubic-bezier(.2,.9,.3,1.12)'], [1400, { opacity: 1, transform: 'scale(1)' }]]);
            seq(glyph, [[0, { transform: 'translate(50px,50px) scale(1.4) translate(-50px,-50px)' }], [1040, { transform: 'translate(50px,50px) scale(1.4) translate(-50px,-50px)' }, 'cubic-bezier(.2,.9,.3,1)'], [1400, { transform: `translate(50px,50px) scale(${GS}) translate(-50px,-50px)` }]]);
            seq($('.ent-hint'), [[0, { opacity: 0 }], [500, { opacity: 0 }], [800, { opacity: 1 }], [1900, { opacity: 1 }], [2100, { opacity: 0 }]]);
            rise(word, 1440, 26, 560);
        } else {
            n.style.fill = n.style.stroke = ink; dot.style.fill = dotEnd;
            if (!reduced) {
                seq(logo, [[0, { opacity: 0, transform: 'scale(.86)' }, 'cubic-bezier(.2,.9,.3,1.1)'], [320, { opacity: 1, transform: 'scale(1)' }]]);
                rise(word, 60, 14, 380);
            }
        }
        // the light behind: the PIN screen's top glow, a soft bloom behind the logo, then it all fades into Home
        seq($('.ent-bloom'), reduced ? [[0, { opacity: 1 }], [1, { opacity: 1 }]] : [[0, { opacity: 0, transform: 'scale(.6)' }], [full ? 100 : 0, { opacity: 0, transform: 'scale(.6)' }, 'cubic-bezier(.2,.8,.2,1)'], [full ? 800 : 400, { opacity: 1, transform: 'scale(1)' }]]);
        seq($('.ent-bg'), [[0, { opacity: 1 }], [T.out, { opacity: 1 }, 'cubic-bezier(.4,0,.2,1)'], [T.end - 100, { opacity: 0 }]]);
        if (reduced) seq($('.ent-center'), [[0, { opacity: 1 }], [T.out, { opacity: 1 }], [T.end - 100, { opacity: 0 }]]);

        // The logo and the name fly to where they live in the top bar. Measured when the flight starts,
        // so whatever page opens underneath, they land on the real thing.
        const fly = (now: number) => {
            flown = true;
            const target = document.querySelector('.g-top .g-wordmark');
            const to = (sel: string) => { const r = target?.querySelector(sel)?.getBoundingClientRect(); return r && r.width > 0 ? r : null; };
            const pairs: [Element, DOMRect | null][] = [[logo, to('.bite')], [word, to('.brand-word')]];
            const dur = mode === 'full' ? 720 : 560;
            for (const [from, dest] of pairs) {
                const r = from.getBoundingClientRect();
                const frames: Keyframe[] = dest
                    ? [{ transform: 'translate(0px,0px) scale(1)', opacity: 1 }, { transform: `translate(${dest.left - r.left}px,${dest.top - r.top}px) scale(${dest.height / r.height})`, opacity: 1 }]
                    : [{ opacity: 1 }, { opacity: 0 }];
                const a = from.animate(frames, { delay: T.fly, duration: dur, easing: 'cubic-bezier(.75,0,.2,1)', fill: 'forwards' });
                a.pause(); a.currentTime = now; anims.push(a);
            }
        };
        const tick = (now: number) => {
            if (ended) return;
            if (start < 0) { start = now; stopSound = playLogoSound(full ? 'full' : 'short'); }   // on the first painted frame, with the picture
            const t = now - start;
            anims.forEach(a => { a.currentTime = t; });
            drawFrame(t);
            if (!reduced && !flown && t >= T.fly) fly(t);
            if (t >= T.end) { finish(); return; }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);

        function rise(w: HTMLElement, at: number, stagger: number, dur: number) {
            const letters = [...w.querySelectorAll('.ch')];
            letters.forEach((c, i) => {
                const last = i === letters.length - 1, t = at + i * stagger + (last ? 120 : 0);
                if (last) seq(c, [[0, { opacity: 0, transform: 'scale(0)' }], [t, { opacity: 0, transform: 'scale(0)' }, 'cubic-bezier(.34,1.8,.5,1)'], [t + 420, { opacity: 1, transform: 'scale(1)' }]]);
                else seq(c, [[0, { opacity: 0, transform: 'translateY(.5em)', filter: 'blur(8px)' }], [t, { opacity: 0, transform: 'translateY(.5em)', filter: 'blur(8px)' }, 'cubic-bezier(.2,.8,.2,1)'], [t + dur, { opacity: 1, transform: 'translateY(0em)', filter: 'blur(0px)' }]]);
            });
        }

        return () => {
            if (!ended) stopSound?.();
            ended = true; cancelAnimationFrame(raf);
            window.removeEventListener('pointerdown', skip, true);
            window.removeEventListener('keydown', skip, true);
            html.classList.remove('studio-entering');
        };
    }, []);
    return <div className="ent" ref={root} aria-hidden="true">
        <div className="ent-bg"><i className="ent-glow" /><i className="ent-bloom" /><span className="ent-grain" /></div>
        <div className="ent-center"><div className="ent-lockup"><BiteLogo className="ent-logo" write={mode === 'full'} /><BrandWord className="ent-word" split /></div></div>
        <p className="ent-hint">Tap to skip</p>
    </div>;
}
