import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/intelligence-engine-policy.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {engineView,completionFlash}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const base={executionId:"1",workflowId:"wf",status:"running",mode:"webhook",startedAt:"2026-11-29T12:00:00Z",stoppedAt:null,waitTill:null,diagnostic:false};
const done={...base,status:"success",stoppedAt:"2026-11-29T12:00:04Z"};
const history=rows=>({rows,asOf:"2026-11-29T12:00:10Z",nextCursor:null});
const live=(rows,extra={})=>({scope:"workforce",entries:[],activeExecutions:rows,activeCount:rows.length,...extra});
test("engine derives running, waiting and idle solely from current live executions",()=>{
 assert.equal(engineView(live([base]),null).mode,"running");
 assert.equal(engineView(live([{...base,status:"waiting"}]),null).mode,"waiting");
 assert.equal(engineView(live([]),history([base])).mode,"idle");
 const v=engineView(live([{...base,executionId:"2",status:"waiting"},base]),null);
 assert.equal(v.mode,"running");assert.equal(v.count,2);assert.equal(v.current.executionId,"1");
});
test("unavailable, legacy and truncated snapshots never masquerade as confirmed idle",()=>{
 for(const scope of ["personal","unavailable","workforce"]){const v=engineView({scope,entries:[]},history([done]));assert.equal(v.mode,"unavailable");assert.equal(v.latest,null);}
 assert.equal(engineView(live([],{activeTruncated:true,activeCount:201}),null).mode,"uncertain");
 assert.equal(engineView(live([],{activeCount:1}),null).mode,"uncertain");
 assert.equal(engineView(live([base],{activeCount:300,activeTruncated:true}),null).partial,true);
});
test("latest terminal execution is selected by completion time and wins a racing live record",()=>{
 const later={...done,executionId:"2",startedAt:"2026-11-29T11:00:00Z",stoppedAt:"2026-11-29T12:00:09Z"};
 const v=engineView(live([base]),history([done,later]));
 assert.equal(v.latest.executionId,"2");assert.equal(v.current,null);assert.equal(v.mode,"uncertain");
 assert.equal(completionFlash(null,done),null);assert.equal(completionFlash("1",done),null);
 assert.equal(completionFlash("1",later),"success");
 assert.equal(completionFlash("1",{...later,status:"crashed"}),"error");
 assert.equal(completionFlash("1",{...later,status:"canceled"}),null);
});
test("engine replaces only activity hero network and consumes shared data with bounded animations",()=>{
 const monitor=readFileSync("src/components/activity-monitor.tsx","utf8");
 const engine=readFileSync("src/components/intelligence-engine.tsx","utf8");
 const css=readFileSync("src/components/intelligence-engine.css","utf8");
 assert.match(monitor,/<IntelligenceEngine now=/);assert.doesNotMatch(monitor,/<DashboardLiveNetwork/);
 for(const label of ["KI-Mitarbeiter im Einsatz","KI-Aktivitäten","OpenAI-Kosten","KI-Arbeit live","Agenten-Erfolgsquote","Fehler"])assert.ok(monitor.includes('label="'+label+'"'));
 assert.match(monitor,/\[1,7,30\]/);assert.match(monitor,/providerCostPeriod\(providerCosts,period\)/);
 assert.match(engine,/useActivity\(\)/);assert.doesNotMatch(engine,/\bfetch\(|setInterval\(/);
 assert.match(engine,/visibilitychange/);assert.match(engine,/IntersectionObserver/);assert.match(engine,/pauseAnimations/);assert.match(css,/prefers-reduced-motion/);
});
