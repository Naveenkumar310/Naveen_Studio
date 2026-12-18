import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Pages open from the Spaces panel (the grid button in the top bar). A project page has Back there instead.
const go = async (page: Page, name: string) => {
    const back = page.getByRole('button', { name: 'Back to projects', exact: true });
    if (await back.isVisible()) await back.click();
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click();
};
const greeting = /^(Good (morning|afternoon|evening)|Working late)\b/;
const tab = (page: Page, name: string) => page.getByRole('tablist', { name: 'Project sections' }).getByRole('tab', { name: new RegExp('^' + name) });

test('project lifecycle, task board, notes, unsaved-edit guard and workspace isolation', async ({ page }, info) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    // A first day: one sentence and one button, and no empty boxes (no Today cards, chips or replay).
    await expect(page.getByRole('button', { name: 'See how' })).toBeVisible();
    await expect(page.locator('.ha-card, .ha-chip, .h-rp')).toHaveCount(0);
    await page.screenshot({ path: info.outputPath('overview-empty.png'), fullPage: true });

    await go(page, 'Projects');
    await expect(page.getByRole('tablist', { name: 'View' })).toBeVisible();
    await page.getByRole('button', { name: 'New project', exact: true }).first().click();
    const projectForm = page.getByRole('dialog', { name: 'New project' });
    await projectForm.getByRole('textbox', { name: 'Name', exact: true }).fill('Studio experience');
    await projectForm.getByRole('textbox', { name: 'Description' }).fill('A real project for a more focused workspace.');
    await projectForm.getByRole('combobox', { name: 'Status', exact: true }).selectOption('In progress');
    await projectForm.getByRole('combobox', { name: 'Priority', exact: true }).selectOption('High');
    await projectForm.getByLabel('Owner').fill('Naveen');
    await projectForm.getByLabel('Live link').fill('https://studio.example.com');
    await projectForm.getByRole('button', { name: 'Create project', exact: true }).click();
    // The project page (direction B, 15 Dec): the name opens the heading for screen readers, the sentence says what matters.
    await expect(page.getByRole('heading', { name: /^Studio experience\. No reports yet ?\. No folder is linked yet\.$/i, level: 1 })).toBeVisible();
    await expect(page.getByRole('link', { name: /^Live site/ })).toHaveAttribute('href', 'https://studio.example.com/');
    await expect(page.getByRole('button', { name: 'Edit Studio experience' })).toBeVisible();

    await tab(page, 'Tasks').click();
    await page.getByRole('button', { name: 'Add task', exact: true }).first().click();
    const taskForm = page.getByRole('dialog', { name: 'New task' });
    await taskForm.getByLabel('Task title').fill('Build the project board');
    await taskForm.getByLabel('Description').fill('Make every status transition persistent.');
    await taskForm.getByRole('combobox', { name: 'Priority', exact: true }).selectOption('Urgent');
    await taskForm.getByLabel('Due date').fill('2026-12-15');
    await taskForm.getByRole('button', { name: 'Create task', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Build the project board', exact: true })).toBeVisible();
    await page.getByRole('combobox', { name: 'Status of Build the project board' }).selectOption('In progress');
    await expect(page.locator('.column-in-progress .task-title-button')).toHaveText('Build the project board');

    await page.reload();
    await go(page, 'Projects');
    await page.getByRole('button', { name: 'Open project Studio experience' }).click();
    await tab(page, 'Tasks').click();
    await expect(page.locator('.column-in-progress .task-title-button')).toHaveText('Build the project board');
    await page.locator('.column-in-progress .task-card').dragTo(page.locator('.column-done'));
    await expect(page.locator('.column-done .task-title-button')).toHaveText('Build the project board');
    await page.getByRole('group', { name: 'Task view' }).getByRole('button', { name: 'List' }).click();
    await expect(page.getByRole('button', { name: 'Reopen Build the project board' })).toBeVisible();
    await tab(page, 'Overview').click();
    await expect(page.locator('.ha-card').first()).toContainText('Live site'); // the only task is done: no task card
    await expect(page.locator('.ha-card')).toHaveCount(1);

    await go(page, 'Tasks');
    await page.getByRole('navigation', { name: 'Task filters' }).getByRole('button', { name: /^Done/ }).click();
    await expect(page.getByRole('button', { name: 'Build the project board', exact: true })).toBeVisible();

    await go(page, 'Library');
    await page.getByRole('button', { name: 'New document', exact: true }).click();
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Project brief');
    await page.getByRole('dialog', { name: 'New document' }).getByRole('button', { name: 'Create document', exact: true }).click();
    await page.getByRole('textbox', { name: 'Markdown editor' }).fill('# Project brief\n\nA thoughtful local workspace.');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('status')).toContainText('Document saved');

    // Unsaved edits: leaving through Spaces asks first, and declining keeps the editor open.
    await page.getByRole('textbox', { name: 'Markdown editor' }).fill('# Project brief\n\nUnsaved thought.');
    page.once('dialog', dialog => { expect(dialog.message()).toContain('unsaved'); dialog.dismiss(); });
    await go(page, 'Replay');
    await expect(page.getByRole('textbox', { name: 'Markdown editor' })).toHaveValue(/Unsaved thought/);
    page.once('dialog', dialog => dialog.accept());
    await go(page, 'Projects');

    await page.getByRole('button', { name: 'Open project Studio experience' }).click();
    await tab(page, 'Notes').click();
    await page.getByRole('button', { name: 'Link documents', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Project brief Documents' }).check();
    await expect(page.locator('.linked-document')).toContainText('Project brief');
    await page.screenshot({ path: info.outputPath('project.png'), fullPage: true });

    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('radiogroup', { name: 'Workspace' }).getByRole('radio', { name: 'Anne’s' }).click();
    // All Projects shows every workspace on purpose; its workspace filter narrows it down.
    await go(page, 'Projects');
    await expect(page.getByRole('button', { name: 'Open project Studio experience' })).toHaveCount(1);
    await page.getByRole('radiogroup', { name: 'Workspace' }).getByRole('radio', { name: /^Personal/ }).click();
    await expect(page.getByRole('button', { name: 'Open project Studio experience' })).toHaveCount(1);
    await page.getByRole('radiogroup', { name: 'Workspace' }).getByRole('radio', { name: /^All/ }).click();
    await go(page, 'Tasks');
    await expect(page.getByRole('button', { name: 'Build the project board', exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('an end-of-day report waits in the Inbox, then fills the project drawer', async ({ page, request }) => {
    const key = readFileSync(join(process.env.STUDIO_TEST_DATA!, 'system/configurations/ingest-token'), 'utf8').trim();
    const report = {
        repo: { path: '/Users/tester/Projects/aurora', name: 'aurora' }, source: 'close-session', summary: 'Shipped the **waitlist**.',
        version: '0.4.2', kind: 'Web', tech: ['React', 'Cloudflare'],
        git: { branch: 'main', head: 'a'.repeat(40), remote: 'https://github.com/acme/aurora', dirty: 2, unpushed: 1, commits: [{ hash: 'a'.repeat(40), date: new Date().toISOString(), subject: 'Waitlist form' }] },
        deploys: [{ provider: 'cloudflare', environment: 'production', label: 'aurora', url: 'https://aurora.pages.dev', ref: 'abc', key: 'cf:1' }],
        docs: [{ name: 'README.md', content: '# Aurora\n\nSunrise alarm.' }]
    };
    const sent = await request.post('http://127.0.0.1:4311/api/ingest', { data: report, headers: { Authorization: `Bearer ${key}` } });
    expect((await sent.json()).status).toBe('inbox');
    await page.goto('/');
    await go(page, 'Projects');
    await page.getByRole('button', { name: 'Folders waiting in the Inbox' }).click();
    await page.getByRole('dialog', { name: 'Inbox' }).getByRole('textbox', { name: 'New project name for aurora' }).fill('Aurora');
    await page.getByRole('button', { name: 'Add to drawer' }).click();
    await expect(page.getByRole('heading', { name: /^Aurora\. Last report today, .+ ?\. One commit lives only on this Mac\.$/i, level: 1 })).toBeVisible();
    await expect(page.locator('.pt-when')).toHaveText('v0.4.2 · The first report');
    await expect(page.locator('.ha-card.hot')).toContainText('Push 1 commit');
    await expect(page.getByRole('region', { name: 'Last words' })).toContainText('Shipped the waitlist.');
    await expect(page.getByRole('region', { name: 'Folders' })).toContainText('main · 1 to push · 2 changed');
    await tab(page, 'Reports').click();
    await expect(page.locator('.timeline-entry')).toContainText('Waitlist form');
    await tab(page, 'Docs').click();
    await expect(page.locator('.doc-view')).toContainText('Sunrise alarm.');
    const again = await request.post('http://127.0.0.1:4311/api/ingest', { data: { ...report, summary: 'Day two' }, headers: { Authorization: `Bearer ${key}` } });
    expect((await again.json()).status).toBe('linked');
    await go(page, 'Replay');
    await expect(page.locator('.attention')).toContainText('1 commit not pushed');
});

test('small screens reach every page through Spaces and never scroll sideways', async ({ page }, info) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Spaces' }).getByRole('button', { name: 'Library', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Spaces' })).toHaveCount(0);
    await go(page, 'Projects');
    await expect(page.getByRole('tablist', { name: 'View' })).toBeVisible();
    await page.screenshot({ path: info.outputPath('mobile.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
});

test('pages recover by themselves when the local service is briefly unavailable', async ({ page }) => {
    await page.route('**/api/**', route => route.abort());
    await page.goto('/');
    await expect(page.getByText('local service isn’t answering')).toBeVisible({ timeout: 15000 });
    await page.unroute('**/api/**');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible({ timeout: 15000 });
    await go(page, 'Guide');
    await expect(page.getByRole('heading', { name: 'Naveen Studio guide' })).toBeVisible();
});

test('light mode: the Light mode switch in Spaces turns on the sky look, it survives a reload, and Settings offers Auto', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    expect(await theme()).toBe('dark');
    // Home A has no top bar: the look is switched in Spaces.
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('switch', { name: 'Light mode' }).click();
    await expect.poll(theme).toBe('light');
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    expect(await theme()).toBe('light');
    await go(page, 'Settings');
    const appearance = page.getByRole('radiogroup', { name: 'Appearance' });
    await expect(appearance.getByRole('radio', { name: 'Light' })).toHaveAttribute('aria-checked', 'true');
    await page.emulateMedia({ colorScheme: 'dark' });
    await appearance.getByRole('radio', { name: 'Auto' }).click();
    await expect.poll(theme).toBe('dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(theme).toBe('light');
    await appearance.getByRole('radio', { name: 'Dark' }).click();
    await expect.poll(theme).toBe('dark');
    expect(errors).toEqual([]);
});

test('a new “Lock after” time applies straight away, without unlocking again', async ({ page }) => {
    // The test server runs without a PIN, so the lock answers are simulated; the clock is moved forward.
    let autoLock = 15;
    const status = () => ({ required: true, configured: true, unlocked: true, wait: 0, autoLock, length: 4 });
    await page.clock.install();
    await page.route('**/api/lock', r => r.fulfill({ json: status() }));
    await page.route('**/api/lock/auto', r => { autoLock = JSON.parse(r.request().postData() || '{}').minutes; return r.fulfill({ json: status() }); });
    await page.route('**/api/lock/lock', r => r.fulfill({ json: { ok: true } }));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    await go(page, 'Settings');
    await page.getByLabel('Lock after').selectOption('5');
    await expect.poll(() => autoLock).toBe(5);
    await page.clock.fastForward('06:00');
    await expect(page.getByRole('heading', { name: /Welcome back/ })).toBeVisible();
});

test('Home leads with one sentence; Replay shows the day and steps through it with the keyboard', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    // Home A: its own top row (Spaces, the studio pill, KAIRO reads) and the ask bar.
    await expect(page.locator('.ha-top')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Talk to KAIRO' })).toBeVisible();
    await go(page, 'Replay');
    await expect(page.getByRole('heading', { name: 'Replay', level: 1 })).toBeVisible();
    const line = page.getByRole('slider', { name: /^Today: step through/ });
    await expect(line).toBeVisible();
    await expect(page.locator('.h-day-list li').first()).toBeVisible();
    await line.focus();
    const before = await page.locator('.h-rp-read').first().innerText();
    await page.keyboard.press('ArrowLeft');
    await expect.poll(() => page.locator('.h-rp-read').first().innerText()).not.toBe(before);
    await expect(page.locator('.kpi-row')).toBeVisible();
    expect(errors).toEqual([]);
});

test('Memory: what you write is kept at once, found by search, and gone from search when deleted', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();
    await go(page, 'Memory');
    await expect(page.getByRole('heading', { name: 'Memory', level: 1 })).toBeVisible();
    await page.getByRole('textbox', { name: 'Remember something' }).fill('Reply in plain words');
    await page.getByRole('button', { name: 'Keep', exact: true }).click();
    const kept = page.getByRole('list', { name: 'Kept' });
    await expect(kept).toContainText('Reply in plain words');
    await expect(kept).toContainText('You · kept');
    await page.getByRole('textbox', { name: 'Search memory' }).fill('plain');
    await expect(kept.getByRole('listitem')).toHaveCount(1);
    await kept.getByRole('button', { name: 'Delete' }).click();
    await kept.getByRole('button', { name: 'Delete for good?' }).click();
    await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
    await page.getByRole('tab', { name: /^Claude’s notes/ }).click();
    await expect(page.locator('.memories')).toContainText('Read-only');
    expect(errors).toEqual([]);
});

test('Home by the clock: the evening saves one thing for tomorrow, the morning starts with it, and a day opens in the reader', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = await (await page.request.post('/api/w/personal/projects', { data: { name: 'Clockwork' } })).json();
    await page.request.post(`/api/w/personal/projects/${project.id}/tasks`, { data: { title: 'Write the golden questions', priority: 'Urgent', status: 'In progress' } });
    const evening = new Date(); evening.setHours(21, 30, 0, 0);
    await page.clock.setFixedTime(evening);
    await page.goto('/');
    const close = page.getByRole('region', { name: 'Close the day' });
    await expect(close).toBeVisible();
    await close.getByRole('button', { name: 'Write the golden questions' }).click();
    await close.getByRole('button', { name: 'Save for tomorrow' }).click();
    await expect(close).toContainText('For tomorrow');
    await expect(close).toContainText('Write the golden questions');

    const morning = new Date(evening); morning.setDate(morning.getDate() + 1); morning.setHours(8, 40, 0, 0);
    await page.clock.setFixedTime(morning);
    await page.reload();
    const start = page.getByRole('region', { name: 'Start with' });
    await expect(start).toContainText('Write the golden questions');
    await expect(page.getByRole('region', { name: 'Close the day' })).toHaveCount(0);
    // An earlier test filed a report today, so the morning can read that day.
    await page.getByRole('button', { name: 'Yesterday’s report' }).click();
    const reader = page.getByRole('dialog');
    await expect(reader).toBeVisible();
    await expect(reader.getByRole('group', { name: 'Read or listen' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(reader).toHaveCount(0);
    await start.getByRole('button', { name: 'Done' }).click();
    await expect(start).toHaveCount(0);
    expect(errors).toEqual([]);
});

test('Next date: Set a date on a task in Tasks, then Home counts down to it, moves it and starts it', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const project = await (await page.request.post('/api/w/personal/projects', { data: { name: 'Countdown' } })).json();
    await page.request.post(`/api/w/personal/projects/${project.id}/tasks`, { data: { title: 'Ship the countdown', priority: 'Low' } });
    const morning = new Date(); morning.setHours(10, 0, 0, 0);
    await page.clock.setFixedTime(morning);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: greeting })).toBeVisible();

    await go(page, 'Tasks');
    await page.getByRole('button', { name: 'Set a date for Ship the countdown' }).click();
    const sheet = page.getByRole('dialog', { name: 'Set a date' });
    await expect(sheet).toContainText('Ship the countdown');
    await sheet.getByRole('button', { name: /^Tomorrow/ }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Date .+: change the date for Ship the countdown$/ })).toBeVisible();

    await go(page, 'Home');
    const card = page.getByRole('region', { name: 'Next date' });
    await expect(card).toContainText('Ship the countdown');
    await expect(card.getByRole('img', { name: '1 day to go' })).toBeVisible();
    // The date on the card opens the same sheet: move it to today, and the countdown turns into TODAY.
    await card.getByRole('button', { name: /change the date for Ship the countdown/ }).click();
    await page.getByRole('dialog', { name: 'Change the date' }).getByRole('button', { name: /^Today/ }).click();
    await expect(card.getByRole('img', { name: 'Today' })).toBeVisible();
    await expect(card).toContainText('Due today · not started yet');
    await card.getByRole('button', { name: 'Start' }).click();
    await expect(page.getByRole('heading', { name: /^Countdown\./, level: 1 })).toBeVisible();
    const state = await (await page.request.get('/api/w/personal/state')).json();
    expect(state.tasks.find((t: { title: string }) => t.title === 'Ship the countdown')).toMatchObject({ status: 'In progress' });
    expect(errors).toEqual([]);
});
