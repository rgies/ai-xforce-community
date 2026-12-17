import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const run=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};
const lib=JSON.stringify(new URL("../src/lib/n8n-processes.ts",import.meta.url).href);

test("process requests, schedule labels and monthly run estimate",()=>run(`
 import {parseProcessRequest as p,scheduleLabel as l,runsPerMonth as r,parseProcessList as list,parseToggleResponse as t} from ${lib};
 import assert from "node:assert/strict";
 assert.deepEqual(p({action:"list",x:1}),{action:"list"});
 assert.deepEqual(p({action:"deactivate",workflowId:"a5ww0DBA1t35zfgT"}),{action:"deactivate",workflowId:"a5ww0DBA1t35zfgT"});
 for(const bad of [null,{action:"delete",workflowId:"a5ww0DBA1t35zfgT"},{action:"activate"},{action:"activate",workflowId:"../x"}])assert.equal(p(bad),null);
 assert.equal(l({field:"hours",interval:1,minute:10}),"stündlich zu Minute 10");
 assert.equal(l({field:"days",interval:1,hour:3,minute:30}),"täglich um 03:30");
 assert.equal(l({field:"weeks",interval:2,hour:2,minute:0,weekdays:[2]}),"alle 2 Wochen Di um 02:00");
 assert.equal(l({field:"legacy"}),"Zeitplan (älteres Format)");
 assert.equal(r([{field:"hours",interval:1}]),720);
 assert.equal(r([{field:"days",interval:1},{field:"days",interval:1}]),60);
 assert.equal(r([{field:"cronExpression",expression:"* * * * *"}]),null);
 const ok={version:1,processes:[{workflowId:"a5ww0DBA1t35zfgT",name:"M",description:"",active:true,schedules:[{field:"hours",interval:1,minute:10}],timezone:"",updatedAt:"",lastRun:{executionId:"12",status:"success",startedAt:"",stoppedAt:""},errors7d:0,successIds:["12","x"],executionsKnown:true,alsoSubworkflow:false,otherTriggers:["webhook","bad-type!"]}]};
 const parsed=list(ok);assert.deepEqual(parsed[0].successIds,["12"]);assert.deepEqual(parsed[0].otherTriggers,["webhook"]);
 assert.equal(list({...ok,version:2}),null);
 assert.equal(list({version:1,processes:[{...ok.processes[0],workflowId:"x"}]}),null);
 assert.deepEqual(t({version:1,ok:true,workflowId:"a5ww0DBA1t35zfgT",active:false},{action:"deactivate",workflowId:"a5ww0DBA1t35zfgT"}),{workflowId:"a5ww0DBA1t35zfgT",active:false});
 assert.equal(t({version:1,ok:true,workflowId:"a5ww0DBA1t35zfgT",active:true},{action:"deactivate",workflowId:"a5ww0DBA1t35zfgT"}),null);
`));

test("processes are admin-only, origin-checked and a tab of System Setup",()=>{
 const route=read("src/app/api/workforce/processes/route.ts"),page=read("src/app/dashboard/processes/page.tsx"),menu=read("src/components/settings-menu.tsx"),panel=read("src/components/processes-panel.tsx"),setup=read("src/components/workforce-settings.tsx");
 assert.match(route,/guardWorkforceRequest\(request,\{admin:true,system:true,write:true\}\)/);
 assert.match(route,/parseProcessList\(value\)/);
 assert.match(page,/includes\("admin"\)\) notFound\(\)/);
 assert.match(page,/redirect\("\/dashboard\/workforce#prozesse"\)/);
 // Entscheidung 2026-12-17: n8n Setup und n8n Prozesse sind ein Menüpunkt „System Setup“.
 assert.match(menu,/\{isSystemAdmin && <Link href="\/dashboard\/workforce"[^\n]*>System Setup<\/Link>/);
 assert.doesNotMatch(menu,/n8n Prozesse|n8n Setup|\/dashboard\/processes/);
 assert.match(setup,/id: "prozesse", label: "Prozesse"/);
 assert.match(setup,/<ProcessesPanel key=/);
 assert.match(panel,/useConfirmAction/);assert.doesNotMatch(panel,/window\.confirm|alert\(/);
 assert.match(panel,/shouldAutoSync/);
});

test("processes facade republishes only the remembered version, never a draft",()=>{
 const wf=JSON.parse(read("n8n/workflows/processes-api.json"));
 const n=Object.fromEntries(wf.nodes.map(x=>[x.name,x]));
 assert.match(n["Remember Active Version"].parameters.query,/ai_xforce_process_versions/);
 assert.match(n["Publish Workflow"].parameters.jsonBody,/versionId: \$json\.versionId/);
 assert.deepEqual(wf.connections["Route Toggle"].main[1].map(c=>c.node),["Remember Active Version"]);
 assert.deepEqual(wf.connections["Remember Active Version"].main[0].map(c=>c.node),["Unpublish Workflow"]);
 assert.match(n["Check Toggle"].parameters.jsCode,/w\.id === \$workflow\.id/);
});
