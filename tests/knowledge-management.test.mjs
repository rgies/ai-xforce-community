import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
const model=new URL("../src/lib/knowledge-management.ts",import.meta.url).href;
test("explicit knowledge modes and validated management contracts",()=>{
 const code=[
 'import assert from "node:assert/strict";',
 'import {composeKnowledgeCommand as p,parseManagementRequest as r,parseManagementData as d} from '+JSON.stringify(model)+';',
 'assert.deepEqual(p("ask"," Was wissen wir über Kunden? "),{kind:"ask",question:"Was wissen wir über Kunden?"});',
 'assert.deepEqual(p("ask","Lösche Zielgruppe"),{kind:"ask",question:"Lösche Zielgruppe"});',
 'assert.deepEqual(p("capture","Beispielfirma bietet AI-XForce an."),{kind:"plan",query:"Beispielfirma bietet AI-XForce an."});',
 'assert.deepEqual(p("revise","Bitte aktualisere das das Beispielunternehmen jetzt auch das AI-XForce Produkt anbietet."),{kind:"plan",query:"Bitte aktualisere das das Beispielunternehmen jetzt auch das AI-XForce Produkt anbietet."});',
 'assert.deepEqual(p("archive","Angebot"),{kind:"find",mode:"archive",query:"Angebot"});',
 'assert.deepEqual(p("restore","123"),{kind:"find",mode:"restore",query:"123"});',
 'assert.deepEqual(p("history","123"),{kind:"find",mode:"history",query:"123"});',
 'assert.deepEqual(p("revise","123"),{kind:"find",mode:"revise",query:"123"});',
 'assert.equal(r({action:"plan",query:"AI-XForce"}).action,"plan");',
 'assert.equal(d("plan",{version:1,action:"plan",data:{decision:"capture",message:"Neuer Fakt",text:"AI-XForce ist ein Produkt.",record_id:"",previous_text:""}}).decision,"capture");',
 'assert.equal(d("plan",{version:1,action:"plan",data:{decision:"revise",message:"Ändern",text:"neu",record_id:"invalid",previous_text:"alt"}}),null);',
 'assert.equal(d("plan",{version:1,action:"plan",data:{decision:"question",message:"Frage",text:"",record_id:"",previous_text:""}}).decision,"question");',
 'assert.equal(d("plan",{version:1,action:"plan",data:{decision:"nochange",message:"Vorhanden",text:"unerlaubt",record_id:"",previous_text:""}}),null);',
 'assert.equal(r({action:"archive",record_id:"123",expected_version:0,reason:"test reason"}),null);',
 'assert.equal(r({action:"archive",record_id:"123",expected_version:2,reason:"x"}),null);',
 'assert.equal(r({action:"archive",record_id:"123",expected_version:2,reason:"veraltet"}).action,"archive");',
 'assert.equal(r({action:"capture",text:"x",requestId:"bad"}),null);',
 'assert.equal(d("capture",{version:1,action:"capture",data:{stored:false}}),null);',
 'assert.equal(d("archive",{version:1,action:"archive",data:{stored:true,id:"123",version:2,status:"archived",indexed:false,created:null,warning:null}}).status,"archived");',
 'assert.equal(d("get",{version:1,action:"get",data:{found:false}}).found,false);',
 ].join("\n");
 const run=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",code],{encoding:"utf8"});
 assert.equal(run.status,0,run.stderr);
});
test("management requires knowledge permissions, origin, server-side attribution, exact revision and explicit UI confirmation",()=>{
 const route=readFileSync(new URL("../src/app/api/workforce/knowledge/manage/route.ts",import.meta.url),"utf8");
 const ui=readFileSync(new URL("../src/components/knowledge-chat.tsx",import.meta.url),"utf8");
 assert.match(route,/authorizeKnowledge\(request,"get",true\)/);
 assert.match(route,/session\.user\.id/);assert.match(route,/canAccessKnowledge\(level,action\.action\)/);assert.match(route,/X-Internal-Token/);assert.match(route,/client_key:key/);
 assert.match(ui,/expected_version:r\.version/);assert.match(ui,/bestätigen/);assert.match(ui,/Änderungsgrund/);
 const askRoute=readFileSync(new URL("../src/app/api/workforce/knowledge/route.ts",import.meta.url),"utf8");
 assert.doesNotMatch(askRoute,/parseKnowledgeCommand|composeKnowledgeCommand|knowledge-manage/);
 assert.match(ui,/composeKnowledgeCommand\(action,question\)/);
 assert.match(ui,/useState<"ask"\|"manage">\("ask"\)/);
 assert.match(ui,/Wissen abfragen/);assert.match(ui,/Wissen pflegen/);
 assert.match(ui,/setMode\("ask"\);setManagementAction\(null\)/);
 assert.match(ui,/receiptAction:s\.mode/);
 assert.match(ui,/Wissen abgefragt/);
 assert.match(ui,/confirmCapture/);assert.match(ui,/record\.text!==plan\.previous_text/);assert.match(ui,/action:"plan"/);
 assert.match(ui,/busy\.current/);assert.doesNotMatch(ui,/localStorage|sessionStorage/);
});
