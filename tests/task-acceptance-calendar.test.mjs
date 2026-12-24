import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
// Abnahme durch Personen, Löser einer Blockade, blockierte KI-Aufträge, Dateien und Kalender: Fachlogik direkt aus den n8n-Vorlagen, dazu die Regeln im Portal.
const wf=f=>JSON.parse(readFileSync(new URL("../n8n/workflows/"+f+".json",import.meta.url),"utf8")),read=f=>readFileSync(new URL("../src/"+f,import.meta.url),"utf8");
const items=v=>(Array.isArray(v)?v:[v]).map(json=>({json}));
function run(flow,name,input,nodes={}){
 const n=flow.nodes.find(x=>x.name===name);assert.ok(n,name);
 const wrap=v=>({all:()=>items(v),first:()=>items(v)[0],isExecuted:true});
 return new Function("$json","$input","$","$execution",n.parameters.jsCode)(items(input)[0]?.json,wrap(input),k=>k in nodes?wrap(nodes[k]):{isExecuted:false,all(){throw Error(k);},first(){throw Error(k);}},{id:"9"}).map(x=>x.json);
}
const api=wf("tasks-api"),ME="portal:"+"a".repeat(40),YOU="portal:"+"b".repeat(40),PIA="portal:"+"d".repeat(40),X="portal:"+"e".repeat(40),RUN="12345678-1234-4123-8123-123456789abc";
const people={[ME]:["Ada","user",["default"]],[YOU]:["Bo","user",[]],[PIA]:["Pia","user",[]],[X]:["Xaver","user",[]]};
const body=(who,action,x={},source="portal")=>{const [displayName,role,teamIds]=people[who];return {action,workspaceVersion:2,workspaceMinor:1,userContext:{personId:who,displayName,role,type:"human",channel:"PortalChat"},taskAccess:{version:1,source,teamIds},...(source==="agent"?{agentScope:{callerWorkflowId:"runtime-1",teamId:"global"}}:{}),...x};};
const draft=x=>({title:"Bericht",description:"Text",expectedOutcome:"Fertig",tags:[],assigneeType:"human",assigneeId:YOU,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",completionMode:"human",reviewerId:PIA,...x});
function call(rows,b){const c=run(api,"Configuration",{body:b},{"Task API":{body:b}})[0];return run(api,"Prepare Action",rows,{"Task API":{body:b},Configuration:c})[0];}
const store=(p,id=7)=>{assert.ok(p.row,JSON.stringify(p));return {createdAt:"2026-12-01T08:00:00.000Z",updatedAt:"2026-12-01T08:00:00.000Z",id,...p.row};};
const create=(who,x={},extra={})=>store(call([],body(who,"createV3",{task:draft(x),assigneeName:"Bo",reviewerName:"Pia",...extra})));
const work=(row,who,op,x={},source)=>call([row],body(who,"work",{id:row.id,revision:row.revision,op,...x},source));
const detail=(row,who,x={})=>call([row],body(who,"detail",{id:row.id,...x}));
const bad=(p,status)=>{assert.ok(!p.row,"keine Änderung erwartet");assert.equal(p.status,status,JSON.stringify(p).slice(0,300));};
const day=n=>new Date(Date.now()+n*864e5).toISOString(),w=r=>JSON.parse(r.work||"{}");
const ai=(x={},extra={})=>create(ME,{assigneeType:"agent",assigneeId:"agent-a",completionMode:"review",reviewerId:"",...x},extra);

test("Benannter Prüfer: einreichen, zurückgeben mit Grund, annehmen; niemand nimmt die eigene Arbeit ab",()=>{
 let r=create(ME);assert.equal(r.completionMode,"auto","die Spalte bleibt für ältere Aufrufer verständlich");assert.equal(w(r).reviewer.id,PIA);
 bad(work(r,YOU,"finish"),409);bad(work(r,YOU,"submit"),400);
 r=store(work(r,YOU,"submit",{text:"Ergebnis"}));assert.equal(r.status,"review");assert.equal(r.result,"Ergebnis");
 bad(work(r,YOU,"accept"),403);bad(work(r,X,"accept"),409);bad(work(r,PIA,"reject"),400);bad(work(r,PIA,"block",{reason:"x"}),403);
 assert.equal(detail(r,PIA).body.task.canReview,true);assert.equal(detail(r,YOU).body.task.canReview,false);
 let back=store(work(r,PIA,"reject",{reason:"Zahlen fehlen"}));assert.equal(back.status,"inProgress");assert.equal(detail(back,YOU).body.task.work.notice.kind,"returned");
 back=store(work(back,YOU,"submit",{text:"Neu"}));assert.equal(store(work(back,YOU,"return")).status,"inProgress","zurückziehen");
 assert.equal(store(work(back,ME,"accept")).status,"done","auch der Auftraggeber darf abnehmen");assert.equal(store(work(back,PIA,"accept",{text:"Gut"})).status,"done");
 bad(work(back,ME,"accept",{},"agent"),403);
 bad(call([],body(ME,"createV3",{task:draft({reviewerId:YOU}),assigneeName:"Bo",reviewerName:"Bo"})),400);
 bad(call([],body(ME,"createV3",{task:draft(),assigneeName:"Bo"})),400);
});

test("Serie mit Abnahme: abgenommen wird der Termin, die Serie läuft weiter",()=>{
 let r=create(ME,{triggerType:"recurring",schedule:{firstAt:day(-20),frequency:"weekly",timeZone:"Europe/Berlin",paused:false}});
 r=store(work(r,YOU,"submit",{text:"ok",all:true}));r=store(work(r,PIA,"accept"));
 assert.equal(r.status,"open");assert.ok(Date.parse(w(r).next)>Date.now());assert.equal(w(r).submitted,undefined);
});

test("Blockade: die benannte Person sieht und löst sie, danach nichts mehr",()=>{
 let r=store(work(create(ME,{completionMode:"auto",reviewerId:""}),YOU,"start"));bad(detail(r,X),404);
 bad(work(r,YOU,"block",{reason:"x",resolverId:X}),400);
 r=store(work(r,YOU,"block",{reason:"Freigabe fehlt",resolverId:X,resolverName:"Xaver"}));
 r.work=JSON.stringify({...w(r),assignedAt:day(-2),seenAt:day(-1)});const t=detail(r,X).body.task;assert.equal(t.work.block.mine,true);assert.equal(t.canWork,false);bad(work(r,X,"finish"),403);
 r=store(work(r,X,"resolve"));assert.equal(r.status,"inProgress");bad(detail(r,X),404);assert.equal(detail(r,YOU).body.task.work.notice.kind,"resolved");
});

test("KI-Auftrag blockieren: kein Start, Zeitplan bleibt, kein nachgeholter Termin",()=>{
 let r=ai({triggerType:"recurring",schedule:{firstAt:day(-3),frequency:"daily",timeZone:"Europe/Berlin",paused:false}});const next=r.nextRunAt;
 r=store(work(r,ME,"block",{reason:"Zugang fehlt"}));assert.equal(r.status,"blocked");assert.equal(r.nextRunAt,next);
 bad(call([r],body(ME,"start",{id:7,revision:r.revision,runId:RUN})),409);bad(work(r,ME,"block",{reason:"x"},"agent"),409);
 const late=store(work({...r,nextRunAt:day(-1)},ME,"resolve"));assert.equal(late.status,"open");assert.ok(Date.parse(late.nextRunAt)>Date.now());
 const once=store(work({...r,triggerType:"once",scheduleRule:JSON.stringify({firstAt:day(-1),frequency:"once",timeZone:"Europe/Berlin",paused:false}),nextRunAt:day(-1)},ME,"resolve"));
 assert.equal(once.nextRunAt,null);assert.equal(JSON.parse(once.scheduleRule).paused,true);
 for(const status of ["running","review","uncertain","reviewing"])bad(work({...r,status},ME,"block",{reason:"x"}),409);
 const scheduler=wf("tasks-schedule").nodes.find(n=>n.name==="Read Due Tasks").parameters.filters.conditions;assert.ok(scheduler.some(c=>c.keyName==="status"&&c.keyValue==="open"));
});

test("KI-Ergebnis zurückgeben: Beleg bleibt, kein neuer Lauf, der nächste Start kennt die Rückmeldung genau einmal",()=>{
 const claimed={...ai({completionMode:"human",reviewerId:PIA}),status:"review",runId:RUN,result:"Alte Fassung",lastRunAt:day(-1)};
 assert.equal(claimed.completionMode,"review");assert.equal(detail(claimed,PIA).body.task.completionMode,"human");
 bad(call([claimed],body(PIA,"cancel",{id:7,revision:1})),403);assert.equal(call([claimed],body(PIA,"complete",{id:7,revision:1})).row.status,"done");bad(call([claimed],body(X,"complete",{id:7,revision:1})),409);
 let r=store(work(claimed,PIA,"reject",{reason:"Bitte kürzer"}));assert.equal(r.status,"waiting");assert.equal(JSON.parse(r.runHistory).length,1);
 const p=call([r],body(ME,"start",{id:7,revision:r.revision,runId:RUN.replace("1","2")}));assert.deepEqual(p.feedback,{reason:"Bitte kürzer",result:"Alte Fassung"});assert.equal(w(p.row).returned,undefined);assert.equal(w(p.row).reviewer.id,PIA);
 const conf=run(api,"Configuration",{body:body(ME,"start",{id:7,revision:r.revision,runId:RUN.replace("1","2")})},{})[0];
 const launch=run(api,"Prepare Launch",{id:7,...p.row},{"Validate Assignment":p,Configuration:conf})[0];
 assert.match(launch.request.message,/Rückmeldung: Bitte kürzer/);assert.match(launch.request.message,/Alte Fassung/);assert.ok(launch.request.message.length<=8000);
 assert.ok(api.nodes.find(n=>n.name==="Claim Task").parameters.columns.value.work,"der Start schreibt den verbrauchten Hinweis zurück");
});

test("Ältere Aufrufer: neue Zustände bekommen sie nie, der Prüfer geht durch sie nicht verloren",()=>{
 const old={workspaceMinor:undefined},submitted=store(work(create(ME),YOU,"submit",{text:"x"})),blocked=store(work(ai(),ME,"block",{reason:"x"})),named=ai({completionMode:"human",reviewerId:PIA});
 const list=(rows,x)=>call(rows,body(ME,"list",{view:"active",...x})).body;
 assert.deepEqual(list([submitted,{...blocked,id:8},{...named,id:9}],old).tasks.map(t=>[t.id,t.completionMode,t.work]),[[9,"review",undefined]]);
 assert.equal(list([submitted,{...blocked,id:8}],{}).tasks.length,2);assert.equal(list([],{}).taskWorkspaceMinor,1);bad(detail(blocked,ME,old),404);
 const task=draft({assigneeType:"agent",assigneeId:"agent-a",completionMode:"review",reviewerId:""}),edit=x=>w(store(call([named],body(ME,"editV3",{id:7,revision:1,task,...x})))).reviewer;
 assert.equal(edit(old).id,PIA);assert.equal(edit({}),undefined);
});

test("Kalender: nächster Start, Prognose, Einmalig, Fälligkeit und Pause sind verschiedene Dinge",()=>{
 const daily={firstAt:day(-5),frequency:"daily",timeZone:"Europe/Berlin",paused:false},s=x=>JSON.stringify({...daily,...x});
 const rows=[{...ai({triggerType:"recurring",schedule:daily}),id:9},{...ai({triggerType:"recurring",schedule:{...daily,paused:true}}),id:8},{...ai({triggerType:"once",schedule:{...daily,frequency:"once",firstAt:day(2)}}),id:7},{...ai({dueAt:day(1)}),id:6},{...ai({triggerType:"manualRepeat"}),id:5},{...ai({triggerType:"recurring",schedule:daily}),id:4,status:"waiting"},{...create(YOU,{assigneeId:YOU,completionMode:"auto",reviewerId:"",triggerType:"recurring",schedule:{...daily,firstAt:day(-2.5)}}),id:3},{...ai(),id:2,status:"done",runHistory:JSON.stringify([{runId:RUN,startedAt:day(-1),finishedAt:day(-1)}])}];
 const read=(who,x={})=>call(rows,body(who,"calendar",{from:day(-4),to:day(4),...x})).body,kinds=(b,id)=>[...new Set(b.events.filter(e=>e.id===id).map(e=>e.kind))].sort().join(),b=read(ME,{history:true});
 assert.equal(kinds(b,9),"forecast,next");assert.equal(b.events.filter(e=>e.id===9&&e.kind==="next").length,1);assert.equal(b.events.filter(e=>e.id===9).length,4,"nur die Zukunft: Verpasstes holt eine KI-Serie nicht nach");
 assert.equal(kinds(b,8),"paused");assert.equal(kinds(b,7),"once");assert.equal(kinds(b,6),"due");assert.equal(kinds(b,5),"");assert.equal(kinds(b,4),"paused");assert.equal(kinds(b,3),"","fremde persönliche Aufgabe");assert.equal(kinds(b,2),"run");
 assert.equal(read(YOU).events.filter(e=>e.kind==="next"&&Date.parse(e.at)<Date.now()).length,3,"offene Termine eines Menschen bleiben an ihrem Tag");
 assert.equal(kinds(read(ME),2),"");assert.ok(!("nextRunAt" in b.events[0]));assert.ok(b.tasks.every(t=>t.result===""));
 assert.throws(()=>read(ME,{to:day(120)}),/93 Tage/);assert.throws(()=>call(rows,body(ME,"calendar",{from:day(0),to:day(1)},"agent")));
 // Sommerzeit: 9 Uhr bleibt 9 Uhr.
 const dst={...ai(),id:1,triggerType:"recurring",scheduleRule:s({firstAt:"2026-03-01T08:00:00.000Z",frequency:"weekly"}),nextRunAt:null};
 const at=call([dst],body(ME,"calendar",{from:"2027-03-20T00:00:00.000Z",to:"2027-04-06T00:00:00.000Z"})).body.events.map(e=>e.at.slice(11,16));assert.deepEqual(at,["08:00","07:00","07:00"]);
});

test("Dateien: nur Beteiligte, dauerhaft im eigenen Bereich der Aufgabe",()=>{
 const file={id:RUN,name:"plan.pdf",mimeType:"application/pdf",size:12};let r=create(ME);
 bad(work(r,X,"attach",{file}),409);bad(work({...r,teamContextId:"default"},ME,"attach",{file:{...file,id:"x"}}),400);
 r=store(work(r,PIA,"attach",{file}));bad(work(r,PIA,"detach",{item:RUN}),403);assert.equal(detail(r,YOU).body.task.work.files[0].name,"plan.pdf");assert.equal(w(store(work(r,YOU,"detach",{item:RUN}))).files.length,0);
 const portal=wf("smart-files-portal-api"),check=(q,bin)=>new Function("$input",portal.nodes.find(n=>n.name==="Validate File Request").parameters.jsCode)({first:()=>({json:{body:bin?{payload:JSON.stringify(q)}:q},binary:bin?{data:{}}:undefined})})[0].json;
 assert.deepEqual(check({version:1,operation:"resolve",taskId:7,assetId:RUN}),{operation:"resolve",ownerId:"task:7",scopeId:"task:7",assetId:RUN});assert.equal(check({version:1,operation:"register",taskId:7,requestId:RUN},true).scopeId,"task:7");
 assert.throws(()=>check({version:1,operation:"resolve",taskId:7,assetId:RUN,ownerId:ME}));assert.throws(()=>check({version:1,operation:"remove",ownerId:ME,teamId:"global",agentId:"agent-a",sessionId:"a".repeat(40),assetId:RUN}));
 const core=wf("smart-files").nodes.find(n=>n.name==="Validate Input").parameters.jsCode;assert.match(core,/ttlDays:taskScope\?j\.taskTtlDays:j\.ttlDays/);assert.match(core,/j\.operation==='remove'&&!taskScope/);
 const route=read("app/api/workforce/tasks/files/route.ts");assert.match(route,/task\.work\?\.files\.find\(f=>f\.id===fileId\)/);assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);
});

test("Der gemeinsame Block ist in allen Knoten gleich, die Aufgaben ausgeben",()=>{
 const block=n=>{const s=api.nodes.find(x=>x.name===n).parameters.jsCode,i=s.indexOf("// Aufgaben für Menschen: gemeinsame Regeln");assert.ok(i>=0,n);const j=s.indexOf("const projectTask=",i);return s.slice(i,s.indexOf("};};",j));};
 for(const n of ["Format Created","Format Updated","Prepare Launch","Prepare Team State","Format Team Update"])assert.equal(block(n),block("Prepare Action"),n);
});

const u=f=>JSON.stringify(new URL("../src/lib/"+f,import.meta.url).href);
const ts=code=>{const r=spawnSync(process.execPath,["--experimental-strip-types","--input-type=module","-e",'import assert from "node:assert/strict";\n'+code],{encoding:"utf8",env:{...process.env,TZ:"Europe/Berlin"}});assert.equal(r.status,0,r.stderr);};
test("Portal: Entscheidungen und Blockaden zählen nur für den, der handeln muss; Rechte werden gegengeprüft",()=>ts(`
import {matchesTaskScope as s,validTaskProjection as v,canReadTask as see,canActOnTask as act} from ${u("task-access-policy.ts")};
const t=x=>({assigneeType:"agent",assigneeId:"agent-a",teamContextId:"",status:"review",mine:true,canReview:true,reviewing:false,completionMode:"review",work:null,...x});
assert.ok(s(t({}),"decisions"));assert.ok(!s(t({mine:false}),"decisions"),"Verwaltungsrecht ist keine eigene Entscheidung");
assert.ok(!s(t({completionMode:"human"}),"decisions")&&s(t({completionMode:"human",mine:false,reviewing:true}),"decisions"));
assert.ok(!s(t({status:"agentReview"}),"decisions"));assert.ok(s(t({status:"running"}),"decisions",true)&&!s(t({status:"running"}),"decisions",false));
assert.ok(s(t({status:"blocked",mine:false,work:{block:{mine:true}}}),"blocked")&&!s(t({status:"waiting"}),"blocked")&&!s(t({status:"uncertain"}),"blocked"));
const me={personId:"p",role:"user",teamIds:[]},row={assigneeType:"agent",assigneeId:"a",teamContextId:"",status:"review",mine:false,canManage:false,canDelete:false,reviewing:true,canReview:true,completionMode:"human",reviewerId:"p"};
assert.ok(v(me,row));assert.ok(!v(me,{...row,reviewerId:"q"}));assert.ok(!v(me,{...row,reviewing:false,canReview:false}));assert.ok(!v(me,{...row,canManage:true}));
assert.ok(v(me,{...row,assigneeType:"human",assigned:false,canWork:false,reviewing:false,canReview:false,completionMode:"auto",status:"blocked",work:{block:{mine:true}}}));
const r={createdBy:"o",assigneeType:"agent",assigneeId:"a",teamContextId:"",status:"review",personReviewerId:"p"};assert.ok(see(me,r)&&act(me,r,"complete")&&!act(me,r,"cancel")&&!act(me,{...r,status:"open"},"complete"));
assert.ok(!see(me,{...r,assigneeType:"workflow"}));assert.ok(act(me,{...r,personReviewerId:"",resolverId:"p",status:"blocked"},"work")&&!see(me,{...r,personReviewerId:"",resolverId:"p",status:"open"}));`));

test("Portal: Abnahme und Blockade melden nur der benannten Person, jede Einreichung neu",()=>ts(`
import {reviewMessages as m,taskMessages} from ${u("approval-policy.ts")};
const r=x=>({id:4,title:"T",status:"review",reviewing:true,canReview:true,ownerName:"O",lastRunAt:null,updatedAt:"2026-12-23T08:00:00.000Z",work:{assigneeName:"Bo",submittedAt:"2026-12-23T07:00:00.000Z",block:null},...x});
const [a]=m([r({})],()=>"");assert.equal(a.label,"Abnahme");assert.match(a.context,/^Bo · /);assert.notEqual(a.id,m([r({work:{...r({}).work,submittedAt:"2026-12-23T09:00:00.000Z"}})],()=>"")[0].id);
assert.deepEqual(m([r({reviewing:false}),r({status:"open"}),r({status:"blocked",reviewing:false,work:{block:{mine:false,reason:"x",by:"B",at:null}}})],()=>""),[]);
assert.match(m([r({status:"blocked",reviewing:false,work:{block:{mine:true,reason:"Budget",by:"Bo",at:null}}})],()=>"")[0].context,/Bo wartet auf dich: Budget/);
const o={id:4,title:"T",status:"review",mine:true,canManage:true,updatedAt:"2026-12-23T08:00:00.000Z",assignee:"KI"};assert.equal(taskMessages([o]).length,1);assert.equal(taskMessages([{...o,delegated:true}]).length,0);`));

test("Portal: Kalendertage, Blättern, vorbelegter Start und Zeitraumgrenze",()=>ts(`
import {calendarDays as d,calendarRange,shiftCalendar,calendarTitle,dayKey,suggestedStart,calendarEntries} from ${u("task-calendar.ts")};
import {parseCalendarRange,parseTaskDraft,parseTaskWork} from ${u("task-contract.ts")};
const dec=new Date(2026,11,24,15),m=d("month",dec);assert.equal(m.length%7,0);assert.equal(dayKey(m[0]),"2026-11-30");assert.equal(dayKey(m.at(-1)),"2027-01-03");
assert.equal(dayKey(d("week",dec)[0]),"2026-12-21");assert.equal(dayKey(d("agenda",dec)[0]),"2026-12-24");assert.equal(calendarTitle("week",new Date(2026,11,28)),"28. Dez. – 3. Jan. 2027");
assert.equal(dayKey(shiftCalendar("month",new Date(2026,0,31),1)),"2026-02-01");for(const a of [dec,new Date(2027,2,15),new Date(2027,9,20)])parseCalendarRange(calendarRange("month",a));
assert.throws(()=>parseCalendarRange({from:"2026-01-01",to:"2026-06-01"}));
assert.equal(new Date(suggestedStart("2026-12-29",dec)).getHours(),9);assert.equal(new Date(suggestedStart("2026-12-24",dec)).getHours(),16);assert.equal(suggestedStart("2026-12-20",dec),null);
const T=new Map([[1,{id:1}]]),e=(kind,at)=>({id:1,kind,at}),list=calendarEntries([e("next","2026-12-24T07:00:00Z"),e("due","2026-12-24T11:00:00Z"),e("paused","2026-12-24T06:00:00Z"),{...e("next","2026-12-24T07:00:00Z"),id:2}],T,{starts:true,due:true,paused:false,runs:false}).get("2026-12-24");assert.deepEqual(list.map(x=>x.kind),["due","next"]);
const P="portal:"+"a".repeat(40),Q="portal:"+"b".repeat(40),b={title:"T",tags:[],assigneeType:"human",assigneeId:P,priority:"normal",completionMode:"human",reviewerId:Q};assert.equal(parseTaskDraft(b).reviewerId,Q);assert.throws(()=>parseTaskDraft({...b,reviewerId:P}));assert.throws(()=>parseTaskDraft({...b,assigneeType:"workflow",assigneeId:"wf-1"}));
assert.throws(()=>parseTaskWork({op:"attach"}));assert.throws(()=>parseTaskWork({op:"reject"}));assert.deepEqual(parseTaskWork({op:"block",reason:"x",resolverId:Q}),{op:"block",reason:"x",resolverId:Q});`));

test("Portal: Namen von Prüfer und Löser kommen aus dem Benutzerverzeichnis, nie aus der Anfrage",()=>{
 const route=read("app/api/workforce/tasks/route.ts");assert.match(route,/payload\.reviewerName=person\.name/);assert.match(route,/payload\.resolverName=person\.name/);assert.doesNotMatch(route,/body\.(reviewerName|resolverName|workspaceMinor)/);
 const css=read("components/task-calendar.css");assert.match(css,/max-width:700px/);assert.doesNotMatch(css,/#[0-9a-f]{3,8}\b/i);
});

test("Jede gespeicherte Aufgabe lässt sich unverändert bearbeiten: Vorlage → Portal → Entwurf",()=>{
 const rows=[ai(),ai({triggerType:"recurring",schedule:{firstAt:day(1),frequency:"weekly",timeZone:"Europe/Berlin",paused:false}}),create(ME,{assigneeId:YOU,completionMode:"auto",reviewerId:"",checklist:[{text:"Punkt",done:false}]})].map(r=>detail(r,ME).body.task);
 assert.ok(rows.every(t=>t.work),"auch KI-Aufträge tragen einen Arbeitsstand");
 ts(`import {parseTaskRow,parseTaskDraft,draftOf} from ${JSON.stringify(new URL("../src/lib/task-contract.ts",import.meta.url).href)};
for(const r of ${JSON.stringify(rows)}){const t=parseTaskRow(r,false,true),d=parseTaskDraft(JSON.parse(JSON.stringify(draftOf(t))));assert.equal(d.checklist!==undefined,t.assigneeType==="human");}`);
});
