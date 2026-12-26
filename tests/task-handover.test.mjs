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

const reply=(text,x={})=>({version:2,agentId:"agent-pia",agentName:"Pia",teamId:"global",mode:"operational",reply:text,...x});
test("Meldet der KI-Mitarbeiter eine Blockade, ist die Aufgabe blockiert statt abnahmereif oder erledigt, gleich welche Abnahme gilt",()=>{
 const text="**BLOCKIERT:** Welches Schreiben ist gemeint? Siehe [Karte](https://example.org/c/1).\n\nGefunden habe ich nur einen Hinweis.";
 for(const x of [{},{completionMode:"auto"},{completionMode:"agent",reviewerId:"agent-rev",expectedOutcome:"Prüfung"},{completionMode:"human",reviewerId:YOU}]){
  const {row,launch}=start(store(call([],body(ME,"createV3",{task:draft({...PIA,...x}),reviewerName:"Bo"})))),r={...row,...outcome(launch,reply(text))},w=W(r);
  assert.equal(r.status,"blocked",x.completionMode);assert.equal(r.completedAt,null);assert.equal(r.result,text);
  assert.equal(w.block.reason,"Welches Schreiben ist gemeint? Siehe Karte.");assert.equal(w.block.resolverId,ME);assert.equal(w.block.by,"Pia");assert.equal(w.activity.at(-1).text,"Blockiert: "+w.block.reason);
  assert.equal(JSON.parse(r.runHistory).at(-1).reviewNote,"Blockiert: "+w.block.reason);
  assert.equal(call([r],body(ME,"detail",{id:7})).body.task.work.block.mine,true);assert.equal(call([r],body(ME,"start",{id:7,revision:r.revision,runId:RUN})).status,409);
 }
});

test("Nur der Anfang der Antwort zählt; alles andere bleibt ein Ergebnis",()=>{
 const {launch}=start(create(PIA)),status=t=>outcome(launch,reply(t)).status;
 for(const t of ["BLOCKIERT: Zugang fehlt","\n# BLOCKIERT: Zugang fehlt","„BLOCKIERT: Zugang fehlt“","BLOCKIERT:"])assert.equal(status(t),"blocked",t);
 for(const t of ["Fertig. Nicht BLOCKIERT: alles da","Die Straße ist blockiert: Umleitung geplant","BLOCKIERTE Konten: 3"])assert.equal(status(t),"review",t);
 assert.equal(outcome(launch,reply("BLOCKIERT: x",{agentId:"fremd"})).status,"uncertain");
 assert.ok(W(outcome(launch,reply("BLOCKIERT: "+"x".repeat(900)))).block.reason.length<=500);assert.ok(W(outcome(launch,reply("BLOCKIERT:"))).block.reason);
});

test("Die Antwort auf eine Blockade geht genau einmal in den nächsten, bewussten Start",()=>{
 const {row,launch}=start(create(PIA));assert.match(launch.request.message,/„BLOCKIERT: “/);
 const r={...row,...outcome(launch,reply("BLOCKIERT: Welches Schreiben?"))},open=store(work(r,ME,"resolve",{text:"Das vom 22. Oktober"}));
 assert.equal(open.status,"open");assert.equal(W(open).block,undefined);
 const next=start(open);assert.match(next.launch.request.message,/Blockiert war: Welches Schreiben\?\nAntwort darauf: Das vom 22\. Oktober/);assert.equal(W(next.row).returned,undefined);
 assert.doesNotMatch(start(store(work(r,ME,"resolve"))).launch.request.message,/Antwort darauf/);
});

test("Eine blockierte Serie ruht und läuft nach dem Lösen mit dem nächsten künftigen Termin weiter",()=>{
 const past=new Date(Date.now()-864e5).toISOString(),r0=create({...PIA,completionMode:"auto",triggerType:"recurring",schedule:{firstAt:new Date(Date.now()-3*864e5).toISOString(),frequency:"daily",timeZone:"Europe/Berlin",paused:false}}),{row,launch}=start(r0);
 const r={...row,...outcome(launch,reply("BLOCKIERT: Zugang fehlt")),nextRunAt:past};assert.equal(r.status,"blocked");
 const open=store(work(r,ME,"resolve",{text:"Zugang ist da"}));assert.equal(open.status,"open");assert.ok(Date.parse(open.nextRunAt)>Date.now());
});

test("Auch die längste Aufgabe passt mit Blockade und Antwort in eine Nachricht",()=>{
 const r=create({...PIA,title:"t".repeat(150),description:"x".repeat(4000),expectedOutcome:"y".repeat(1700),checklist:[{text:"z".repeat(220)},{text:"z".repeat(220),done:true}]});
 for(const returned of [{reason:"g".repeat(1000),result:"alt"},{reason:"g".repeat(500),question:"q".repeat(500),result:"alt"}]){const n=start({...r,work:JSON.stringify({...W(r),returned})}).launch.request.message.length;assert.ok(n<=8000,String(n));}
});

test("Portal: Blockade lösen fragt bei KI nach der Antwort und zeigt sie bis zum nächsten Start",async()=>{
 const {movedTask}=await load("task-board.ts"),base={checklist:[],due:false,returned:null,block:{reason:"Welches?",from:"open",mine:true}},ai=T({assigneeType:"agent",assigneeId:"pia",status:"blocked",work:base});
 const next=movedTask(ai,"resolve",{text:"Das neue"});assert.equal(next.status,"open");assert.equal(next.work.returned.reason,"Das neue");assert.equal(movedTask(ai,"resolve").work.returned,null);
 assert.equal(movedTask(T({status:"blocked",work:base}),"resolve",{text:"x"}).work.returned,null);
 assert.match(read("components/task-human.tsx"),/<ResolveDialog /);const win=read("components/task-window.tsx");assert.match(win,/Antwort für den nächsten Start/);assert.match(win,/p\.onWork\(task,"resolve",\{text:answer\.trim\(\)\}\)/);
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

// Dateien an KI-Aufgaben: gleiche Regeln in Tasks API und Portal, beim Start als dieselbe Anfrage wie Chat-Anhänge.
const FILE=(n,x={})=>({id:RUN.slice(0,-2)+String(n).padStart(2,"0"),name:"datei"+n+".pdf",mimeType:"application/pdf",size:9,...x}),DOCX="application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const refused=(p,status=409)=>assert.equal(p.status,status,JSON.stringify(p).slice(0,300));
const blockedTask=(x={})=>{const r=create({...PIA,description:"Brief prüfen",...x}),{launch}=start(r);return outcome(launch,{version:2,mode:"operational",agentId:"agent-pia",agentName:"Pia",reply:"BLOCKIERT: Bitte lade das Schreiben hoch."});};
test("Dateien an KI-Aufgaben: Beteiligte und Löser hängen an, nie während eines Laufs, nie an Teams, höchstens zehn",()=>{
 let r=blockedTask();assert.equal(r.status,"blocked");const before=r.revision;
 r=store(work(r,ME,"attach",{file:FILE(1)}));assert.equal(r.status,"blocked");assert.equal(r.revision,before+1);assert.equal(W(r).files[0].name,"datei1.pdf");assert.ok(!("textId" in W(r).files[0]));
 r=store(work(r,ME,"attach",{file:FILE(2,{name:"brief.docx",mimeType:DOCX,textId:FILE(3).id})}));assert.equal(W(r).files[1].textId,FILE(3).id);
 const other={...r,work:JSON.stringify({...W(r),block:{...W(r).block,resolverId:YOU}})};
 store(work(other,YOU,"attach",{file:FILE(4)}));refused(work(other,YOU,"detach",{item:FILE(1).id}),403);
 refused(work(start(create(PIA)).row,ME,"attach",{file:FILE(1)}));refused(work(create({assigneeType:"team",assigneeId:"default",completionMode:"review"}),ME,"attach",{file:FILE(1)}));
 const full={...r,work:JSON.stringify({...W(r),files:Array.from({length:10},(_,i)=>FILE(i+10))})};refused(work(full,ME,"attach",{file:FILE(1)}));
 const big={...r,work:JSON.stringify({...W(r),files:[1,2,3].map(i=>FILE(i,{size:20971520}))})};refused(work(big,ME,"attach",{file:FILE(5)}));
});
test("Start: Dateien gehen mit, Word als Textauszug; was fehlt, nennt der Auftrag",()=>{
 let r=create(PIA);const files=[...Array.from({length:12},(_,i)=>FILE(i+10)),FILE(40,{name:"mit.docx",mimeType:DOCX,textId:FILE(41).id}),FILE(42,{name:"ohne.docx",mimeType:DOCX})];
 const {launch}=start({...r,work:JSON.stringify({files})});
 assert.equal(launch.files.length,10);assert.equal(launch.files.at(-1).asset,FILE(41).id);assert.deepEqual(launch.files.slice(0,2).map(f=>f.name),["datei13.pdf","datei14.pdf"]);
 assert.match(launch.request.message,/liegen dir nicht vor: ohne\.docx, datei12\.pdf/);assert.ok(launch.request.message.length<=8000);
 const none=start(r).launch;assert.deepEqual(none.files,[]);assert.doesNotMatch(none.request.message,/liegen dir nicht vor/);
 const C=api.connections;assert.equal(C["Is Workflow Run"].main[1][0].node,"Has Task Files");assert.equal(C["Has Task Files"].main[1][0].node,"Call Existing Execution API");assert.equal(C["Call Execution API With Files"].main[0][0].node,"Prepare Outcome");
 assert.deepEqual(run("List Task Files",{}, {"Prepare Launch":launch})[0],{version:1,operation:"resolve",taskId:7,assetId:FILE(13).id});
});
test("Anfrage mit Dateien besteht die Prüfung des Chats; Unlesbares wird benannt, nicht verschwiegen",async()=>{
 const code=n=>JSON.parse(readFileSync("n8n/workflows/portal-api.json","utf8")).nodes.find(x=>x.name===n).parameters.jsCode,check=new Function(code("Validate Chat Request").split("\nconst {request,binary:attachmentBinary")[0]+"\nreturn readPortalChatAttachments;")();
 const Async=(async()=>{}).constructor,build=new Async("$","$input",api.nodes.find(x=>x.name==="Build Request With Files").parameters.jsCode);
 const send=async(files,data)=>{const [{json,binary}]=await build.call({helpers:{getBinaryDataBuffer:async i=>data[i]}},()=>({first:()=>({json:{request:{agentId:"agent-pia",message:"m",sessionId:"0".repeat(40)},files}})}),{all:()=>data.map((d,i)=>d?{json:{},binary:{data:{id:"b"+i,fileName:"data.bin",mimeType:"application/octet-stream"}}}:{json:{error:"x"}})});
  return {...check({json:{body:{payload:json.payload}},binary}),sent:binary};};
 const pdf={asset:"a",name:"Bescheid „2025\".pdf",mimeType:"application/pdf",size:4},txt={asset:"b",name:"brief.docx",mimeType:DOCX,size:99};
 const ok=await send([pdf,txt],[Buffer.from("%PDF"),Buffer.from("Frist: 10. <Januar>\u0000")]);
 assert.deepEqual(Object.keys(ok.binary),["attachment_0"]);assert.equal(ok.sent.attachment_0.id,"b0");assert.match(ok.context,/<file name="brief\.docx"[^>]*>Frist: 10\. &lt;Januar&gt;<\/file>/);assert.doesNotMatch(ok.context,/Hinweis der Aufgabenverwaltung/);
 const gone=await send([pdf,txt],[null,Buffer.from("x".repeat(50000))]);assert.deepEqual(gone.binary,{});assert.match(gone.context,/Bescheid „2025'\.pdf \(nicht lesbar\); brief\.docx \(nur der Anfang\)/);
 const eleven=await send(Array.from({length:10},(_,i)=>({...pdf,name:i+".pdf"})),Array.from({length:10},(_,i)=>i===5?null:Buffer.from("%PDF")));assert.equal(eleven.request.attachmentManifest.length,10);const http=api.nodes.find(x=>x.name==="Call Execution API With Files").parameters.bodyParameters.parameters;assert.deepEqual(http.map(x=>x.name),["payload",...Array.from({length:10},(_,i)=>"attachment_"+i)]);assert.match(eleven.context,/5\.pdf \(nicht lesbar\)/);
});
test("Blockierte KI-Aufgabe: Ein Mensch übernimmt sie in einem Schritt, sonst bleibt sie gesperrt",()=>{
 const r=store(work(blockedTask({checklist:LIST}),ME,"attach",{file:FILE(1)})),mine=store(edit(r,{assigneeId:ME,title:"Angebot"})),w=W(mine);
 assert.equal(mine.status,"open");assert.equal(mine.assigneeType,"human");assert.equal(mine.runId,"");assert.ok(!w.block);assert.equal(w.files.length,1);assert.equal(w.checklist.length,2);assert.equal(w.activity.at(-1).text,"Zugewiesen an Ada");
 refused(edit(r,{...PIA,title:"Neu"}));refused(edit(r,{...PIA,assigneeId:"agent-eva"}));
 refused(call([r],body(YOU,"editV3",{id:7,revision:r.revision,task:draft({assigneeId:YOU})})));
});
test("Portal: Anhängen und Lesen folgen denselben Regeln wie die Tasks API; ohne passende Workforce bleibt alles wie bisher",async()=>{
 const out=await build({stdin:{contents:'export {canAttachFiles,taskFilesMax,unreadFiles,parseTaskList} from "@/lib/task-contract"',resolveDir:process.cwd(),loader:"ts"},bundle:true,write:false,format:"esm",platform:"node",alias:{"@":process.cwd()+"/src"}}),m=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
 const t=x=>({assigneeType:"agent",status:"blocked",canWork:false,canManage:false,reviewing:false,work:null,...x});
 assert.equal(m.canAttachFiles(t({canManage:true})),true);assert.equal(m.canAttachFiles(t({work:{block:{mine:true}}})),true);assert.equal(m.canAttachFiles(t({})),false);
 for(const status of ["running","reviewing","done","cancelled"])assert.equal(m.canAttachFiles(t({canManage:true,status})),false,status);assert.equal(m.canAttachFiles(t({canManage:true,assigneeType:"team"})),false);
 assert.equal(m.taskFilesMax({assigneeType:"agent"}),10);assert.equal(m.taskFilesMax({assigneeType:"human"}),20);
 const files=[...Array.from({length:12},(_,i)=>FILE(i+10)),FILE(40,{name:"mit.docx",mimeType:DOCX,textId:FILE(41).id}),FILE(42,{name:"ohne.docx",mimeType:DOCX})],{launch}=start({...create(PIA),work:JSON.stringify({files})});
 const left=m.unreadFiles(files).map(f=>f.name);assert.deepEqual(files.filter(f=>!left.includes(f.name)).map(f=>f.name),launch.files.map(f=>f.name));
 const list=x=>m.parseTaskList({version:1,tasks:[],nextCursor:null,automationAvailable:true,taskAccessVersion:1,taskWorkspaceVersion:2,taskWorkspaceMinor:1,...x},true).agentFilesAvailable;assert.equal(list({}),false);assert.equal(list({taskAgentFilesAvailable:true}),true);
});
test("Manueller Start einer Serie überspringt den nächsten regulären Termin nicht",()=>{
 const day=864e5,at=n=>new Date(Math.floor(Date.now()/1000)*1000+n*day).toISOString(),schedule=(first,frequency="weekly",paused=false)=>({firstAt:first,frequency,timeZone:"UTC",paused});
 // Der Lauf arbeitet mit der Zeile, die „Claim Task“ schreibt; deshalb gehört sein Ausdruck zur Prüfung.
 const expression=api.nodes.find(x=>x.name==="Claim Task").parameters.columns.value.nextRunAt.replace(/^=\{\{|\}\}$/g,""),claim=row=>({...row,nextRunAt:new Function("$json","return "+expression)({row})});
 const go=(r,action="start",reply="fertig")=>{const b={...body(ME,action,{id:7,revision:r.revision,runId:RUN}),...(action==="scheduledStart"?{taskAccess:{version:1,source:"scheduler",teamIds:[]}}:{})},p=call([r],b),row=claim(store(p));
  return {...row,...outcome(run("Prepare Launch",row,{"Validate Assignment":p,Configuration:conf(b)})[0],{version:2,agentId:"agent-pia",teamId:"global",mode:"operational",reply,agentName:"Pia"})};};
 const series=x=>create({...PIA,completionMode:"auto",triggerType:"recurring",schedule:schedule(at(2)),...x}),r=series();
 assert.equal(r.nextRunAt,at(2));const tested=go(r);assert.equal(tested.status,"open");assert.equal(tested.nextRunAt,r.nextRunAt);assert.equal(JSON.parse(tested.runHistory).length,1);
 // Planmäßiger Lauf: Der fällige Termin ist verbraucht, es folgt der nächste.
 const due={...series({schedule:schedule(at(-7))}),nextRunAt:new Date(Date.now()-6e4).toISOString()},ran=go(due,"scheduledStart");assert.equal(ran.status,"open");assert.ok(Date.parse(ran.nextRunAt)>Date.now());assert.equal(ran.nextRunAt,at(7));
 // Mit Abnahme zählt der Zeitpunkt der Abnahme; während sie offen ist, gibt es keinen Termin.
 const waiting=go(series({completionMode:"review"}));assert.equal(waiting.status,"review");assert.equal(waiting.nextRunAt,null);
 assert.equal(store(call([waiting],body(ME,"complete",{id:7,revision:waiting.revision}))).nextRunAt,at(2));
 assert.equal(go(series({schedule:schedule(at(2),"weekly",true)})).nextRunAt,null,"pausiert bleibt ohne Termin");
 const once=go(series({triggerType:"once",schedule:schedule(at(2),"once")}));assert.equal(once.status,"done");assert.equal(once.nextRunAt,null);
});
