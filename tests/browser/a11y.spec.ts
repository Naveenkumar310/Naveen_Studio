import { test, expect, type Page } from '@playwright/test';

// Phase 9: keyboard and screen-reader basics on every main page — every control has a name, every field a label,
// every picture an alt text, no positive tabindex, the keyboard focus is visible, and panels close with Escape.
const go = async (page: Page, name: string) => {
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click();
};
const audit = (page: Page) => page.evaluate(() => {
    const visible = (el: Element) => { const r = (el as HTMLElement).getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'; };
    const name = (el: Element) => (el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') ? document.getElementById(el.getAttribute('aria-labelledby')!)?.textContent : '') || (el as HTMLElement).innerText || el.getAttribute('title') || el.querySelector('img[alt]')?.getAttribute('alt') || '').trim();
    const where = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${String((el as HTMLElement).className || '').split(' ').filter(Boolean).slice(0, 2).join('.')}`;
    const out: string[] = [];
    for (const el of document.querySelectorAll('button, a[href], [role=button], [role=tab], [role=switch], [role=slider], [role=radio]')) if (visible(el) && !name(el)) out.push('control without a name: ' + where(el));
    for (const el of document.querySelectorAll('input:not([type=hidden]), select, textarea')) {
        if (!visible(el) && (el as HTMLInputElement).type !== 'checkbox') continue;
        const id = el.id, ok = el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || el.closest('label') || (id && document.querySelector(`label[for="${id}"]`)) || el.getAttribute('title');
        if (!ok) out.push('field without a label: ' + where(el));
    }
    for (const img of document.querySelectorAll('img')) if (!img.hasAttribute('alt')) out.push('picture without alt: ' + where(img));
    for (const el of document.querySelectorAll('[tabindex]')) if (Number(el.getAttribute('tabindex')) > 0) out.push('positive tabindex: ' + where(el));
    return [...new Set(out)];
});

test('every main page: controls have names, fields have labels, pictures have alt text', async ({ page, request }) => {
    // Something on every page, in its own workspace so the other browser tests still start from an empty Personal one.
    const api = 'http://127.0.0.1:4311/api', w = 'experiments';
    const project = await (await request.post(`${api}/w/${w}/projects`, { data: { name: 'Audit project', kind: 'Web' } })).json();
    await request.post(`${api}/w/${w}/projects/${project.id}/tasks`, { data: { title: 'Check the keyboard', status: 'To do', priority: 'High' } });
    await request.post(`${api}/w/${w}/documents`, { data: { title: 'Audit notes', content: '# Notes\n\nPlain words.' } });
    await request.post(`${api}/w/${w}/memory`, { data: { text: 'Reply in plain words', kind: 'preference' } });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('radio', { name: 'Research & Experiments' }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    const found: Record<string, string[]> = { Home: await audit(page) };
    for (const p of ['Replay', 'Projects', 'Morning Pull', 'Tasks', 'Library', 'Memory', 'Skills', 'Automations', 'AI Agents', 'Workspaces', 'Settings', 'Guide']) {
        await go(page, p);
        await page.waitForTimeout(400);
        found[p] = await audit(page);
    }
    await go(page, 'Projects');
    await page.getByRole('button', { name: 'Open project Audit project' }).first().click({ timeout: 10000 });
    await expect(page.getByRole('navigation', { name: 'Project sections' })).toBeVisible({ timeout: 10000 });
    await page.waitForTimeout(400);
    found['A project'] = await audit(page);
    const problems = Object.entries(found).filter(([, v]) => v.length);
    console.log(JSON.stringify(Object.fromEntries(problems), null, 1));
    expect(problems).toEqual([]);
});

test('the keyboard: Tab shows where focus is, Spaces opens with Enter and closes with Escape', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
        await page.keyboard.press('Tab');
        const f = await page.evaluate(() => { const el = document.activeElement as HTMLElement; if (!el || el === document.body) return null; const s = getComputedStyle(el); return { name: el.getAttribute('aria-label') || el.innerText.trim().slice(0, 30), ring: s.outlineStyle !== 'none' && s.outlineWidth !== '0px' || (s.boxShadow !== 'none' && s.boxShadow !== '') }; });
        if (f) { seen.push(f.name); expect(f.ring, `focus is visible on “${f.name}”`).toBe(true); }
    }
    expect(new Set(seen).size).toBeGreaterThan(3);
    await page.getByRole('button', { name: 'Spaces', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Spaces' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Spaces' })).toBeHidden();
    await expect(page.getByRole('button', { name: 'Spaces', exact: true })).toBeFocused();
});

test('the built app runs under its security rules with no violations, and Home shows its headline within a second', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', m => { if (/Content Security Policy|Refused to (load|execute|apply|connect|frame)/i.test(m.text())) violations.push(m.text()); });
    await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => { const w = window as unknown as { __csp?: string[] }; (w.__csp ||= []).push(`${e.violatedDirective} ${e.blockedURI}`); }));
    const started = Date.now();
    const res = await page.goto('http://127.0.0.1:4311/');
    test.skip(res?.status() === 503, 'the app is not built in this checkout');
    expect(res?.headers()['content-security-policy']).toContain("default-src 'self'");
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const ms = Date.now() - started;
    for (const p of ['Replay', 'Projects', 'Skills', 'Memory', 'Settings']) { await go(page, p); await page.waitForTimeout(500); }
    const fromPage = await page.evaluate(() => (window as unknown as { __csp?: string[] }).__csp || []);
    expect([...violations, ...fromPage]).toEqual([]);
    console.log(`# Home headline in ${ms} ms from the built app`);
    expect(ms).toBeLessThan(1000);
});
