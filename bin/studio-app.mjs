#!/usr/bin/env node
// Makes "Naveen Studio.app" in ~/Applications with the Bite icon (bin/mac/AppIcon.icns, made by bin/studio-icons.mjs). Opening it opens the
// studio in your browser, or runs Start Naveen Studio.command first if the studio isn't answering. It also
// gives the two .command launchers in this folder the same icon in Finder. The app is made on this Mac for
// this folder; it is not part of the repository.
//   node bin/studio-app.mjs            make or update the app
//   node bin/studio-app.mjs --remove   take the app away and give the launchers their plain icons back
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const icon = path.join(root, 'bin/mac/AppIcon.icns');      // full bleed: macOS rounds it
const fileIcon = path.join(root, 'bin/mac/FileIcon.icns'); // already rounded: Finder shows file icons as they are
const app = path.join(os.homedir(), 'Applications', 'Naveen Studio.app');
const ID = 'local.naveenstudio.launcher';
const url = `http://127.0.0.1:${Number(process.env.STUDIO_PORT || 4310)}`;
const launchers = ['Start Naveen Studio.command', 'Share Naveen Studio.command'].map(f => path.join(root, f));
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version || '1.0';
const lsregister = '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const quote = s => `'${s.replace(/'/g, `'\\''`)}'`;
const ours = () => { try { return fs.readFileSync(path.join(app, 'Contents/Info.plist'), 'utf8').includes(`<string>${ID}</string>`); } catch { return false; } };
const quiet = (cmd, args) => { try { execFileSync(cmd, args, { stdio: 'ignore' }); return true; } catch { return false; } };

/** A Finder icon on a file (NSWorkspace via JavaScript for Automation); no picture puts the plain one back. */
function setIcon(file, icns) {
    const img = icns ? `$.NSImage.alloc.initWithContentsOfFile(${JSON.stringify(icns)})` : 'null';
    return execFileSync('osascript', ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); $.NSWorkspace.sharedWorkspace.setIconForFileOptions(${img}, ${JSON.stringify(file)}, 0)`], { encoding: 'utf8' }).trim() === 'true';
}

if (process.argv.includes('--remove')) {
    if (fs.existsSync(app) && !ours()) { console.error(`${app} was not made by this script, so it is left alone.`); process.exit(1); }
    if (fs.existsSync(app)) { quiet(lsregister, ['-u', app]); fs.rmSync(app, { recursive: true, force: true }); console.log('Removed ~/Applications/Naveen Studio.app'); }
    for (const f of launchers) if (fs.existsSync(f)) setIcon(f, null);
    console.log('The .command launchers have their plain icons again.');
    process.exit(0);
}

if (!fs.existsSync(icon) || !fs.existsSync(fileIcon)) { console.error('bin/mac/AppIcon.icns or FileIcon.icns is missing. Run  node bin/studio-icons.mjs  first.'); process.exit(1); }
if (fs.existsSync(app) && !ours()) { console.error(`${app} already exists and was not made by this script, so it is left alone.`); process.exit(1); }
if (fs.existsSync(app)) fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(path.join(app, 'Contents/MacOS'), { recursive: true });
fs.mkdirSync(path.join(app, 'Contents/Resources'), { recursive: true });
fs.writeFileSync(path.join(app, 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
    <key>CFBundleName</key><string>Naveen Studio</string>
    <key>CFBundleDisplayName</key><string>Naveen Studio</string>
    <key>CFBundleIdentifier</key><string>${ID}</string>
    <key>CFBundleExecutable</key><string>naveen-studio</string>
    <key>CFBundleIconFile</key><string>AppIcon</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleShortVersionString</key><string>${version}</string>
    <key>CFBundleVersion</key><string>${version}</string>
    <key>LSMinimumSystemVersion</key><string>11.0</string>
    <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`);
const exe = path.join(app, 'Contents/MacOS/naveen-studio');
fs.writeFileSync(exe, `#!/bin/zsh
# Naveen Studio launcher, made by bin/studio-app.mjs for this folder.
ROOT=${quote(root)}
URL=${quote(url)}
if /usr/bin/curl -fsS -m 2 "$URL/api/health" >/dev/null 2>&1; then
    /usr/bin/open "$URL"
else
    /usr/bin/open "$ROOT/Start Naveen Studio.command"
fi
`, { mode: 0o755 });
fs.copyFileSync(icon, path.join(app, 'Contents/Resources/AppIcon.icns'));
quiet('codesign', ['--force', '--sign', '-', app]); // ad-hoc signature, so macOS treats it as a normal local app
quiet(lsregister, ['-f', app]);                    // tell Finder, Spotlight and Launchpad about it (and its icon)
quiet('touch', [app]);
const iconed = launchers.filter(f => fs.existsSync(f) && setIcon(f, fileIcon)).length;
console.log(`Made ~/Applications/Naveen Studio.app (opens ${url}).`);
console.log(`Gave ${iconed} launcher${iconed === 1 ? '' : 's'} in this folder the same icon.`);
console.log('To keep it in the Dock: open it once, then right-click its Dock icon → Options → Keep in Dock (or drag it from Applications to the Dock).');
