import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

// Phase 9 budgets for what the browser downloads (measured 6 Dec: 183 KB scripts, 35 KB styles, 1.37 MB Latin font).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/assets');
const gz = f => zlib.gzipSync(fs.readFileSync(path.join(dist, f))).length / 1024;

test('the built app stays within its size budget', t => {
    if (!fs.existsSync(dist)) return t.skip('not built in this checkout');
    const files = fs.readdirSync(dist);
    const js = files.filter(f => f.endsWith('.js')).reduce((n, f) => n + gz(f), 0);
    const css = files.filter(f => f.endsWith('.css')).reduce((n, f) => n + gz(f), 0);
    const latin = files.filter(f => /latin-full-normal.*\.woff2$/.test(f) && !/ext/.test(f)).map(f => fs.statSync(path.join(dist, f)).size / 1048576)[0] || 0;
    console.log(`# scripts ${js.toFixed(0)} KB, styles ${css.toFixed(0)} KB (gzip); Latin font ${latin.toFixed(2)} MB`);
    assert.ok(js <= 220, `scripts ${js.toFixed(0)} KB > 220 KB`);
    assert.ok(css <= 45, `styles ${css.toFixed(0)} KB > 45 KB`);
    assert.ok(latin <= 1.5, `Latin font ${latin.toFixed(2)} MB > 1.5 MB`);
});
