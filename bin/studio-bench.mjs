#!/usr/bin/env node
// Measures the local model on this Mac (docs/ROADMAP.md, Phase 5): first and repeat time for a morning sentence,
// memory it takes, swap growth, memory pressure, and (with --wait) that it is let go 2 minutes after the last use.
//   node bin/studio-bench.mjs [--model qwen3:1.7b] [--wait]
import { ollama, machineState } from '../server/intelligence.js';

const model = process.argv.includes('--model') ? process.argv[process.argv.indexOf('--model') + 1] : 'qwen3:1.7b';
const llm = ollama({ model });
const facts = ['Naveen Studio has 5 commits not pushed to GitHub.', 'USkulpt Design has 5 changed files not committed.', '1 new folder waits in the Inbox.', '1 task is overdue.', '39 memory suggestions wait for a yes or no.', 'Latest report: USkulpt Design, “The Play Store icon is finished.”', '2 agent sessions in the last day.'];
const system = 'You write one sentence for the owner\'s morning screen in a project studio app. Use only the facts given. Start with how many things need the owner, if any, then the most important one. Do not invent names, numbers or events. Plain words, no emojis, no quotes, at most 28 words.';
const ask = async () => { const t0 = Date.now(); const r = await llm.chat({ system, user: 'Facts:\n' + facts.map(f => '- ' + f).join('\n') + '\n\nThe one sentence:', maxTokens: 80, temperature: 0.3 }); return { wallMs: Date.now() - t0, ...r }; };

const health = await llm.health();
if (!health.ok) { console.error(health.detail); process.exit(1); }
await llm.unload(); await new Promise(r => setTimeout(r, 1500));
const before = await machineState();
const cold = await ask();
const warm1 = await ask(), warm2 = await ask();
const after = await machineState();
const loaded = (await llm.loaded()).find(m => m.name === model);
const result = {
    model, at: new Date().toISOString(),
    coldMs: cold.wallMs, warmMs: [warm1.wallMs, warm2.wallMs], loadMs: cold.loadMs,
    residentMB: loaded?.sizeMB ?? null, swapBeforeMB: before.swapMB, swapAfterMB: after.swapMB, swapGrowthMB: before.swapMB !== null && after.swapMB !== null ? after.swapMB - before.swapMB : null,
    pressureBefore: before.pressure, pressureAfter: after.pressure, sentence: warm2.text,
};
console.log(JSON.stringify(result, null, 2));
if (process.argv.includes('--wait')) {
    console.log('Waiting 2 minutes 10 seconds to see that the model is let go…');
    await new Promise(r => setTimeout(r, 130000));
    console.log(JSON.stringify({ stillLoaded: (await llm.loaded()).some(m => m.name === model) }));
}
