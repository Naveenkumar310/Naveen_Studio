import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { parseSkill, projectSkills, userSkills, SKILL_LIMIT } from '../server/skills.js';
import { createStudio } from '../server/app.js';

function tmp(t, prefix) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}
function skill(dir, name, description = `Does ${name}`, extra = '') {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n${extra}`);
}

test('front matter gives the name and description', () => {
    assert.deepEqual(parseSkill('---\nname: deploy\ndescription: "Ship it: carefully"\n---\nBody'), { name: 'deploy', description: 'Ship it: carefully' });
    assert.deepEqual(parseSkill('---\nname: fold\ndescription: >\n  First line\n  second line\nlicense: MIT\n---\n'), { name: 'fold', description: 'First line second line' });
    assert.deepEqual(parseSkill('---\nname: wrap\ndescription: Starts here\n  and continues\n---\n'), { name: 'wrap', description: 'Starts here and continues' });
    assert.deepEqual(parseSkill('# No front matter'), { name: '', description: '' });
});

test('project skills: .claude and .agents, linked once, never outside the folder', t => {
    const repo = tmp(t, 'studio-skills-repo-');
    const outside = tmp(t, 'studio-skills-outside-');
    skill(path.join(repo, '.claude/skills/review'), 'review');
    skill(path.join(repo, '.agents/skills/taste'), 'taste');
    fs.symlinkSync('../../.agents/skills/taste', path.join(repo, '.claude/skills/taste'));
    skill(path.join(repo, '.agents/skills/codex-only'), 'codex-only');
    skill(path.join(outside, 'secret'), 'secret');
    fs.symlinkSync(path.join(outside, 'secret'), path.join(repo, '.claude/skills/secret'));
    fs.mkdirSync(path.join(repo, '.claude/skills/empty'));
    skill(path.join(repo, '.claude/skills/.hidden'), 'hidden');
    skill(path.join(repo, '.claude/skills/huge'), 'huge', 'Big', 'x'.repeat(SKILL_LIMIT));
    fs.writeFileSync(path.join(repo, '.claude/skills/huge/extra.md'), 'more');

    const found = Object.fromEntries(projectSkills(repo).map(s => [s.name, s]));
    assert.deepEqual(Object.keys(found).sort(), ['codex-only', 'huge', 'review', 'taste']);
    assert.equal(found.taste.rel, '.claude/skills/taste', 'listed under the path Claude Code reads');
    assert.equal(found.taste.target, '.agents/skills/taste');
    assert.equal(found.taste.agent, 'claude');
    assert.equal(found['codex-only'].agent, 'agents');
    assert.equal(found.review.description, 'Does review');
    assert.match(found.review.content, /# review/);
    assert.match(found.review.hash, /^[0-9a-f]{64}$/);
    assert.equal(found.huge.content, '', 'text over the size limit is not sent');
    assert.equal(found.huge.files, 2);
    assert.equal(projectSkills(path.join(repo, 'missing')), null);
});

test('user skills: personal, claude.ai synced and plugins, with duplicates folded', t => {
    const claude = tmp(t, 'studio-skills-claude-');
    skill(path.join(claude, 'skills/close-session'), 'close-session');
    skill(path.join(claude, 'skills/synced/account-a/docs'), 'docs');
    skill(path.join(claude, 'skills/synced/account-b/docs'), 'docs');
    skill(path.join(claude, 'skills/synced/account-b/pptx'), 'pptx', 'Old slides');
    skill(path.join(claude, 'skills/synced/account-a/pptx'), 'pptx', 'New slides');
    skill(path.join(claude, 'skills/synced/account-a/.staging/1/docs'), 'docs');
    // Only installed plugins run. The catalog Claude Code downloads, synced plugin folders and its trash do not.
    skill(path.join(claude, 'plugins/cache/official/helpers/1.0.0/skills/plan'), 'plan');
    skill(path.join(claude, 'plugins/cache/official/quiet/1.0.0/skills/hush'), 'hush');
    skill(path.join(claude, 'plugins/marketplaces/official/plugins/telegram/skills/access'), 'access');
    skill(path.join(claude, 'plugins/synced/account-a/cowork/skills/create'), 'create');
    skill(path.join(claude, 'plugins/.trash/1/old/skills/gone'), 'gone');
    fs.writeFileSync(path.join(claude, 'plugins/installed_plugins.json'), JSON.stringify({ version: 2, plugins: {
        'helpers@official': [{ scope: 'user', installPath: path.join(claude, 'plugins/cache/official/helpers/1.0.0') }],
        'quiet@official': [{ scope: 'user', installPath: path.join(claude, 'plugins/cache/official/quiet/1.0.0') }],
        'outside@official': [{ scope: 'user', installPath: os.tmpdir() }],
    } }));
    fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({ enabledPlugins: { 'quiet@official': false } }));

    const found = userSkills(claude);
    const by = (scope, name) => found.filter(s => s.scope === scope && s.name === name);
    assert.equal(by('personal', 'close-session').length, 1);
    assert.equal(by('claude.ai', 'docs').length, 1, 'identical synced copies are listed once');
    assert.equal(by('claude.ai', 'docs')[0].copies, 2, 'staging folders are skipped');
    assert.equal(by('claude.ai', 'pptx').length, 2, 'without a known sign-in every account is listed; different texts stay separate versions');
    assert.equal(by('plugin', 'plan').length, 1);
    assert.equal(by('plugin', 'plan')[0].group, 'helpers');
    assert.deepEqual(found.filter(s => s.scope === 'plugin').map(s => s.name), ['plan'], 'a switched-off plugin, the catalog, synced plugin folders, the trash and installs outside the folder are not listed');
    assert.deepEqual(userSkills(path.join(claude, 'missing')), []);

    // With a sign-in, only that account's claude.ai skills (folders are named <org>_<account>).
    fs.renameSync(path.join(claude, 'skills/synced/account-a'), path.join(claude, 'skills/synced/org1_aaaaaaaa-1111'));
    fs.writeFileSync(path.join(claude, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'aaaaaaaa-1111', emailAddress: 'me@example.com' } }));
    const mine = userSkills(claude).filter(s => s.scope === 'claude.ai');
    assert.deepEqual(mine.map(s => s.rel.split('/')[2]).sort(), ['org1_aaaaaaaa-1111', 'org1_aaaaaaaa-1111']);
    assert.equal(mine.find(s => s.name === 'pptx').description, 'New slides');
});

test('the Skills endpoint keeps project skills inside their workspace', async t => {
    const root = tmp(t, 'studio-skills-http-');
    const claude = tmp(t, 'studio-skills-home-');
    const personalRepo = tmp(t, 'studio-skills-personal-');
    const workRepo = tmp(t, 'studio-skills-work-');
    skill(path.join(claude, 'skills/close-session'), 'close-session', 'Global one');
    skill(path.join(personalRepo, '.claude/skills/close-session'), 'close-session', 'Project copy');
    skill(path.join(workRepo, '.claude/skills/client-review'), 'client-review');
    const copy = path.join(personalRepo, '.claude/skills/close-session');
    fs.mkdirSync(path.join(copy, 'references'));
    fs.writeFileSync(path.join(copy, 'references/notes.md'), '# Notes');
    fs.writeFileSync(path.join(copy, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    fs.writeFileSync(path.join(copy, '.env'), 'TOKEN=1');
    fs.writeFileSync(path.join(claude, 'outside.md'), 'not part of the skill');
    fs.symlinkSync(path.join(claude, 'outside.md'), path.join(copy, 'escape.md'));

    const port = 41000 + Math.floor(Math.random() * 8000);
    const studio = createStudio({ root, port, watch: false, claudeDir: claude });
    const listener = await new Promise(resolve => { const l = studio.app.listen(port, '127.0.0.1', () => resolve(l)); });
    t.after(() => { listener.close(); studio.stop(); });
    const file = (repo, w, name) => studio.drawer.assign(studio.drawer.ingest({ repo: { path: repo, name }, git: {}, deploys: [], docs: [] }).id, w, { name });
    file(personalRepo, 'personal', 'Studio');
    file(workRepo, 'professional', 'Client');
    const get = url => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: url, headers: { Host: `127.0.0.1:${port}` } }, res => {
        let text = ''; res.on('data', c => text += c); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(text) }));
    }).on('error', reject));

    const personal = await get('/api/w/personal/skills');
    assert.equal(personal.status, 200);
    const names = personal.body.skills.map(s => `${s.scope}:${s.name}:${s.where}`).sort();
    assert.deepEqual(names, ['personal:close-session:Personal', 'project:close-session:Studio']);
    assert.deepEqual(personal.body.folders, { linked: 1, withSkills: 1, missing: 0 });
    const [a, b] = personal.body.skills;
    assert.notEqual(a.hash, b.hash, 'a different project copy shows as another version');
    assert.ok(!personal.body.skills.some(s => s.name === 'client-review'), 'another workspace’s project skills stay out');
    const local = personal.body.skills.find(s => s.scope === 'project');
    assert.deepEqual(local.tree.map(f => f.path), ['references/notes.md', 'logo.png', 'SKILL.md'], 'folders first; dot files and links left out');
    assert.equal(local.files, 3);
    assert.ok(!('content' in local) && !('real' in local), 'the list carries no file text or real paths');

    const read = rel => get(`/api/w/personal/skills/${local.id}/file?path=${encodeURIComponent(rel)}`);
    assert.match((await read('SKILL.md')).body.content, /Project copy/);
    assert.equal((await read('references/notes.md')).body.content, '# Notes');
    assert.equal((await read('../../outside.md')).status, 400);
    assert.equal((await read('.env')).status, 400, 'hidden files are never read');
    assert.equal((await read('logo.png')).status, 415, 'only text files');
    assert.equal((await read('escape.md')).status, 404, 'a link out of the skill folder is refused');
    assert.equal((await read('missing.md')).status, 404);
    assert.equal((await get(`/api/w/professional/skills/${local.id}/file?path=SKILL.md`)).status, 404, 'another workspace cannot read it');

    const work = await get('/api/w/professional/skills');
    assert.deepEqual(work.body.skills.map(s => s.name).sort(), ['client-review', 'close-session']);
    assert.equal((await get('/api/w/nope/skills')).status, 404);
});
