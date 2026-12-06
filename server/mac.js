import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The two macOS pieces of Morning Pull:
//  - a LaunchAgent (the Mac's own timer) that runs bin/studio-morning.mjs at the chosen time, and when the
//    Mac wakes or the owner logs in after that time. It finishes in under a minute; nothing stays running.
//  - sending a text through the Messages app (iMessage), which macOS asks the owner to allow once.

export const AGENT_LABEL = 'local.mystudio.morning-pull';
const run = (file, args, timeout = 30000) => new Promise(resolve =>
    execFile(file, args, { timeout }, (error, stdout, stderr) => resolve({ ok: !error, stdout: String(stdout), stderr: String(stderr), code: error?.code })));
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function agentPlist({ node, script, root, hour, minute, log }) {
    const PATH = [path.dirname(node), '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/usr/local/bin'].join(':');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>${AGENT_LABEL}</string>
    <key>ProgramArguments</key>
    <array><string>${xml(node)}</string><string>${xml(script)}</string><string>--scheduled</string></array>
    <key>EnvironmentVariables</key>
    <dict><key>PATH</key><string>${xml(PATH)}</string><key>STUDIO_DATA_DIR</key><string>${xml(root)}</string></dict>
    <key>StartCalendarInterval</key>
    <dict><key>Hour</key><integer>${hour}</integer><key>Minute</key><integer>${minute}</integer></dict>
    <key>RunAtLoad</key><true/>
    <key>ProcessType</key><string>Background</string>
    <key>StandardOutPath</key><string>${xml(log)}</string>
    <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

export function launchAgent({ root, codeRoot, node = process.execPath, home = os.homedir(), uid = process.getuid?.() ?? 501, exec = run, pause = ms => new Promise(r => setTimeout(r, ms)) }) {
    const file = path.join(home, 'Library/LaunchAgents', AGENT_LABEL + '.plist');
    const target = `gui/${uid}`;
    return {
        file,
        installed: () => fs.existsSync(file),
        async install(time) {
            const [hour, minute] = time.split(':').map(Number);
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.mkdirSync(path.join(root, 'system/morning'), { recursive: true });
            fs.writeFileSync(file, agentPlist({ node, script: path.join(codeRoot, 'bin/studio-morning.mjs'), root, hour, minute, log: path.join(root, 'system/morning/agent.log') }));
            await exec('/bin/launchctl', ['bootout', `${target}/${AGENT_LABEL}`]);
            // launchd can still be removing the old job right after bootout ("Input/output error"), so try a few times.
            let r;
            for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt) await pause(400 * attempt);
                r = await exec('/bin/launchctl', ['bootstrap', target, file]);
                if (r.ok) return;
            }
            // Not accepted: remove the file too, so Settings does not show the timer as on.
            fs.rmSync(file, { force: true });
            throw Error('macOS did not accept the morning timer: ' + (r.stderr.trim() || 'launchctl failed'));
        },
        async uninstall() {
            await exec('/bin/launchctl', ['bootout', `${target}/${AGENT_LABEL}`]);
            fs.rmSync(file, { force: true });
        },
        /** Runs the job now, as the timer would (so macOS asks about Messages for the same program). */
        async kick() {
            const r = await exec('/bin/launchctl', ['kickstart', `${target}/${AGENT_LABEL}`]);
            if (!r.ok) throw Error('Could not start the morning job: ' + (r.stderr.trim() || 'launchctl failed'));
        }
    };
}

// Start at login: Naveen Studio itself as a LaunchAgent. launchd starts it when the owner logs in, and starts it
// again within a few seconds if it stops, so scheduled work runs without a Terminal window. STUDIO_SERVICE=1
// tells the process it is that job (server/index.js waits for the port if another copy holds it).
export const CORE_LABEL = 'local.mystudio.core';

export function corePlist({ node, codeRoot, root, port, log }) {
    const PATH = [path.dirname(node), '/usr/bin', '/bin', '/usr/sbin', '/sbin', '/opt/homebrew/bin', '/usr/local/bin'].join(':');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key><string>${CORE_LABEL}</string>
    <key>ProgramArguments</key>
    <array><string>${xml(node)}</string><string>${xml(path.join(codeRoot, 'server/index.js'))}</string></array>
    <key>WorkingDirectory</key><string>${xml(codeRoot)}</string>
    <key>EnvironmentVariables</key>
    <dict><key>PATH</key><string>${xml(PATH)}</string><key>STUDIO_DATA_DIR</key><string>${xml(root)}</string><key>STUDIO_PORT</key><string>${port}</string><key>STUDIO_SERVICE</key><string>1</string></dict>
    <key>RunAtLoad</key><true/>
    <key>KeepAlive</key><true/>
    <key>ThrottleInterval</key><integer>5</integer>
    <key>StandardOutPath</key><string>${xml(log)}</string>
    <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
}

export function coreService({ root, codeRoot, port = 4310, node = process.execPath, home = os.homedir(), uid = process.getuid?.() ?? 501, exec = run, pause = ms => new Promise(r => setTimeout(r, ms)), managed = process.env.STUDIO_SERVICE === '1' }) {
    const file = path.join(home, 'Library/LaunchAgents', CORE_LABEL + '.plist');
    const target = `gui/${uid}`;
    return {
        file,
        /** True when this process is the launchd job itself. */
        managed,
        installed: () => fs.existsSync(file),
        async install() {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.mkdirSync(path.join(root, 'system/logs'), { recursive: true });
            fs.writeFileSync(file, corePlist({ node, codeRoot, root, port, log: path.join(root, 'system/logs/core.log') }));
            await exec('/bin/launchctl', ['bootout', `${target}/${CORE_LABEL}`]);
            let r;
            for (let attempt = 0; attempt < 3; attempt++) {
                if (attempt) await pause(400 * attempt);
                r = await exec('/bin/launchctl', ['bootstrap', target, file]);
                if (r.ok) return;
            }
            fs.rmSync(file, { force: true });
            throw Error('macOS did not accept Start at login: ' + (r.stderr.trim() || 'launchctl failed'));
        },
        /** The file goes first: when this process is the job, bootout ends it. */
        async uninstall() {
            fs.rmSync(file, { force: true });
            await exec('/bin/launchctl', ['bootout', `${target}/${CORE_LABEL}`]);
        },
        async restart() {
            const r = await exec('/bin/launchctl', ['kickstart', '-k', `${target}/${CORE_LABEL}`]);
            if (!r.ok) throw Error('Could not restart Naveen Studio: ' + (r.stderr.trim() || 'launchctl failed'));
        }
    };
}

/** A phone number with country code (+91…) or an Apple ID email. */
export function cleanRecipient(value) {
    const v = String(value || '').trim();
    if (!v) return '';
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 120) return v;
    const digits = v.replace(/[\s().-]/g, '');
    if (/^\+?\d{8,15}$/.test(digits)) return digits;
    throw Object.assign(Error('Enter your number with country code (like +91 98765 43210) or your Apple ID email'), { status: 400 });
}

const SEND = ['on run argv', 'tell application "Messages"', 'set svc to 1st account whose service type = iMessage', 'send (item 1 of argv) to participant (item 2 of argv) of svc', 'end tell', 'end run'];
/** Sends one iMessage. The text and number go to osascript as arguments, never inside the script. */
export async function sendText(to, text, exec = run) {
    const r = await exec('/usr/bin/osascript', [...SEND.flatMap(l => ['-e', l]), String(text), String(to)], 90000);
    if (r.ok) return;
    const e = r.stderr;
    if (/-1743|not authori[sz]ed/i.test(e)) throw Error('macOS has not allowed Naveen Studio to use Messages. Open System Settings → Privacy & Security → Automation, find “node” and switch on Messages.');
    if (/-1728|Can.t get account|Can.t get participant/i.test(e)) throw Error('Messages is not signed in to iMessage on this Mac, or this number is not on iMessage.');
    if (/-1712|timed out/i.test(e)) throw Error('Messages did not answer in time (macOS may be waiting for you to click Allow).');
    throw Error('Messages could not send the text: ' + (e.trim().split('\n').pop() || 'unknown error'));
}

export const whatsappInstalled = (home = os.homedir()) => ['/Applications/WhatsApp.app', path.join(home, 'Applications/WhatsApp.app')].some(p => fs.existsSync(p));
