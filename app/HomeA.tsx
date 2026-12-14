import { useId, type ReactNode, type RefObject } from 'react';
import { ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, GitBranch, Inbox, Lightbulb, ListChecks, Menu, Mic, Plus, Sparkles, Volume2, Download, type LucideIcon } from 'lucide-react';
import { BiteLogo } from './Brand';
import { DotSphere } from './glow/parts';
import { speak, stopVoice, usePlay, useVoiceStatus, voiceReady } from './Voice';

// Home, direction A "Like the reference" (owner, 14 Dec; docs/concepts/studio-structure.html, section 0): a fixed top
// row (Spaces · the studio pill · KAIRO reads), the dot sphere, one line for the part of the day, one sentence that
// names the most important thing and why, chips that lead somewhere, four Today cards, and the ask bar. Content rules
// (owner: "content wise need more improvement"): the sentence never gives a count alone; each card is one action with a
// short line; nothing is shown empty; old tasks are grouped; the time of day changes the words. One font: Studio Sans.

export type Chip = { key: string; Icon: LucideIcon; label: string; run: () => void };
export type Card = { key: string; Icon: LucideIcon; title: string; line: string; run: () => void; hot?: boolean; tag?: string };
export const ICONS = { book: BookOpen, cal: CalendarDays, git: GitBranch, inbox: Inbox, idea: Lightbulb, list: ListChecks, spark: Sparkles, pull: Download, done: Check };

export function HomeTop({ workspace, place, spaces, getText, openVoices }: {
    workspace: string; place: string; spaces: () => void; getText: () => string; openVoices?: () => void;
}) {
    const key = useId(), s = useVoiceStatus(), p = usePlay();
    const mine = p?.key === key, busy = mine && (p!.phase === 'preparing' || p!.phase === 'speaking');
    const read = () => {
        if (busy) return stopVoice();
        if (!voiceReady(s)) return openVoices?.();
        void speak(key, workspace, { who: 'kairo', text: getText() });
    };
    return <div className="ha-top">
        <button className="ha-circ" onClick={spaces} aria-label="Spaces"><Menu size={21} /></button>
        <button className="ha-pill" onClick={spaces} aria-label={`Naveen Studio, ${place}. Open Spaces`}>
            <BiteLogo /><span><b>Naveen Studio</b><small>{place}</small></span>
        </button>
        <button className={'ha-circ' + (busy ? ' on' : '')} onClick={read} aria-pressed={busy}
            aria-label={busy ? 'Stop KAIRO' : voiceReady(s) ? 'KAIRO reads this aloud' : 'Set up voices to hear KAIRO'}><Volume2 size={21} /></button>
    </div>;
}

/** The sphere with its orbit and one blue moon: the back of the orbit behind the dots, the front over them. */
export function HomeSphere({ ask }: { ask: () => void }) {
    const orbit = (front: boolean) => <svg className={'ha-orbit ' + (front ? 'front' : 'back')} viewBox="-200 -100 400 200" aria-hidden="true">
        <path d={front ? 'M -175 4 A 175 40 -4 0 0 175 -4' : 'M -175 4 A 175 40 -4 0 1 175 -4'} />
        {front && <circle className="ha-moon" cx="152" cy="18" r="6" />}
    </svg>;
    return <button className="ha-sphere" onClick={ask} aria-label="Ask KAIRO">{orbit(false)}<DotSphere hollow={false} />{orbit(true)}</button>;
}

export function HomeHero({ prompt, sentence, statement, chips, top, ask }: {
    prompt: string; sentence: ReactNode; statement: RefObject<HTMLHeadingElement | null>; chips: Chip[]; top: ReactNode; ask: () => void;
}) {
    return <section className="ha-hero">
        {top}
        <HomeSphere ask={ask} />
        <div className="ha-words">
            {/* One heading: the line for the part of the day, then the sentence ("Good morning. 12 commits live…"). */}
            <h1 className="ha-sentence" ref={statement}><span className="ha-prompt">{prompt}<span className="ha-sr">. </span></span>{sentence}</h1>
            {chips.length > 0 && <div className="ha-chips">{chips.map(c => <button key={c.key} className="ha-chip" onClick={c.run}><c.Icon size={16} />{c.label}</button>)}</div>}
        </div>
    </section>;
}

export function TodayCards({ cards, more, expanded }: { cards: Card[]; more?: () => void; expanded?: boolean }) {
    if (!cards.length) return null;
    return <section className="ha-today" aria-label="Today">
        <div className="ha-sec"><h2>Today</h2>{more && <button onClick={more} aria-expanded={expanded}>{expanded ? 'Less' : 'View all'} <ArrowRight size={15} /></button>}</div>
        <div className="ha-grid">{cards.map(c => <button key={c.key} className={'ha-card' + (c.hot ? ' hot' : '')} onClick={c.run}>
            {c.tag && <span className="ha-tag">{c.tag}</span>}
            <span className="ha-tile"><c.Icon size={19} /></span>
            <span className="ha-card-t"><b>{c.title}</b><small>{c.line}</small></span>
        </button>)}</div>
    </section>;
}

export type Row = { key: string; Icon: LucideIcon; title: string; line: string; run: () => void; hot?: boolean };
export function Rows({ title, rows }: { title: string; rows: Row[] }) {
    if (!rows.length) return null;
    return <section className="ha-list-sec" aria-label={title}>
        <div className="ha-sec"><h2>{title}</h2></div>
        <div className="ha-list">{rows.map(r => <button key={r.key} className={'ha-row' + (r.hot ? ' hot' : '')} onClick={r.run}>
            <span className="ha-tile"><r.Icon size={18} /></span><span className="ha-card-t"><b>{r.title}</b><small>{r.line}</small></span><ChevronRight size={18} />
        </button>)}</div>
    </section>;
}

export function AskBar({ add, ask, talk }: { add: () => void; ask: () => void; talk: () => void }) {
    return <div className="ha-bar">
        <button className="ha-plus" onClick={add} aria-label="New task"><Plus size={21} /></button>
        <button className="ha-ask" onClick={ask}>Ask KAIRO anything…</button>
        <button className="ha-mic" onClick={talk} aria-label="Talk to KAIRO"><Mic size={21} /></button>
    </div>;
}
