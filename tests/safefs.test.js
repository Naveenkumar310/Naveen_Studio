import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readChecked } from '../server/safefs.js';

test('a file swapped for a link, or for another file, after it was checked is refused, not read', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-safefs-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const inside = path.join(dir, 'skill.md'), outside = path.join(dir, 'secret.txt');
    fs.writeFileSync(inside, 'skill text'); fs.writeFileSync(outside, 'secret');
    const checked = fs.statSync(inside);
    assert.equal(readChecked(inside, checked, 1024).text, 'skill text');
    fs.rmSync(inside); fs.symlinkSync(outside, inside);                       // swapped for a link
    assert.throws(() => readChecked(inside, checked, 1024), /not found/i);
    fs.rmSync(inside); fs.writeFileSync(inside, 'another file');               // swapped for another file
    assert.throws(() => readChecked(inside, checked, 1024), /not found/i);
    const big = path.join(dir, 'big.md'); fs.writeFileSync(big, 'x'.repeat(4096));
    assert.throws(() => readChecked(big, fs.statSync(big), 1024), e => e.status === 413);
});
