import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
// Übergabe über das Profilbild und Checkliste an KI-Aufgaben: Fachlogik aus der Vorlage der Tasks API und Regeln des Portals.
const api=JSON.parse(readFileSync("n8n/workflows/tasks-api.json","utf8")),read=f=>readFileSync("src/"+f,"utf8");
const items=v=>(Array.isArray(v)?v:[v]).map(json=>({json}));
function run(name,input,nodes={}){
 const wrap=v=>({all:()=>items(v),first:()=>items(v)[0],isExecuted:true});
 return new Function("$json","$input","$","$execution","$workflow",api.nodes.find(x=>x.name===name).parameters.jsCode)(items(input)[0]?.json,wrap(input),k=>k in nodes?wrap(nodes[k]):{isExecuted:false,all(){throw Error(k);},first(){throw Error(k);}},{id:"99"},{id:"wf"}).map(x=>x.json);
}
const ME="portal:"+"a".repeat(40),YOU="portal:"+"b".repeat(40),RUN="12345678-1234-4123-8123-123456789abc";
const names={[ME]:["Ada","admin"],[YOU]:["Bo","user"]};
const body=(who,action,x={})=>({action,workspaceVersion:2,workspaceMinor:1,userContext:{personId:who,displayName:names[who][0],role:names[who][1],type:"human",channel:"PortalChat"},taskAccess:{version:1,source:"portal",teamIds:[]},...x});
const conf=b=>run("Configuration",{body:b},{"Task API":{body:b}})[0];
const call=(rows,b)=>run("Prepare Action",rows,{"Task API":{body:b},Configuration:conf(b)})[0];
const store=p=>{assert.ok(p.row,JSON.stringify(p).slice(0,400));return {createdAt:"2026-12-01T08:00:00.000Z",updatedAt:"2026-12-01T08:00:00.000Z",id:7,...p.row};};
const draft=x=>({title:"Angebot",description:"",expectedOutcome:"",tags:[],assigneeType:"human",assigneeId:ME,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",completionMode:"auto",reviewerId:"",...x});
const PIA={assigneeType:"agent",assigneeId:"agent-pia",completionMode:"review"};
const create=(x,who=ME)=>store(call([],body(who,"createV3",{task:draft(x)})));
const edit=(r,x,extra={})=>call([r],body(ME,"editV3",{id:7,revision:r.revision,task:draft(x),...extra}));
const work=(r,who,op,x={})=>call([r],body(who,"work",{id:7,revision:r.revision,op,...x}));
const start=r=>{const b=body(ME,"start",{id:7,revision:r.revision,runId:RUN}),p=call([r],b),row=store(p);return {row,launch:run("Prepare Launch",row,{"Validate Assignment":p,Configuration:conf(b)})[0]};};
const outcome=(launch,answer)=>run("Prepare Outcome",answer,{"Prepare Launch":launch})[0].row;
const W=r=>JSON.parse(r.work||"{}"),LIST=[{text:"Preis genannt"},{text:"Frist genannt",done:true}];

test("Mensch → KI → Mensch: Checkliste, Kommentare und Dateien bleiben, Zustellung und Blockade der alten Person nicht",()=>{
 let r=create({checklist:LIST});r=store(work(r,ME,"comment",{text:"Kunde ist Stammkunde"}));r=store(work(r,ME,"attach",{file:{id:RUN,name:"anfrage.pdf",mimeType:"application/pdf",size:9}}));r=store(work(r,ME,"start"));
 const ai=store(edit(r,PIA)),w=W(ai);
 assert.equal(ai.status,"open");assert.equal(ai.completionMode,"review");assert.deepEqual(w.checklist.map(x=>x.done),[false,true]);
 assert.ok(w.activity.some(x=>x.text==="Kunde ist Stammkunde"));assert.equal(w.activity.at(-1).text,"An einen KI-Mitarbeiter übergeben");assert.equal(w.files.length,1);
 for(const k of ["name","by","seenAt","assignedAt","next","block"])assert.ok(!(k in w),k);
 const back=W(store(edit(ai,{assigneeId:ME})));assert.deepEqual(back.checklist,w.checklist);assert.equal(back.files.length,1);assert.equal(back.name,"Ada");
 // Ältere Portale und KI-Mitarbeiter senden keine Checkliste: Sie bleibt.
 assert.equal(W(store(edit(ai,{...PIA,title:"Neu"}))).checklist.length,2);assert.equal(store(edit(ai,{...PIA,checklist:[]})).work.includes('"checklist"'),false);
});

test("Der Auftrag nennt offene Punkte als Akzeptanzkriterien und erledigte getrennt; ohne Checkliste bleibt er wie bisher",()=>{
 const {launch}=start(create({...PIA,description:"Für Meier",checklist:LIST})),m=launch.request.message;
 assert.match(m,/Akzeptanzkriterien[^\n]*:\n- Preis genannt\n\nBereits erledigt[^\n]*:\n- Frist genannt/);assert.match(m,/je Punkt der Checkliste/);
 const plain=start(create(PIA)).launch.request.message;assert.doesNotMatch(plain,/Checkliste|Bereits erledigt/);
 const team=start(create({assigneeType:"team",assigneeId:"default",completionMode:"review",checklist:LIST})).launch.request;assert.match(team.briefing,/- Preis genannt/);
});

test("Zu lange Aufgaben lehnt schon das Speichern ab; die längste erlaubte passt samt Rückmeldung in eine Nachricht",()=>{
 const long={...PIA,description:"x".repeat(4000),expectedOutcome:"y".repeat(2000)};
 assert.equal(call([],body(ME,"createV3",{task:draft({...long,checklist:[{text:"z".repeat(400)}]})})).status,400);
 const r=create({...long,checklist:[{text:"z".repeat(280)}]}),returned={...r,work:JSON.stringify({...W(r),returned:{reason:"g".repeat(1000),result:"alt"}})};
 assert.ok(start(returned).launch.request.message.length<=8000);
 assert.ok(create({...long,assigneeType:"team",assigneeId:"default",checklist:[{text:"z".repeat(400)}]}),"Team-Sprints haben ein eigenes, größeres Briefing");
});

test("Abhaken an KI-Aufgaben: Auftraggeber oder Prüfer, nie während eines Laufs",()=>{
 const r=create({...PIA,checklist:LIST}),item=W(r).checklist[0].id;
 assert.equal(W(store(work(r,ME,"check",{item,done:true}))).checklist[0].done,true);
 assert.ok(work({...r,status:"review"},ME,"check",{item,done:true}).row);
 for(const status of ["running","reviewing","agentReview","done"])assert.equal(work({...r,status},ME,"check",{item,done:true}).status,409,status);
 assert.ok(!work({...r,teamContextId:"default"},YOU,"check",{item,done:true}).row);
 const named={...r,status:"review",work:JSON.stringify({...W(r),reviewer:{id:YOU,name:"Bo"}})};assert.ok(work(named,YOU,"check",{item,done:true}).row,"Prüfer");
});

test("KI-Abnahme prüft die Checkliste, bestanden hakt sie ab; eine Serie beginnt danach offen",()=>{
 const base={assigneeType:"agent",assigneeId:"agent-pia",completionMode:"agent",reviewerId:"agent-rev",expectedOutcome:"Angebot",checklist:LIST};
 const done=(x)=>{const {row,launch}=start(create({...base,...x})),result=outcome(launch,{version:2,agentId:"agent-pia",teamId:"global",mode:"operational",reply:"Fertig"});assert.equal(result.status,"agentReview");
  const b=body(ME,"reviewResult",{id:7,revision:result.revision,taskAccess:{version:1,source:"scheduler",teamIds:[]}}),p=call([{...row,...result}],b);
  const evidence=JSON.parse(p.reviewMessage);assert.deepEqual(Object.keys(evidence).sort(),["description","expectedOutcome","result","title"],"Vertrag der Prüfung bleibt");assert.match(evidence.expectedOutcome,/- Preis genannt\n- Frist genannt/);
  const l={kind:"review",row:p.row},say=v=>({version:2,agentId:"agent-rev",mode:"review",reply:JSON.stringify(v)});
  return [outcome(l,say({decision:"approved",reason:"passt"})),outcome(l,say({decision:"rejected",reason:"Preis fehlt"}))];};
 const [ok,no]=done({});assert.equal(ok.status,"done");assert.ok(W(ok).checklist.every(x=>x.done));assert.equal(no.status,"review");assert.deepEqual(W(no).checklist.map(x=>x.done),[false,true]);
 const [again]=done({triggerType:"manualRepeat"});assert.equal(again.status,"open");assert.ok(W(again).checklist.every(x=>!x.done));
 for(const n of ["Save Outcome","Sync Team Status"])assert.ok(api.nodes.find(x=>x.name===n).parameters.columns.value.work,n+" schreibt die Checkliste");
});

const load=async f=>{const out=await build({entryPoints:["src/lib/"+f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));};
const T=x=>({id:1,revision:3,title:"T",description:"",expectedOutcome:"",tags:[],assigneeType:"human",assigneeId:ME,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",schedule:null,completionMode:"auto",reviewerId:"",autonomy:null,status:"open",canManage:true,work:{checklist:[{id:"abcd",text:"Punkt",done:false}],due:true},...x});
const TEAMS=[{id:"t1",name:"Marketing",agentIds:["pia","marc"]},{id:"t2",name:"Solo",agentIds:["pia","weg"]}],AGENTS=[{id:"pia",name:"Pia",jobTitle:"Assistenz"},{id:"marc",name:"Marc"}];

test("Portal: Entwurf für den neuen Zuständigen ist immer gültig und behält, was zur Aufgabe gehört",async()=>{
 const h=await load("task-handover.ts"),{parseTaskDraft}=await load("task-contract.ts"),past="2026-01-01T08:00:00.000Z",once={firstAt:past,frequency:"once",timeZone:"Europe/Berlin",paused:false};
 const to=(t,type,id)=>{const d=h.handoverDraft(t,{type,id},TEAMS);parseTaskDraft(JSON.parse(JSON.stringify(d)));return d;};
 let d=to(T({teamContextId:"t1"}),"agent","pia-1234");assert.equal(d.completionMode,"review");assert.equal(d.teamContextId,"");assert.equal(d.checklist.length,1);
 assert.equal(h.handoverDraft(T({teamContextId:"t1"}),{type:"agent",id:"pia"},TEAMS).teamContextId,"t1","Teamkontext nur, wenn der KI-Mitarbeiter dazugehört");
 d=to(T({triggerType:"once",schedule:once}),"agent","pia-1234");assert.equal(d.triggerType,"manual");assert.ok(h.startsNow(d));
 d=to(T({completionMode:"human",reviewerId:YOU}),"agent","pia-1234");assert.equal(d.reviewerId,YOU);
 const ai=x=>T({assigneeType:"agent",assigneeId:"pia",completionMode:"review",autonomy:4,...x});
 d=to(ai({triggerType:"manualRepeat"}),"human",ME);assert.equal(d.completionMode,"auto");assert.equal(d.triggerType,"manual");assert.equal(d.autonomy,null);
 d=to(ai({completionMode:"human",reviewerId:YOU}),"human",YOU);assert.equal(d.completionMode,"auto","niemand nimmt die eigene Arbeit ab");
 assert.equal(h.handoverDraft(ai({completionMode:"agent",reviewerId:"marc",expectedOutcome:"x"}),{type:"team",id:"t1"},TEAMS).completionMode,"review","Prüfer aus dem Team ist nicht unabhängig");
 assert.equal(h.handoverDraft(ai({completionMode:"auto"}),{type:"agent",id:"marc"},TEAMS).completionMode,"auto");
 const series=T({triggerType:"recurring",schedule:{...once,frequency:"weekly"}});assert.ok(!h.startsNow(to(series,"agent","pia-1234")),"Serien starten nach Zeitplan");assert.equal(h.handoverPreview(series,{type:"agent",id:"pia",name:"Pia"}).status,"open");
});

test("Portal: Auswahl zeigt KI-Mitarbeiter, Teams und Menschen; nur ruhende, eigene Aufgaben wechseln",async()=>{
 const h=await load("task-handover.ts"),g=h.handoverOptions(T(),[{id:ME,name:"Ada",image:null,self:true}],AGENTS,TEAMS);
 assert.deepEqual(g.map(x=>x.label),["KI-Mitarbeiter","KI-Teams","Menschen"]);assert.equal(g[1].options[0].disabled,undefined);assert.ok(g[1].options[1].disabled,"zu kleines Team");assert.ok(g[2].options[0].current);
 assert.deepEqual(h.filterOptions(g,"assist").flatMap(x=>x.options.map(o=>o.name)),["Pia"]);
 assert.ok(h.canHandOver(T())&&h.canHandOver(T({status:"inProgress"}))&&h.canHandOver(T({assigneeType:"agent",status:"waiting"})));
 for(const x of [{canManage:false},{status:"blocked"},{status:"review"},{assigneeType:"agent",status:"running"},{assigneeType:"workflow"}])assert.ok(!h.canHandOver(T(x)),JSON.stringify(x));
 const p=h.handoverPreview(T(),{type:"agent",id:"pia",name:"Pia"});assert.equal(p.status,"running");assert.equal(p.revision,3);assert.equal(h.HANDOVER_MS,5000);
});

test("Portal: Vor Ablauf der Frist wird nichts gespeichert; Auswahl nur mit passender Workforce",async()=>{
 const ws=read("components/task-workspace.tsx"),undo=ws.slice(ws.indexOf("const undoHandover"),ws.indexOf("const latestSend"));
 assert.match(undo,/clearTimeout/);assert.doesNotMatch(undo,/request\(/);assert.match(ws,/enabled:checklists&&!!directory/);
 const {parseTaskList}=await load("task-contract.ts"),base={version:1,tasks:[],nextCursor:null,taskAccessVersion:1,taskWorkspaceVersion:2,taskWorkspaceMinor:1};
 assert.equal(parseTaskList(base,true).checklistAvailable,false);assert.equal(parseTaskList({...base,taskChecklistAvailable:true},true).checklistAvailable,true);
 const b=body(ME,"list");assert.equal(call([],b).body.taskChecklistAvailable,true);
 assert.match(read("components/task-handover.css"),/overscroll-behavior:contain/);assert.match(read("components/task-handover.tsx"),/popover="auto"/);
});
