import { test, expect } from '@playwright/test';

// Projects on the page structure (owner, 14 Dec): the sentence says which projects have work not on GitHub, that work
// comes first and the most of it is the one blue card, each card has one line, and the views are tabs. Made-up names.
test('Projects names the unsaved work, puts it first, and keeps the views as tabs', async ({ page }) => {
    await page.route('**/api/all', async route => {
        const all = await (await route.fetch()).json();
        const now = new Date().toISOString();
        all.projects = [
            { id: 'a', workspace: 'personal', name: 'Quiet garden', status: 'In progress', priority: 'Low', due: '', description: '', created: now, updated: now },
            { id: 'b', workspace: 'personal', name: 'Seed planner', status: 'In progress', priority: 'High', due: '', description: '', created: now, updated: now },
            { id: 'c', workspace: 'personal', name: 'Fieldnotes', status: 'In progress', priority: 'High', due: '', description: '', created: now, updated: now }];
        const d = (project: string, unpushed: number | null, dirty: number, lastCommit = '') => ({ project, reported: now, dirty, unpushed, lastCommit, branch: 'main', screenshot: '', source: '', version: '', head: lastCommit ? 'abc' : '', kind: '', tech: [], live: '' });
        all.drawer = [d('a', 0, 0, '2026-12-01T10:00:00Z'), d('b', 12, 3, now), d('c', 0, 5, now)];
        all.updates = []; all.docs = {}; all.tasks = {};
        await route.fulfill({ json: all });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Spaces', exact: true }).click();
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Projects', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Two projects have work not on GitHub.');
    const cards = page.getByRole('region', { name: 'Projects' }).locator('.ha-card');
    await expect(cards.nth(0)).toContainText('Seed planner');
    await expect(cards.nth(0)).toContainText('12 commits to push');
    await expect(cards.nth(0)).toHaveClass(/hot/);
    await expect(cards.nth(1)).toContainText('5 files changed');
    await expect(cards.nth(2)).toContainText(/Last commit/);
    await expect(page.locator('.ha-card.hot')).toHaveCount(1);
    await page.getByRole('tab', { name: 'Updates' }).click();
    await expect(page.getByRole('tab', { name: 'Updates' })).toHaveAttribute('aria-selected', 'true');
    for (const width of [1360, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    }
});
