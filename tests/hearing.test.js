import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hearingStudio, samplesOf, tidyHeard, RATE, MAX_SECONDS } from '../server/hearing.js';

const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const spec = (() => { const a = Buffer.from('{"a":1}'); return { bytes: a, spec: { id: 'test/ears', revision: 'abcdef1234567', files: [{ path: 'config.json', size: a.length, sha256: sha(a) }] } }; })();
const tone = (seconds, amp = 0.3) => { const b = Buffer.alloc(Math.round(seconds * RATE) * 4); for (let i = 0; i < b.length / 4; i++) b.writeFloatLE(amp * Math.sin(i / 8), i * 4); return b; };

function studio(t, { withModel = true, engine, machine } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hear-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    if (withModel) { const f = path.join(root, 'system/models/whisper', spec.spec.id, 'config.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, spec.bytes); }
    const recorded = [], calls = [];
    const fake = engine || { hear: async pcm => { calls.push(pcm.length); return ' [BLANK_AUDIO] Kairo,  what is due today? '; }, unload: () => false, loaded: () => false };
    const h = hearingStudio({ root, events: { record: e => recorded.push(e) }, engine: fake, spec: spec.spec, ...(machine ? { machine } : {}) });
    return { h, recorded, calls };
}

test('samples: raw little-endian floats, clamped, with limits a person can act on', () => {
    const b = Buffer.alloc(8); b.writeFloatLE(0.5, 0); b.writeFloatLE(7, 4);
    assert.deepEqual([...samplesOf(b)], [0.5, 1]);
    assert.throws(() => samplesOf(Buffer.alloc(0)), /Nothing was recorded/);
    assert.throws(() => samplesOf(Buffer.alloc(6)), /broken/);
    assert.throws(() => samplesOf(Buffer.alloc((MAX_SECONDS * RATE + 1) * 4)), e => e.status === 413);
});

test('tidy: Whisper marks are dropped', () => {
    assert.equal(tidyHeard(' [BLANK_AUDIO] (wind blowing) Hello  there '), 'Hello there');
    assert.equal(tidyHeard('[BLANK_AUDIO]'), '');
});

test('hear: writes the words, logs seconds and never the words', async t => {
    const { h, recorded, calls } = studio(t);
    const out = await h.hear('personal', tone(1.5));
    assert.equal(out.text, 'Kairo, what is due today?');
    assert.equal(calls[0], 1.5 * RATE);
    assert.equal(recorded.length, 1);
    assert.equal(recorded[0].kind, 'voice.heard');
    assert.equal(recorded[0].payload.seconds, 1.5);
    assert.ok(!JSON.stringify(recorded[0]).includes('due today'));
});

test('hear: silence or a click does not wake the model', async t => {
    const { h, calls } = studio(t);
    assert.equal((await h.hear('personal', tone(2, 0.001))).quiet, true);
    assert.equal((await h.hear('personal', tone(0.1))).quiet, true);
    assert.equal(calls.length, 0);
});

test('hear: needs the downloaded model, and waits when the Mac is short of memory', async t => {
    await assert.rejects(studio(t, { withModel: false }).h.hear('personal', tone(1)), e => e.code === 'model');
    assert.equal(studio(t, { withModel: false }).h.status().model.state, 'missing');
    const { h } = studio(t, { machine: async () => ({ pressure: 'critical' }) });
    await assert.rejects(h.hear('personal', tone(1)), e => e.code === 'memory');
});
