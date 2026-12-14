import { test, expect } from '@playwright/test';

test('KAIRO runs local skills and sends the spoken answer to the workspace voice', async ({ page }) => {
    await page.addInitScript(() => {
        Object.assign(window, { SpeechRecognition: class {
            get processLocally() { return true; }
            set processLocally(on: boolean) { if (!on) throw Error('remote'); }
            abort() {}
            start() { (this as any).onresult({ results: [[{ transcript: 'Kairo, what is due today?' }]] }); }
        } });
    });
    await page.route('**/api/voice', route => route.fulfill({ json: { enabled:true, model:{ state:'ready' }, people:[], voices:[] } }));
    const said: string[] = [];
    await page.route('**/voice/say', route => {
        const body = route.request().postDataJSON();
        expect(body.who).toBe('kairo');
        expect(route.request().url()).toContain('/w/personal/');
        said.push(body.text);
        return route.fulfill({ json: { who:'kairo', name:'KAIRO', items:[] } });
    });
    await page.goto('/');
    await page.getByRole('button', { name:'Spaces', exact:true }).click();
    await page.getByRole('navigation', { name:'Main navigation' }).getByRole('button', { name:'AI Agents', exact:true }).click();
    const dialog = page.getByRole('dialog', { name:'Studio Agent' });
    for (const name of ['Morning brief','Due today','Overdue tasks','In progress','Project deadlines','Git changes']) {
        const count = said.length;
        await page.getByRole('button', { name, exact:true }).first().click();
        await expect.poll(() => said.length).toBe(count + 1);
        await expect(dialog.locator('.answer > p')).toHaveText(said[count]);
        await dialog.getByRole('button', { name:'Close Studio Agent' }).click();
    }
    await page.getByRole('button', { name:'Ask KAIRO' }).click();
    await dialog.getByRole('button', { name:'Talk to KAIRO' }).click();
    await expect.poll(() => said[6]).toMatch(/due today\./i);
});
