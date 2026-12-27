import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
// Aufgaben für Menschen: Fachlogik direkt aus der Vorlage der Tasks API, dazu Vertrag, Rechte, Board und Nachrichten im Portal.
const wf=f=>JSON.parse(readFileSync(new URL("../n8n/workflows/"+f+".json",import.meta.url),"utf8"));
const api=wf("tasks-api"),read=f=>readFileSync(new URL("../src/"+f,import.meta.url),"utf8");
const items=v=>(Array.isArray(v)?v:[v]).map(json=>({json}));
function run(name,input,nodes={}){
 const n=api.nodes.find(x=>x.name===name);assert.ok(n,name);
 const wrap=v=>({all:()=>items(v),first:()=>items(v)[0],isExecuted:true});
 return new Function("$json","$input","$",n.parameters.jsCode)(items(input)[0]?.json,wrap(input),k=>k in nodes?wrap(nodes[k]):{isExecuted:false,all(){throw Error(k);},first(){throw Error(k);}}).map(x=>x.json);
}
const ME="portal:"+"a".repeat(40),YOU="portal:"+"b".repeat(40),BOSS="portal:"+"c".repeat(40);
const people={[ME]:["Ada","user",["default"]],[YOU]:["Bo","user",["default"]],[BOSS]:["Chef","admin",[]]};
const body=(who,action,x={},source="portal")=>{const [displayName,role,teamIds]=people[who];return {action,workspaceVersion:2,userContext:{personId:who,displayName,role,type:"human",channel:"PortalChat"},taskAccess:{version:1,source,teamIds},...(source==="agent"?{agentScope:{callerWorkflowId:"runtime-1",teamId:"global"}}:{}),...x};};
const draft=x=>({title:"Fahrtenbuch",description:"",expectedOutcome:"",tags:[],assigneeType:"human",assigneeId:ME,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",completionMode:"auto",reviewerId:"",...x});
/** Eine Anfrage gegen vorhandene Zeilen: Antwort ({status,error}) oder die Zeile, die geschrieben würde. */
function call(rows,b){const c=run("Configuration",{body:b},{"Task API":{body:b}})[0];return run("Prepare Action",rows,{"Task API":{body:b},Configuration:c})[0];}
const store=(p,id=7)=>{assert.ok(p.row,JSON.stringify(p));return {createdAt:"2026-12-01T08:00:00.000Z",updatedAt:"2026-12-01T08:00:00.000Z",id,...p.row};};
const create=(who,x={},extra={})=>store(call([],body(who,"createV3",{task:draft(x),...extra})));
const work=(row,who,op,x={})=>call([row],body(who,"work",{id:row.id,revision:row.revision,op,...x}));
const bad=(p,status)=>{assert.ok(!p.row,"keine Änderung erwartet");assert.equal(p.status??p.statusCode??p.code,status,JSON.stringify(p).slice(0,300));};
const day=n=>new Date(Date.now()+n*864e5).toISOString();

test("Aufgabe anlegen: Zuständiger, Checkliste und Backlog; kein Lauf, keine Abnahme",()=>{
 const r=create(ME,{checklist:[{text:"Fahrten"},{text:"Belege",done:true}],completionMode:"review"}),w=JSON.parse(r.work);
 assert.equal(r.status,"open");assert.equal(r.completionMode,"auto");assert.equal(r.nextRunAt,null);
 assert.deepEqual(w.checklist.map(x=>x.done),[false,true]);assert.equal(w.name,"Ada");assert.ok(w.seenAt,"eigene Aufgabe braucht keine Nachricht");
 assert.equal(create(ME,{backlog:true}).status,"backlog");
 const other=create(ME,{assigneeId:YOU},{assigneeName:"Bo"});assert.equal(JSON.parse(other.work).seenAt,null);
 bad(call([],body(ME,"createV3",{task:draft({assigneeId:YOU})})),400);
});

test("Schritte: nur aus dem passenden Stand, nur Zuständiger oder Auftraggeber, Revision schützt",()=>{
 let r=create(ME,{assigneeId:YOU,teamContextId:""},{assigneeName:"Bo"});
 bad(work(r,YOU,"promote"),409);
 r=store(work(r,YOU,"start"));assert.equal(r.status,"inProgress");
 bad(work(r,YOU,"block"),400);
 r=store(work(r,YOU,"block",{reason:"Rückmeldung fehlt",resolver:"Amt"}));assert.equal(r.status,"blocked");
 bad(work(r,YOU,"finish"),409);
 const old=r;r=store(work(r,ME,"resolve",{text:"kam an"}));assert.equal(r.status,"inProgress");
 bad(work({...r},YOU,"finish",{revision:old.revision}),409);
 assert.ok(work(r,YOU,"comment",{text:"Notiz",revision:old.revision}).row,"Kommentar hängt nicht vom Stand ab");
 bad(call([r],body(YOU,"cancel",{id:r.id,revision:r.revision})),403);
 r=store(work(r,YOU,"finish"));assert.equal(r.status,"done");assert.ok(r.completedAt);
 bad(call([r],body(ME,"start",{id:r.id,revision:r.revision,runId:"12345678-1234-4123-8123-123456789abc"})),409);
});

test("Serie bleibt ein Auftrag: ein Termin nach dem anderen oder alle bis heute",()=>{
 const r=create(ME,{triggerType:"recurring",checklist:[{text:"Fahrten",done:true}],schedule:{firstAt:day(-20),frequency:"weekly",timeZone:"Europe/Berlin",paused:false}});
 const one=store(work(r,ME,"finish")),all=store(work(r,ME,"finish",{all:true}));
 assert.equal(one.status,"open");assert.equal(JSON.parse(one.work).checklist[0].done,false,"Checkliste beginnt von vorn");
 assert.ok(Date.parse(JSON.parse(one.work).next)<Date.now());assert.ok(Date.parse(JSON.parse(all.work).next)>Date.now());
 bad(work(r,ME,"shelve"),409);
});

test("Kein Zeitplaner kann eine Aufgabe für Menschen starten, auch kein älterer: der Termin steht nie in nextRunAt",()=>{
 const due={triggerType:"once",schedule:{firstAt:day(-1),frequency:"once",timeZone:"Europe/Berlin",paused:false}};
 let r=create(ME,due);assert.ok(JSON.parse(r.work).next);
 for(const op of ["start","finish","reopen"]){assert.equal(r.nextRunAt,null,op);r=store(work(r,ME,op));}assert.equal(r.nextRunAt,null);
 const edited=store(call([r],body(ME,"editV3",{id:r.id,revision:r.revision,task:draft(due)})));assert.equal(edited.nextRunAt,null);
 const read=wf("tasks-schedule").nodes.find(n=>n.name==="Read Due Tasks").parameters.filters.conditions;
 assert.ok(read.some(c=>c.keyName==="nextRunAt"&&c.condition==="lt"));
});

test("Persönlich: Administratoren sehen fremde Aufgaben nur im Teamkontext; ältere Portale erhalten keine",()=>{
 const own=create(ME),team=create(ME,{teamContextId:"default"});
 const list=(who,x={})=>call([{...own,id:7},{...team,id:8}],{...body(who,"list"),...x});
 const ids=p=>(p.tasks??p.body?.tasks).map(t=>t.id);
 assert.deepEqual(ids(list(ME)),[7,8]);assert.deepEqual(ids(list(BOSS)),[8]);assert.deepEqual(ids(list(YOU)),[8]);
 assert.deepEqual(ids(list(ME,{workspaceVersion:undefined})),[]);
 assert.ok(!JSON.stringify(list(ME)).includes('"createdBy"'));
});

test("KI-Mitarbeiter legen Aufgaben nur für die Person an, mit der sie arbeiten; jede Änderung läuft als interne Aktion durchs Autonomie-Gate",()=>{
 assert.equal(store(call([],body(ME,"createV3",{task:draft({assigneeId:""})},"agent"))).assigneeId,ME);
 bad(call([],body(ME,"createV3",{task:draft({assigneeId:YOU}),assigneeName:"Bo"},"agent")),400);
 const tool=n=>wf("agent-tools").nodes.find(x=>x.name===n).parameters.workflowInputs.value;
 assert.equal(tool("Task_Update").effect,"internal");assert.equal(JSON.parse(tool("Task_Create").effect).default,"internal");
 assert.ok(!Object.keys(JSON.parse(tool("Task_Create").effect).map).includes("personal"));
});

const u=f=>JSON.stringify(new URL("../src/lib/"+f,import.meta.url).href);
function ts(code){const r=spawnSync(process.execPath,["--experimental-strip-types","--no-warnings","--input-type=module","-e",'import assert from "node:assert/strict";'+code],{encoding:"utf8"});assert.equal(r.status,0,r.stderr);}
const ROW=`const row=x=>({id:1,revision:1,title:"T",description:"",expectedOutcome:"",tags:"[]",assigneeType:"human",assigneeId:"portal:"+"a".repeat(40),teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",completionMode:"auto",reviewerId:"",scheduleRule:"",status:"open",result:"",executionId:"",runId:"",runHistory:"[]",createdAt:"2026-12-01T08:00:00Z",updatedAt:"2026-12-01T08:00:00Z",lastRunAt:null,completedAt:null,nextRunAt:null,mine:true,canManage:true,canDelete:false,assigned:true,canWork:true,ownerName:"Ada",work:{assigneeName:"Ada",assignedBy:"Ada",due:true,missed:0,notice:null,block:null,done:0,total:0,comments:0},...x});`;

test("Vertrag: Arbeitsschritte streng geprüft; nach einem Rollback der Workforce bleibt die Übersicht nutzbar",()=>ts(`
import {parseTaskWork as p,parseTaskList as list,canStartTask} from ${u("task-contract.ts")};${ROW}
assert.deepEqual(p({op:"finish",all:true,status:"done"}),{op:"finish",all:true});
for(const x of [{},{op:"delete"},{op:"block"},{op:"comment",text:""},{op:"check",item:"../x",done:true}])assert.throws(()=>p(x));
const ai=row({id:2,assigneeType:"agent",assigneeId:"agent-1",work:undefined}),base={version:1,nextCursor:null,automationAvailable:true,taskAccessVersion:1};
const now=list({...base,taskWorkspaceVersion:2,tasks:[row({status:"inProgress"}),ai]},true);
assert.equal(now.workspaceAvailable,true);assert.equal(now.tasks.length,2);assert.equal(canStartTask(now.tasks[0]),false);
const old=list({...base,tasks:[row({status:"uncertain",work:undefined}),ai]},true);
assert.equal(old.workspaceAvailable,false);assert.deepEqual(old.tasks.map(t=>t.id),[2]);`));

test("Rechte im Portal: Zuständiger arbeitet, Auftraggeber verwaltet, Administrator nur im Teamkontext",()=>ts(`
import {canReadTask as see,canActOnTask as act} from ${u("task-access-policy.ts")};
const who=(personId,role="user",teamIds=[])=>({personId,role,teamIds}),t={createdBy:"a",assigneeType:"human",assigneeId:"b",teamContextId:"",status:"open"};
assert.ok(see(who("a"),t)&&see(who("b"),t)&&!see(who("c","admin"),t)&&!see(who("d","user",["x"]),t));
assert.ok(see(who("c","admin"),{...t,teamContextId:"x"})&&see(who("d","user",["x"]),{...t,teamContextId:"x"}));
assert.ok(act(who("b"),t,"work")&&!act(who("b"),t,"edit")&&!act(who("b"),t,"cancel")&&act(who("a"),t,"edit")&&!act(who("d","user",["x"]),{...t,teamContextId:"x"},"work"));
assert.ok(!act(who("a"),t,"start")&&!act(who("a"),t,"complete"));`));

test("Board ist eine Sicht: Spalten folgen dem Stand, jedes Ziehen ist eine fachliche Aktion",()=>ts(`
import {boardColumn as c,boardTasks,taskMoves,moveTo,movedTask,onBoard,canDrag,dueLabel} from ${u("task-board.ts")};
const w={due:true,block:null},h=x=>({id:1,assigneeType:"human",status:"open",triggerType:"manual",canWork:true,schedule:null,work:w,priority:"normal",dueAt:null,nextRunAt:null,updatedAt:"2026-12-01",completedAt:null,...x}),ai=x=>h({assigneeType:"agent",work:null,canWork:false,...x});
assert.equal(c(h({})),"todo");assert.equal(c(h({work:{due:false}})),null);assert.equal(c(h({status:"backlog"})),null);
assert.equal(c(ai({status:"running"})),"doing");assert.equal(c(ai({status:"running"}),{pending:true,status:"active"}),"review");assert.equal(c(ai({status:"uncertain"})),"blocked");
assert.equal(c(ai({status:"waiting",work:{block:null,returned:{reason:"Kürzer",by:"Anna",at:""}}})),"todo","zurückgegeben: bereit für den nächsten Start");for(const work of [null,{block:null,returned:null}])assert.equal(c(ai({status:"waiting",work})),"blocked","Lauf hängt fest");
assert.deepEqual(taskMoves(h({canWork:false})),[]);
// KI-Aufträge: ziehen startet erst nach Rückfrage, nur manuelle Aufträge; Läufe und unklare Zustände bewegt niemand.
const own={canManage:true,canReview:false,work:{block:null}},ops=t=>taskMoves(t).map(m=>m.op);
assert.deepEqual(ops(ai({})),[]);assert.deepEqual(ops(ai(own)),["run","block"]);assert.equal(moveTo(ai(own),"doing").op,"run");assert.equal(moveTo(ai({...own,schedule:{},triggerType:"recurring"}),"doing"),null);
for(const status of ["running","uncertain","approval","agentReview","reviewing","done"])assert.deepEqual(ops(ai({...own,status})),[],status);
assert.deepEqual(ops(ai({...own,status:"review",canReview:true})),["open","reject"]);assert.equal(moveTo(ai({...own,status:"review",canReview:true}),"done").op,"open");assert.equal(moveTo(ai({...own,status:"review",canReview:true,triggerType:"recurring"}),"done"),null,"eine Serie endet nie durch Ziehen");
assert.deepEqual(ops(ai({canManage:true,work:null})),["run"],"ältere Workforce: keine Blockade");assert.ok(!canDrag(ai({...own,status:"waiting"})));
assert.deepEqual(ops(h({completionMode:"human"})),["start","submit","block","shelve"]);assert.equal(moveTo(h({completionMode:"human"}),"done"),null);
assert.deepEqual(ops(h({status:"review",canReview:true})),["accept","reject"]);assert.deepEqual(ops(h({status:"review",assigned:true})),["return"]);
assert.deepEqual(ops(h({status:"blocked",canWork:false,work:{block:{mine:true,from:"open"}}})),["resolve"]);
assert.equal(moveTo(h({}),"doing").op,"start");assert.equal(moveTo(h({}),"review"),null);assert.ok(!taskMoves(h({schedule:{}})).some(m=>m.op==="shelve"));
// Vorschau beim Verschieben: Jeder Schritt landet sofort in der Spalte, in die er gezogen wurde; die Revision bleibt die alte.
for(const t of [h({}),h({status:"inProgress"}),h({status:"blocked",work:{due:false,block:{from:"inProgress"}}}),h({status:"blocked",work:{due:false,block:{from:"open"}}}),h({status:"done"}),h({status:"inProgress",completionMode:"human"}),h({status:"review",canReview:true}),h({status:"review",assigned:true}),ai(own),ai({...own,status:"blocked"}),ai({...own,status:"review",canReview:true})])for(const m of taskMoves(t)){
 if(m.op==="open"){assert.equal(movedTask(t,m.op),null);continue;}
 const next=movedTask({...t,revision:4},m.op,{reason:"Grund"});assert.equal(c(next)??"backlog",m.to,t.assigneeType+" "+t.status+" "+m.op);assert.equal(next.revision,4);}
assert.equal(movedTask(h({}),"block",{reason:"Budget fehlt"}).work.block.reason,"Budget fehlt");assert.ok(movedTask(h({}),"finish").completedAt);assert.equal(movedTask(h({}),"comment"),null);
// Knöpfe nennen die Handlung, nicht den Stand: „Erledigt“ in der Spalte „In Arbeit“ las sich wie ein Status.
assert.equal(taskMoves(h({status:"inProgress"}))[0].label,"Erledigen");
assert.ok(onBoard(h({}),false));assert.ok(!onBoard(h({work:{due:false}}),false));assert.ok(!onBoard(ai({triggerType:"recurring"}),false));
const b=boardTasks([ai({id:1,triggerType:"recurring"}),h({id:2}),h({id:3,priority:"high"})],{},false);assert.deepEqual(b.todo.map(t=>t.id),[3,2]);
assert.equal(boardTasks([ai({id:1,triggerType:"recurring"})],{},true).todo.length,1);
const now=new Date(2026,11,23,12);assert.equal(dueLabel(h({dueAt:new Date(2026,11,22,9).toISOString()}),now).urgent,true);assert.equal(dueLabel(h({dueAt:new Date(2026,11,24,9).toISOString()}),now).text,"Morgen");
assert.equal(dueLabel(h({status:"done",dueAt:new Date(2026,11,22,9).toISOString()}),now).urgent,false);`));

test("Nachrichtenzentrale: nur der Zuständige, ein Eintrag je Anlass",()=>ts(`
import {workMessages as m} from ${u("approval-policy.ts")};
const r=(notice,x={})=>({id:4,title:"T",assigned:true,work:{assignedBy:"Bo",missed:2,notice},...x}),n=kind=>({kind,at:"2026-12-23T08:00:00.000Z"});
assert.deepEqual(m([r(null),r(n("assigned"),{assigned:false})]),[]);
const [a,s]=m([r(n("assigned")),r(n("slot"))]);assert.equal(a.context,"von Bo");assert.match(s.context,/2 weitere Termine/);assert.equal(a.href,"/dashboard/tasks?task=4");`));

test("Wem man eine Aufgabe geben darf, folgt derselben Regel wie der Chat; der Name kommt vom Server",()=>{
 assert.match(read("lib/task-people.ts"),/canSendDirect\(me,/);
 const route=read("app/api/workforce/tasks/route.ts");
 assert.match(route,/taskPeople\(\{id:userId,admin\}/);assert.match(route,/payload\.assigneeName=person\.name/);assert.doesNotMatch(route,/body\.assigneeName/);
});

test("Board am Handy eine Spalte, jeder Schritt auch ohne Ziehen",()=>{
 const board=read("components/task-board.tsx");
 assert.match(board,/aria-label="Spalte"/);assert.match(board,/MoveMenu/);
});

test("KI-Mitarbeiter im Team-Chat: eigene Aufgaben sind immer auffindbar, alles andere bleibt auf das Team begrenzt",()=>{
 const TEAM="6c3796f3-b483-4d04-b834-162144dde437",scope={agentScope:{callerWorkflowId:"runtime-1",teamId:"default"}},agent=(who,action,x={})=>body(who,action,{workspaceMinor:1,...scope,...x},"agent");
 const mine={...create(ME),id:7},other={...create(ME,{teamContextId:"default"}),assigneeId:YOU,id:8},bos={...create(YOU,{assigneeId:YOU}),id:9};
 // Mit own grenzt bereits die Abfrage auf die zuständige Person ein.
 const ids=x=>call([mine,other,bos].filter(r=>!x.own||r.assigneeId===ME),agent(ME,"list",x)).body.tasks.map(t=>t.id);
 assert.deepEqual(ids({own:true,view:"active"}),[7],"ohne Team zugewiesen, im Team-Chat gefunden");
 assert.deepEqual(ids({}),[8],"ohne own nur das Team");
 assert.equal(call([mine],agent(ME,"detail",{id:7})).body.task.id,7);
 assert.equal(call([bos],agent(ME,"detail",{id:9})).status,404,"fremde persönliche Aufgabe bleibt verborgen");
 assert.equal(call([mine],agent(ME,"work",{id:7,revision:mine.revision,op:"finish"})).row.status,"done");
 // Bearbeiten lässt den Teamkontext stehen; weder rutscht eine persönliche Aufgabe ins Team noch umgekehrt.
 const edit=(row,x)=>call([row],agent(ME,"editV3",{id:row.id,revision:row.revision,task:draft(x)}));
 assert.equal(edit(mine,{title:"Neu"}).row.teamContextId,"");
 bad(edit(mine,{teamContextId:TEAM}),403);
 bad(edit({...create(ME,{teamContextId:"default"}),id:7},{teamContextId:""}),403);
 bad(call([],agent(ME,"createV3",{task:draft({})})),403);
 // Zugriffsschicht: Team nur beim Anlegen ergänzen, eigene Aufgaben in der Antwort zulassen, fremde nicht.
 const access=wf("tasks-agent-access"),js=n=>access.nodes.find(x=>x.name===n).parameters.jsCode;
 const exec=(name,input,nodes)=>new Function("$input","$",js(name))({all:()=>items(input),first:()=>items(input)[0]},k=>({first:()=>items(nodes[k])[0]}))[0].json;
 const person={id:1,workflowId:"runtime-1",memberId:1,profile:JSON.stringify({employeeType:"AI"}),tools:JSON.stringify(["Task_Create","Task_Update"])};
 const send=(tool,payload)=>exec("Configuration",person,{"When Executed by Another Workflow":{callerWorkflowId:"runtime-1",sourceChannel:"PortalChat",sessionId:"portal_chat_"+"a".repeat(40),teamId:"default",tool,userContext:JSON.stringify({personId:ME,displayName:"Ada",role:"admin",type:"human",channel:"PortalChat"}),capabilityPolicy:JSON.stringify({version:1,groups:{Tools:["Task_Create","Task_Update"]}}),payload:JSON.stringify(payload)}}).body.task.teamContextId;
 assert.equal(send("Task_Create",{task:draft({})}),"default");assert.equal(send("Task_Update",{id:7,revision:1,operation:"edit",task:draft({})}),"");
 const show=t=>exec("Format Task Result",{statusCode:200,body:{version:1,tasks:[t],nextCursor:null}},{Configuration:{body:{action:"list",agentScope:scope.agentScope,userContext:{personId:ME}}}});
 const row={id:7,revision:1,status:"open",tags:"[]",scheduleRule:"",assigneeType:"human",assigneeId:ME,teamContextId:""};
 assert.equal(show(row).tasks.length,1);assert.throws(()=>show({...row,assigneeId:YOU}),/außerhalb/);
});
