import { useId, type ReactNode, type RefObject } from 'react';
import { ArrowRight, BookOpen, CalendarDays, Check, ChevronRight, GitBranch, Inbox, Lightbulb, ListChecks, Menu, Mic, Plus, Sparkles, Volume2, Download, type LucideIcon } from 'lucide-react';
import { BiteLogo } from './Brand';
import { DotSphere } from './glow/parts';
import { speak, stopVoice, usePlay, useVoiceStatus, voiceReady } from './Voice';

// One structure for every page (owner, 14 Dec; docs/concepts/studio-structure.html): a fixed top row (one circle,
// the pill that says where you are, one circle), a dark top with one line and one sentence about what matters on
// the page, chips, cards or rows with a title and one short line, and the ask bar. Content rules: the sentence never
// gives a count alone; each card is one thing with one short line; nothing is shown empty; one blue thing per page.
// One font: Studio Sans. Styles: app/shell.css (classes ha-*).

export type Chip = { key: string; Icon: LucideIcon; label: string; run: () => void; on?: boolean; aria?: string };
export type Card = { key: string; Icon?: LucideIcon; letter?: string; title: string; line: string; run?: () => void; href?: string; hot?: boolean; tag?: string; aria?: string; data?: Record<string, string> };
export type Row = { key: string; Icon: LucideIcon; title: string; line: string; run: () => void; hot?: boolean };
export const ICONS = { book: BookOpen, cal: CalendarDays, git: GitBranch, inbox: Inbox, idea: Lightbulb, list: ListChecks, spark: Sparkles, pull: Download, done: Check };

/** A circle in the top row. */
export function Circle({ Icon, label, run, on }: { Icon: LucideIcon; label: string; run: () => void; on?: boolean }) {
    return <button className={'ha-circ' + (on ? ' on' : '')} onClick={run} aria-label={label} aria-pressed={on === undefined ? undefined : on}><Icon size={21} /></button>;
}

/** The top row: Spaces on the left (every page, as on Home; a project page has Back there), the pill that says where
 *  you are, one circle on the right. With `pill` the pill is a button (a project's pill edits the project). */
export function PageTop({ spaces, title, sub, right, left, mark, pill }: {
    spaces?: () => void; title: string; sub: string; right?: ReactNode; left?: ReactNode; mark?: ReactNode; pill?: { label: string; run: () => void };
}) {
    const inner = <>{mark || <BiteLogo />}<span><b>{title}</b><small>{sub}</small></span></>;
    return <div className="ha-top">
        {left || (spaces ? <Circle Icon={Menu} label="Spaces" run={spaces} /> : <span />)}
        {pill ? <button className="ha-pill" onClick={pill.run} aria-label={pill.label}>{inner}</button> : <div className="ha-pill">{inner}</div>}
        {right || <span />}
    </div>;
}

/** Home's top row: Spaces, the studio pill, and KAIRO reading the sentence aloud. */
export function HomeTop({ workspace, place, spaces, getText, openVoices }: {
    workspace: string; place: string; spaces: () => void; getText: () => string; openVoices?: () => void;
}) {
    const key = useId(), s = useVoiceStatus(), p = usePlay();
    const busy = p?.key === key && (p.phase === 'preparing' || p.phase === 'speaking');
    const read = () => {
        if (busy) return stopVoice();
        if (!voiceReady(s)) return openVoices?.();
        void speak(key, workspace, { who: 'kairo', text: getText() });
    };
    return <PageTop spaces={spaces} title="Naveen Studio" sub={place}
        right={<button className={'ha-circ' + (busy ? ' on' : '')} onClick={read} aria-pressed={busy}
            aria-label={busy ? 'Stop KAIRO' : voiceReady(s) ? 'KAIRO reads this aloud' : 'Set up voices to hear KAIRO'}><Volume2 size={21} /></button>} />;
}

/** The sphere with its orbit and one blue moon: the back of the orbit behind the dots, the front over them. */
export function HomeSphere({ ask }: { ask: () => void }) {
    const orbit = (front: boolean) => <svg className={'ha-orbit ' + (front ? 'front' : 'back')} viewBox="-200 -100 400 200" aria-hidden="true">
        <path d={front ? 'M -175 4 A 175 40 -4 0 0 175 -4' : 'M -175 4 A 175 40 -4 0 1 175 -4'} />
        {front && <circle className="ha-moon" cx="152" cy="18" r="6" />}
    </svg>;
    return <button className="ha-sphere" onClick={ask} aria-label="Ask KAIRO">{orbit(false)}<DotSphere hollow={false} />{orbit(true)}</button>;
}

/** The dark top of a page. `tabs` makes the chips the page's views (role tab). */
export function Hero({ top, art, prompt, sentence, statement, chips, tabs, name }: {
    top: ReactNode; art?: ReactNode; prompt: string; sentence: ReactNode; statement?: RefObject<HTMLHeadingElement | null>; chips: Chip[]; tabs?: string; name?: string;
}) {
    return <section className={'ha-hero' + (art ? '' : ' short')}>
        {top}
        {art}
        <div className="ha-words">
            {/* One heading: the line for this page, then the sentence ("Good morning. 12 commits live…"). */}
            <h1 className="ha-sentence" ref={statement}>{name && <span className="ha-sr">{name}. </span>}<span className="ha-prompt">{prompt}<span className="ha-sr">. </span></span>{sentence}</h1>
            {chips.length > 0 && <div className="ha-chips" role={tabs ? 'tablist' : undefined} aria-label={tabs}>{chips.map(c =>
                <button key={c.key} className={'ha-chip' + (c.on ? ' on' : '')} onClick={c.run} aria-label={c.aria}
                    role={tabs ? 'tab' : undefined} aria-selected={tabs ? !!c.on : undefined}><c.Icon size={16} />{c.label}</button>)}</div>}
        </div>
    </section>;
}

/** A titled grid of cards; `action` is the quiet link on the right of the title. */
export function Cards({ title, cards, action, label }: { title?: string; cards: Card[]; action?: { text: string; run: () => void; expanded?: boolean }; label?: string }) {
    if (!cards.length) return null;
    return <section className="ha-today" aria-label={label || title}>
        {title && <div className="ha-sec"><h2>{title}</h2>{action && <button onClick={action.run} aria-expanded={action.expanded}>{action.text} <ArrowRight size={15} /></button>}</div>}
        <div className="ha-grid">{cards.map(c => {
            const inner = <>{c.tag && <span className="ha-tag">{c.tag}</span>}
                <span className="ha-tile">{c.Icon ? <c.Icon size={19} /> : <b>{c.letter}</b>}</span>
                <span className="ha-card-t"><b>{c.title}</b><small>{c.line}</small></span></>;
            const props = { className: 'ha-card' + (c.hot ? ' hot' : ''), 'aria-label': c.aria, ...Object.fromEntries(Object.entries(c.data || {}).map(([k, v]) => ['data-' + k, v])) };
            return c.href ? <a key={c.key} {...props} href={c.href} target="_blank" rel="noopener noreferrer">{inner}</a> : <button key={c.key} {...props} onClick={c.run}>{inner}</button>;
        })}</div>
    </section>;
}

export function Rows({ title, rows }: { title: string; rows: Row[] }) {
    if (!rows.length) return null;
    return <section className="ha-list-sec" aria-label={title}>
        <div className="ha-sec"><h2>{title}</h2></div>
        <div className="ha-list">{rows.map(r => <button key={r.key} className={'ha-row' + (r.hot ? ' hot' : '')} onClick={r.run}>
            <span className="ha-tile"><r.Icon size={18} /></span><span className="ha-card-t"><b>{r.title}</b><small>{r.line}</small></span><ChevronRight size={18} />
        </button>)}</div>
    </section>;
}

export function AskBar({ add, addLabel = 'New task', ask, talk, placeholder = 'Ask KAIRO anything…' }: { add: () => void; addLabel?: string; ask: () => void; talk: () => void; placeholder?: string }) {
    return <div className="ha-bar">
        <button className="ha-plus" onClick={add} aria-label={addLabel}><Plus size={21} /></button>
        <button className="ha-ask" onClick={ask}>{placeholder}</button>
        <button className="ha-mic" onClick={talk} aria-label="Talk to KAIRO"><Mic size={21} /></button>
    </div>;
}
