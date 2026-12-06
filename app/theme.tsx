import { useEffect, useState } from 'react';
import { Moon, Sun, SunMoon } from 'lucide-react';

// Two looks: Dark (black, greys and one blue light) and Light (a blue sky with white clouds and frosted
// glass, app/sky.css). Auto follows the Mac or phone. The choice is kept in this browser only.
// index.html applies the saved look before the first paint; this file keeps it in step afterwards.

export type ThemePref = 'light' | 'dark' | 'auto';
type Theme = 'light' | 'dark';
const KEY = 'studio:theme';
const lightQuery = () => window.matchMedia('(prefers-color-scheme: light)');
const listeners = new Set<(p: ThemePref) => void>();

export function readPref(): ThemePref {
    try { const v = localStorage.getItem(KEY); return v === 'light' || v === 'auto' ? v : 'dark'; } catch { return 'dark'; }
}
export const resolveTheme = (p: ThemePref): Theme => p === 'auto' ? (lightQuery().matches ? 'light' : 'dark') : p;

function apply(p: ThemePref) {
    const t = resolveTheme(p), root = document.documentElement;
    root.dataset.theme = t;
    root.style.colorScheme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#1846c2' : '#000000');
}

/** Change the look. Cross-fades where the browser can, unless the person asked for less motion. */
export function setThemePref(p: ThemePref) {
    try { localStorage.setItem(KEY, p); } catch { /* private mode: the choice lasts for this page only */ }
    const swap = () => { apply(p); listeners.forEach(f => f(p)); };
    const doc = document as Document & { startViewTransition?: (fn: () => void) => unknown };
    if (doc.startViewTransition && !window.matchMedia('(prefers-reduced-motion: reduce)').matches && resolveTheme(p) !== document.documentElement.dataset.theme) doc.startViewTransition(swap);
    else swap();
}

apply(readPref());
lightQuery().addEventListener('change', () => { if (readPref() === 'auto') { apply('auto'); listeners.forEach(f => f('auto')); } });

export function useTheme() {
    const [pref, setPref] = useState(readPref);
    const [, setTick] = useState(0);
    useEffect(() => {
        const f = (p: ThemePref) => { setPref(p); setTick(t => t + 1); };
        listeners.add(f); return () => { listeners.delete(f); };
    }, []);
    return { pref, theme: resolveTheme(pref) };
}

/** One tap between the two looks (from Auto it picks the opposite of what is showing). */
export function ThemeButton({ className = 'g-circle' }: { className?: string }) {
    const { theme } = useTheme();
    const next = theme === 'light' ? 'dark' : 'light';
    return <button className={className} onClick={() => setThemePref(next)} aria-label={`Switch to ${next} mode`} title={`${next === 'light' ? 'Light' : 'Dark'} mode`}>
        {theme === 'light' ? <Moon size={19} /> : <Sun size={20} />}
    </button>;
}

const OPTIONS: [ThemePref, string, typeof Sun][] = [['light', 'Light', Sun], ['dark', 'Dark', Moon], ['auto', 'Auto', SunMoon]];
export function AppearanceSettings() {
    const { pref } = useTheme();
    return <section className="card"><h3>Appearance</h3>
        <p className="muted">Light is a blue sky with clouds and frosted glass. Dark is black with one blue light. Auto follows this device. Saved in this browser only.</p>
        <div><div className="segmented small" role="radiogroup" aria-label="Appearance">{OPTIONS.map(([p, label, Icon]) =>
            <button key={p} role="radio" aria-checked={pref === p} className={pref === p ? 'active' : ''} onClick={() => setThemePref(p)}><Icon size={15} /> {label}</button>)}</div></div>
    </section>;
}
