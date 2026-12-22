import { existsSync, realpathSync } from 'node:fs';
function canonical(path) {
    try { return realpathSync.native(path); } catch { return path; }
}
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dayKey } from './auto-update.js';
const run = promisify(execFile);
async function git(cwd,args) {
    return (await run('git', ['--no-optional-locks',...args], {cwd,timeout:5000,maxBuffer:500000})).stdout.trimEnd();
}
export async function discover(db,w) {
    const links=db.prepare('SELECT * FROM repo_links WHERE workspace=?').all(w);
    const known=new Set(db.prepare('SELECT path FROM repo_links').all().map(x=>canonical(x.path)));
    const found=[];
    const inspected=new Set();
    for(const l of links){
        try {
            if(inspected.has(canonical(l.path))) continue;
            const raw=await git(l.path,['worktree','list','--porcelain','-z']);
            for(const block of raw.split('\0\0')){
                const [line,...fields]=block.split('\0');
                if(!line.startsWith("worktree ")) continue;
                const path=canonical(line.slice(9)); inspected.add(path);
                if(!path || known.has(path) || fields.some(x=>x.startsWith('prunable'))) continue;
                known.add(path);
                found.push({project:l.project,branch:fields.find(x=>x.startsWith('branch '))?.replace('branch refs/heads/','') || 'detached'});
            }
        } catch {}
    }
    return found;
}

export const slots=[
    ['focus','Morning focus','07:30'],['design','Design review','10:30'],
    ['blockers','Blocker check','14:00'],['wrap','Day recap','18:30'],
    ['week','Weekly priorities','18:00']
];
export function projectFilter(q,names) {
    const tokens = text => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    const ignored = new Set('what today yesterday changed changes design review project focus agent weekly morning brief decisions tracker quality feedback this week'.split(' '));
    const words = new Set(tokens(q).filter(x=>!ignored.has(x)));
    const score = name => tokens(name).filter(x=>words.has(x)).length;
    const best = Math.max(0,...names.map(score));
    return name => !best || score(name)===best;
}
export function savedBriefs(db, workspace, query, now = new Date()) {
    const date = new Date(now);
    if (/yesterday/i.test(query)) date.setDate(date.getDate()-1);
    const day = /today|yesterday/i.test(query) ? dayKey(date) : null;
    const rows = db.prepare('SELECT day, mode, body FROM local_briefs WHERE workspace=? AND (? IS NULL OR day=?) ORDER BY day DESC,rowid DESC LIMIT 5').all(workspace,day,day);
    return rows.map(r => {
        const slot = slots.find(([mode]) => mode === r.mode);
        return r.day+' · '+(slot?.[1] || r.mode)+'\n'+r.body;
    }).join('\n\n') || (day ? 'No saved briefs for '+day+'.' : 'No scheduled briefs yet.');
}

// KAIRO's shortcut names (its buttons and skill list), optionally with a project name and a day.
// A free question that only contains these words ("what changed in the login flow?") is not a shortcut:
// the part after "for"/"in" has to be one of the workspace's project names.
const SHORTCUT=/^(?:atlas|morning brief|morning focus|design review|design feedback|decision tracker|pending decisions|quality agent|blocker check|day recap|weekly priorities|(?:(?:today|yesterday)(?:['’]s)? )?saved briefs?|what changed)(?: (?:for|in) (.{1,80}?))?(?: (?:for )?(?:today|yesterday|this week))?[?.!]*$/i;
export function shortcut(q, names = []) {
    const m = String(q).trim().match(SHORTCUT);
    if (!m) return false;
    const target = (m[1] || '').trim().toLowerCase();
    return !target || names.some(n => n.trim().toLowerCase() === target);
}
export function intent(q) {

    if (/quality agent|quality check|what to test/i.test(q)) return 'quality';
    if (/decision tracker|pending decisions|approval/i.test(q)) return 'decisions';
    if (/design review|design feedback/i.test(q)) return 'design';
    if (/blocker|blocked/i.test(q)) return 'blockers';
    if (/day recap|evening recap/i.test(q)) return 'wrap';
    if (/weekly priorities|weekly summary|this week/i.test(q)) return 'week';
    if (/^atlas\b|what changed|morning focus|morning brief|focus on today|project update/i.test(q)) return 'focus';
    return '';
}
export async function brief(db,w,mode,q='',now=new Date()) {
    const start=new Date(now); start.setHours(0,0,0,0);
    if (/yesterday/i.test(q)) start.setDate(start.getDate()-1);
    else start.setDate(start.getDate()-(mode==='week'||/this week/i.test(q)?6:mode==='wrap'||/\btoday\b/i.test(q)?0:2));
    const end=new Date(now);
    if (/yesterday/i.test(q)) end.setHours(0,0,0,0);
    const links=db.prepare('SELECT l.*,p.name AS title FROM repo_links l JOIN projects p ON p.id=l.project AND p.workspace=l.workspace WHERE l.workspace=?').all(w);
    // Prefer the most specific project match, including projects with no linked folder.
    const names=db.prepare('SELECT name FROM projects WHERE workspace=?').all(w).map(p=>p.name);
    const include=projectFilter(q,names);
    const lines=[],seen=new Set(),fail=[];
    const tasks=/yesterday|what changed/i.test(q) ? [] : db.prepare("SELECT t.*,p.name AS label FROM tasks t LEFT JOIN projects p ON p.id=t.project AND p.workspace=t.workspace WHERE t.workspace=? ORDER BY NULLIF(t.due,'') IS NULL,t.due,t.updated DESC").all(w)
      .filter(t=>include(t.label||'')&&!/^(done|complete[d]?|closed|cancelled)$/i.test(t.status));
    const filter={design:/design|feedback|review|layout|mockup|approval|ui\b/i,decisions:/decid|decision|approve|approval|waiting|confirm/i,blockers:/block|depend|waiting|requires?|needs? |failed/i,quality:/test|regression|bug|fix|verify|check/i}[mode];
    for(const t of tasks.filter(t=>!filter||filter.test([t.title,t.status,t.description].join(' '))).slice(0,4))
        lines.push('Open task · '+[t.label,t.title,t.status,t.due&&'due '+t.due].filter(Boolean).join(' · '));
    if(mode==='decisions' && /yesterday/i.test(q)) return 'Decision tracker shows current tasks only. Ask for saved briefs yesterday to review prior activity.';
    if(mode==='decisions') return lines.join('\n')||'No open approval or decision tasks found. Historical mentions are not treated as pending.';
    const reports=db.prepare("SELECT s.*,p.name AS label FROM report_snapshots s JOIN projects p ON p.id=s.project AND p.workspace=s.workspace WHERE s.workspace=? AND s.created>=? AND s.created<? AND trim(s.summary)!='' ORDER BY s.created DESC LIMIT 100").all(w,start.toISOString(),end.toISOString());
    const notes=[];
    for(const r of reports.filter(r=>include(r.label))){
        const sentence=r.summary.split(/\n|(?<=[.!?])\s+/).find(x=>x.trim()&&(!filter||filter.test(x)));
        if(sentence && !seen.has(sentence)){seen.add(sentence); notes.push(dayKey(new Date(r.created))+' · '+r.label+' · '+sentence.slice(0,230));}
    }
    const changes=[];
    const queue=links.filter(l=>include(l.title));
    async function read(){
        while(queue.length){
            const l=queue.shift();
            // Folders of documents (no git) are linked on purpose: skip them quietly; a folder that is gone is worth saying.
            try { await git(l.path,['rev-parse','--git-dir']); }
            catch { if(!existsSync(l.path)) fail.push(l.name+' · folder not found'); continue; }
            try{
                if(mode==='quality'&&!/yesterday/i.test(q)){
                    try { await git(l.path,['diff','--no-ext-diff','--check','HEAD']); }
                    catch(e){fail.push(l.name+' · '+(e.stdout?.split('\n')[0]||'diff check unavailable'));}
                }
                const log=await git(l.path,['log','--first-parent','-8','--since='+start.toISOString(),'--until='+end.toISOString(),'--format=%ct%x1f%h%x1f%D%x1f%s%x1f%b%x1e']);
                for(const record of log.split('\x1e')){
                    const [ts,hash,refs,title,body='']=record.trim().split('\x1f');
                    if(!title||Number(ts)*1000<+start||Number(ts)*1000>=+end) continue;
                    const detail=body.split('\n').filter(x=>x.trim()&&!/co-authored|signed-off/i.test(x)).slice(0,3).join(' ').slice(0,250);
                    if(filter&&!filter.test(title+' '+detail)&&mode!=='quality') continue;
                    changes.push({ts:+ts,hash,line:dayKey(new Date(+ts*1000))+' · '+l.title+' / '+l.name+' · '+title+' ('+hash+'). '+detail});
                }
            }catch{fail.push(l.name);}
        }
    }
    await Promise.all(Array.from({length:4},read));
    for(const c of changes.sort((a,b)=>b.ts-a.ts)) if(!seen.has(c.hash)){
        seen.add(c.hash);lines.push(c.line);
        if(mode==='quality'&&lines.length===1) lines.push('Suggested check: reproduce the changed flow, reload and compare saved values. No test result inferred.');
        if(lines.length>=6)break;
    }
    lines.push(...notes.slice(0,3));
    if(mode==='design' || mode==='blockers'){
        const first=lines.findIndex(x=>!x.startsWith('Open task'));
        if(first>=0) lines.splice(first,0,'Recent activity · verify current status');
    }
    if(mode==='focus'||mode==='week'){
        const missing=/yesterday/i.test(q)?[]:await discover(db,w);
        const visible=missing.filter(x=>links.some(l=>l.project===x.project&&include(l.title)));
        if(visible.length) lines.push('Unlinked worktrees to review: '+visible.slice(0,6).map(x=>x.branch).join(', '));
    }
    if(mode==='quality'&&!/yesterday/i.test(q)&&!fail.length&&links.some(l=>include(l.title))) lines.push('Tracked local edits passed Git whitespace checks. Functional tests were not run.');
    if(fail.length) lines.push('Could not check '+fail.join(', '));
    return lines.join('\n')||'No matching tasks or changes recorded for this period.';
}
export function registerBriefs(db,engine,dailyDue) {
    db.exec('CREATE TABLE IF NOT EXISTS local_briefs(workspace TEXT,day TEXT,mode TEXT,body TEXT,PRIMARY KEY(workspace,day,mode))');
    for(const [mode,label,time] of slots) engine.register({
        id:'brief-'+mode,label,about:'Local workspace review. Ask KAIRO for saved briefs.',
        schedule:()=> (mode==='week'?'Friday':'Weekdays')+' at '+time,
        due:(j,t)=> (mode==='week'?t.getDay()===5:t.getDay()>0&&t.getDay()<6)?dailyDue(time,j.last_day,t):null,
        run:async({now=new Date()}={})=>{
            let n=0;
            for(const {id} of db.prepare("SELECT id FROM workspaces WHERE archived=''").all()){
                const body=await brief(db,id,mode,'',now);
                db.prepare('INSERT OR REPLACE INTO local_briefs VALUES (?,?,?,?)').run(id,dayKey(now),mode,body);
                n++;
            }
            return {summary:label+' saved for '+n+' workspaces. Ask KAIRO for saved briefs.'};
        }
    });
}
