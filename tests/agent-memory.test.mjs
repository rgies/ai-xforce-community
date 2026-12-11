import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const run=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};
const lib=JSON.stringify(new URL("../src/lib/agent-memory.ts",import.meta.url).href);

test("memory requests: only known actions and fields reach the facade",()=>run(`
 import {parseMemoryRequest as p} from ${lib};
 import assert from "node:assert/strict";
 const a="runtime-7",id="0b7c1c4e-1111-4222-8333-944445555666";
 assert.deepEqual(p({action:"stats",agentId:a,userContext:{personId:"portal:x",role:"admin"}}),{action:"stats",agentId:a});
 assert.deepEqual(p({action:"search",agentId:a,query:"  "}),{action:"list",agentId:a});
 assert.deepEqual(p({action:"search",agentId:a,query:" Termine "}),{action:"search",agentId:a,query:"Termine"});
 assert.deepEqual(p({action:"create",agentId:a,text:" Kurz antworten "}),{action:"create",agentId:a,text:"Kurz antworten",memoryType:"context"});
 assert.deepEqual(p({action:"update",agentId:a,memoryId:id,memoryType:"decision"}),{action:"update",agentId:a,memoryId:id,memoryType:"decision"});
 assert.deepEqual(p({action:"pin",agentId:a,memoryId:id,pinned:true}),{action:"pin",agentId:a,memoryId:id,pinned:true});
 for(const bad of [null,{},{action:"stats"},{action:"stats",agentId:"../x"},{action:"drop",agentId:a},
   {action:"create",agentId:a,text:""},{action:"create",agentId:a,text:"x".repeat(2001)},{action:"create",agentId:a,text:"a\\u0007"},
   {action:"create",agentId:a,text:"x",memoryType:"rule"},{action:"update",agentId:a,memoryId:id},{action:"delete",agentId:a,memoryId:"1"},
   {action:"pin",agentId:a,memoryId:id,pinned:"true"},{action:"search",agentId:a,query:"x".repeat(501)}])assert.equal(p(bad),null,JSON.stringify(bad));
`));

test("memory responses: users never receive global metrics, malformed rows are rejected",()=>run(`
 import {parseMemoryResponse as r} from ${lib};
 import assert from "node:assert/strict";
 const own={total:3,byType:{context:"2",preference:1},newLast7Days:1,expiringSoon:0,pinned:1,openLogs:4};
 const global={total:9,byType:{},persons:2,teams:1,openLogs:5};
 assert.equal(r("stats",{version:1,own,global,lastRun:null},false),null);
 assert.deepEqual(r("stats",{version:1,own,global,lastRun:null},true).stats.global,global);
 assert.equal(r("stats",{version:1,own,lastRun:null},false).stats.own.byType.context,2);
 const m={id:"0b7c1c4e-1111-4222-8333-944445555666",text:"t",type:"context",importance:4,retention:"medium",teamId:"global",createdAt:"",updatedAt:"",expiresAt:"",pinned:false,useCount:0,lastUsedAt:"",confirmations:0,origin:"portal"};
 assert.equal(r("list",{version:1,memories:[m]},false).memories.length,1);
 assert.equal(r("search",{version:1,memories:[m]},false),null);
 assert.equal(r("search",{version:1,memories:[{...m,similarity:0.8}]},false).memories[0].similarity,0.8);
 assert.equal(r("list",{version:1,memories:[{...m,id:"x"}]},false),null);
 assert.equal(r("list",{memories:[]},false),null);
 assert.deepEqual(r("delete",{version:1,ok:true,id:m.id},false),{ok:true,id:m.id});
 assert.equal(r("delete",{version:1,error:"Erinnerung nicht gefunden."},false),null);
`));

test("memory route: session, origin, agent grant and server-side person identity",()=>{
 const route=read("src/app/api/workforce/memory/route.ts");
 assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);
 assert.match(route,/if\(!live.includes\(req.agentId\)\)/);
 assert.match(route,/if\(!grants\?\.includes\(req.agentId\)\)/);
 assert.match(route,/personId:"portal:"\+createHash\("sha256"\)\.update\(session.user.id\)/);
 assert.match(route,/parseMemoryResponse\(req.action,value,admin\)/);
 assert.doesNotMatch(route,/userContext:.*req\./, "Identität darf nie aus dem Browser stammen");
 const panel=read("src/components/memory-panel.tsx"),preview=read("src/components/personnel-preview.tsx");
 assert.match(panel,/useConfirmAction/);assert.doesNotMatch(panel,/window\.confirm|alert\(/);
 assert.match(panel,/shouldAutoSync/);
 assert.match(preview,/tabs.filter\(t=>admin\|\|t!=="Versionen"\)/);
});

test("memory display: name precedes verb-first notes only",()=>run(`
 import {withPersonName as w} from ${lib};
 import assert from "node:assert/strict";
 assert.equal(w("Alex","Hat ausdrücklich gebeten, sich das zu merken."),"Alex hat ausdrücklich gebeten, sich das zu merken.");
 assert.equal(w("Alex","Bevorzugt kurze, direkte E-Mails."),"Alex bevorzugt kurze, direkte E-Mails.");
 assert.equal(w("Alex","Nutzt für die tägliche Arbeit Claude."),"Alex nutzt für die tägliche Arbeit Claude.");
 assert.equal(w("Anna","Möchte Termine vormittags."),"Anna möchte Termine vormittags.");
 for(const keep of ["Ich bevorzuge kurze Antworten.","Entschieden: Der Sprinter kommt später.","Projekt Alpha startet im Januar.","Die Person bevorzugt X."])assert.equal(w("Alex",keep),keep,keep);
 assert.equal(w("","Hat zugesagt, zu liefern."),"Hat zugesagt, zu liefern.");
 assert.equal(w("  ","Bevorzugt X."),"Bevorzugt X.");
`));

test("memory display: name comes from the own server-side profile, editing keeps the stored text",()=>{
 const route=read("src/app/api/workforce/memory/route.ts"),panel=read("src/components/memory-panel.tsx");
 assert.match(route,/readPersonalProfile\(session\.user\.id,session\.user\.name\)/);
 assert.doesNotMatch(route,/personName:\s*req\./);
 assert.match(panel,/withPersonName\(personName,m\.text\)/);
 assert.match(panel,/setEdit\(\{id:m\.id,text:m\.text,type:m\.type\}\)/);
});
