import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const wf=slug=>JSON.parse(read(`n8n/workflows/${slug}.json`));
const node=(w,name)=>w.nodes.find(n=>n.name===name);
const run=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);};
const lib=JSON.stringify(new URL("../src/lib/system-halt.ts",import.meta.url).href);

// Notaus (Entscheidung 2026-12-17): Zustand in n8n, Portal schaltet nur.
test("system halt contract: requests, status and preview are validated",()=>run(`
 import {parseSystemHaltRequest as req,parseSystemHaltStatus as st,parseSystemHaltPreview as pv} from ${lib};
 import assert from "node:assert/strict";
 assert.deepEqual(req({action:"halt",reason:"  Mails falsch  "}),{action:"halt",reason:"Mails falsch"});
 assert.deepEqual(req({action:"resume",reason:"x"}),{action:"resume",reason:""});
 assert.deepEqual(req({action:"preview"}),{action:"preview",reason:""});
 for(const bad of [null,{action:"status"},{action:"delete"},{action:"halt",reason:"a".repeat(301)},{action:"halt",reason:"a\\u0000b"}])assert.equal(req(bad),null);
 const s=st({version:1,halted:true,changedAt:"2026-12-17T15:24:00.000Z",changedBy:"Robert",reason:"Test",result:{action:"halt",paused:28,failedPause:["A",1],stopped:3,failedStop:0}});
 assert.equal(s.halted,true);assert.equal(s.result.paused,28);assert.deepEqual(s.result.failedPause,["A"]);
 assert.equal(st({version:2,halted:true}),null);assert.equal(st({version:1}),null);
 assert.equal(st({version:1,halted:false,changedAt:"kein Datum"}).changedAt,null);
 assert.deepEqual(pv({version:1,preview:{workflows:["B","A"],running:0,unknownVersion:0}}),{workflows:["B","A"],running:0,unknownVersion:0});
 assert.equal(pv({version:1}),null);
`));

test("portal: status for everyone, switching only for admins and operators, chat refuses while halted",()=>{
 const route=read("src/app/api/workforce/system-halt/route.ts"),chat=read("src/app/api/workforce/chat/route.ts");
 assert.match(route,/export async function GET[\s\S]*guardWorkforceRequest\(request\);/);
 assert.match(route,/guardWorkforceRequest\(request, \{ admin: true, write: true \}\)/);
 assert.doesNotMatch(route,/system: true/,"Systembetreuer dürfen anhalten und wieder starten");
 assert.match(route,/actor = \{ name: [^\n]*personId: "portal:"/,"die auslösende Person kommt aus der Sitzung, nie aus dem Browser");
 assert.match(chat,/if \(await isSystemHalted\(\)\) return NextResponse\.json\([^\n]*status: 423/);
 const ui=read("src/components/system-halt.tsx"),setup=read("src/components/workforce-settings.tsx"),layout=read("src/app/dashboard/layout.tsx"),menu=read("src/components/settings-menu.tsx");
 assert.match(setup,/<SystemHaltButton \/>\s*\{n8nMainUrl && <a className="config-link-button"/,"NOT-AUS steht links neben n8n öffnen");
 assert.match(layout,/<SystemHaltProvider>[\s\S]*<\/header>\s*<SystemHaltBanner \/>/);
 assert.match(menu,/className="settings-halt"/);
 assert.match(ui,/<ConfirmDialog title="Gesamtes System anhalten\?" danger/);
 assert.doesNotMatch(ui,/window\.confirm|alert\(/);
});

test("System Halt API: lock first, pauses only self-starting workflows, restores remembered versions",()=>{
 const w=wf("system-halt-api");
 const hook=w.nodes.find(n=>n.type==="n8n-nodes-base.webhook");
 assert.equal(hook.parameters.path,"ai-xforce/system-halt");assert.equal(hook.parameters.authentication,"headerAuth");
 assert.match(w.description,/Notaus/);assert.match(node(w,"Documentation").parameters.content,/Wiederstarten/);
 assert.match(node(w,"Claim Halt").parameters.query,/SET halted = true[^;]*WHERE id = 1 AND NOT halted RETURNING/);
 assert.deepEqual(w.connections["Halt Claimed?"].main[0].map(c=>c.node),["List Workflows"],"erst nach gesetzter Sperre wird etwas zurückgezogen");
 const select=node(w,"Select Self-Starting").parameters.jsCode;
 for(const safe of ["webhook","mcpTrigger","executeWorkflowTrigger","errorTrigger","formTrigger","chatTrigger"])assert.match(select,new RegExp(safe));
 assert.match(select,/w\.id!==\$workflow\.id/);
 assert.match(node(w,"Select Running").parameters.jsCode,/String\(e\.id\)!==own/);
 assert.match(node(w,"Publish Workflow").parameters.jsonBody,/versionId: \$json\.versionId/);
 assert.match(node(w,"Select Restore").parameters.jsCode,/if\(w\.active===true\)continue/);
 // Wiederstart 2026-12-17: Unterprozess-Aufrufer zuletzt und nacheinander (n8n lehnt sonst ab), Fehlschläge mit Meldung.
 assert.equal(node(w,"Publish Workflow").parameters.options.batching.batch.batchSize,1);
 const restore=node(w,"Select Restore").parameters.jsCode;
 const snap=[{workflowId:"A",name:"Aufrufer",versionId:"aaaaaaaa-1"},{workflowId:"B",name:"Unterprozess",versionId:"bbbbbbbb-1"}];
 const data=[{id:"A",active:false,nodes:[{type:"n8n-nodes-base.executeWorkflow",parameters:{workflowId:{value:"B"}}}]},{id:"B",active:false,nodes:[]}];
 const order=new Function("$","$input",restore)(()=>({first:()=>({json:{snapshot:snap}})}),{all:()=>[{json:{data}}]}).map(r=>r.json.name);
 assert.deepEqual(order,["Unterprozess","Aufrufer"]);
 assert.match(node(w,"Collect Restored").parameters.jsCode,/failed\.push\(\(w\.name\|\|w\.workflowId\)\+why\(r\)\)/);
 assert.match(node(w,"Claim Resume").parameters.query,/SET halted = false[^;]*WHERE id = 1 AND halted RETURNING id, snapshot/);
 assert.match(read("n8n/seed/postgres.sql"),/CREATE TABLE IF NOT EXISTS public\.ai_xforce_system_halt/);
});

test("Gate, Runtime and Email Send refuse to work while halted",()=>{
 const gate=wf("autonomy-gate");
 assert.match(node(gate,"Resolve Context").parameters.query,/AS "systemHalted"/);
 const decide=node(gate,"Decide").parameters.jsCode;
 const $=n=>({"Validate Call":{first:()=>({json:{tool:"X"}})},"Resolve Context":{first:()=>({json:{systemHalted:true,context:null}})}}[n]??{all:()=>[]});
 const out=new Function("$",decide)($)[0].json;
 assert.equal(out.route,"blocked");assert.match(out.reply.message,/Notaus/);
 assert.match(node(gate,"Claim Approval").parameters.query,/AND NOT EXISTS \(SELECT 1 FROM public\.ai_xforce_system_halt h WHERE h\.id=1 AND h\.halted\)/);
 const rt=wf("agent-master-runtime");
 assert.deepEqual(rt.connections["Validate Request"].main[0].map(c=>c.node),["Read System Halt"]);
 assert.deepEqual(rt.connections["Stop If Halted"].main[0].map(c=>c.node),["Check Usage Limit"]);
 const stop=node(rt,"Stop If Halted").parameters.jsCode;
 assert.throws(()=>new Function("$input","$",stop)({first:()=>({json:{halted:true}})},()=>({all:()=>[]})),/Notaus/);
 assert.deepEqual(new Function("$input","$",stop)({first:()=>({json:{halted:false}})},()=>({all:()=>[{json:{a:1}}]})),[{json:{a:1}}]);
 const send=wf("email-send");
 assert.match(node(send,"Read Ingress").parameters.query,/LEFT JOIN public\.ai_xforce_ingress i/);
 assert.match(node(send,"Validate Request").parameters.jsCode,/systemHalted===true\)\)return fail\('Das System ist per Notaus angehalten/);
});
