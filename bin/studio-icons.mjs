#!/usr/bin/env node
// Draws the Naveen Studio "Bite" icon (same shape as app/Brand.tsx) into the files that need a picture:
//   bin/mac/AppIcon.icns        the Mac app (bin/studio-app.mjs): a full-bleed square; macOS 26 cuts its own
//                               rounded shape (a padded icon would be put in a grey frame)
//   bin/mac/FileIcon.icns       the .command launchers in Finder, which shows custom icons as they are:
//                               the rounded tile on Apple's grid (824 px on 1024) with a soft shadow
//   public/icon-192.png, icon-512.png            web app icon with the same padding (browser "Install app")
//   public/icon-maskable-512.png, apple-touch-icon.png   full-bleed square; the system rounds the corners
// The files are kept in the repository, so installing the app needs nothing extra. Run this again only
// when the logo changes:  node bin/studio-icons.mjs   (uses Chrome through Playwright, like the tests).
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = createRequire(path.join(root, 'package.json'))('playwright');

// The logo, in a 100 × 100 box (keep in step with app/Brand.tsx).
const CORE = '33.5,66.5 33.5,33.5 39.5,33.5 61.5,60.4 61.5,33.5 66.5,33.5 66.5,66.5 60.5,66.5 38.5,39.6 38.5,66.5';
const SQ = (() => {
    const N = 240, n = 5; let d = '';
    for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        d += (i ? 'L' : 'M') + (50 + 50 * Math.sign(c) * Math.abs(c) ** (2 / n)).toFixed(3) + ' ' + (50 + 50 * Math.sign(s) * Math.abs(s) ** (2 / n)).toFixed(3);
    }
    return d + 'Z';
})();
const glyph = `<g transform="translate(50 50) scale(1.1) translate(-50 -50)">
    <mask id="b" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100"><rect width="100" height="100" fill="#fff"/><circle cx="64" cy="34" r="10.5" fill="#000"/></mask>
    <polygon mask="url(#b)" points="${CORE}" fill="#fff" stroke="#fff" stroke-width="7" stroke-linejoin="round"/>
    <circle cx="64" cy="34" r="6" fill="#fff"/></g>`;
// Mac style: the tile sits inside the canvas with room for a soft shadow, like every other app in the Dock.
const padded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
    <defs><filter id="s" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="10" stdDeviation="12" flood-color="#000" flood-opacity=".3"/></filter></defs>
    <g transform="translate(100 100) scale(8.24)"><path d="${SQ}" fill="#2f6dff" filter="url(#s)"/>${glyph}</g></svg>`;
// Full bleed: the blue fills the square; iPhone, Android and browsers cut their own shape out of it.
const full = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#2f6dff"/>${glyph}</svg>`;

const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome' });
// A fresh page per picture: resizing one page over and over can make Chrome capture stale tiles.
async function render(svg, size, file) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg style="display:block" width="${size}" height="${size}" `)}</body></html>`);
    await page.locator('svg').screenshot({ path: file, omitBackground: true });
    await page.close();
}
fs.mkdirSync(path.join(root, 'public'), { recursive: true });
await render(padded, 192, path.join(root, 'public/icon-192.png'));
await render(padded, 512, path.join(root, 'public/icon-512.png'));
await render(full, 512, path.join(root, 'public/icon-maskable-512.png'));
await render(full, 180, path.join(root, 'public/apple-touch-icon.png'));

// Mac icons: every size drawn on its own (sharper than shrinking one big picture), then packed by iconutil.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'naveen-studio-'));
fs.mkdirSync(path.join(root, 'bin/mac'), { recursive: true });
for (const [svg, name] of [[full, 'AppIcon'], [padded, 'FileIcon']]) {
    const set = path.join(tmp, `${name}.iconset`);
    fs.mkdirSync(set);
    for (const s of [16, 32, 128, 256, 512]) {
        await render(svg, s, `${set}/icon_${s}x${s}.png`);
        await render(svg, s * 2, `${set}/icon_${s}x${s}@2x.png`);
    }
    execFileSync('iconutil', ['-c', 'icns', set, '-o', path.join(root, `bin/mac/${name}.icns`)]);
}
await browser.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Icons written: bin/mac/AppIcon.icns, bin/mac/FileIcon.icns, public/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png');
