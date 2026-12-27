import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/personnel-hire.ts"],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});
const {normalizeHireDraft,normalizeHireRequest,parseHireDraftResponse,hireCreateBody,normalizeSuggestRequest,parseSuggestion,applySuggestion,suggestLabels,hireExamples,freeHireExamples}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const mgmt=await build({entryPoints:["src/lib/personnel-management.ts"],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});
const {normalizeRuntimeAgentCreate,confirmedRuntimeAgent}=await import("data:text/javascript;base64,"+Buffer.from(mgmt.outputFiles[0].text).toString("base64"));

const dna={version:1,traits:{openness:3,conscientiousness:5,extraversion:3,agreeableness:5,composure:4},communication:{primary:"S",secondary:"G"},team:{primary:"Teamarbeiter",secondary:"Koordinator"}};
const draft={names:["Sina","Sami","Sven"],namingNote:"Wie Seminar mit S.",jobTitle:"Seminar-Kundenservice",summary:"Beantwortet Fragen.",mission:"Ich sorge für gute Betreuung.",responsibility:"Du bist erste Anlaufstelle.",behavior:"TON\n- Freundlich.",dna,dnaReasons:{openness:"",conscientiousness:"Termine",extraversion:"",agreeableness:"",composure:"",communication:"",team:""},symbol:"🎓",color:"#2f9a8f",capabilities:[{group:"Tools",name:"Seminar_Manage",reason:"Termine",selected:true},{group:"Skills",name:"Seminar_Management",reason:"",selected:true},{group:"Tools",name:"Newsletter_Send",reason:"Nicht nötig",selected:false}],teamId:"3f5f8700-cd61-45e1-a08a-6942bc2e9f6b",teamNote:""};

test("KI-Entwurf: strikter Vertrag, nur Katalog-Namen, gültige DNA, Farbe und Symbol",()=>{
 assert.deepEqual(parseHireDraftResponse({version:1,draft}),normalizeHireDraft(draft));
 for(const bad of [{...draft,names:[]},{...draft,names:["<x>"]},{...draft,names:["Sina","sina"]},{...draft,color:"blue"},{...draft,symbol:"ab"},{...draft,dna:null},{...draft,dna:{...dna,traits:{...dna.traits,openness:6}}},{...draft,capabilities:[{group:"Tools",name:"bad name",reason:"",selected:true}]},{...draft,capabilities:[draft.capabilities[0],draft.capabilities[0]]},{...draft,teamId:"x y"},{...draft,extra:1}])assert.throws(()=>normalizeHireDraft(bad));
 assert.throws(()=>parseHireDraftResponse({version:2,draft}));
});
test("Entwurfsanfrage: Beschreibung 20–2000, Überarbeitung nur mit Wunsch und gültigem Vorentwurf",()=>{
 assert.equal(normalizeHireRequest({version:1,description:"  Seminar-Kundenservice mit FAQ  ",teamId:""}).description,"Seminar-Kundenservice mit FAQ");
 assert.throws(()=>normalizeHireRequest({version:1,description:"zu kurz",teamId:""}));
 assert.throws(()=>normalizeHireRequest({version:1,description:"x".repeat(2001),teamId:""}));
 assert.ok(normalizeHireRequest({version:1,description:"Seminar-Kundenservice mit FAQ",teamId:"",revision:"förmlicher",previous:draft}).previous);
 assert.throws(()=>normalizeHireRequest({version:1,description:"Seminar-Kundenservice mit FAQ",teamId:"",revision:"",previous:draft}));
 assert.throws(()=>normalizeHireRequest({version:1,description:"Seminar-Kundenservice mit FAQ",teamId:"",revision:"x",previous:{}}));
});
test("Beispielrollen nennen den Wunschnamen, sind gültige Beschreibungen und entfallen bei vergebenem Namen",()=>{
 assert.deepEqual(hireExamples.map(([n])=>n),["Pia","Tessa","Bernd","Rudi","Marc","Paula","Arno"]);
 for(const [name,role,text] of hireExamples){assert.ok(role);assert.ok(text.startsWith(name+" soll "));assert.equal(normalizeHireRequest({version:1,description:text,teamId:""}).description,text);}
 assert.deepEqual(freeHireExamples(["pia "," Bernd","Tessa-alt"]).map(([n])=>n),["Tessa","Rudi","Marc","Paula","Arno"]);
 const nodes=JSON.parse(readFileSync("n8n/workflows/personnel-draft.json","utf8")).nodes,js=nodes.find(n=>n.name==="Validate Draft").parameters.jsCode;
 const names=(list,reserved)=>new Function("$","$json",js)(()=>({first:()=>({json:{reserved,catalog:{Tools:[],Skills:[],Stakeholder:[],Experts:[]},teamIds:[],requestedTeam:"",usedColors:[]}})}),{output:[{content:[{text:JSON.stringify({...draft,names:list,capabilities:[],teamId:""})}]}]})[0].json.body.draft.names;
 assert.deepEqual(names(["Tessa","Tim","Tilda"],["tessa-alt"]),["Tessa","Tim","Tilda"],"freier Wunschname bleibt vorn");
 assert.deepEqual(names(["Tessa","Tim","Tilda"],["tessa"]),["Tim","Tilda"],"vergebener Wunschname entfällt, Alternativen bleiben");
 assert.match(nodes.find(n=>n.name==="Generate Draft").parameters.responses.values[0].content,/Wunschnamen, steht er unverändert an erster Stelle/);
});
test("Einstellung überträgt nur ausgewählte Fähigkeiten und bestätigt alle Identitätsfelder",()=>{
 const body=normalizeRuntimeAgentCreate(hireCreateBody(normalizeHireDraft(draft),"Sina"));
 assert.deepEqual(body.capabilities,{Tools:["Seminar_Manage"],Skills:["Seminar_Management"],Stakeholder:[],Experts:[]});
 assert.deepEqual(body.teamIds,["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b"]);assert.equal(body.mission,"Ich sorge für gute Betreuung.");
 const multi=normalizeRuntimeAgentCreate(hireCreateBody(normalizeHireDraft(draft),"Sina",["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b","9b1d2c3e-4f50-4a6b-8c7d-0e1f2a3b4c5d"]));
 assert.deepEqual(multi.teamIds,["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b","9b1d2c3e-4f50-4a6b-8c7d-0e1f2a3b4c5d"]);
 assert.deepEqual(normalizeRuntimeAgentCreate(hireCreateBody(normalizeHireDraft(draft),"Sina",[])).teamIds,[]);
 const manual=normalizeRuntimeAgentCreate({name:"Ada",jobTitle:"T",summary:"",responsibility:"R",behavior:"B"});assert.equal(manual.teamIds,undefined);
 for(const bad of [{...body,color:"#123456"},{...body,symbol:""},{...body,teamIds:["a","a"]},{...body,capabilities:{Tools:["Capability_Status"],Skills:[],Stakeholder:[],Experts:[]}},{...body,dna:{...dna,team:{primary:null,secondary:"Macher"}}},{name:"Ada",jobTitle:"T",summary:"",responsibility:"R",behavior:"B",mission:"x"}])assert.throws(()=>normalizeRuntimeAgentCreate(bad));
 const row={memberId:12,workflowId:"runtime-12",version:"1.0",teamIds:["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b"],dna,responsibility:body.responsibility,behavior:body.behavior,profile:{name:"Sina",employeeType:"AI",jobTitle:body.jobTitle,summary:body.summary,email:"",phone:"",mission:body.mission,symbol:"🎓",color:"#2f9a8f"}};
 assert.ok(confirmedRuntimeAgent(row,body));
 for(const wrong of [{...row,teamIds:[]},{...row,dna:null},{...row,profile:{...row.profile,color:"blue"}},{...row,profile:{...row.profile,mission:""}}])assert.ok(!confirmedRuntimeAgent(wrong,body));
});
test("Portal: Entwurf nur für Admins, ohne Schreibzugriff, mit ehrlichem Rückfall auf manuelle Anlage",()=>{
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8"),ui=readFileSync("src/components/hire-agent.tsx","utf8");
 assert.match(api,/action==="draftRuntimeAgent"/);assert.match(api,/"personnel-draft"/);assert.match(api,/response.status===404\)throw new PersonnelError\(404/);
 assert.match(api,/if\(!state.createEnabled\)return json/);
 assert.match(ui,/Ohne KI manuell anlegen/);assert.match(ui,/Noch wird nichts gespeichert/);assert.match(ui,/KI-Entwurf – noch nicht eingestellt/);assert.match(ui,/Jetzt einstellen/);assert.match(ui,/Chat starten/);
 assert.doesNotMatch(ui,/window\.(confirm|alert|prompt)/);
});

test("Entlassen: Teams, Fähigkeiten und E-Mail-Adresse sperren nicht, offene Aufgaben weiterhin",()=>{
 const wf=f=>JSON.parse(readFileSync("n8n/workflows/"+f+".json","utf8"));
 const prep=wf("runtime-personnel-dismiss").nodes.find(n=>n.name==="Prepare Dismissal").parameters.jsCode;
 assert.doesNotMatch(prep,/teamIds\)\.length!==0/);assert.doesNotMatch(prep,/r\.email!==''/);assert.match(prep,/Offene oder geplante Aufgaben/);
 const api=wf("personnel-api").nodes.find(n=>n.name==="Format Personnel").parameters.jsCode;
 assert.doesNotMatch(api,/p\.teamIds\.length===0/);assert.match(api,/dismissibleMemberIds=items\.filter/);
});

test("KI-Helfer: Vorschlag je Abschnitt strikt geprüft und nur in den Entwurf geschrieben",()=>{
 const current={name:"Sara",jobTitle:"Seminar",summary:"",mission:"M",responsibility:"R",behavior:"B",dna:null,teamIds:["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b"]};
 assert.equal(normalizeSuggestRequest({version:1,field:"team",current}).field,"team");
 for(const bad of [{version:1,field:"mission",current},{version:1,field:"team",current:{...current,extra:1}},{version:1,field:"team",current:{...current,teamIds:["x y"]}}])assert.throws(()=>normalizeSuggestRequest(bad));
 assert.deepEqual(parseSuggestion({version:1,field:"team",value:{primary:"Macher",secondary:null}},"team"),{primary:"Macher",secondary:null});
 assert.throws(()=>parseSuggestion({version:1,field:"team",value:{primary:"X",secondary:null}},"team"));
 assert.throws(()=>parseSuggestion({version:1,field:"traits",value:{openness:6}},"traits"));
 assert.throws(()=>parseSuggestion({version:1,field:"behavior",value:""},"behavior"));
 const p={responsibility:"R",behavior:"B",dna:null};
 const t=applySuggestion(p,"traits",{openness:2,conscientiousness:5,extraversion:4,agreeableness:2,composure:5});
 assert.equal(t.dna.traits.openness,2);assert.equal(t.dna.communication.primary,"G");assert.equal(p.dna,null);
 assert.equal(applySuggestion(t,"communication",{primary:"I",secondary:"G"}).dna.traits.openness,2);
 assert.equal(applySuggestion(p,"behavior","Neu").behavior,"Neu");
 assert.equal(suggestLabels.traits,"Verhaltens-DNA");
 const ui=readFileSync("src/components/personnel-dna.tsx","utf8"),pv=readFileSync("src/components/personnel-preview.tsx","utf8"),api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8");
 assert.match(ui,/"KI-Vorschlag für "\+label/);assert.doesNotMatch(ui,/OCEAN/);
 for(const t of ["traits","communication","team","behavior"])assert.match(ui,new RegExp('ai\\?\\.\\("'+t+'"\\)'));
 assert.match(pv,/action=\{ai\("responsibility"\)\}/);assert.match(pv,/const ai=\(topic:SuggestTopic\)=>writeEnabled&&/);
 assert.match(api,/action==="suggestPersonnelField"/);assert.match(api,/if\(!state\.writeEnabled\)return json/);
});

test("KI-Entwurf: Task_Create ist vorausgewählt, bleibt abwählbar und fehlt ohne Katalogeintrag",()=>{
 const js=JSON.parse(readFileSync("n8n/workflows/personnel-draft.json","utf8")).nodes.find(n=>n.name==="Validate Draft").parameters.jsCode;
 const run=(capabilities,ctx={})=>{const r=new Function("$","$json",js)(()=>({first:()=>({json:{reserved:[],catalog:{Tools:["Task_Create","Web_Search",...Array.from({length:20},(_,i)=>"T"+i)],Skills:[],Stakeholder:[],Experts:[]},teamIds:[],requestedTeam:"",usedColors:[],previousCapabilities:null,...ctx}})}),{output:[{content:[{text:JSON.stringify({...draft,teamId:"",capabilities})}]}]})[0].json;assert.equal(r.status,200,JSON.stringify(r.body));return r.body.draft.capabilities;};
 const web={group:"Tools",name:"Web_Search",reason:"",selected:true},task=c=>c.filter(x=>x.name==="Task_Create");
 assert.deepEqual(run([web]).map(c=>[c.name,c.selected]),[["Task_Create",true],["Web_Search",true]]);
 assert.deepEqual(task(run([web,{group:"Tools",name:"Task_Create",reason:"Plant",selected:false}])),[{group:"Tools",name:"Task_Create",reason:"Plant",selected:true}]);
 assert.equal(task(run([web],{previousCapabilities:[{group:"Tools",name:"Task_Create",reason:"",selected:false}]}))[0].selected,false);
 assert.equal(task(run([web],{catalog:{Tools:["Web_Search"],Skills:[],Stakeholder:[],Experts:[]}})).length,0);
 assert.equal(run(Array.from({length:15},(_,i)=>({group:"Tools",name:"T"+i,reason:"",selected:true}))).length,15);
});

test("Neue KI-Mitarbeiter schlagen Firmenwissen nach; Speichern bleibt eine bewusste Freigabe",()=>{
 const js=n=>JSON.parse(readFileSync("n8n/workflows/"+n[0]+".json","utf8")).nodes.find(x=>x.name===n[1]).parameters.jsCode;
 const caps=new Function("$","$json",js(["personnel-draft","Validate Draft"]))(()=>({first:()=>({json:{reserved:[],catalog:{Tools:["Company_Brain_Ask","Company_Brain_Capture","Task_Create"],Skills:[],Stakeholder:[],Experts:[]},teamIds:[],requestedTeam:"",usedColors:[],previousCapabilities:[{group:"Tools",name:"Company_Brain_Ask",selected:false}]}})}),{output:[{content:[{text:JSON.stringify({...draft,teamId:"",capabilities:[]})}]}]})[0].json.body.draft.capabilities;
 assert.deepEqual(caps.map(c=>[c.name,c.selected]),[["Task_Create",true],["Company_Brain_Ask",false]]);
 assert.match(js(["runtime-personnel-create","Prepare Personnel"]),/x\?x\.capabilities:\{Tools:\['Company_Brain_Ask'\],Skills:\[\]/);
});
