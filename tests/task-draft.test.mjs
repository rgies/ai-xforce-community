import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>{const out=await build({entryPoints:["src/lib/"+f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));};
const wf=JSON.parse(readFileSync("n8n/workflows/task-draft.json","utf8")),node=n=>wf.nodes.find(x=>x.name===n),read=f=>readFileSync(f,"utf8");
const ME="portal:"+"a".repeat(40),ANNA="portal:"+"b".repeat(40),TEAM="aa7ee763-6438-46ab-87e9-67ea4146df0a",L=await load("task-draft.ts");
const cfg=Object.fromEntries(node("Configuration").parameters.assignments.assignments.map(a=>[a.name,a.value]));
/** Führt die Code-Knoten der Vorlage mit gegebenen Vorgängern aus. */
const code=(name,json,prev={})=>new Function("$","$json","$input","$execution",node(name).parameters.jsCode)(n=>({isExecuted:n in prev,first:()=>({json:[prev[n]].flat()[0]}),all:()=>[prev[n]??[]].flat().map(json=>({json}))}),json,{first:()=>({json})},{id:"7"});
const candidates={agents:[{id:"runtime-1"},{id:"legacyA"}],teams:[{id:TEAM}],people:[{id:ME,name:"Robert Test",self:true},{id:ANNA,name:"Anna Berg",self:false}]};
const body=(x={})=>({version:1,userContext:{personId:ME,role:"admin"},description:"Jeden Montag die Anfragen zusammenfassen",timeZone:"Europe/Berlin",tags:["Vertrieb"],kept:{},candidates,...x}),validate=b=>code("Validate Request",{...cfg,body:b})[0].json;
const rows=[{workflowId:"runtime-1",name:"Pia",profile:'{"jobTitle":"Assistenz","summary":"Betreut Anfragen"}',teamIds:JSON.stringify([TEAM])},{workflowId:"legacyA",name:"Rudi",profile:"{}",teamIds:"[]"}];
const context=(q,block=null)=>code("Prepare Draft Context",{}, {"Configuration":cfg,"Validate Request":q,"Check Usage Limit":{block},"Read Personnel":rows,"Read Teams":[{teamId:TEAM,name:"Marketing",mission:"Kampagnen"}]})[0].json;
const check=(q,out)=>code("Validate Draft",{output:[{content:[]},{content:[{text:typeof out==="string"?out:JSON.stringify(out)}]}]},{"Configuration":cfg,"Validate Request":q,"Prepare Draft Context":context(q)})[0].json;

test("Task Draft: Bereitschaft ohne Modellaufruf, sonst nur vollständig geprüfte Anfragen",()=>{
 assert.deepEqual(validate({version:1,check:true}),{ok:false,status:200,body:{version:1,ready:true}});
 assert.equal(validate(body()).ok,true);
 for(const x of [{x:1},{description:"kurz"},{timeZone:"Mond/Krater"},{userContext:{personId:"x",role:"admin"}},{candidates:{...candidates,people:[]}},{revision:"kürzer"},{tags:["a".repeat(41)]}])assert.equal(validate(body(x)).status,400,JSON.stringify(x));
});
test("Task Draft: Das Modell sieht Kurzkennungen, auch Benutzer sehen Runtime-Mitarbeiter ihrer Auswahl, ein Limit stoppt vorher",()=>{
 const c=context(validate(body())),p=JSON.parse(c.payload);assert.deepEqual(p.kiMitarbeiter.map(a=>[a.ref,a.name]),[["a1","Pia"],["a2","Rudi"]]);assert.deepEqual(p.menschen,[{ref:"ich",name:"Robert Test"},{ref:"p1",name:"Anna Berg"}]);
 assert.ok(!c.payload.includes("portal:")&&!c.payload.includes("runtime-1"),"keine Kennungen an das Modell");assert.deepEqual(p.kiTeams[0].mitglieder,["Pia"]);assert.equal(p.naechsteTage.split(", ").length,14);
 assert.deepEqual(JSON.parse(context(validate(body({userContext:{personId:ME,role:"user"}}))).payload).kiMitarbeiter.map(a=>a.name),["Pia","Rudi"]);
 const block={scope:"person",resetsAt:"2027-01-01T10:00:00Z"};assert.deepEqual(context(validate(body()),block),{ok:false,status:429,body:{version:1,error:"Verbrauchslimit erreicht.",block}});
});
test("Task Draft: Nur Vertragskonformes kommt durch; Erfundenes entfällt, nichts wird wiederholt",()=>{
 const q=validate(body()),full={title:"  Bericht  ",description:"Tu es",checklist:["A","A",""],who:"a1",named:false,reason:"Betreut Anfragen.",alternatives:["a2","a99","ich"],due:"2027-02-30",start:{frequency:"weekly",time:"",weekdays:["Mo"]},priority:"normal",tags:["vertrieb","Neu"],autonomy:5,completionMode:"auto"};
 const r=check(q,full);assert.equal(r.status,200);assert.deepEqual(r.body,{version:1,draft:{title:"Bericht",description:"Tu es",checklist:["A"],tags:["Vertrieb"],start:{frequency:"weekly",time:"08:00",interval:1,weekdays:[1]},assignee:{type:"agent",id:"runtime-1"}},named:false,reason:"Betreut Anfragen.",alternatives:[{type:"agent",id:"legacyA"}],askDue:false});
 assert.equal(check(q,{title:"X",who:"p1"}).body.draft.assignee,undefined,"andere Menschen nur bei Namensnennung");
 assert.deepEqual(check(validate(body({description:"Anna soll den Raum buchen"})),{title:"Raum",who:"p1",named:true}).body.draft.assignee,{type:"human",id:ANNA});
 for(const bad of ["kein json","[]",{description:"ohne Titel"}])assert.equal(check(q,bad).status,502);
 const kept=validate(body({kept:{title:"Mein Titel",assignee:{type:"human",id:ME}}}));assert.deepEqual(JSON.parse(context(kept).payload).schonFestgelegt,{title:"Mein Titel",who:"ich"});assert.deepEqual(check(kept,full).body.draft.title,undefined);assert.equal(check(kept,full).body.draft.assignee,undefined);
 const revise=validate(body({revision:"ohne Frist, normal",previous:{title:"T",due:"2027-01-08",priority:"high"}}));assert.deepEqual(check(revise,{due:"",priority:"normal",start:{frequency:"none"}}).body.draft,{due:"",priority:"normal",start:{frequency:"none"}});
});
test("Task Draft: ein Modellaufruf der Klasse „fast“, Verbrauch auf die Person, kein Schreibzugriff auf Aufgaben",()=>{
 const g=wf.nodes.filter(n=>n.type.endsWith("langchain.openAi"));assert.equal(g.length,1);assert.match(g[0].parameters.modelId.value,/classKey === 'fast'/);assert.equal(g[0].parameters.simplify,false);assert.equal(g[0].retryOnFail,undefined);
 const used=code("Collect Draft Usage",{},{"Generate Draft":{model:"m",usage:{input_tokens:900,output_tokens:100}},"Validate Request":{personId:ME}});assert.deepEqual(JSON.parse(used[0].json.call).tokens,1000);assert.equal(JSON.parse(used[0].json.call).personId,ME);assert.deepEqual(code("Collect Draft Usage",{},{}),[]);
 assert.ok(wf.nodes.filter(n=>n.type.endsWith("dataTable")).every(n=>n.parameters.operation==="get"));assert.ok(!JSON.stringify(wf).includes("{{WORKFLOW:Tasks API}}"));
});

const blank={title:"",description:"",expectedOutcome:"",tags:[],assigneeType:"human",assigneeId:ME,teamContextId:"",priority:"normal",dueAt:null,triggerType:"manual",schedule:null,completionMode:"auto",reviewerId:"",autonomy:null,checklist:[]};
const ctx={teams:[{id:TEAM,name:"Marketing",agentIds:["runtime-1","legacyA"]}],automation:true,extended:true,checklists:true,timeZone:"Europe/Berlin",skip:[],whole:true,now:Date.parse("2026-12-25T21:00:00Z")};
test("Entwurf übernehmen: KI-Ergebnisse nimmt der Mensch ab, eigene Eingaben bleiben, der erste Termin wird berechnet",()=>{
 const p={title:"Bericht",assignee:{type:"agent",id:"runtime-1"},start:{frequency:"weekly",time:"08:00",interval:1,weekdays:[1]},checklist:["A"]},{draft:d,keys}=L.applyProposal(blank,p,ctx);
 assert.deepEqual([d.assigneeId,d.completionMode,d.triggerType,d.schedule.firstAt,d.autonomy],["runtime-1","review","recurring","2026-12-28T07:00:00.000Z",null]);assert.deepEqual(keys,["title","who","review","start","checklist"]);
 const mine=L.applyProposal({...blank,title:"Meiner"},p,{...ctx,skip:["title","who","start"]}).draft;assert.deepEqual([mine.title,mine.assigneeId,mine.triggerType,mine.completionMode],["Meiner",ME,"manual","auto"]);
 const byHand={...blank,assigneeType:"agent",assigneeId:"legacyA"};assert.equal(L.applyProposal(byHand,{title:"X"},{...ctx,skip:["who"]}).draft.completionMode,"review","KI von Hand gewählt: trotzdem Abnahme");
 assert.equal(L.applyProposal(byHand,{title:"X"},{...ctx,whole:false}).draft.completionMode,"auto","eine Anpassung ändert die Abnahme nicht nebenbei");
 assert.equal(L.applyProposal(blank,p,{...ctx,automation:false}).draft.schedule,null,"ohne Zeitsteuerung kein Zeitplan");
 assert.deepEqual(L.applyProposal({...d,dueAt:"2027-01-08T11:00:00.000Z"},{due:"",start:{frequency:"none"}},{...ctx,whole:false}).keys,["start","due"]);
});
test("Herkunft: Was der Mensch ändert, gehört ihm; Zurücksetzen trifft nur die genannten Felder",()=>{
 const {draft:filled,keys}=L.applyProposal(blank,{title:"KI",description:"KI",priority:"high"},ctx);assert.deepEqual(L.handKeys(filled,blank,filled,keys),[]);
 const now={...filled,title:"Ich"};assert.deepEqual(L.handKeys(now,blank,filled,keys),["title"]);assert.deepEqual(L.handKeys({...blank,tags:["X"]},blank,null,[]),["tags"]);
 const back=L.restoreFields(now,blank,["description","prio"]);assert.deepEqual([back.title,back.description,back.priority],["Ich","","normal"]);
 assert.deepEqual(L.toProposal(now,["title","who"]),{title:"Ich",assignee:{type:"human",id:ME}});
});
test("Erster Termin: monatlich, n-ter Wochentag, heute noch oder schon vorbei",()=>{
 const at=(s,now="2026-12-25T21:00:00Z")=>L.proposalSchedule({interval:1,...s},"Europe/Berlin",Date.parse(now))?.firstAt;
 assert.equal(at({frequency:"daily",time:"23:30"}),"2026-12-25T22:30:00.000Z");assert.equal(at({frequency:"daily",time:"08:00"}),"2026-12-26T07:00:00.000Z");
 assert.equal(at({frequency:"monthly",time:"09:00",day:31}),"2026-12-31T08:00:00.000Z");assert.equal(at({frequency:"monthlyWeekday",time:"09:00",weekdays:[1],week:1}),"2027-01-04T08:00:00.000Z");
 assert.equal(at({frequency:"weekly",time:"08:00",weekdays:[5,1]},"2026-12-29T10:00:00Z"),"2027-01-01T07:00:00.000Z");
});
test("Antwort und Anfrage des Portals: streng, nur Kandidaten; Rückfrage und Hinweise in Worten",()=>{
 const ok=a=>a.id==="runtime-1",answer={version:1,draft:{title:"T",assignee:{type:"agent",id:"runtime-1"}},named:false,reason:"",alternatives:[],askDue:false};
 assert.equal(L.parseDraftAnswer(answer,ok).draft.title,"T");assert.throws(()=>L.parseDraftAnswer(answer,()=>false));assert.throws(()=>L.parseDraftAnswer({...answer,draft:{autonomy:5}},ok));assert.throws(()=>L.parseDraftAnswer({...answer,draft:{assignee:{type:"workflow",id:"runtime-1"}}},ok));
 assert.throws(()=>L.parseDraftRequest({description:"kurz",timeZone:"Europe/Berlin",tags:[],kept:{}}),/10 bis 2\.000/);assert.throws(()=>L.parseDraftRequest({description:"lang genug hier",timeZone:"Europe/Berlin",tags:[],kept:{},revision:"x"}));
 assert.deepEqual(L.dueChoices(new Date("2026-12-22T12:00:00")).map(c=>c.label),["Diese Woche","Nächste Woche","Ende Dezember","Offen"]);assert.deepEqual(L.dueChoices(new Date("2026-12-25T12:00:00")).map(c=>c.label),["Nächste Woche","Ende Januar","Offen"]);
 const d=L.applyProposal(blank,{assignee:{type:"agent",id:"runtime-1"},start:{frequency:"daily",time:"08:00",interval:1}},ctx).draft;assert.match(L.filledText(d,{named:false},[],["who","review","start"]),/erst danach läuft die Serie weiter/);
 assert.equal(L.filledText(blank,{named:false},[],["title"]),"Ausgefüllt. Niemand passt eindeutig, deshalb bleibst du zuständig.");assert.equal(L.changedText(["who","due"]),"Geändert: Zuständig, Fällig. Alles andere ist geblieben.");
});
test("Portal: Rechte vor dem Aufruf, Not-Aus, kein KI-Feld ohne den Workflow, Anlegen bleibt beim Menschen",()=>{
 const route=read("src/app/api/workforce/task-draft/route.ts"),card=read("src/components/task-ai.tsx"),win=read("src/components/task-window.tsx"),ws=read("src/components/task-workspace.tsx");
 assert.match(route,/guardWorkforceRequest\(request,\{write:true\}\)/);assert.match(route,/mayAssignTask\(actor/);assert.match(route,/isSystemHalted\(\)/);assert.ok(route.indexOf("mayAssignTask(actor")<route.indexOf("await post(config,{version:1,userContext"));
 assert.match(ws,/setAiDraft\(d\?\.available===true\)/);assert.match(win,/\{ai\.on&&<TaskAiCard/);assert.match(win,/agentTaskTooLong\(d\)\|\|ai\.busy/);
 assert.doesNotMatch(card,/onCreate|"create"|"start"\s*,\s*id/);assert.ok(!L.AI_KEYS.some(k=>["autonomy","auto","ctx"].includes(k)));
});
