import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
// Ein Fenster zum Ansehen und Ändern: Jedes Feld speichert für sich, ohne fremde Änderungen, verpasste Termine oder Schritte im Verlauf zu verlieren.
process.env.TZ="Europe/Berlin";
const api=JSON.parse(readFileSync("n8n/workflows/tasks-api.json","utf8")),read=f=>readFileSync("src/"+f,"utf8"),items=v=>(Array.isArray(v)?v:[v]).map(json=>({json}));
function run(name,input,nodes={}){
 const wrap=v=>({all:()=>items(v),first:()=>items(v)[0],isExecuted:true});
 return new Function("$json","$input","$","$execution","$workflow",api.nodes.find(x=>x.name===name).parameters.jsCode)(items(input)[0]?.json,wrap(input),k=>k in nodes?wrap(nodes[k]):{isExecuted:false,all(){throw Error(k);},first(){throw Error(k);}},{id:"99"},{id:"wf"}).map(x=>x.json);
}
const ME="portal:"+"a".repeat(40),YOU="portal:"+"b".repeat(40),names={[ME]:["Ada","admin"],[YOU]:["Bo","user"]};
const call=(rows,who,action,x)=>{const b={action,workspaceVersion:2,workspaceMinor:1,userContext:{personId:who,displayName:names[who][0],role:names[who][1],type:"human",channel:"PortalChat"},taskAccess:{version:1,source:"portal",teamIds:[]},...x};return run("Prepare Action",rows,{"Task API":{body:b},Configuration:run("Configuration",{body:b},{"Task API":{body:b}})[0]})[0];};
const draft=x=>({title:"Belege",description:"",expectedOutcome:"",tags:[],assigneeType:"human",assigneeId:ME,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",completionMode:"auto",reviewerId:"",...x});
const store=p=>{assert.ok(p.row,JSON.stringify(p).slice(0,300));return {createdAt:"2026-12-01T08:00:00.000Z",updatedAt:"2026-12-01T08:00:00.000Z",id:7,...p.row};},W=r=>JSON.parse(r.work);
const create=(x,who=ME,extra={})=>store(call([],who,"createV3",{task:draft(x),...extra})),edit=(r,x,who=ME)=>store(call([r],who,"editV3",{id:7,revision:r.revision,task:draft(x)}));
const load=async f=>{const out=await build({entryPoints:["src/lib/"+f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));};

test("Verpasste Termine einer Serie überstehen jede Änderung, die nicht den Termin betrifft",()=>{
 const day=n=>new Date(Date.now()+n*864e5).toISOString(),serie={triggerType:"recurring",schedule:{firstAt:day(-20),frequency:"weekly",timeZone:"Europe/Berlin",paused:false}},r=create(serie),next=W(r).next;
 assert.ok(Date.parse(next)<Date.now());
 const a=edit(r,{...serie,priority:"high"}),b=edit(a,{...serie,priority:"high",tags:["Intern"]});
 assert.equal(W(b).next,next);assert.equal(b.nextRunAt,null,"kein Zeitplaner darf sie starten");
 // Neuer Rhythmus: Der Termin wird neu berechnet und liegt in der Zukunft.
 assert.ok(Date.parse(W(edit(b,{...serie,schedule:{...serie.schedule,frequency:"daily"}})).next)>Date.now());
 // Wechsel zur KI übernimmt keinen verstrichenen Termin als Start.
 const ai=edit(b,{...serie,assigneeType:"agent",assigneeId:"agent-pia",completionMode:"review"});assert.ok(Date.parse(ai.nextRunAt)>Date.now());
});

test("Verlauf nennt geänderte Felder und fasst kurz aufeinander folgende Änderungen derselben Person zusammen",()=>{
 const lines=r=>W(r).activity.map(x=>x.by+": "+x.text);let r=create({});
 r=edit(r,{priority:"high"});r=edit(r,{priority:"high",tags:["Intern"]});r=edit(r,{priority:"normal",tags:["Intern"],dueAt:"2026-12-29T11:00:00.000Z"});
 assert.deepEqual(lines(r),["Ada: Angelegt","Ada: Geändert: Priorität, Tags, Fälligkeit"]);
 assert.deepEqual(lines(edit(r,{tags:["Intern"],dueAt:"2026-12-29T11:00:00.000Z"})),lines(r),"ohne Änderung keine Zeile");
 const old=structuredClone(r),w=W(old);w.activity.at(-1).at=new Date(Date.now()-36e5).toISOString();old.work=JSON.stringify(w);
 assert.equal(W(edit(old,{title:"Neu"})).activity.length,3,"nach einer Pause eine neue Zeile");
 r=create({assigneeId:YOU},ME,{assigneeName:"Bo"});assert.equal(W(edit(r,{assigneeId:ME})).activity.at(-1).text,"Zugewiesen an Ada");
});

test("Eine Änderung trifft nur ihr Feld: fremde Änderungen bleiben, nur bei derselben Angabe entscheidet der Mensch",async()=>{
 const {applyChange:a,clashes:c,reverseChange:back}=await load("task-edit.ts"),list=[{id:"aaaa",text:"Eins",done:false},{id:"bbbb",text:"Zwei",done:false}],base={...draft({}),schedule:null,autonomy:null,checklist:list};
 const fresh={...base,priority:"high",description:"Von Bo",checklist:[{...list[0],done:true},list[1]]};
 const text={fields:{title:"Neu"}};assert.equal(c(base,fresh,text),false);assert.deepEqual([a(fresh,text).title,a(fresh,text).priority,a(fresh,text).checklist[0].done],["Neu","high",true]);
 assert.equal(c(base,fresh,{fields:{description:"Von mir"}}),true);assert.equal(c(base,fresh,{fields:{description:"Von Bo"}}),false,"gleiches Ergebnis ist kein Konflikt");
 // Checkliste und Tags gelten als einzelne Handgriffe, ein Häkchen anderer geht nie verloren.
 const op={check:{op:"text",id:"bbbb",text:"Zwei neu"}};assert.deepEqual(a(fresh,op).checklist.map(x=>[x.text,x.done]),[["Eins",true],["Zwei neu",false]]);
 assert.equal(c(base,{...base,checklist:[list[0]]},op),true,"Punkt inzwischen entfernt");assert.equal(c(base,fresh,{check:{op:"remove",ids:["aaaa"]}}),false);
 assert.deepEqual(a({...base,tags:["Bo"]},{addTags:["Vertrieb","bo"]}).tags,["Bo","Vertrieb"]);
 // Rücknahme betrifft genau diese Änderung.
 const undo=(x,ids)=>{const after=a(base,x),saved={...after,checklist:after.checklist.map((y,i)=>({id:y.id??"neu"+i,...y}))};return a({...saved,priority:"high"},back(base,saved,x));};
 for(const x of [text,op,{check:{op:"add",items:[{text:"Drei",done:false}]}},{check:{op:"remove",ids:["aaaa"]}},{addTags:["X"]}]){const u=undo(x);assert.deepEqual([u.title,u.tags,u.checklist,u.priority],[base.title,base.tags,base.checklist,"high"],JSON.stringify(x));}
});

test("Zeitsteuerung in Worten, mit Ankertag und verständlicher Sperre",async()=>{
 const e=await load("task-edit.ts"),s={firstAt:"2026-12-28T07:00:00.000Z",frequency:"weekly",timeZone:"Europe/Berlin",paused:false},now=new Date("2026-12-25T12:00:00Z");
 assert.equal(e.scheduleText(s,now),"Jede Woche Mo, 08:00");assert.equal(e.scheduleText(e.toggleWeekday(s,4),now),"Jede Woche Mo, Do, 08:00");assert.equal(e.toggleWeekday(s,1),s,"der Tag des ersten Starts gehört dazu");
 assert.equal(e.scheduleText({...s,frequency:"monthlyWeekday",interval:2,paused:true},now),"Alle 2 Monate am 4. Mo, 08:00 (pausiert)");assert.equal(e.scheduleText({...s,frequency:"once"},now),"28. Dez., 08:00");
 assert.match(e.scheduleProblem({...s,frequency:"once"},false,Date.parse("2027-01-01T00:00:00Z")),/Zukunft/);assert.equal(e.scheduleProblem({...s,frequency:"once"},true,Date.parse("2027-01-01T00:00:00Z")),"");assert.match(e.scheduleProblem({...s,interval:0},false),/365/);
 assert.equal(e.startText({assigneeType:"human",triggerType:"manual",schedule:null}),"Sofort im To-do");
});

test("Vor dem Zuweisen steht, was sich dadurch ändert; fremde Aufträge mit Zeitplan fragen vorher",async()=>{
 const {assignmentEffects:fx,takesOverStarts}=await load("task-edit.ts"),{handoverDraft}=await load("task-handover.ts"),serie={firstAt:"2027-01-04T07:00:00.000Z",frequency:"weekly",timeZone:"Europe/Berlin",paused:false};
 const T=x=>({...draft({}),schedule:null,autonomy:null,id:1,revision:2,mine:true,status:"open",work:{checklist:[],returned:null},...x}),ai=T({assigneeType:"agent",assigneeId:"pia",completionMode:"human",reviewerId:YOU,status:"waiting",triggerType:"recurring",schedule:serie,work:{checklist:[],returned:{reason:"Kürzer"}}});
 const flow=handoverDraft(ai,{type:"workflow",id:"wf-1"},[]);assert.deepEqual([flow.completionMode,flow.reviewerId,flow.autonomy],["review","",null],"ein Workflow kennt keine Person als Prüfer");
 const e=fx(ai,handoverDraft(ai,{type:"agent",id:"marc"},[]));assert.deepEqual([e.status,e.paused,e.dropsReply,e.schedule],["Offen",true,true,"Jede Woche Mo, 08:00 (pausiert)"]);
 const back=T({status:"backlog"});assert.equal(fx(back,handoverDraft(back,{type:"human",id:YOU},[])).status,"Backlog");
 assert.equal(takesOverStarts({mine:false,assigneeType:"agent",schedule:serie}),true);for(const x of [{mine:true,assigneeType:"agent",schedule:serie},{mine:false,assigneeType:"agent",schedule:null},{mine:false,assigneeType:"human",schedule:serie}])assert.equal(takesOverStarts(x),false);
 const win=read("components/task-window.tsx");assert.match(win,/ctx\.access&&takesOverStarts\(task\)&&!agreed\.current/);
});

test("Fenster: nichts geht still verloren und es gibt nur noch eine Ansicht",()=>{
 const ws=read("components/task-workspace.tsx"),win=read("components/task-window.tsx"),fields=read("components/task-fields.tsx"),human=read("components/task-human.tsx");
 assert.doesNotMatch(ws+win+human,/AUFGABEN-STUDIO|Aufgabe bearbeiten|task-editor-form/);
 // Der Reihe nach, bei neuerem Stand erneut lesen, nie blind überschreiben.
 assert.match(ws,/saveChange=[^\n]*queued\(/);assert.match(ws,/if\(clashes\(base,draftOf\(now\),change\)\)return/);assert.match(ws,/e\.status===409&&i<2/);
 // Schließen wartet auf das Speichern; Ungespeichertes fragt nach.
 assert.match(win,/if\(!closing\|\|saving\)return;/);assert.match(win,/setStep\("discard"\)/);assert.match(win,/Erneut versuchen/);
 assert.match(fields,/if\(document\.activeElement!==el\.current\)done\(\)/);
 // Rückfragen stehen im Fenster statt als zweites Fenster darüber.
 assert.match(ws,/!dialogOpen&&taskWork\.dialog/);assert.match(human,/if\(inline\)return <section className="tw-step"/);
 assert.match(read("components/task-window.css"),/@media\(max-width:700px\)[\s\S]*\.tw-panel\{inset:auto 0 0!important/);
});
test("Nach einem gelungenen Schritt schließt das Fenster auf dem Weg von ×; Kommentar, Haken und das Lösen einer KI-Blockade lassen es offen",()=>{
 const ws=readFileSync("src/components/task-workspace.tsx","utf8"),win=readFileSync("src/components/task-window.tsx","utf8"),fields=readFileSync("src/components/task-fields.tsx","utf8");
 const leaves=new Function("return "+ws.match(/const leaves=(.*);/)[1].replace(/:Task(WorkOp)?/g,""))(),ai={assigneeType:"agent"},me={assigneeType:"human"};
 for(const op of ["comment","check","seen"])assert.equal(leaves(me,op),false,op);for(const op of ["start","finish","submit","accept","reject","block","resolve","shelve"])assert.equal(leaves(me,op),true,op);
 assert.equal(leaves(ai,"resolve"),false);assert.equal(leaves(ai,"reject"),true);
 // Der Weg über setClosing wartet auf laufendes Speichern und fragt bei Ungespeichertem nach.
 assert.match(win,/left\.current=p\.leaving;setClosing\(true\)/);assert.match(fields,/e\.key==="Enter"&&\(line\|\|e\.metaKey\|\|e\.ctrlKey\)&&!e\.nativeEvent\.isComposing\)\{e\.preventDefault\(\);el\.current\?\.blur\(\);\}/);
});
test("Neue Aufgabe gehört zuerst dem Anlegenden; der Wechsel zu KI setzt deren Vorgaben",async()=>{
 const src=f=>readFileSync("src/components/"+f,"utf8"),{transform}=await import("esbuild"),js=async(code,params,body)=>new Function(...params,(await transform(code,{loader:"ts"})).code+body);
 const line=(f,start,end)=>{const s=src(f),i=s.indexOf(start);assert.ok(i>=0,start);return s.slice(i,s.indexOf(end,i)+end.length);};
 const empty=line("task-workspace.tsx","const emptyDraft=","autonomy:null});"),create=line("task-workspace.tsx","const draft:TaskDraft={...emptyDraft()","})};");
 const make=await js(empty+create,["self","status","automationAvailable"],"return draft;"),{assignNew}=await load("task-handover.ts");
 const d=make({id:ME},"active",true);assert.deepEqual([d.assigneeType,d.assigneeId,d.completionMode,d.checklist,d.backlog],["human",ME,"auto",[],undefined]);
 assert.equal(make({id:ME},"backlog",true).backlog,true);assert.equal(make(undefined,"active",true).assigneeId,"","ohne Verzeichnis bleibt die Wahl offen");
 const pia={type:"agent",id:"pia"},teams=[{id:"t1",agentIds:["pia"]}],ai=assignNew({...d,backlog:true},pia,teams,true);
 assert.deepEqual([ai.assigneeType,ai.teamContextId,ai.completionMode,ai.backlog],["agent","t1","auto",undefined]);
 assert.equal(assignNew(d,pia,teams,false).completionMode,"review","ohne automatischen Abschluss nimmt der Auftraggeber ab");
});

test("Gegenprüfung des Plans: nur bei Teamaufgaben, nur aus dem Portal, bleibt beim Bearbeiten und geht an den Sprint",async()=>{
 const T="6c3796f3-b483-4d04-b834-162144dde437",team={assigneeType:"team",assigneeId:T,completionMode:"review"},P=r=>call([r],ME,"detail",{id:7}).body.task;
 let r=create({...team,planCheck:"on"});assert.equal(W(r).planCheck,"on");assert.equal(P(r).planCheck,"on");
 r=edit(r,{...team,title:"Neu"});assert.equal(W(r).planCheck,"on","ohne Angabe bleibt die Einstellung");
 const {parseTaskDraft,parseTaskRow,draftOf}=await load("task-contract.ts");
 assert.equal(parseTaskDraft(draft({...team,schedule:null,autonomy:null,planCheck:"off"})).planCheck,"off");assert.throws(()=>parseTaskDraft(draft({...team,schedule:null,autonomy:null,planCheck:"x"})));
 assert.equal(parseTaskDraft(draft({schedule:null,autonomy:null,planCheck:"on"})).planCheck,undefined,"nur Teams");
 if(parseTaskRow)assert.equal(draftOf(parseTaskRow(P(r),true,true)).planCheck,"on");
 assert.equal(call([r],ME,"editV3",{id:7,revision:r.revision,task:draft({...team,planCheck:"immer"})}).status,400);
 assert.equal(P(edit(r,{...team,planCheck:"auto"})).planCheck,"auto");
 const agent=edit(r,{assigneeType:"agent",assigneeId:"agent-pia",completionMode:"review"});assert.equal(agent.work.includes("planCheck"),false);assert.equal(P(agent).planCheck,undefined);
 assert.equal(call([],ME,"list",{}).body.taskPlanCheckAvailable,true);
});
