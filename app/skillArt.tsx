import type { CSSProperties } from 'react';
import {
    DoorClosed, DoorOpen, Workflow, Sunrise, Brain, WandSparkles, Puzzle, ScanEye, Ruler, Blocks, Gem, Rocket, Orbit, Clapperboard,
    Monitor, Smartphone, ImagePlus, Brush, Lightbulb, LayoutGrid, Presentation, Sheet, FileText, FileType, NotebookPen, Link, Square,
    Grid3x3, Crown, RefreshCcw, ScrollText, Layers, BadgeCheck, Briefcase, Palette, Sparkles, type LucideIcon
} from 'lucide-react';

// Every skill gets its own icon: a glossy gradient tile with a symbol for what it does. The symbol comes
// from the skill's name (or its description), the colours from its kind, and a hash of the name varies the
// shade, angle and highlight, so the same skill always looks the same and two skills rarely look alike.

export const kinds = ['Design', 'Motion', 'Images', 'Documents', 'Workflow', 'Build', 'Other'] as const;
export type Kind = typeof kinds[number];
const hues: Record<Kind, number> = { Design: 278, Motion: 330, Images: 18, Documents: 214, Workflow: 158, Build: 40, Other: 248 };

const byName: [RegExp, LucideIcon, Kind][] = [
    [/close-session/, DoorClosed, 'Workflow'], [/open-session|resume/, DoorOpen, 'Workflow'], [/flowchart|flow-?map/, Workflow, 'Workflow'],
    [/morning/, Sunrise, 'Workflow'], [/memory/, Brain, 'Workflow'], [/skill-creator|skill-dev/, WandSparkles, 'Build'],
    [/plugin/, Puzzle, 'Build'], [/review/, ScanEye, 'Build'], [/guideline/, Ruler, 'Design'], [/component|-add$/, Blocks, 'Build'],
    [/brand/, Gem, 'Design'], [/saas-animation/, Rocket, 'Motion'], [/animat/, Orbit, 'Motion'], [/motion|video|film/, Clapperboard, 'Motion'],
    [/imagegen.*web/, Monitor, 'Images'], [/imagegen.*mobile|mobile/, Smartphone, 'Images'], [/image/, ImagePlus, 'Images'],
    [/illustrat/, Brush, 'Images'], [/did-you-know|post$/, Lightbulb, 'Images'], [/google-workspace/, LayoutGrid, 'Documents'],
    [/pptx|slides/, Presentation, 'Documents'], [/xlsx|sheet/, Sheet, 'Documents'], [/docx/, FileText, 'Documents'], [/pdf/, FileType, 'Documents'],
    [/^docs?$/, NotebookPen, 'Documents'], [/link/, Link, 'Build'], [/minimal/, Square, 'Design'], [/brutal/, Grid3x3, 'Design'],
    [/high-end|premium/, Crown, 'Design'], [/redesign/, RefreshCcw, 'Design'], [/output|enforce/, ScrollText, 'Build'], [/stitch/, Layers, 'Design'],
    [/impeccable|polish/, BadgeCheck, 'Design'], [/portfolio/, Briefcase, 'Images'], [/taste|design|ui/, Palette, 'Design']
];
const byText: [RegExp, Kind][] = [
    [/\b(docx?|pdf|pptx|xlsx|spreadsheet|slides?|word document|presentation)\b/, 'Documents'], [/animat|motion|video/, 'Motion'],
    [/image|illustrat|graphic|banner|photo/, 'Images'], [/design|ui\b|ux\b|visual|layout|typograph|interface/, 'Design'],
    [/session|handoff|workflow|process|memory|brief/, 'Workflow'], [/code|component|plugin|build|api|review|test/, 'Build']
];
const fallback: Record<Kind, LucideIcon> = { Design: Palette, Motion: Clapperboard, Images: ImagePlus, Documents: FileText, Workflow, Build: Blocks, Other: Sparkles };

function fnv(text: string) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
}

export function skillArt(name: string, description = '') {
    const n = name.toLowerCase();
    const rule = byName.find(([re]) => re.test(n));
    const kind: Kind = rule?.[2] || byText.find(([re]) => re.test(description.toLowerCase()))?.[1] || 'Other';
    const h = fnv(n);
    const hue = (hues[kind] + (h % 41) - 20 + 360) % 360;
    return {
        kind, Icon: rule?.[1] || fallback[kind],
        h1: hue, h2: (hue + 24 + ((h >> 6) % 30)) % 360, angle: 120 + ((h >> 11) % 100),
        orbX: -18 + ((h >> 3) % 50), orbY: -22 + ((h >> 9) % 34)
    };
}

export function SkillIcon({ name, description = '', size = 48 }: { name: string; description?: string; size?: number }) {
    const art = skillArt(name, description);
    const style = {
        width: size, height: size, '--h1': art.h1, '--h2': art.h2, '--angle': `${art.angle}deg`, '--orb-x': `${art.orbX}%`, '--orb-y': `${art.orbY}%`
    } as CSSProperties;
    return <span className={'skill-icon' + (size < 30 ? ' tiny' : '')} style={style} aria-hidden="true">
        <span className="skill-icon-orb" />
        <art.Icon size={Math.round(size * 0.46)} strokeWidth={size < 30 ? 2.4 : 2} />
    </span>;
}

/** A folder like an app icon (the owner's reference): a glossy black tile with cards rising out of a frosted
 *  glass pocket; the front card carries the first skill's symbol; a small mark sits in the corner. */
export function FolderArt({ skills, label = '' }: { skills: { name: string; description: string }[]; label?: string }) {
    const first = skills[0];
    const mark = label.split(/[\s·_/-]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toLowerCase() || 'sk';
    return <span className="fa" aria-hidden="true">
        <span className="fa-paper p3" />
        <span className="fa-paper p2" />
        <span className="fa-paper p1"><span className="fa-sticker">{first ? <SkillIcon name={first.name} description={first.description} size={30} /> : null}</span></span>
        <span className="fa-pocket" />
        <span className="fa-mark">{mark}—</span>
        <span className="fa-count">{skills.length}</span>
    </span>;
}
