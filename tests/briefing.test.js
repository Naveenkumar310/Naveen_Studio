import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {discover,registerBriefs,shortcut} from '../server/briefing.js';
import {dailyDue} from '../server/jobs.js';
test('linked worktrees and accurate schedules',async t=>{
    const dir=mkdtempSync(join(tmpdir(),'studio-review-'));
    const db=new DatabaseSync(':memory:');
    t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
    const git=(...args)=>execFileSync('git',['-c','user.name=Test','-c','user.email=test@example.invalid',...args],{cwd:dir});
    git('init','-q');git('commit','--allow-empty','-qm','New review panel','-m','Show item details');git('worktree','add','-qb','demo','demo');
    db.exec('CREATE TABLE repo_links(workspace,project,path,name)');
    db.prepare('INSERT INTO repo_links VALUES(?,?,?,?)').run('a','p',dir,'Test');
    assert.equal((await discover(db,'a'))[0].branch,'demo');
    assert.deepEqual(await discover(db,'b'),[]);
    const jobs=[];registerBriefs(db,{register:j=>jobs.push(j)},dailyDue);
    assert.equal(jobs.length,5);
    for(const job of jobs) {
        assert.equal(job.due({},new Date(2026,11,19,19)),null);
        assert.equal(job.due({},new Date(2026,11,18,19)),'run');
    }
});

import {projectFilter,intent} from '../server/briefing.js';
test('project selection keeps the strongest match and preserves follow-up intent',()=>{
    const names=['Team Library Admin','Team Library Tablet','Team Dashboard'];
    assert.deepEqual(names.filter(projectFilter('What changed in Team Library Admin yesterday?',names)),[names[0]]);
    assert.deepEqual(names.filter(projectFilter('Library design feedback',names)),names.slice(0,2));
    assert.equal(intent('design feedback this week'),'design');
    assert.equal(intent('pending decisions this week'),'decisions');
});

test('only KAIRO shortcuts, with a real project name, get the local review', () => {
    const names = ['Diet', 'Team Library'];
    for (const q of ['ATLAS', 'Saved briefs today', 'What changed yesterday?', 'Morning brief for Diet', 'Design feedback for Team Library'])
        assert.equal(shortcut(q, names), true, q);
    for (const q of ['What changed in the login flow this week and why?', 'What changed in the login flow?', 'Is anything blocked on the API?'])
        assert.equal(shortcut(q, names), false, q);
});

import {brief} from '../server/briefing.js';
test('reviews skip folders without git quietly and name a folder that is gone', async t => {
    const dir=mkdtempSync(join(tmpdir(),'studio-review-plain-'));
    const db=new DatabaseSync(':memory:');
    t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
    db.exec(`CREATE TABLE repo_links(workspace,project,path,name); CREATE TABLE projects(id,workspace,name);
        CREATE TABLE tasks(id,workspace,project,title,description,status,due,updated); CREATE TABLE report_snapshots(workspace,project,created,summary)`);
    db.prepare('INSERT INTO projects VALUES(?,?,?)').run('p','a','Brochure');
    db.prepare('INSERT INTO repo_links VALUES(?,?,?,?)').run('a','p',dir,'Brochure files');
    db.prepare('INSERT INTO repo_links VALUES(?,?,?,?)').run('a','p',join(dir,'gone'),'Old folder');
    for (const mode of ['focus','design','blockers','quality','wrap','week']) {
        const text=await brief(db,'a',mode);
        assert.doesNotMatch(text,/Brochure files/, mode);
        assert.match(text,/Could not check Old folder · folder not found/, mode);
    }
});
