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

test('a citation chip unfolds the passage behind the sentence, with file and line, and the words marked', async ({ page }) => {
    await page.route('**/w/personal/ask', route => route.fulfill({ json: {
        answer: 'After five wrong tries the keypad pauses [1]. The pause doubles each time [1, 2].', cited: [1, 2], grounded: true,
        sources: [
            { n: 1, kind: 'file', id: 'seed/lock.js:61', project: 'p', title: 'Seed app · seed/lock.js:61', excerpt: 'Five free tries, then a pause that doubles with each miss.' },
            { n: 2, kind: 'note', id: 'n1', project: 'p', title: 'Seed app · SECURITY.md', excerpt: 'Wrong PIN tries pause the keypad.' },
        ] } }));
    await page.goto('/');
    await page.getByRole('button', { name:'Spaces', exact:true }).click();
    await page.getByRole('navigation', { name:'Main navigation' }).getByRole('button', { name:'AI Agents', exact:true }).click();
    await page.getByRole('button', { name:'Ask KAIRO', exact:true }).click();
    const dialog = page.getByRole('dialog', { name:'Studio Agent' });
    await dialog.getByLabel('Ask Studio Agent').fill('How does the PIN pause work?');
    await dialog.getByRole('button', { name:'Ask', exact:true }).click();
    await expect(dialog.locator('.cited')).toContainText('After five wrong tries the keypad pauses.');
    const chips = dialog.locator('.cite');
    await expect(chips).toHaveCount(3);
    await chips.nth(1).click();
    const proof = dialog.getByRole('region', { name:'Source 1' });
    await expect(proof).toContainText('seed/lock.js:61');
    await expect(proof.locator('mark')).toContainText(['doubles']);
    await chips.nth(1).click();
    await expect(proof).toHaveCount(0);
});
