import { api } from './model';

// The last answers from the local service, kept in this page's memory only (never on disk), so a page you
// open again shows at once and refreshes quietly, and the next page can be fetched before you open it.
// Everything is dropped when the studio locks: while the PIN screen is up, no workspace data stays here.

const store = new Map<string, unknown>();
const pending = new Map<string, Promise<unknown>>();
let generation = 0;

/** The last answer for this address, if there is one. */
export const cached = <T,>(url: string) => store.get(url) as T | undefined;

/** Keep an answer that arrived another way (for example the 10-second poll). */
export function remember(url: string, value: unknown) { store.set(url, value); }

/** Ask the service now (one request at a time per address) and keep the answer. */
export function fetchCached<T>(url: string): Promise<T> {
    const running = pending.get(url);
    if (running) return running as Promise<T>;
    const asked = generation;
    const request = api(url).then(r => { if (asked === generation) store.set(url, r); return r; }).finally(() => { if (pending.get(url) === request) pending.delete(url); });
    pending.set(url, request);
    return request as Promise<T>;
}

/** Fetch what is not here yet, when the browser is idle; failures are ignored (the page asks again when opened). */
export function prefetch(urls: string[]) {
    const run = () => { for (const u of urls) if (!store.has(u) && !pending.has(u)) fetchCached(u).catch(() => { }); };
    if ('requestIdleCallback' in window) (window as Window & { requestIdleCallback: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback(run, { timeout: 2000 });
    else setTimeout(run, 300);
}

export function clearCache() { generation++; store.clear(); pending.clear(); }
window.addEventListener('studio-locked', clearCache);
