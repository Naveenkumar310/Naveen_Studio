import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { globalSkills } from '../server/globalskills.js';

function tmp(t, prefix) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}
function skill(dir, name) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}\n---\n\n# ${name}\n`);
}
const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
function setup(t) {
    const root = tmp(t, 'studio-global-root-');
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE projects (id TEXT, workspace TEXT, name TEXT);
        CREATE TABLE repo_links (id TEXT PRIMARY KEY, workspace TEXT, project TEXT, path TEXT UNIQUE, name TEXT, created TEXT)`);
    db.prepare("INSERT INTO projects VALUES ('p1','w1','Alpha'),('p2','w2','Beta')").run();
    const link = (p, project = 'p1', w = 'w1') => db.prepare('INSERT INTO repo_links VALUES (?,?,?,?,?,?)').run(p, w, project, p, path.basename(p), '');
    const globals = globalSkills({ db, root });
    skill(path.join(globals.library, 'register-link'), 'register-link');
    skill(path.join(globals.library, 'close-session'), 'close-session');
    return { root, db, link, globals };
}

test('off until switched on: nothing is written into linked folders', t => {
    const { link, globals } = setup(t);
    const repo = tmp(t, 'studio-global-repo-');
    link(repo);
    const s = globals.sync();
    assert.equal(s.enabled, false);
    assert.equal(fs.existsSync(path.join(repo, '.claude')), false);
    assert.equal(s.folders.total, 1);
    assert.equal(s.notLinked.length, 1);
});

test('links every library skill into every linked folder, in every workspace, for Claude and other agents', t => {
    const { link, globals } = setup(t);
    const a = tmp(t, 'studio-global-a-'), b = tmp(t, 'studio-global-b-');
    link(a, 'p1', 'w1'); link(b, 'p2', 'w2');
    const s = globals.sync({ enable: true });
    assert.equal(s.enabled, true);
    assert.equal(s.folders.linked, 2);
    for (const dir of [a, b]) for (const base of ['.claude/skills', '.agents/skills']) {
        const p = path.join(dir, base, 'register-link');
        assert.ok(fs.lstatSync(p).isSymbolicLink(), `${base} in ${dir}`);
        assert.equal(fs.readlinkSync(p), path.join(globals.library, 'register-link'));
        assert.ok(fs.readFileSync(path.join(p, 'SKILL.md'), 'utf8').includes('register-link'));
    }
    // An edit in the library is seen in every folder: no copies.
    fs.appendFileSync(path.join(globals.library, 'register-link/SKILL.md'), 'new line\n');
    assert.ok(fs.readFileSync(path.join(b, '.claude/skills/register-link/SKILL.md'), 'utf8').includes('new line'));
});

test("never touches a folder's own skill of the same name, and reports it", t => {
    const { link, globals } = setup(t);
    const repo = tmp(t, 'studio-global-own-');
    skill(path.join(repo, '.claude/skills/close-session'), 'close-session');
    link(repo);
    const s = globals.sync({ enable: true });
    assert.equal(fs.lstatSync(path.join(repo, '.claude/skills/close-session')).isSymbolicLink(), false);
    assert.ok(fs.lstatSync(path.join(repo, '.claude/skills/register-link')).isSymbolicLink());
    assert.deepEqual(s.own, [{ folder: path.basename(repo), project: 'Alpha', skills: ['close-session'] }]);
    assert.equal(s.folders.linked, 1, 'its own copy counts as having the skill');
});

test('never writes through a symlink that leads outside the folder', t => {
    const { link, globals } = setup(t);
    const repo = tmp(t, 'studio-global-escape-'), outside = tmp(t, 'studio-global-outside-');
    fs.symlinkSync(outside, path.join(repo, '.claude'));
    link(repo);
    globals.sync({ enable: true });
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.ok(fs.lstatSync(path.join(repo, '.agents/skills/register-link')).isSymbolicLink(), 'the other folder is still fine');
});

test('git: links are hidden with .git/info/exclude, the owner’s lines are kept, git status stays clean', t => {
    const { link, globals } = setup(t);
    const repo = tmp(t, 'studio-global-git-');
    git(repo, 'init', '-q');
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a');
    git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'a');
    const exclude = path.join(repo, '.git/info/exclude');
    const before = fs.readFileSync(exclude, 'utf8') + 'my-own-line\n';
    fs.writeFileSync(exclude, before);
    const sub = path.join(repo, 'web app');
    fs.mkdirSync(sub);
    link(repo); link(sub);
    globals.sync({ enable: true });
    assert.equal(git(repo, 'status', '--porcelain', '--untracked-files=all'), '');
    const text = fs.readFileSync(exclude, 'utf8');
    assert.ok(text.startsWith(before));
    assert.ok(text.includes('/web\\ app/.claude/skills/register-link') || text.includes('/web app/.claude/skills/register-link'));
    // Running again changes nothing.
    globals.sync();
    assert.equal(fs.readFileSync(exclude, 'utf8'), text);
    // Undo gives the owner's file back exactly.
    const undone = globals.unlinkAll();
    assert.equal(undone.enabled, false);
    assert.equal(fs.readFileSync(exclude, 'utf8'), before);
    assert.equal(fs.existsSync(path.join(repo, '.claude')), false, 'the folders Studio made are gone');
    assert.equal(fs.existsSync(path.join(sub, '.agents')), false);
    assert.equal(git(repo, 'status', '--porcelain'), '');
    // Stays off at the next start.
    globals.sync();
    assert.equal(fs.existsSync(path.join(repo, '.claude')), false);
});

test('a skill taken out of the library loses its links; an added one gets them; filed folders follow', t => {
    const { root, db, link, globals } = setup(t);
    const repo = tmp(t, 'studio-global-follow-');
    link(repo);
    globals.sync({ enable: true });
    globals.remove('close-session');
    assert.equal(fs.existsSync(path.join(repo, '.claude/skills/close-session')), false);
    assert.equal(fs.readdirSync(path.join(root, 'system/skills/removed')).length, 1, 'moved aside, not deleted');
    // Add copies the folder without dot files, *.env files or symlinks.
    const src = tmp(t, 'studio-global-src-');
    skill(src, 'design-hub');
    fs.writeFileSync(path.join(src, 'keys.env'), 'HUB_KEY=secret');
    fs.writeFileSync(path.join(src, '.hidden'), 'x');
    fs.symlinkSync('/etc/hosts', path.join(src, 'hosts'));
    globals.add(src, 'design-hub');
    assert.deepEqual(fs.readdirSync(path.join(globals.library, 'design-hub')).sort(), ['SKILL.md']);
    assert.ok(fs.lstatSync(path.join(repo, '.claude/skills/design-hub')).isSymbolicLink());
    assert.throws(() => globals.add(src, 'design-hub'), /already exists/);
    assert.throws(() => globals.add(src, '../evil'), /name/);
    // A folder unlinked from its project loses Studio's links (and only those).
    skill(path.join(repo, '.claude/skills/mine'), 'mine');
    db.prepare('DELETE FROM repo_links WHERE path=?').run(repo);
    globals.folderRemoved(repo);
    assert.deepEqual(fs.readdirSync(path.join(repo, '.claude/skills')), ['mine']);
    assert.equal(fs.existsSync(path.join(repo, '.agents')), false);
});

test('missing folders are counted, not created', t => {
    const { link, globals } = setup(t);
    const gone = path.join(tmp(t, 'studio-global-gone-'), 'nope');
    link(gone);
    const s = globals.sync({ enable: true });
    assert.equal(s.folders.missing, 1);
    assert.equal(fs.existsSync(gone), false);
});
