import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { voiceStudio, speakable, sentences, speakerFor, wav, PEOPLE, MODEL } from '../server/voice.js';
import { createStudio } from '../server/app.js';

/** An engine that makes a short tone instead of speech, and remembers what it was asked. */
function fakeEngine({ delay = 0, failWith = null } = {}) {
    const calls = []; let loaded = false;
    return {
        calls,
        async generate(text, voice, speed) {
            calls.push({ text, voice, speed }); loaded = true;
            if (delay) await new Promise(r => setTimeout(r, delay));
            if (failWith) throw new Error(failWith);
            return { pcm: new Float32Array(2400).fill(0.25), rate: 24000 };
        },
        unload() { const was = loaded; loaded = false; return was; },
        loaded: () => loaded,
    };
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
/** A tiny made-up model, so the download can be tested without the real 92 MB file. */
const tinyModel = () => {
    const a = Buffer.from('{"model_type":"style_text_to_speech_2"}'), b = Buffer.alloc(3000, 7);
    return { bytes: { 'config.json': a, 'onnx/model_quantized.onnx': b }, spec: { id: 'test/tiny', revision: 'abcdef1234567', files: [{ path: 'config.json', size: a.length, sha256: sha(a) }, { path: 'onnx/model_quantized.onnx', size: b.length, sha256: sha(b) }] } };
};
const fakeFetch = (bytes, calls = []) => async url => {
    calls.push(url);
    const name = Object.keys(bytes).find(k => url.endsWith('/' + k));
    if (!name) return new Response('missing', { status: 404 });
    return new Response(bytes[name]);
};

function studio(t, { engine = fakeEngine(), machine = async () => ({ pressure: 'normal' }), withModel = true, fetchImpl, spec, now } = {}) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-voice-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const events = { list: [], record(e) { this.list.push(e); } };
    const audits = [];
    const tiny = tinyModel();
    const useSpec = spec || tiny.spec;
    if (withModel) for (const f of useSpec.files) { const p = path.join(root, 'system/models/kokoro', useSpec.id, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, tiny.bytes[f.path]); }
    const v = voiceStudio({ root, events, machine, engine, audit: (...a) => audits.push(a), spec: useSpec, fetchImpl: fetchImpl || fakeFetch(tiny.bytes), ...(now ? { now } : {}) });
    t.after(() => v.close());
    return { v, root, events, engine, audits, tiny };
}

test('what is read aloud: no citation numbers, Markdown marks or links', () => {
    assert.equal(speakable('Round each line [1]. See **the notes** [2, 3] at https://example.com/x and [the doc](https://x.y).'), 'Round each line. See the notes at a link and the doc.');
});

test('sentences: split at full stops, long ones cut near a comma, empty pieces dropped', () => {
    assert.deepEqual(sentences('Good morning. Three tasks are due today! Shall I?'), ['Good morning.', 'Three tasks are due today!', 'Shall I?']);
    const long = 'First part of a very long sentence that keeps going and going, ' + 'with more words '.repeat(20) + 'until the end.';
    const parts = sentences(long);
    assert.ok(parts.length >= 2);
    assert.ok(parts.every(p => p.length <= 240));
    assert.equal(parts.join(' ').replace(/\s+/g, ' '), long.replace(/\s+/g, ' '));
    assert.deepEqual(sentences(' . ... '), []);
});

test('who answers (choice A): engineering to ATLAS, design and research to LYRA, the rest to KAIRO', () => {
    assert.equal(speakerFor('Why did the build fail?', []), 'atlas');
    assert.equal(speakerFor('Any design ideas for the home screen?', []), 'lyra');
    assert.equal(speakerFor('What is pending today?', []), 'kairo');
    assert.equal(speakerFor('What do you know?', [{ kind: 'document' }, { kind: 'document' }]), 'lyra');
    assert.equal(speakerFor('Tell me more', [{ kind: 'report' }]), 'atlas');
    assert.equal(speakerFor('Tell me more', [{ kind: 'memory' }]), 'kairo');
    assert.equal(speakerFor('', []), 'kairo');
});

test('wav: a valid 16-bit mono file', () => {
    const b = wav(new Float32Array([0, 1, -1, 2]), 24000);
    assert.equal(b.toString('ascii', 0, 4), 'RIFF');
    assert.equal(b.readUInt32LE(24), 24000);
    assert.equal(b.length, 44 + 8);
    assert.equal(b.readInt16LE(46), 32767);
    assert.equal(b.readInt16LE(50), 32767, 'samples over 1 are clipped');
});

test('the names and voices the owner chose', () => {
    assert.deepEqual(Object.fromEntries(Object.entries(PEOPLE).map(([k, p]) => [k, [p.name, p.voice, p.speed]])), { kairo: ['KAIRO', 'bf_emma', 1], atlas: ['ATLAS', 'am_fenrir', 1], lyra: ['LYRA', 'bm_george', 1.05] });
    assert.equal(MODEL.files.find(f => f.path.endsWith('.onnx')).size, 92361116);
    assert.ok(MODEL.files.every(f => /^[a-f0-9]{64}$/.test(f.sha256)));
});

test('say: sentences are made in order with the person’s voice, kept, and the log never holds the words', async t => {
    const { v, root, events, engine } = studio(t);
    const r = v.say('personal', { who: 'lyra', text: 'I found three references [1]. All of them use one soft blue light.' });
    assert.equal(r.name, 'LYRA');
    assert.deepEqual(r.items.map(i => i.text), ['I found three references.', 'All of them use one soft blue light.']);
    const file = await v.audio('personal', r.items[1].id);
    assert.ok(file.startsWith(path.join(root, 'system/voice-cache/personal')));
    assert.equal(fs.readFileSync(file).toString('ascii', 8, 12), 'WAVE');
    assert.deepEqual(engine.calls.map(c => [c.voice, c.speed]), [['bm_george', 1.05], ['bm_george', 1.05]]);
    assert.equal(engine.calls[0].text, 'I found three references.');
    assert.equal(events.list.length, 1);
    assert.deepEqual(events.list[0], { source: 'voice', kind: 'voice.spoken', workspace: 'personal', actor: 'lyra', payload: { chars: speakable('I found three references [1]. All of them use one soft blue light.').length, sentences: 2 } });
    assert.ok(!JSON.stringify(events.list).includes('references'));
    // The same line again is not made again.
    const again = v.say('personal', { who: 'lyra', text: 'I found three references [1]. All of them use one soft blue light.' });
    await v.audio('personal', again.items[0].id);
    assert.equal(engine.calls.length, 2);
});

test('say: refused when voices are off, when the model is missing, or for an unknown name', async t => {
    const { v } = studio(t, { withModel: false });
    assert.throws(() => v.say('personal', { who: 'kairo', text: 'Hi.' }), e => e.status === 409 && e.code === 'model');
    const { v: v2 } = studio(t);
    assert.throws(() => v2.say('personal', { who: 'nobody', text: 'Hi.' }), /Unknown name/);
    assert.throws(() => v2.say('personal', { who: 'kairo', text: ' [1] ' }), /Nothing to read/);
    v2.update({ enabled: false });
    assert.throws(() => v2.say('personal', { who: 'kairo', text: 'Hi.' }), e => e.code === 'off');
});

test('stop: sentences not started yet are dropped; very low memory keeps the model unloaded', async t => {
    const { v, engine } = studio(t, { engine: fakeEngine({ delay: 40 }) });
    const r = v.say('personal', { who: 'atlas', text: 'One. Two. Three.' });
    const first = v.audio('personal', r.items[0].id);
    await new Promise(res => setTimeout(res, 10)); // the first sentence has started
    assert.equal(v.stop('personal', r.items.map(i => i.id)).dropped, 2);
    await first;
    await assert.rejects(v.audio('personal', r.items[2].id), e => e.code === 'stopped');
    assert.deepEqual(engine.calls.map(c => c.text), ['One.']);

    const low = studio(t, { machine: async () => ({ pressure: 'critical' }) });
    const r2 = low.v.say('personal', { who: 'kairo', text: 'Hello there.' });
    await assert.rejects(low.v.audio('personal', r2.items[0].id), e => e.status === 503 && /short of memory/.test(e.message));
    assert.equal(low.engine.calls.length, 0);
});

test('settings: voice and speed per name are checked and kept', async t => {
    const { v, root } = studio(t);
    const s = v.update({ people: { atlas: { voice: 'am_michael', speed: 1.1 } }, autoRead: true });
    assert.equal(s.people.find(p => p.id === 'atlas').voice, 'am_michael');
    assert.equal(s.autoRead, true);
    assert.throws(() => v.update({ people: { atlas: { voice: 'robot' } } }), /Unknown voice/);
    assert.throws(() => v.update({ people: { atlas: { speed: 3 } } }), /Speed/);
    const kept = JSON.parse(fs.readFileSync(path.join(root, 'system/configurations/voice.json'), 'utf8'));
    assert.deepEqual(kept.people.atlas, { voice: 'am_michael', speed: 1.1 });
    assert.equal(s.people.find(p => p.id === 'kairo').voice, 'bf_emma', 'the others keep the chosen voices');
});

test('download: only after asking, from one pinned version, each file checked; a wrong file is refused', async t => {
    const calls = [];
    const tiny = tinyModel();
    const { v, root, audits } = studio(t, { withModel: false, fetchImpl: fakeFetch(tiny.bytes, calls), spec: tiny.spec });
    assert.equal(v.model().state, 'missing');
    assert.equal(calls.length, 0, 'nothing is downloaded until asked');
    v.startDownload();
    for (let i = 0; i < 50 && v.model().state === 'downloading'; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(v.model().state, 'ready');
    assert.deepEqual(calls, ['https://huggingface.co/test/tiny/resolve/abcdef1234567/config.json', 'https://huggingface.co/test/tiny/resolve/abcdef1234567/onnx/model_quantized.onnx']);
    assert.ok(audits.some(a => a[1] === 'downloaded the voice model' && a[3] === 'ok'));
    v.removeModel();
    assert.equal(v.model().state, 'missing');
    assert.ok(!fs.existsSync(path.join(root, 'system/models/kokoro')));

    const bad = studio(t, { withModel: false, fetchImpl: fakeFetch({ ...tiny.bytes, 'onnx/model_quantized.onnx': Buffer.alloc(3000, 8) }), spec: tiny.spec });
    bad.v.startDownload();
    for (let i = 0; i < 50 && bad.v.model().state === 'downloading'; i++) await new Promise(r => setTimeout(r, 10));
    assert.equal(bad.v.model().state, 'missing');
    assert.match(bad.v.model().error, /did not match its checksum/);
    assert.ok(!fs.existsSync(path.join(bad.root, 'system/models/kokoro', tiny.spec.id, 'onnx/model_quantized.onnx.part')));
});

test('saved sound older than 7 days is deleted', async t => {
    let clock = new Date('2026-12-06T10:00:00Z');
    const { v, root } = studio(t, { now: () => clock });
    const r = v.say('personal', { who: 'kairo', text: 'Good morning.' });
    const file = await v.audio('personal', r.items[0].id);
    assert.equal(v.sweep(), 0);
    const old = new Date('2026-11-20T10:00:00Z');
    fs.utimesSync(file, old, old);
    assert.equal(v.sweep(), 1);
    assert.ok(!fs.existsSync(file));
    assert.ok(fs.existsSync(path.join(root, 'system/voice-cache/personal')));
});

// ---- the routes, on a throwaway Naveen Studio ----

async function app(t, engine = fakeEngine()) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-voice-app-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const port = 41000 + Math.floor(Math.random() * 8000);
    const llm = { model: 'fake', health: async () => ({ ok: true }), loaded: async () => [], unload: async () => true, chat: async () => ({ text: 'x', ms: 1, loadMs: 0 }) };
    const studio = createStudio({ root, port, watch: false, llm, allow: async () => ({ ok: true, state: { pressure: 'normal' } }), machine: async () => ({ pressure: 'normal', swapMB: 0, onBattery: false, battery: 100 }), voiceEngine: engine });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const request = (method, url, body) => new Promise((resolve, reject) => {
        const data = body === undefined ? null : JSON.stringify(body);
        const req = http.request({ host: '127.0.0.1', port, method, path: url, headers: { Host: `127.0.0.1:${port}`, ...(data ? { 'Content-Type': 'application/json' } : {}) } }, res => {
            const chunks = []; res.on('data', c => chunks.push(c)); res.on('end', () => { const buf = Buffer.concat(chunks); let json = null; try { json = JSON.parse(buf.toString()); } catch { } resolve({ status: res.statusCode, type: res.headers['content-type'], body: json, buf }); });
        });
        req.on('error', reject); if (data) req.write(data); req.end();
    });
    // The real model files, as empty files of the right size (only sizes are checked to say "ready").
    const placeModel = () => { for (const f of MODEL.files) { const p = path.join(root, 'system/models/kokoro', MODEL.id, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, ''); fs.truncateSync(p, f.size); } };
    return { request, placeModel, engine };
}

test('routes: status, refused without the model, then speak and fetch the sound', async t => {
    const { request, placeModel, engine } = await app(t);
    const s = (await request('GET', '/api/voice')).body;
    assert.equal(s.model.state, 'missing');
    assert.equal(s.model.total, 92364770);
    assert.deepEqual(s.people.map(p => [p.name, p.voice]), [['KAIRO', 'bf_emma'], ['ATLAS', 'am_fenrir'], ['LYRA', 'bm_george']]);
    assert.equal(s.autoRead, false, 'reading by itself is off until switched on');
    const refused = await request('POST', '/api/w/personal/voice/say', { who: 'kairo', text: 'Good morning.' });
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /not downloaded/);
    placeModel();
    const r = (await request('POST', '/api/w/personal/voice/say', { who: 'kairo', text: 'Good morning. Three tasks are due.' })).body;
    assert.deepEqual(r.items.map(i => i.text), ['Good morning.', 'Three tasks are due.']);
    const audio = await request('GET', `/api/w/personal/voice/audio/${r.items[0].id}`);
    assert.equal(audio.status, 200);
    assert.match(audio.type, /audio\/wav/);
    assert.equal(audio.buf.toString('ascii', 8, 12), 'WAVE');
    assert.equal(engine.calls[0].voice, 'bf_emma');
    assert.equal((await request('GET', '/api/w/personal/voice/audio/not-an-id')).status, 404);
    assert.equal((await request('POST', '/api/w/nowhere/voice/say', { who: 'kairo', text: 'Hi.' })).status, 404);
    assert.equal((await request('POST', '/api/voice', { people: { lyra: { voice: 'robot' } } })).status, 400);
    assert.equal((await request('POST', '/api/voice', { people: { lyra: { speed: 1.1 } } })).body.people.find(p => p.id === 'lyra').speed, 1.1);
});

test('routes: a Studio Agent answer is read by the right name (who: auto), and the answer itself stays plain', async t => {
    const { request, placeModel } = await app(t);
    placeModel();
    const answer = (await request('POST', '/api/w/personal/ask', { question: 'Why did the build fail?' })).body;
    assert.ok(!('speaker' in answer));
    const r = (await request('POST', '/api/w/personal/voice/say', { who: 'auto', question: 'Why did the build fail?', sources: answer.sources, text: answer.answer })).body;
    assert.equal(r.who, 'atlas');
    assert.equal(r.name, 'ATLAS');
    const lib = (await request('POST', '/api/w/personal/voice/say', { who: 'auto', question: 'What do my notes say?', sources: [{ kind: 'document', title: 'x' }], text: 'Two notes.' })).body;
    assert.equal(lib.who, 'lyra');
});
