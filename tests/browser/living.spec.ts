import { test, expect } from '@playwright/test';

for (const [hour, title] of [[8, 'Morning report'], [14, 'Afternoon update'], [19, 'Day in review']] as const) {
    test('Living Home · ' + title, async ({ page }, info) => {
        await page.clock.setFixedTime(new Date(2026, 11, 14, hour, 15));
        await page.route('**/w/personal/state', async route => {
            const data = await (await route.fetch()).json();
            data.projects = [{ id:'p', name:'Fieldnotes', status:'In progress', priority:'High', due:'', description:'' }];
            data.tasks = ['In progress','Done','To do'].map((status,i) => ({
                id:String(i), project:'p', title:['Review menu','Closed item','Draft notes'][i],
                status, priority:'High', due:i === 0 ? '2026-12-13' : '', created:'2026-12-10'
            }));
            await route.fulfill({ json:data });
        });
        const day = hour === 8 ? '2026-12-13' : '2026-12-14';
        await page.route('**/w/personal/days/' + day, route => route.fulfill({ json:[
            { created:day+'T07:00:00', project:'p', summary:'Keyboard navigation checked.', screenshot:'' }
        ] }));
        await page.goto('/');
        await expect(page.locator('.lh-orb strong')).toHaveText('2');
        await expect(page.locator('.lh-panels')).toContainText('Keyboard navigation checked');
        await expect(page.locator('.lh-panels')).toContainText('1 of 2 open tasks is overdue');
        for (const width of [1360,390]) {
            await page.setViewportSize({ width, height:900 });
            await page.evaluate(w => document.documentElement.dataset.theme = w < 500 ? 'light' : 'dark', width);
            await page.waitForTimeout(600);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
            await page.screenshot({ path:info.outputPath('home-'+width+'.png') });
        }
        await page.getByRole('button',{name:title,exact:true}).click();
        const report = page.getByRole('dialog');
        await expect(report).toContainText('Draft notes');
        await expect(report).not.toContainText('Closed item');
        await page.keyboard.press('Escape');
        await page.getByRole('button',{name:'See evidence'}).click();
        const proof = page.getByRole('region',{name:'Evidence'});
        await expect(proof).toContainText('Review menu');
        await expect(proof).not.toContainText('Draft notes');
        await page.getByRole('button',{name:'Hide evidence'}).click();
        await expect(proof).toHaveCount(0);
        await page.locator('.lh-orb').click();
        await expect(page.getByRole('dialog',{name:'Studio Agent'})).toBeVisible();
    });
}

test('the first-unlock text link opens the report once, then the address is clean', async ({ page }) => {
    await page.clock.setFixedTime(new Date(2026, 11, 14, 8, 15));
    await page.route('**/w/personal/state', async route => {
        const data = await (await route.fetch()).json();
        data.projects = [{ id:'p', name:'Fieldnotes', status:'In progress', priority:'High', due:'', description:'' }];
        data.tasks = [{ id:'1', project:'p', title:'Draft notes', status:'To do', priority:'High', due:'', created:'2026-12-10' }];
        await route.fulfill({ json:data });
    });
    await page.goto('/?report=today');
    await expect(page.getByRole('dialog', { name:'Morning report' })).toBeVisible();
    await expect(page.getByRole('dialog', { name:'Morning report' })).toContainText('Draft notes');
    expect(new URL(page.url()).search).toBe('');
});
