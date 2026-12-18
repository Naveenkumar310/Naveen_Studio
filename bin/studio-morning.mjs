#!/usr/bin/env node
// Morning Pull job. The Mac's timer (LaunchAgent, installed from Settings) runs it with --scheduled at the
// chosen time, and again on wake or login; it checks GitHub once a day and sends the short text. It also
// carries out a "send a test text" request from Settings. Run it by hand with --check to check without texting.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { dayKey } from '../server/auto-update.js';
import { morningPaths, readSettings, readJSON, writeJSON, watchedFolders, runCheck, messageText, withStory, pastTime, tidy, TEST_TEXT, waitForInternet } from '../server/morning-pull.js';
import { sendText } from '../server/mac.js';

const codeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = process.env.STUDIO_DATA_DIR || codeRoot;
const mode = process.argv.includes('--check') ? 'check' : process.argv.includes('--scheduled') ? 'scheduled' : 'help';
const p = morningPaths(root);
const log = (...m) => console.log(new Date().toISOString(), ...m);

function folders() {
    const file = path.join(root, 'system/studio.sqlite');
    if (!fs.existsSync(file)) return [];
    const db = new Database(file, { readonly: true, fileMustExist: true });
    try { return watchedFolders(db); } finally { db.close(); }
}
async function text(kind, body) {
    const s = readSettings(root);
    const a = readJSON(p.agent, {});
    if (!s.phone) { log(`No number set; ${kind} text not sent.`); return; }
    try { await sendText(s.phone, body); a.lastSend = { at: new Date().toISOString(), ok: true, kind }; log(`${kind} text sent.`); }
    catch (e) { a.lastSend = { at: new Date().toISOString(), ok: false, kind, error: e.message }; log(`${kind} text failed: ${e.message}`); }
    writeJSON(p.agent, { ...readJSON(p.agent, {}), lastSend: a.lastSend });
}

if (mode === 'help') {
    console.log('Usage: studio-morning.mjs --check      check GitHub now, no text\n       studio-morning.mjs --scheduled  what the morning timer runs');
    process.exit(0);
}
fs.mkdirSync(p.dir, { recursive: true });

if (mode === 'check') {
    const check = await withStory(root, await runCheck({ root, folders: folders() }));
    for (const f of check.folders) console.log(`${f.status === 'ok' ? (f.behind ? `${f.behind} new`.padEnd(8) : 'ok'.padEnd(8)) : f.status.padEnd(8)} ${f.projectName} · ${f.folder}${f.branch ? ` (${f.branch})` : ''}${f.state && f.behind ? ` — ${f.state}` : ''}`);
    console.log('\n' + messageText(check));
    process.exit(0);
}

// --scheduled
const request = readJSON(p.request, null);
if (request) {
    fs.rmSync(p.request, { force: true });
    if (request.action === 'test' && Date.now() - Date.parse(request.at) < 5 * 60000) await text('test', TEST_TEXT);
}
const s = readSettings(root);
const now = new Date();
const agent = readJSON(p.agent, {});
if (!s.enabled || !pastTime(s.time, now) || agent.lastScheduledDay === dayKey(now)) process.exit(0);
// Mark the day first, so a second wake-up during the check does not send a second text.
writeJSON(p.agent, { ...agent, lastScheduledDay: dayKey(now) });
log('Morning check started.');
// No internet yet (a phone hotspot not on, for example): wait for it, every minute for up to 3 hours.
if (!(await waitForInternet())) { log('No internet for 3 hours after the set time: no check and no text today.'); process.exit(0); }
let check = null;
for (let attempt = 0; attempt < 3 && !check; attempt++) {
    try { check = await runCheck({ root, folders: folders(), now, retries: 3, retryDelay: 30000 }); }
    catch (e) {
        if (e.status !== 409) { log('Check failed:', e.message); break; }
        await new Promise(r => setTimeout(r, 60000)); // a check from the app is running; wait for it
        check = readJSON(p.check(dayKey(now)), null);
    }
}
if (!check) { writeJSON(p.agent, { ...readJSON(p.agent, {}), lastScheduledDay: '' }); process.exit(1); }
log(`Morning check finished: ${check.folders.length} folders.`);
// The day's updates in sentences, by the local model when there is room for it (server/morning-story.js).
check = await withStory(root, check);
// Messages accepts a text even offline and then fails it quietly, so the internet must still be there.
if (await waitForInternet({ tries: 30 })) await text('morning', messageText(check));
else log('The internet went away before the text: no text today.');
tidy(root, now);
