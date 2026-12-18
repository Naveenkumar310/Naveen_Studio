// The morning text in sentences (owner, 18 Dec 2026: "make proper sentences: where and what flow changed; don't
// show me the commits"). Each day's new updates are grouped by the part of the app they touched, read from the
// changed files' folders (src/components/garden/plants/… → Garden, plants), and the local model (Ollama on this
// Mac, nothing leaves it) writes one or two plain sentences per part from the teammates' own notes. Without the
// model, a plain sentence is put together from the notes instead. The notes are data: the model has no tools and its
// words are only put in the text.

const SKIP = new Set(['src', 'app', 'apps', 'components', 'component', 'views', 'view', 'pages', 'page', 'lib', 'libs', 'api', 'store', 'stores', 'slices', 'slice',
    'types', 'type', 'constants', 'utility', 'utilities', 'utils', 'util', 'hooks', 'hook', 'helpers', 'helper', 'services', 'service', 'features', 'feature',
    'modules', 'module', 'screens', 'screen', 'common', 'shared', 'assets', 'styles', 'style', 'public', 'locales', 'locale', 'i18n', 'tests', 'test', '__tests__',
    'index', 'drawers', 'tabs', 'masters', 'containers', 'layouts', 'ui', 'core', 'data', 'models', 'config', 'internal', 'client', 'server', 'frontend', 'backend']);
const human = s => { const t = s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_.]+/g, ' ').trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const same = (a, b) => a === b || a + 's' === b || b + 's' === a;

/** The folders under the code that say which part of the app a file belongs to, e.g. ['garden', 'plants']. */
export function partsOf(file) {
    const segs = String(file).split('/').slice(0, -1).filter(x => x && !SKIP.has(x.toLowerCase()) && !/^\(.*\)$|^\[.*\]$|^[a-z]{2}(-[A-Z]{2})?$/.test(x));
    return segs.slice(0, 2);
}

/** Groups updates by the part of the app most of their files are in; the part's name says up to two sub-parts. */
export function groupUpdates(updates) {
    const groups = new Map();
    for (const u of updates) {
        const tally = new Map();
        const docsOnly = (u.files || []).length > 0 && (u.files || []).every(f => /^docs?\//i.test(f) || /\.md$/i.test(f));
        for (const f of docsOnly ? [] : u.files || []) {
            const [A, B] = partsOf(f); if (!A) continue;
            const a = A.toLowerCase(), b = B?.toLowerCase(), t = tally.get(a) || { n: 0, label: A, subs: new Map() };
            t.n++; if (b && !same(a, b)) t.subs.set(b, { n: (t.subs.get(b)?.n || 0) + 1, label: B }); tally.set(a, t);
        }
        const top = [...tally].sort((x, y) => y[1].n - x[1].n)[0];
        const key = top ? top[0] : docsOnly ? '~docs' : '~other';
        const g = groups.get(key) || { key, label: top?.[1].label || key, updates: [], subs: new Map() };
        g.updates.push(u);
        if (top) for (const [b, x] of top[1].subs) g.subs.set(b, { n: (g.subs.get(b)?.n || 0) + x.n, label: x.label });
        groups.set(key, g);
    }
    return [...groups.values()].map(g => ({
        ...g,
        name: g.key === '~docs' ? 'Documentation' : g.key === '~other' ? 'Other' : human(g.label) + (g.subs.size ? ` (${[...g.subs.values()].sort((a, b) => b.n - a.n).slice(0, 2).map(x => human(x.label).toLowerCase()).join(', ')})` : ''),
        who: [...new Set(g.updates.map(u => u.author))],
    })).sort((a, b) => (a.key.startsWith('~') - b.key.startsWith('~')) || b.updates.length - a.updates.length);
}

/** A teammate's note without its prefix: "FIX(dates): keeps the month" → "keeps the month". */
export const note = s => { const t = String(s).trim().replace(/^[A-Za-z]+\s*(\([^)]*\))?\s*:\s*/, '').replace(/\s+/g, ' '); return t.length > 120 ? t.slice(0, 118).replace(/\s+\S*$/, '') + '…' : t; };

const SYSTEM = 'You write a short morning update for a designer about what his team changed in an app. Use only the change notes given. '
    + 'Write one or two plain English sentences in the past tense that say what changed and where in the app, the way a colleague would say it. '
    + 'No lists, no quotes, no file names, no words like FIX or FEAT, no people\'s names, and nothing that is not in the notes. At most 45 words.';

/** The model's words, tidied, or null when they cannot be used. */
export function cleanSentence(text) {
    let t = String(text || '').replace(/<think>[\s\S]*?<\/think>/g, '').replace(/^[\s>*•\-"“]+|["”]+$/g, '').replace(/\s+/g, ' ').trim();
    if (!t || t.length < 12 || /[<>{}]|change notes|as an ai|i (can|cannot|can't)\b/i.test(t)) return null;
    const sentences = t.match(/[^.!?]+[.!?]+/g) || [t + '.'];
    t = sentences.slice(0, 2).map(x => x.trim()).join(' ');
    return t.length > 320 ? t.slice(0, 318).replace(/\s+\S*$/, '') + '…' : t;
}

/** Without the model: a plain sentence from the notes themselves. */
export function plainSentence(updates) {
    const notes = [...new Set(updates.map(u => note(u.subject)).filter(Boolean))];
    const first = notes.slice(0, 2).map((x, i) => i ? x.charAt(0).toLowerCase() + x.slice(1) : x.charAt(0).toUpperCase() + x.slice(1));
    const more = notes.length - first.length;
    return `${first.join('; ')}${more > 0 ? `; and ${more} more change${more === 1 ? '' : 's'}` : ''}.`.replace(/\.\.$/, '.');
}

/** One part's sentences from the local model, or the plain sentence. */
async function sentenceFor(group, chat) {
    if (chat) {
        const notes = group.updates.slice(0, 15).map(u => `- ${note(u.subject)}`).join('\n');
        try {
            const r = await chat({ system: SYSTEM, user: `Part of the app: ${group.name}\nChange notes:\n${notes}`, maxTokens: 110, temperature: 0.1, timeout: 60000 });
            const s = cleanSentence(r.text);
            if (s) return { text: s, model: true };
        } catch { /* the model is busy or off: the plain sentence below */ }
    }
    return { text: plainSentence(group.updates), model: false };
}

/**
 * Adds `story` to every folder and teammate branch with new updates: [{ part, who, text, count, model }]. A repository's
 * branch is told once even when several folders follow it. At most `maxParts` parts per block, the rest summed up.
 */
export async function tellUpdates(check, { chat = null, maxParts = 6 } = {}) {
    const told = new Map();
    const story = async (key, updates) => {
        if (told.has(key)) return told.get(key);
        const groups = groupUpdates(updates);
        const out = [];
        for (const g of groups.slice(0, maxParts)) out.push({ part: g.name, who: g.who, count: g.updates.length, ...(await sentenceFor(g, chat)) });
        const rest = groups.slice(maxParts);
        if (rest.length) out.push({ part: 'Also', who: [...new Set(rest.flatMap(g => g.who))], count: rest.reduce((t, g) => t + g.updates.length, 0), text: `Smaller changes in ${rest.map(g => g.name.replace(/ \(.*\)$/, '').toLowerCase()).join(', ')}.`, model: false });
        told.set(key, out);
        return out;
    };
    for (const f of check?.folders || []) {
        if (f.status !== 'ok') continue;
        const repo = f.remoteUrl || f.path;
        if (f.fresh?.length) f.story = await story(`${repo}|${f.upstream}`, f.fresh);
        for (const b of f.branches || []) if (b.updates?.length) b.story = await story(`${repo}|branch|${b.name}|${b.updates[0].sha}`, b.updates);
    }
    return check;
}
