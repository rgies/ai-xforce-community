import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import pg from "pg";
import {capPercent,formatCost,improvementNotice,parseImproveState,parseMemberImprovement,readCap,readImproveRequest} from "../src/lib/improvement-policy.ts";
const read=p=>readFileSync(p,"utf8"),wf=f=>JSON.parse(read("n8n/workflows/"+f+".json")),coach=wf("agent-coach"),trace=wf("execution-trace"),collect=wf("usage-collect"),api=wf("improvement-api"),node=(w,n)=>w.nodes.find(x=>x.name===n);
const wrap=v=>{const l=v.map(json=>({json}));return {first:()=>l[0],all:()=>l,isExecuted:true};},off={isExecuted:false,first:()=>undefined,all:()=>[]};
const run=(w,name,rows,nodes={})=>new Function("$input","$","$json",node(w,name).parameters.jsCode)(wrap(rows),n=>n in nodes?wrap(nodes[n]):off,rows[0]).map(i=>i.json);
const ago=d=>new Date(Date.now()-d*864e5).toISOString(),cfg=run(coach,"Configuration",[])[0];
const start=(x={})=>({...cfg,runId:1,capUsd:.5,spentUsd:0,checked:{},enabledAt:ago(5),...x});
const groups={Tools:["Task_Create","Web_Search"],Skills:["Core_Email"],Stakeholder:[],Experts:[]};
const member=(id,name,x={})=>({id,memberId:id,name,workflowId:"runtime-"+id,profile:JSON.stringify({employeeType:"AI"}),responsibility:"Aufgaben",behavior:"- Schreibe knapp.",tools:'["Task_Create"]',skills:"[]",stakeholders:"[]",experts:"[]",...x});
const metric=(id,x={})=>({execution_id:String(id),workflow_id:"runtime-17",agent_name:"Marc",channel:"PortalChat",private:false,at:ago(1),steps:4,limit_reached:false,failed:false,first_input:9000,input_tokens:50000,cached_tokens:30000,cost_usd:.02,output_chars:500,claim:false,tools:[{group:"Tools",tool:"Task_Create",calls:1,invalid:0,failed:0,blocked:0,repeated:0,maxChars:100}],...x});
const build=({c={},members=[member(17,"Marc")],tasks=[],orders=[],metrics=[],findings=[],confirms=[],rejections=[],notes=[],catalog=groups,master="Nutze Task_Create."}={})=>run(coach,"Build Findings",[],{"Start Run":[start(c)],"Read Personnel":members,"Read Tasks":tasks,"Read Orders":orders,"Read Improve State":[{metrics,findings,confirms,rejections,notes}],"Read Catalog":[catalog?{groups:catalog}:{}],"Read Master Prompt":[{promptKey:"master",content:master}]})[0];
const keys=o=>build(o).findings.map(f=>f.key);
const tool=(x={})=>[{group:"Tools",tool:"Web_Search",calls:2,invalid:0,failed:0,blocked:0,repeated:0,maxChars:100,...x}];

test("Ausgeschaltet oder nicht fällig endet der Coach ohne Modellaufruf",()=>{
 assert.deepEqual(run(coach,"Start Run",[{run:null}],{Configuration:[cfg]}),[]);
 assert.equal(run(coach,"Start Run",[{run:{runId:3,capUsd:.5}}],{Configuration:[cfg]})[0].runId,3);
 assert.match(read("n8n/seed/improvement.sql"),/enabled boolean NOT NULL DEFAULT false/);
 assert.equal(node(coach,"Ensure Schema").parameters.query,read("n8n/seed/improvement.sql"),"gleiches Schema wie der Installer");
 assert.ok(JSON.parse(read("n8n/install/install.json")).schemaFiles.includes("improvement.sql"));
});

test("Kennzahlen: Muster erst ab der Schwelle",()=>{
 assert.deepEqual(keys({metrics:[1,2,3].map(n=>metric(n))}),[],"unauffällige Läufe melden nichts");
 assert.deepEqual(keys({metrics:[metric(1,{limit_reached:true}),metric(2)]}),["limit:17"]);
 assert.deepEqual(keys({metrics:[metric(1,{tools:tool({invalid:2})})]}),[],"zwei Fehler reichen nicht");
 assert.deepEqual(keys({metrics:[metric(1,{tools:tool({invalid:2})}),metric(2,{tools:tool({invalid:1})})]}),["tool-invalid:Web_Search"]);
 assert.deepEqual(keys({metrics:[metric(1,{tools:tool({repeated:1})}),metric(2,{tools:tool({repeated:2})})]}),["repeat:17"]);
 assert.deepEqual(keys({metrics:[1,2,3].map(n=>metric(n,{tools:[],output_chars:12}))}),["idle"]);
 assert.deepEqual(keys({metrics:[1,2,3,4,5].map(n=>metric(n,{first_input:35000}))}),["base:17"]);
 assert.deepEqual(keys({metrics:[1,2,3,4,5].map(n=>metric(n,{cached_tokens:1000}))}),["cache"]);
 assert.deepEqual(keys({metrics:[1,2,3,4,5].map(n=>metric(n,{cached_tokens:null}))}),[],"unbekannter Cache ist nicht 0");
 assert.deepEqual(keys({confirms:[{workflowId:"runtime-17",runs:20,confirms:6}]}),["confirm:17"]);
 const limit=build({metrics:[metric(1,{limit_reached:true})]}).findings[0];assert.match(limit.text,/1 von 1 Lauf brach/);assert.match(limit.suggestion,/aufteilen/);
});

test("Erledigt zählt erst ab der Entscheidung neu",()=>{
 const findings=[{key:"limit:17",status:"done",source:"measure",closedAt:ago(2),signalKeys:[]}];
 assert.deepEqual(keys({findings,metrics:[metric(1,{limit_reached:true,at:ago(3)})]}),[]);
 assert.deepEqual(keys({findings,metrics:[metric(1,{limit_reached:true,at:ago(1)})]}),["limit:17"]);
});

test("Ausstattung: fehlende Fähigkeit, tote Regeln, ohne Katalog keine Aussage",()=>{
 const m=x=>[member(17,"Marc",x)];
 const f=build({members:m({behavior:"- Recherchiere mit Web_Search."})}).findings[0];assert.deepEqual([f.key,f.tool,f.tool_group],["missing:17:Web_Search","Web_Search","Tools"]);
 assert.deepEqual(keys({members:m({behavior:"- Nutze Web_Search nicht."})}),[],"Verbot ist kein Bedarf");
 assert.deepEqual(keys({master:"Vor jeder E-Mail Core_Email laden."}),["missing:17:Core_Email"]);
 assert.deepEqual(keys({master:'Dafür MUSS zuerst der Skill "skill_core_email" angewendet werden.'}),["missing:17:Core_Email"],"Schreibweise egal");assert.deepEqual(keys({members:m({responsibility:"Recherchiere per Web Search."})}),["missing:17:Web_Search"]);
 assert.deepEqual(keys({master:"Nutze Web_Search bei Bedarf."}),[],"Werkzeuge im Systemprompt gelten nur für wen sie da sind");
 assert.deepEqual(keys({master:"Lege Karten mit Trello_Task_Create an."}),["prompt-unknown:Trello_Task_Create"]);
 assert.deepEqual(keys({members:m({behavior:"- Nutze Alt_Tool."})}),["unknown:17:Alt_Tool"]);
 const o=build({catalog:null,master:"Trello_Task_Create",findings:[{key:"prompt-unknown:X",status:"open",source:"measure",signalKeys:[]}]});assert.deepEqual([o.findings,o.keep],[[],["prompt-unknown:X"]],"Offenes bleibt offen");
});

const order=(id,reason,x={})=>({id,orderId:"O"+id,file:JSON.stringify({packages:[{id:"P1",title:"Paket",history:[{at:ago(2),attempt:1,agent:"Marc",verdict:"fail",reason,error:null,...x}]}]})});
const task=(id,h)=>({id,title:"Auftrag "+id,assigneeType:"agent",assigneeId:"runtime-17",runHistory:JSON.stringify([{runId:"r"+id,finishedAt:ago(2),reviewNote:"",...h}])});
test("Eine unlesbare Prüfung ist nie Kritik am KI-Mitarbeiter",()=>{
 const o=build({orders:[order(1,"Prüfung nicht auswertbar."),order(2,"Prüfung nicht auswertbar.")]});assert.deepEqual(o.findings.map(f=>[f.key,f.member_id]),[["check:unreadable",null]]);assert.equal(o.cases.length,0);
 assert.equal(build({orders:[order(1,"Quelle fehlt.")]}).cases[0].signals.length,1);assert.equal(build({orders:[order(1,"Quelle fehlt.",{error:"Timeout"})]}).cases.length,0);
 assert.deepEqual(keys({tasks:[task(1,{reviewNote:"Abgelehnt: Kriterium 2 fehlt."}),task(2,{reviewNote:"Abgelehnt: Kriterium 1 fehlt."})]}),["check:overruled"]);
});

test("Gelesen wird nur Neues, nie Privates oder Externes; Auffällige zuerst",()=>{
 const m=[member(17,"Marc"),member(18,"Rudi")],own=(wf,n,x)=>metric(n,{workflow_id:wf,...x});
 const quiet=[1,2,3].map(n=>own("runtime-17",n)),odd=[4,5,6].map(n=>own("runtime-18",n,n===4?{claim:true}:{}));
 assert.deepEqual(build({members:m,metrics:[...quiet,...odd]}).cases.map(k=>k.name),["Rudi","Marc"]);
 assert.equal(build({metrics:quiet.map(x=>({...x,private:true}))}).cases.length,0);
 for(const channel of ["Email","WhatsApp","mein-plugin"])assert.equal(build({metrics:quiet.map(x=>({...x,channel,claim:true}))}).cases.length,0,channel);
 assert.equal(build({metrics:quiet,c:{checked:{"runtime-17":ago(0)}}}).cases.length,0,"nichts Neues seit der letzten Prüfung");
 assert.equal(build({tasks:[task(1,{rating:"bad",ratingNote:"Termine fehlen."})],findings:[{key:"x",source:"model",status:"rejected",signalKeys:["task:1:r1"]}]}).cases.length,0,"jede Rückmeldung nur einmal");
 for(const n of ["Read Improve State","Read Excerpts"])assert.match(node(coach,n).parameters.query,/NOT public\.ai_xforce_session_private/);
});

const plan=(o={},c={},prices={modelPricing:{"gpt-6-luna":{short:{input:.2,output:1.2}}},modelResolution:{}})=>{const found=build(o),nodes={"Start Run":[start(c)],"Build Findings":[found],"Get Coach Prompt":[{promptKey:cfg.promptKey,content:"Prompt"}],"Read Personnel":[member(17,"Marc")],"Read Improve State":[{findings:[]}],"Read Catalog":[{groups}],"Resolve Model Classes":[],"Resolve Prices":[prices]};
 return {nodes,out:run(coach,"Build Cases",[{excerpts:found.executionIds.map(id=>({id,input:"Auftrag an ada@example.com",output:"Ergebnis"}))}],nodes)[0]};};
const three={metrics:[1,2,3].map(n=>metric(n))};
test("Die Obergrenze wird vor jedem Modellaufruf mit den höchstmöglichen Kosten geprüft",()=>{
 const {out}=plan(three);assert.equal(out.cases.length,1);assert.ok(out.cases[0].worst>0);assert.doesNotMatch(out.cases[0].user,/ada@example/);
 const full=plan(three,{spentUsd:.4999}).out;assert.equal(full.hasCases,false);assert.match(full.note,/Obergrenze/);
 const unknown=plan(three,{},{}).out;assert.equal(unknown.hasCases,false);assert.match(unknown.note,/Preis/);
});

const review=(findings,known=[],signals=[])=>{const {nodes,out}=plan(three);out.cases[0].signals=signals;const answer={output:[{content:[{type:"output_text",text:typeof findings==="string"?findings:JSON.stringify({findings})}]}],usage:{input_tokens:1000,output_tokens:100}};
 return run(coach,"Validate Review",[answer],{...nodes,"Read Improve State":[{findings:known}],"Build Cases":[out],"Split Cases":out.cases})[0];};
const good={lever:"unfinished",title:"Termine fehlen",text:"Zwei Aufträge blieben ohne Termin.",suggestion:"Termine in die Checkliste aufnehmen.",evidence:["L1","L2"],tool:null};
test("Antworten des Modells: Belege, Text und Verbote werden geprüft, Kosten abgerechnet",()=>{
 const ok=review([good]);assert.equal(ok.findings[0].key,"model:17:unfinished");assert.equal(ok.findings[0].evidence,"2 gelesene Läufe");assert.ok(Math.abs(ok.costUsd-.00032)<1e-9);assert.deepEqual(ok.checked,[{workflowId:"runtime-17",memberId:17,name:"Marc"}]);
 for(const bad of [{evidence:["L1"]},{evidence:["L9","L8"]},{lever:"tools"},{title:""},{text:"x".repeat(601)},{text:"Schreibe an ada@example.com"},{suggestion:"Das Schrittlimit erhöhen."},{suggestion:"Höhere Autonomiestufe geben und Limit anheben."},{suggestion:"Künftig ohne Freigabe senden."}])assert.equal(review([{...good,...bad}]).findings.length,0,JSON.stringify(bad));
 assert.equal(review([{...good,lever:"claimed",evidence:["L1"]}]).findings.length,1,"eine unbelegte Behauptung steht für sich");
 const claim=human=>review([{...good,lever:"claimed",evidence:["R1","R2"]}],[],[1,2].map(n=>({ref:"R"+n,key:"s"+n,source:"s"+n,human}))).findings.length;
 assert.equal(claim(false),0,"KI-Prüfungen allein belegen keine falsche Behauptung");assert.equal(claim(true),1);
 const need=review([{...good,lever:"equipment",evidence:["L1"],tool:"Web_Search"}]).findings[0];assert.deepEqual([need.tool,need.tool_group],["Web_Search","Tools"]);
 assert.equal(review([{...good,lever:"equipment",evidence:["L1"],tool:"Erfunden"}]).findings[0].tool,null);
 assert.equal(review([good],[{key:"model:17:unfinished",status:"rejected",source:"model",signalKeys:[]}]).findings[0].key,"model:17:unfinished#2");
 assert.equal(review([{...good,lever:"equipment",evidence:["L1"],tool:"Web_Search"}],[{key:"model:17:equipment:Web_Search",status:"rejected",source:"model",signalKeys:[]}]).findings.length,0,"abgelehntes Werkzeug kommt nicht wieder");
 const broken=review("kein JSON");assert.deepEqual([broken.findings.length,broken.checked.length],[0,0]);assert.match(broken.note,/Nicht lesbar: Marc/);assert.ok(broken.costUsd>0);
});

const note=(id,x={})=>({id,memberId:17,text:"Antworten sind zu lang. ada@example.com",at:ago(20),...x});
test("Beobachtungen von Menschen kommen zuerst dran und bleiben, bis sie gelesen sind",()=>{
 assert.equal(JSON.parse(read("n8n/seed/data-tables.json").replace(/\{\{FILE:[^}]+\}\}/g,"x")).tables.flatMap(t=>t.rows??t.seed??[]).filter(x=>x.promptKey===cfg.promptKey).length,1,"Prompt wird mitgeliefert");
 const m=[member(17,"Marc"),member(18,"Rudi")],odd=[1,2,3].map(n=>metric(n,{workflow_id:"runtime-18",limit_reached:true}));
 const o=build({members:m,metrics:odd,notes:[note(1)],c:{checked:{"runtime-17":ago(1)}}});assert.deepEqual(o.cases.map(k=>k.name),["Marc","Rudi"]);
 const [s]=o.cases[0].signals;assert.deepEqual([s.key,s.human,s.note],["note:1",true,true]);assert.equal(s.text,"Antworten sind zu lang. [entfernt]");
 assert.equal(build({notes:[1,2,3,4,5,6].map(n=>note(n))}).cases[0].signals.length,cfg.maxNotesPerCase,"der Rest wartet");assert.equal(build({notes:[note(1,{memberId:99})]}).cases.length,0);
});
test("Eine Beobachtung reicht allein und ergibt einen eigenen Hinweis",()=>{
 const seen=[1,2].map(n=>({ref:"R"+n,key:"note:"+n,source:"note:"+n,human:true,note:true})),b=ref=>({...good,lever:"behavior",evidence:[ref]});
 const o=review([b("R1"),b("R2"),good,{...good,lever:"cost"}],[{key:"model:17:behavior",status:"open",source:"model"}],seen);
 assert.deepEqual(o.findings.map(f=>f.key),["model:17:note:1","model:17:note:2","model:17:unfinished","model:17:cost"]);assert.deepEqual(o.notes,[1,2]);
 assert.equal(review([{...good,lever:"behavior"}]).findings.length,0,"Geschmack nur mit einem Menschen als Beleg");
 assert.equal(review([good,{...good,lever:"cost"},{...good,lever:"rounds"}]).findings.length,2);assert.deepEqual(review("kein JSON",[],seen).notes,[],"ungelesen bleibt ungelesen");
 assert.equal(review([{...b("R1"),suggestion:"Das Schrittlimit erhöhen."}],[],seen).findings.length,0);
});

test("Der Coach schreibt nur in seine eigenen Tabellen",()=>{
 assert.ok(!coach.nodes.some(n=>n.type.endsWith(".dataTable")&&n.parameters.operation!=="get"));
 for(const n of coach.nodes.filter(n=>n.type.endsWith(".postgres")&&n.name!=="Ensure Schema"))assert.doesNotMatch(n.parameters.query,/\b(?:INSERT|UPDATE|DELETE)\b/,n.name);
});

const code=node(trace,"Analyze Execution Trace").parameters.jsCode,pick=(a,b)=>code.slice(code.indexOf(a),code.indexOf(b));
const describe=new Function("safeStringify",pick("const toolCalls = [], seenToolArgs","const timeline = []")+"return describeToolCall;")(v=>JSON.stringify(v));
const call=(args,response,x={})=>describe("Tools","@n8n/n8n-nodes-langchain.mcpClientTool",{inputOverride:{ai_tool:[[{json:args}]]},data:{ai_tool:[[{json:{response:[{type:"text",text:typeof response==="string"?response:JSON.stringify([response])}]}}]]},executionStatus:"success",...x});
test("Trace: echter Werkzeugname und Ausgang, auch wenn n8n den Knoten als erfolgreich führt",()=>{
 const ok=call({tool:"Tools_Google_Drive",query:"a"},{ok:true});assert.deepEqual([ok.tool,ok.group,ok.status,ok.repeated],["Google_Drive","Tools","ok",false]);
 assert.equal(call({query:"a",tool:"Tools_Google_Drive"},{ok:true}).repeated,true,"gleicher Aufruf, andere Reihenfolge");
 assert.equal(call({tool:"Tools_A"},{ok:false,error:"Seite nicht erreichbar"}).status,"failed");
 assert.equal(call({tool:"Tools_B"},{ok:false,error:"Ungültige Aktion"}).status,"invalid");
 assert.equal(call({tool:"Tools_C"},"Received tool input did not match expected schema").status,"invalid");
 assert.equal(call({tool:"Tools_D"},{status:"approval_requested",message:"Freigabe angefragt"}).status,"pending");
 assert.equal(call({tool:"Tools_E"},{status:"blocked",message:"x"}).status,"blocked");
 assert.equal(call({tool:"Tools_F"},{found:false}).status,"ok","kein Treffer ist kein Fehler");
 assert.equal(describe("Agent History Search","n8n-nodes-base.toolWorkflow",{data:{ai_tool:[[{json:{found:true}}]]}}).tool,"Agent_History_Search");
 assert.ok(!Object.keys(ok).some(k=>/args|input|text|error/i.test(k)),"keine Inhalte");
});

test("Trace: Behauptung ohne Werkzeug nur als Verdacht, Verneinung zählt nicht",()=>{
 const src=pick("const claimPattern","const agentRun = "),claimed=answer=>new Function("answer",src+"return claimed;")(answer);
 assert.equal(claimed("Ich habe die E-Mail an das Team versendet."),true);assert.equal(claimed("Die E-Mail wurde noch nicht versendet."),false);assert.equal(claimed("Hier ist dein Entwurf."),false);
});

test("Kennzahlen stören die Buchung nie und enthalten keine Texte",()=>{
 const n=node(collect,"Record Metrics");assert.equal(n.onError,"continueRegularOutput");assert.match(n.parameters.query,/ai_xforce_improve_record/);
 const cols=read("n8n/seed/improvement.sql").match(/ai_xforce_improve_metrics \(([^;]+)\);/)[1];assert.doesNotMatch(cols,/user_input|agent_output|message|person/);
});

const validate=body=>run(api,"Validate Request",[],{"POST Improvement":[{body}]})[0];
test("API: Rollen und Werte werden in n8n geprüft",()=>{
 const admin={name:"Ada",role:"admin"},op={name:"Otto",role:"operator"},save={action:"save",enabled:true,interval:"weekly",monthlyCapUsd:.5,expectedRevision:1};
 assert.equal(validate({...save,actor:admin}).route,"change");assert.equal(validate({...save,actor:op}).status,403);assert.equal(validate({...save}).status,403);
 for(const x of [{interval:"hourly"},{monthlyCapUsd:-1},{monthlyCapUsd:.005},{monthlyCapUsd:1001},{enabled:"ja"},{expectedRevision:0}])assert.equal(validate({...save,...x,actor:admin}).status,400,JSON.stringify(x));
 assert.equal(validate({action:"decide",id:3,decision:"rejected",actor:op}).route,"change");assert.equal(validate({action:"decide",id:3,decision:"resolved",actor:op}).status,400);
 assert.equal(validate({action:"run",actor:op}).route,"run");assert.equal(validate({action:"member",memberId:4}).member,4);assert.equal(validate({action:"member"}).status,400);assert.equal(validate(null).status,400);
 const n=validate({action:"note",memberId:4,text:"  zu\n lang ",actor:op});assert.deepEqual([n.route,n.member,JSON.parse(n.change).text],["change",4,"zu lang"]);
 for(const x of [{text:""},{text:"x".repeat(301)},{text:5},{memberId:0}])assert.equal(validate({action:"note",memberId:4,text:"a",actor:op,...x}).status,400,JSON.stringify(x));
 assert.equal(validate({action:"note",memberId:4,text:"a"}).status,403);assert.equal(validate({action:"removeNote",memberId:4,actor:op}).status,400);assert.equal(validate({action:"removeNote",memberId:4,id:2,actor:op}).route,"change");
});

const state={version:1,enabled:true,interval:"weekly",monthlyCapUsd:.5,revision:2,enabledAt:ago(3),findings:[],lastChecked:null,spentUsd:.012,running:false,nextAt:ago(-4),measuredRuns:12,digest:{at:ago(0),count:3},runs:[]};
test("Portal: Antwort und Eingaben werden streng gelesen, Nachricht nur bei fälliger Sammlung",()=>{
 const s=parseImproveState(state);assert.equal(improvementNotice(s)[0].title,"3 Hinweise zur Verbesserung");assert.deepEqual(improvementNotice({...s,enabled:false}),[]);assert.deepEqual(improvementNotice({...s,digest:null}),[]);
 for(const x of [{version:2},{interval:"x"},{spentUsd:-1},{findings:[{id:1}]},{runs:null}])assert.throws(()=>parseImproveState({...state,...x}));
 assert.deepEqual([readCap("0,50"),readCap("$2"),readCap("0,505"),readCap("1001"),readCap("")],[.5,2,null,null,null]);
 assert.deepEqual([formatCost(0),formatCost(.0012),formatCost(.123)],["0 Cent","0,12 Cent","$0,12"]);assert.deepEqual([capPercent(.25,.5),capPercent(1,.5),capPercent(0,0)],[50,100,100]);
 assert.deepEqual(readImproveRequest({action:"run"}),{action:"run"});
 for(const x of [{action:"run",actor:{role:"admin"}},{action:"decide",id:1,decision:"open"},{action:"save",enabled:true}])assert.throws(()=>readImproveRequest(x),JSON.stringify(x));
 assert.deepEqual(readImproveRequest({action:"note",memberId:4,text:" zu  lang "}),{action:"note",memberId:4,text:"zu lang"});for(const x of [{text:" "},{text:"x".repeat(301)},{actor:{}}])assert.throws(()=>readImproveRequest({action:"note",memberId:4,text:"a",...x}));
 assert.equal(parseMemberImprovement(state).notes,null,"älteres n8n: kein Eingabefeld");
 const route=read("src/app/api/workforce/improvement/route.ts");assert.match(route,/admin: true, write: true/);assert.match(route,/!member && !isSystemAdministrator/);assert.match(route,/actor: improvementActor\(session\.user\)/);
});

const url=process.env.TEST_DATABASE_URL;
test("PostgreSQL: Schalter, Takt, Entscheidungen und Sammelnachricht",{skip:!url},async()=>{
 const client=new pg.Client({connectionString:url});await client.connect();
 const one=async(sql,...v)=>Object.values((await client.query(sql,v)).rows[0])[0],change=p=>one("SELECT public.ai_xforce_improve_change($1::jsonb)",JSON.stringify({actor:{name:"Ada"},...p}));
 try{
  await client.query("BEGIN");for(const t of ["settings","metrics","runs","findings","notes"])await client.query(`DROP TABLE IF EXISTS public.ai_xforce_improve_${t} CASCADE`);
  const schema=read("n8n/seed/improvement.sql");await client.query(schema);
  // Stand vor den Beobachtungen: Hebel „behavior“ fehlt noch.
  await client.query("ALTER TABLE public.ai_xforce_improve_findings DROP CONSTRAINT ai_xforce_improve_findings_lever_check, ADD CONSTRAINT ai_xforce_improve_findings_lever_check CHECK (lever IN ('check','cost'))");await client.query(schema);await client.query(schema);
  const m=(id,at)=>JSON.stringify([{execution_id:id,workflow_id:"runtime-1",agent_name:"A",at}]);
  assert.equal(await one("SELECT public.ai_xforce_improve_record($1::jsonb)",m("1",ago(-1))),0,"aus: kein Messen");assert.equal(await one("SELECT public.ai_xforce_improve_claim('manual')"),null);
  assert.equal((await change({action:"note",memberId:1,text:"aus"})).status,409,"ausgeschaltet kein Eintrag");
  assert.equal((await change({action:"save",enabled:true,interval:"weekly",monthlyCapUsd:.5,expectedRevision:1})).status,200);assert.equal((await change({action:"save",enabled:true,interval:"weekly",monthlyCapUsd:.5,expectedRevision:1})).status,409);
  assert.equal(await one("SELECT public.ai_xforce_improve_record($1::jsonb)",m("1",ago(1))),0,"vor dem Einschalten");assert.equal(await one("SELECT public.ai_xforce_improve_record($1::jsonb)",m("1",ago(-1))),1);assert.equal(await one("SELECT public.ai_xforce_improve_record($1::jsonb)",m("1",ago(-1))),0,"nur einmal");
  assert.equal(await one("SELECT public.ai_xforce_improve_claim('schedule')"),null,"noch nicht fällig");
  const r=await one("SELECT public.ai_xforce_improve_claim('manual')");assert.equal(await one("SELECT public.ai_xforce_improve_claim('manual')"),null,"nur ein Lauf zugleich");
  const save=(l,measure=true,keep=[])=>one("SELECT public.ai_xforce_improve_save($1::bigint,$2::jsonb,$3,$4::jsonb)",r.runId,JSON.stringify(l),measure,JSON.stringify(keep)),f=key=>({key,lever:"cost",title:"T",text:"x"}),status=k=>one("SELECT status FROM public.ai_xforce_improve_findings WHERE key=$1",k);
  assert.equal(await save([f("a"),f("b"),f("c")]),3);await change({action:"decide",id:Number(await one("SELECT id FROM public.ai_xforce_improve_findings WHERE key='a'")),decision:"rejected"});
  await save([f("a")],true,["c"]);assert.deepEqual([await status("a"),await status("b"),await status("c")],["rejected","resolved","open"]);
  await one("SELECT public.ai_xforce_improve_finish($1::bigint,$2::jsonb)",r.runId,JSON.stringify({checked:[{workflowId:"runtime-1",memberId:1,name:"A"}],calls:1,costUsd:.01}));
  const s=await one("SELECT public.ai_xforce_improve_state(NULL)");parseImproveState({version:1,...s});assert.equal(s.digest.count,1);assert.equal(Number(s.spentUsd),.01);
  await change({action:"seen"});assert.equal((await one("SELECT public.ai_xforce_improve_state(NULL)")).digest,null);
  for(const text of ["zu lang","zu spät"])assert.equal((await change({action:"note",memberId:1,text})).status,200);
  const member=async()=>parseMemberImprovement({version:1,...await one("SELECT public.ai_xforce_improve_state(1)")}),[late,long]=(await member()).notes;assert.deepEqual([long.text,long.createdBy,long.readAt,long.finding],["zu lang","Ada",null,false]);
  const r2=await one("SELECT public.ai_xforce_improve_claim('manual')");await one("SELECT public.ai_xforce_improve_save($1::bigint,$2::jsonb,false)",r2.runId,JSON.stringify([{key:"model:1:note:"+long.id,lever:"behavior",member_id:1,title:"T",text:"x",signal_keys:["note:"+long.id]}]));
  await one("SELECT public.ai_xforce_improve_finish($1::bigint,$2::jsonb)",r2.runId,JSON.stringify({notes:[long.id]}));
  const after=await member();assert.deepEqual(after.notes.map(n=>[n.text,!!n.readAt,n.finding]),[["zu spät",false,false],["zu lang",true,true]]);assert.ok(after.nextAt);
  assert.equal((await change({action:"removeNote",memberId:2,id:late.id})).status,409,"nur beim richtigen KI-Mitarbeiter");assert.equal((await change({action:"removeNote",memberId:1,id:late.id})).status,200);assert.equal((await member()).notes.length,1);
  assert.equal((await change({action:"save",enabled:false,interval:"weekly",monthlyCapUsd:.5,expectedRevision:2})).status,200);assert.equal(await one("SELECT public.ai_xforce_improve_claim('manual')"),null);
 }finally{await client.query("ROLLBACK");await client.end();}
});
