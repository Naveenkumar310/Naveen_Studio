import { test, expect } from '@playwright/test';

// The microphone is a steady tone made in the page; the Mac's answer is stubbed (tests/hearing.test.js covers the server side).

test('records, sends the sound to the Mac and asks the words it hears', async ({ page }) => {
    await page.addInitScript(() => {
        navigator.mediaDevices.getUserMedia = async () => {
            const ctx = new AudioContext(), tone = ctx.createOscillator(), gain = ctx.createGain(), out = ctx.createMediaStreamDestination();
            gain.gain.value = 0.3; tone.connect(gain).connect(out); tone.start();
            return out.stream;
        };
    });
    await page.route('**/api/voice', route => route.fulfill({ json: { enabled:true, model:{ state:'missing', total:1 }, people:[], voices:[],
        hearing:{ model:{ state:'ready', total:1 }, loaded:false, maxSeconds:20, licence:'' } } }));
    let bytes = 0;
    await page.route('**/voice/hear', route => {
        bytes = route.request().postDataBuffer()?.length || 0;
        expect(route.request().headers()['content-type']).toBe('application/octet-stream');
        return route.fulfill({ json: { text:'Cairo, overdue tasks', seconds:1 } });
    });
    await page.goto('/');
    await page.getByRole('button', { name:'Spaces', exact:true }).click();
    await page.getByRole('navigation', { name:'Main navigation' }).getByRole('button', { name:'AI Agents', exact:true }).click();
    await page.getByRole('button', { name:'Ask KAIRO', exact:true }).click();
    const dialog = page.getByRole('dialog', { name:'Studio Agent' });
    await dialog.getByRole('button', { name:'Talk to KAIRO' }).click();
    await page.waitForTimeout(1500);
    await dialog.getByRole('button', { name:/Listening/ }).click();
    await expect(dialog.getByLabel('Ask Studio Agent')).toHaveValue('KAIRO, overdue tasks');
    await expect(dialog.locator('.answer > p')).toHaveText(/overdue\./);
    expect(bytes % 4).toBe(0);
    expect(bytes).toBeGreaterThan(16000 * 4);
});
