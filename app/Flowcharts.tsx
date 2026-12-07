import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, FileText, Workflow, X } from 'lucide-react';
import SafeMarkdown from './SafeMarkdown';
import { api, ago, message, type FlowFile, type Flowchart } from './model';
import { Pending } from './Pending';

// Flowcharts from project folders: live previews (the real page, scaled down), a full-screen viewer, and a
// reader for the notes reports copied. Pages run in a sandbox (server/flowcharts.js), so they cannot reach
// Naveen Studio. One card per flow: older versions of it (v2, copies, backups) open from the viewer.

const PAGE = new Set(['html', 'htm']), PICTURE = new Set(['svg', 'png', 'jpg', 'jpeg', 'webp']);
const external = { target: '_blank', rel: 'noopener noreferrer' } as const;

function Preview({ item }: { item: FlowFile }) {
    const box = useRef<HTMLDivElement>(null);
    const [k, setK] = useState(0.25);
    useEffect(() => {
        if (!box.current) return;
        const ro = new ResizeObserver(([e]) => setK(e.contentRect.width / 1280));
        ro.observe(box.current); return () => ro.disconnect();
    }, []);
    return <div className="g-fc-thumb" ref={box} aria-hidden="true">
        {PAGE.has(item.ext) ? <iframe src={item.url} title="" loading="lazy" sandbox="allow-scripts" tabIndex={-1} style={{ transform: `scale(${k})` }} />
            : PICTURE.has(item.ext) ? <img src={item.url} alt="" loading="lazy" />
                : <span className="g-fc-icon"><Workflow size={34} /></span>}
    </div>;
}

export function FlowGrid({ items, projectName, open }: { items: Flowchart[]; projectName?: (f: Flowchart) => string; open: (f: Flowchart) => void }) {
    return <div className="g-fc-grid">{items.map(f => <button key={f.id} className="g-fc-card" onClick={() => open(f)} aria-label={`Open flowchart ${f.name}`}>
        <Preview item={f} />
        <span className="g-fc-meta"><b>{f.name.replace(/\.[a-z]+$/i, '').replace(/[-_]+/g, ' ')}</b>
            <small>{[projectName?.(f), f.folder + '/' + f.rel.split('/').slice(0, -1).join('/')].filter(Boolean).join(' · ').replace(/\/$/, '')}</small>
            <small>{f.ext.toUpperCase()} · changed {ago(f.modified)}{f.versions?.length > 1 ? ` · ${f.versions.length} versions` : ''}</small></span>
    </button>)}</div>;
}

function useEscape(close: () => void) {
    useEffect(() => {
        const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
        window.addEventListener('keydown', key, true); return () => window.removeEventListener('keydown', key, true);
    }, [close]);
}

const stem = (name: string) => name.replace(/\.[a-z]+$/i, '');
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export function FlowViewer({ item, title, close }: { item: Flowchart; title: string; close: () => void }) {
    useEscape(close);
    const versions = item.versions?.length ? item.versions : [item];
    const [cur, setCur] = useState<FlowFile>(versions[0]);
    // A version is named by its file; when two share a name (copies in backup folders), its folder tells them apart.
    const label = (v: FlowFile) => versions.filter(x => x.name === v.name).length > 1 ? `${stem(v.name)} · ${v.rel.split('/').slice(-2, -1)[0] || v.folder}` : stem(v.name);
    return <div className="g-viewer-backdrop" onClick={close}>
        <section className="g-viewer" role="dialog" aria-modal="true" aria-label={cur.name} onClick={e => e.stopPropagation()}>
            <header className="g-viewer-head">
                <span className="g-viewer-ic"><Workflow size={18} /></span>
                <div><h2>{cur.name}</h2><p>{title} · {cur.folder}/{cur.rel} · changed {ago(cur.modified)}</p></div>
                <a className="g-chip" href={cur.url} {...external}><ArrowUpRight size={15} /> New tab</a>
                <button className="g-circle sm" onClick={close} aria-label="Close" autoFocus><X size={18} /></button>
            </header>
            {versions.length > 1 && <div className="g-viewer-versions" role="radiogroup" aria-label="Versions">
                <span>{versions.length} versions</span>
                {versions.map((v, i) => <button key={v.id} role="radio" aria-checked={cur.id === v.id} className={'g-fchip sm' + (cur.id === v.id ? ' on' : '')} title={`${v.folder}/${v.rel}`} onClick={() => setCur(v)}>
                    {i === 0 ? 'Latest' : label(v)}<em>{day(v.modified)}</em></button>)}
            </div>}
            <div className="g-viewer-body">{PICTURE.has(cur.ext) ? <img src={cur.url} alt={cur.name} /> : <iframe key={cur.id} src={cur.url} title={cur.name} sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox" />}</div>
        </section>
    </div>;
}

export function DocReader({ workspace, id, name = '', title, close }: { workspace: string; id: string; name?: string; title: string; close: () => void }) {
    useEscape(close);
    const [doc, setDoc] = useState<{ name: string; content: string; created: string } | null>(null);
    const [error, setError] = useState('');
    useEffect(() => { api(`/w/${workspace}/repo-docs/${id}`).then(setDoc).catch(e => setError(message(e))); }, [workspace, id]);
    return <div className="g-viewer-backdrop" onClick={close}>
        <section className="g-viewer doc" role="dialog" aria-modal="true" aria-label={doc?.name || 'Document'} onClick={e => e.stopPropagation()}>
            <header className="g-viewer-head">
                <span className="g-viewer-ic"><FileText size={18} /></span>
                <div><h2>{doc?.name || name}</h2><p>{title}{doc ? ` · copy from ${new Date(doc.created).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · read-only` : ''}</p></div>
                <button className="g-circle sm" onClick={close} aria-label="Close" autoFocus><X size={18} /></button>
            </header>
            <div className="g-viewer-body g-doc">{error ? <p className="muted">Couldn’t open this note. {error}</p> : doc ? <SafeMarkdown>{doc.content}</SafeMarkdown> : <Pending small />}</div>
        </section>
    </div>;
}
