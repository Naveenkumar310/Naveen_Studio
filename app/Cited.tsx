import { Fragment, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

// Studio Agent's answer with its evidence one tap away (14 Dec, owner): every [1] in the answer is a small blue chip;
// tapping it unfolds the exact passage under that sentence, with where it is (file and line for a linked folder),
// the sentence's words marked, and Open. Built from the sources the server sent; nothing is fetched again.

export type Source = { n?: number; kind: string; id: string; title: string; excerpt: string; project?: string };
export type Answer = { localBrief?: boolean; answer: string; sources: Source[]; cited?: number[] };

export const KIND: Record<string, string> = { document: 'Your document', memory: 'Kept memory', note: 'Project note', file: 'File in a linked folder', report: 'Report', studio: 'Live from your studio' };
// The same citation shapes the server accepts (server/intelligence.js CITE): [2], [source 2], [1, 3], [1 and 3].
const CITE = /\[\s*(?:sources?\s*:?\s*)?(\d{1,2}(?:\s*(?:,|and)\s*\d{1,2})*)\s*\]/gi;
const QUIET = new Set(['that', 'this', 'with', 'from', 'have', 'your', 'they', 'them', 'there', 'their', 'which', 'what', 'when', 'were', 'been', 'into', 'about', 'only']);

/** The sentence's own words (four letters or more) found in the passage are marked; the rest stays plain text. */
export function marked(text: string, sentence: string): ReactNode[] {
    const words = [...new Set((sentence.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) || []).filter(w => !QUIET.has(w)))];
    if (!words.length) return [text];
    const re = new RegExp(`(${words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'giu');
    return text.split(re).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : part);
}

/** The answer in sentences, each citation a chip: { text, cites } per sentence. */
export function sentencesOf(answer: string) {
    return (answer.match(/[^.!?]+(?:[.!?]+(?:\s*\[[^\]]*\])*|$)/g) || [answer]).map(raw => {
        const cites = [...raw.matchAll(CITE)].flatMap(m => m[1].split(/\s*(?:,|and)\s*/).map(Number));
        return { text: raw.replace(CITE, '').replace(/\s+([.,!?])/g, '$1').trim(), cites: [...new Set(cites)] };
    }).filter(s => s.text);
}

export function CitedAnswer({ answer, open, children }: { answer: Answer; open: (s: Source) => void; children?: ReactNode }) {
    const [shown, setShown] = useState<{ at: number; n: number } | null>(null);
    const byN = new Map(answer.sources.filter(s => s.n).map(s => [s.n!, s]));
    const parts = answer.localBrief ? answer.answer.split('\n').map(text => ({ text, cites: [] as number[] })) : sentencesOf(answer.answer);
    return <div className="answer">
        <p className="cited">{parts.map((p, i) => <Fragment key={i}>{i > 0 && (answer.localBrief ? <br /> : ' ')}<span className={shown?.at === i ? 'on' : undefined}>{p.text}{p.cites.filter(n => byN.has(n)).map(n => {
            const on = shown?.at === i && shown.n === n;
            return <button key={n} type="button" className={'cite' + (on ? ' on' : '')} aria-expanded={on}
                aria-label={`Source ${n}: ${byN.get(n)!.title}`} onClick={() => setShown(on ? null : { at: i, n })}>{n}</button>;
        })}</span></Fragment>)}</p>
        {shown && byN.has(shown.n) && (() => { const s = byN.get(shown.n)!; return <div className="cite-proof" role="region" aria-label={`Source ${s.n}`}>
            <small>{KIND[s.kind] || s.kind}</small>
            <b>{s.title}</b>
            <blockquote>{marked(s.excerpt, parts[shown.at]?.text || '')}</blockquote>
            <button type="button" className="cite-open" onClick={() => open(s)}>Open <ChevronRight size={15} aria-hidden="true" /></button>
        </div>; })()}
        {children}
        {answer.sources.map(s => <button key={s.kind + s.id} className="cite-source" onClick={() => open(s)}>
            <b>{s.n ? `[${s.n}] ` : ''}{s.title}</b><p>{s.excerpt}</p>
            <small>{KIND[s.kind] || s.kind}{answer.cited?.includes(s.n!) ? ' · cited' : ''}</small></button>)}
    </div>;
}
