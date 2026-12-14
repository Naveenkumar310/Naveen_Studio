import { test, expect } from '@playwright/test';

// Home, direction A (owner, 14 Dec): the sentence names the first thing and why, the blue card is that thing, chips
// only where something waits, and the words change with the time of day. Made-up project names.
const state = (data: any, extra: Partial<{ drawer: any[]; tasks: any[] }> = {}) => {
    data.projects = [{ id: 'p', name: 'Fieldnotes', status: 'In progress', priority: 'High', due: '', description: '' },
        { id: 'q', name: 'Seed planner', status: 'In progress', priority: 'High', due: '', description: '' }];
    data.tasks = extra.tasks || [{ id: '1', project: 'p', title: 'Draft notes', status: 'To do', priority: 'High', due: '', created: '2026-12-01', updated: '2026-12-01' }];
    data.drawer = extra.drawer || [
        { project: 'p', reported: '2026-12-14T07:00:00Z', dirty: 3, unpushed: 12, branch: 'main', screenshot: '', source: '', version: '', head: '', kind: '', tech: [], live: '', lastCommit: '' },
        { project: 'q', reported: '2026-12-14T07:00:00Z', dirty: 22, unpushed: 0, branch: 'main', screenshot: '', source: '', version: '', head: '', kind: '', tech: [], live: '', lastCommit: '' }];
    data.inbox = [];
    return data;
};

for (const [hour, line, sentence, blue] of [
    [8, /^Good morning/, '12 commits live only on this Mac.', 'Push 12 commits'],
    [19, /^Good evening · close the day/, 'Seed planner isn’t saved yet.', 'Commit Seed planner'],
] as const) {
    test(`Home A at ${hour}:15 names the first thing and makes it the blue card`, async ({ page }) => {
        await page.clock.setFixedTime(new Date(2026, 11, 14, hour, 15));
        await page.route('**/w/personal/state', async route => route.fulfill({ json: state(await (await route.fetch()).json()) }));
        await page.route('**/w/personal/days?n=8', route => route.fulfill({ json: [
            { day: '2026-12-14', first: '2026-12-14T07:00:00Z', last: '2026-12-14T07:00:00Z', reports: 4, shots: [], headline: '' },
            { day: '2026-12-13', first: '2026-12-13T07:00:00Z', last: '2026-12-13T07:00:00Z', reports: 9, shots: [], headline: '' }] }));
        await page.goto('/');
        const heading = page.getByRole('heading', { level: 1 });
        await expect(heading).toHaveText(new RegExp(line.source + '[^]*' + sentence.replace(/[.?]/g, '\\$&')));
        const cards = page.getByRole('region', { name: 'Today' }).locator('.ha-card');
        await expect(cards.first()).toHaveClass(/hot/);
        await expect(cards.first()).toContainText(blue);
        expect(await cards.count()).toBeLessThanOrEqual(4);
        // Nothing is due or overdue, so those chips are not there.
        await expect(page.locator('.ha-chip', { hasText: /Due today|Overdue/ })).toHaveCount(0);
        for (const width of [1360, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await page.waitForTimeout(300);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        }
    });
}

test('the ask bar: + adds a task, the bar opens KAIRO, and View all lists everything that needs you', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 14, 8, 15));
    await page.route('**/w/personal/state', async route => route.fulfill({ json: state(await (await route.fetch()).json()) }));
    await page.goto('/');
    await page.getByRole('button', { name: 'View all' }).click();
    await expect(page.getByRole('region', { name: 'Needs you' })).toContainText('Commit Seed planner');
    await page.getByRole('button', { name: 'Ask KAIRO anything…' }).click();
    await expect(page.getByRole('dialog', { name: 'Studio Agent' })).toBeVisible();
    await page.getByRole('button', { name: 'Close Studio Agent' }).click();
    await page.getByRole('button', { name: 'New task' }).click();
    await expect(page.getByRole('dialog')).toContainText(/task/i);
});

test('the first-unlock text link opens the day in the reader once, then the address is clean', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 14, 19, 15));
    await page.route('**/w/personal/state', async route => route.fulfill({ json: state(await (await route.fetch()).json()) }));
    await page.goto('/?report=today');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(new URL(page.url()).search).toBe('');
});
