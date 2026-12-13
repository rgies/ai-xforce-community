import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("Team Studio changes compare membership as a set and preserve optional mission",()=>{
 const url=new URL("../src/lib/team-studio-policy.ts",import.meta.url).href;
 const script='import {teamChanges,teamDirty} from '+JSON.stringify(url)+';import assert from "node:assert/strict";const old={name:"A",agentIds:["a","b"],mission:"M"};assert.equal(teamDirty(old,{...old,agentIds:["b","a"]}),false);assert.deepEqual(teamChanges(old,{name:"B",agentIds:["b","c"],mission:""}),{added:["c"],removed:["a"],nameChanged:true,missionChanged:true});assert.equal(teamDirty(undefined,{name:"",agentIds:[]}),false);assert.equal(teamDirty(undefined,{name:"X",agentIds:[]}),true);assert.equal(teamDirty(old,{...old,mission:" M "}),false);';
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});
test("Team Studio uses explicit accessible confirmations and preserves existing mutation contract",()=>{
 const ui=read("src/components/teams-workspace.tsx"),dialog=read("src/components/confirm-dialog.tsx"),route=read("src/app/api/workforce/teams/route.ts");
 assert.doesNotMatch(ui,/window\.confirm/);assert.match(ui,/scope:data\.scope,action,id:team\.id,version:team\.version,name:team\.name,agentIds:team\.agentIds/);assert.match(ui,/lock\.current\|\|needsReload/);assert.match(ui,/setNeedsReload\(true\)/);assert.match(ui,/t\.id!==DEFAULT_TEAM_ID/);assert.match(dialog,/showModal\(\)/);assert.match(dialog,/onCancel=/);assert.match(dialog,/cancel\.current\?\.focus/);assert.match(route,/guardWorkforceRequest\(request, \{admin:true,write:true\}\)/);assert.match(route,/projectJobTitles\(projectPortraits\(directory\.agents, rows\), rows\)/);
});
test("Compact page heroes reuse Mission Control styling and do not replace live visualizations",()=>{
 const hero=read("src/components/page-hero.tsx");assert.match(hero,/mc-hero xf-page-hero/);
 assert.match(read("src/components/teams-workspace.tsx"),/<PageHero/);
 // Chat has its own compact header (2026-12-10) to leave the visible height to the conversation.
 assert.match(read("src/app/dashboard/chat/page.tsx"),/<ChatHeader\/>/);assert.doesNotMatch(read("src/app/dashboard/chat/page.tsx"),/<PageHero/);
 assert.doesNotMatch(read("src/app/dashboard/knowledge/page.tsx"),/<PageHero/);assert.match(read("src/components/knowledge-map.tsx"),/<h1>Wissen<\/h1>/);
 assert.match(read("src/components/mission-control.tsx"),/<DashboardGalaxy/);assert.match(read("src/components/activity-monitor.tsx"),/<IntelligenceEngine/);
});

test("Configuration auto-sync is throttled and respects visibility, drafts and requests",()=>{
 const url=new URL("../src/lib/config-auto-sync.ts",import.meta.url).href;
 const script='import {shouldAutoSync,CONFIG_SYNC_MIN_INTERVAL_MS} from '+JSON.stringify(url)+';import assert from "node:assert/strict";const ready={now:60000,lastAttempt:30000,visible:true,blocked:false};assert.equal(CONFIG_SYNC_MIN_INTERVAL_MS,30000);assert.equal(shouldAutoSync(ready),true);assert.equal(shouldAutoSync({...ready,now:59999}),false);assert.equal(shouldAutoSync({...ready,visible:false}),false);assert.equal(shouldAutoSync({...ready,blocked:true}),false);';
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",script],{encoding:"utf8"});assert.equal(run.status,0,run.stderr);
});
test("Team Studio refreshes on visible return, not on a timer, with explicit recovery only",()=>{
 const ui=read("src/components/teams-workspace.tsx");
 assert.match(ui,/addEventListener\("focus",onReturn\)/);assert.match(ui,/addEventListener\("visibilitychange",onReturn\)/);assert.match(ui,/blocked:lock\.current\|\|!!draft\|\|!!pending\|\|needsReload/);assert.doesNotMatch(ui,/setInterval\(|>Neu laden</);assert.match(ui,/needsReload&&!syncing&&<button/);assert.match(ui,/if\(reason==="recovery"\)setDraft\(null\)/);assert.match(ui,/lastAttempt\.current=Date\.now\(\)/);assert.match(ui,/setLastSync\(Date\.now\(\)\)/);
});
