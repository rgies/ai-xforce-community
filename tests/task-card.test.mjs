import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const bundle=async entry=>{const r=await build({entryPoints:[entry],bundle:true,write:false,format:"esm",platform:"node",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(r.outputFiles[0].text).toString("base64"));};
const {cardFocus,moveHint,taskLink,textLinks}=await bundle("src/lib/task-card.ts"),{handoverCard}=await bundle("src/lib/task-handover.ts"),{taskMoves}=await bundle("src/lib/task-board.ts");
const work=(x={})=>({assigneeName:"Robert",assignedBy:"",due:true,missed:0,notice:null,block:null,reviewerName:"",returned:null,total:0,done:0,fileCount:0,comments:0,files:[],checklist:[],activity:[],...x});
const human=(x={})=>({id:1,revision:1,title:"Aufgabe",assigneeType:"human",assigneeId:"p",status:"open",completionMode:"auto",triggerType:"manual",schedule:null,ownerName:"Robert",mine:true,canManage:true,canWork:true,assigned:true,reviewing:false,canReview:false,work:work(),...x});
const agent=(x={})=>human({assigneeType:"agent",assigned:false,canWork:false,completionMode:"review",...x});
const focus=(t,x={})=>cardFocus(t,{name:"Pia",...x});
const sprint=(x={})=>({orderId:"o",status:"running",planning:false,pending:false,plan:false,done:3,total:7,approach:"plan",...x});

test("Hinweise der Schnellaktionen sagen genau, wohin die Karte wandert oder was startet",()=>{
 assert.equal(focus(human()).action.hint,"Zu In Arbeit verschieben");
 assert.equal(focus(human({status:"inProgress"})).action.hint,"Nach Erledigt verschieben");
 assert.equal(focus(human({status:"inProgress",work:work({total:3,done:1})})).action.hint,"Nach Erledigt verschieben (2 Punkte noch offen)");
 assert.equal(focus(human({status:"inProgress",triggerType:"recurring",schedule:{}})).action.hint,"Termin erledigen, die Serie läuft weiter");
 assert.equal(focus(human({status:"inProgress",completionMode:"human"})).action.hint,"Ergebnis eintragen und nach Freigabe / Abnahme verschieben");
 assert.equal(focus(human({status:"blocked",work:work({block:{reason:"x",resolver:"",from:"inProgress",mine:false}})})).action.hint,"Blockade lösen und zu In Arbeit verschieben");
 assert.equal(focus(human({status:"backlog"})).action.hint,"Zu To-do verschieben");
 assert.equal(focus(agent()).action.hint,"KI-Auftrag an Pia starten");
 assert.equal(focus(agent({assigneeType:"team"}),{name:"Marketing"}).action.hint,"Auftrag an Team Marketing starten");
 assert.equal(focus(agent({assigneeType:"workflow"})).action.hint,"Workflow jetzt starten");
 const stuck={status:"blocked",work:work({block:{reason:"x",resolver:"",from:"open",mine:false}})};
 assert.equal(focus(agent(stuck)).action.hint,"Antwort geben, Blockade lösen und zu To-do verschieben");
 assert.equal(focus(agent({...stuck,triggerType:"recurring",schedule:{paused:false}})).action.hint,"Antwort geben, Blockade lösen, der Zeitplan läuft weiter");
 assert.equal(focus(agent({work:work({returned:{reason:"Preis ist 2.400 €",by:"Anna"}})})).note.text,"Antwort für den nächsten Start: Preis ist 2.400 €");
 // Jeder Schritt, der eine Karte bewegt, nennt sein Ziel.
 for(const status of ["open","inProgress","blocked","backlog"])for(const m of taskMoves(human({status})).filter(m=>["start","finish","submit","resolve","promote"].includes(m.op)))assert.match(moveHint(human({status}),m),/verschieben/);
});

test("Der Ring läuft nur, solange wirklich KI arbeitet",()=>{
 assert.equal(focus(human({status:"inProgress"})).ring,null);
 assert.deepEqual([focus(agent({status:"running"})).ring,focus(agent({status:"running"})).state],["run","arbeitet gerade"]);
 assert.equal(focus(agent({status:"running"})).action.does,"details");
 assert.equal(focus(agent({status:"reviewing"})).ring,"run");
 const team=x=>focus(agent({assigneeType:"team",status:"running",...x?.task}),{sprint:sprint(x?.sprint),sprintPage:true});
 assert.deepEqual([team().ring,team().state,team().action.does],["run","Sprint läuft","sprint"]);
 for(const s of [{status:"stopped"},{pending:true}])assert.equal(team({sprint:s}).ring,null);
 for(const status of ["open","waiting","uncertain","review","approval","agentReview","blocked","done"])assert.equal(focus(agent({status})).ring,null);
});

test("Orange nur für die Person, die wirklich entscheidet; der Knopf öffnet, er entscheidet nicht",()=>{
 const mine=focus(agent({status:"review",canReview:true}));
 assert.deepEqual([mine.tone,mine.cta.label,mine.cta.does,mine.action],["ask","Ergebnis prüfen","details",null]);
 assert.equal(focus(human({status:"review",canReview:true,reviewing:true,completionMode:"human",assigned:false})).cta.does,"accept");
 const admin=focus(agent({status:"review",canReview:true,mine:false,ownerName:"Anna"}));
 assert.deepEqual([admin.tone,admin.cta,admin.note.text],[null,null,"Abnahme: Anna"]);
 assert.equal(focus(agent({status:"approval"})).cta.label,"Plan prüfen");
 assert.deepEqual([focus(agent({status:"approval",mine:false,ownerName:"Anna"})).tone,focus(agent({status:"approval",mine:false,ownerName:"Anna"})).note.text],[null,"Planfreigabe: Anna"]);
 const plan=focus(agent({assigneeType:"team",status:"running"}),{sprint:sprint({pending:true,plan:true}),sprintPage:true});
 assert.deepEqual([plan.tone,plan.cta.label,plan.cta.does],["ask","Plan prüfen","sprint"]);
});

test("Ohne Recht keine Schnellaktion, nach Zeitplan kein Startknopf, Störungen stehen auf der Karte",()=>{
 assert.equal(focus(human({canWork:false,canManage:false})).action,null);
 assert.equal(focus(agent({canManage:false})).action,null);
 assert.equal(focus(agent({triggerType:"recurring",schedule:{paused:false}})).action,null);
 assert.equal(focus(agent({triggerType:"manualRepeat"})).action.does,"launch");
 assert.equal(focus(human({status:"done"})).action,null);
 const blocked=focus(agent({status:"blocked",work:work({block:{reason:"Daten fehlen",resolver:"Anna",from:"open",mine:true}})}));
 assert.deepEqual([blocked.tone,blocked.note.text],["bad","Daten fehlen. Wartet auf dich."]);
 const back=focus(agent({status:"waiting",work:work({returned:{reason:"Quelle fehlt",by:"Anna"}})}));
 assert.deepEqual([back.tone,back.note.text,back.action.does],[null,"Zurückgegeben von Anna: Quelle fehlt","launch"]);
 assert.equal(focus(agent({status:"uncertain"})).tone,"bad");
});

test("Während der fünf Sekunden bleibt die Karte liegen und bietet nur Rückgängig an",()=>{
 const to={type:"agent",id:"pia",name:"Pia"},t=human({status:"inProgress"});
 assert.equal(handoverCard(t,to,"wait").status,"inProgress");assert.equal(handoverCard(t,to,"send").status,"running");
 assert.equal(handoverCard(human({triggerType:"once",schedule:{firstAt:"2020-01-01T08:00:00.000Z"}}),to,"wait").triggerType,"manual");
 const f=focus(t,{handover:{phase:"wait",to}});assert.deepEqual([f.ring,f.state,f.action,f.cta],["count","Startet gleich",null,null]);
 assert.equal(focus(t,{handover:{phase:"send",to:{type:"human"}}}).ring,null);
});

test("Board und Kartenansicht nutzen dieselbe Karte; am Handy steht jeder Schritt im Menü",()=>{
 const read=f=>readFileSync("src/components/"+f,"utf8"),css=read("task-focus-card.css");
 for(const f of ["task-board.tsx","task-workspace.tsx"])assert.match(read(f),/<FocusCard /);
 assert.match(read("task-focus-card.tsx"),/aria-label=\{label\}/);assert.match(css,/@media\(max-width:700px\)\{\s*\.focus-card\{--fc-size:44px/);assert.match(css,/overscroll-behavior:contain/);
});

test("Der kopierte Link ist genau der Direktlink, den die Aufgabenseite öffnet",async()=>{
 const read=f=>readFileSync("src/"+f,"utf8"),url=new URL(taskLink(44,"https://portal.example"));
 assert.equal(url.href,"https://portal.example/dashboard/tasks?task=44");
 const rule=read("app/dashboard/tasks/page.tsx").match(/&&\/(.+?)\/\.test\(params\.task\)/);assert.match(url.searchParams.get("task"),new RegExp(rule[1]));
 // Im Fenster und in beiden Kartenmenüs, auch bei reinen Leserechten.
 assert.match(read("components/task-window.tsx"),/\{task&&<TaskLinkButton /);for(const f of ["task-human.tsx","task-workspace.tsx"])assert.match(read("components/"+f),/<TaskLinkButton id=\{task\.id\}/);
});

test("Adressen in Aufgabentexten werden zu Links mit ehrlichem Ziel; Aufgaben dieses Portals öffnen im Fenster",()=>{
 const home="https://portal.example",of=t=>textLinks(t,home);
 assert.deepEqual(of("Kein Link, auch nicht javascript:alert(1), ftp://x.example oder http://"),[]);
 assert.deepEqual(of("Zum Masterplan: "+taskLink(53,home)),[{href:taskLink(53,home),label:"Aufgabe 53",task:53}]);
 // Satzzeichen und Klammern gehören zum Satz, Klammern in der Adresse bleiben.
 assert.deepEqual(of("Siehe (https://docs.example/a/edit). Oder „https://docs.example/b“, [Titel](https://docs.example/c) und https://docs.example/d_(e).").map(x=>x.href),["a/edit","b","c","d_(e)"].map(x=>"https://docs.example/"+x));
 assert.equal(of("https://docs.example/a\nhttps://docs.example/a").length,1);
 // Fremde Portale, andere Seiten und ungültige Nummern sind gewöhnliche Links; die Beschriftung nennt den wirklichen Host.
 for(const t of [taskLink(53,"https://fremd.example"),home+"/dashboard/chat?task=53",home+"/dashboard/tasks?task=abc",home+"/dashboard/tasks?task=0"])assert.equal(of(t)[0].task,undefined);
 assert.equal(of("https://portal.example@boese.example/x")[0].label,"boese.example/x");
 assert.equal(of("https://www.docs.example/")[0].label,"docs.example");
});

test("Ein Aufgabenlink wartet wie × auf offene Felder und öffnet über dieselbe Rechteprüfung wie der Direktlink",()=>{
 const read=f=>readFileSync("src/components/"+f,"utf8"),win=read("task-window.tsx"),space=read("task-workspace.tsx");
 assert.match(win,/\{!fresh&&<TaskTextLinks text=\{v\} onTask=\{close\}\/>\}/);
 assert.match(win,/if\(!closing\|\|saving\)return;.+setStep\("discard"\);return;\}leaveTo\(\);/);
 assert.match(win,/target\.current=0;left\.current=p\.leaving;/);
 assert.match(space,/void openLinked\(id\);\n \},\[loaded,openLinked\]\)/);assert.match(space,/onOpenTask=\{id=>void queued\(\(\)=>openLinked\(id\)\)\}/);
 assert.match(read("task-link.tsx"),/target="_blank" rel="noopener noreferrer"/);
 assert.match(read("task-link.tsx"),/className="tw-links"[^>]+onMouseDown=\{e=>e\.preventDefault\(\)/,"ein Klick aus dem offenen Textfeld trifft");
});
