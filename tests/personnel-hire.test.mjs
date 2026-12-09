import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/personnel-hire.ts"],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});
const {normalizeHireDraft,normalizeHireRequest,parseHireDraftResponse,hireCreateBody}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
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
test("Einstellung überträgt nur ausgewählte Fähigkeiten und bestätigt alle Identitätsfelder",()=>{
 const body=normalizeRuntimeAgentCreate(hireCreateBody(normalizeHireDraft(draft),"Sina"));
 assert.deepEqual(body.capabilities,{Tools:["Seminar_Manage"],Skills:["Seminar_Management"],Stakeholder:[],Experts:[]});
 assert.deepEqual(body.teamIds,["3f5f8700-cd61-45e1-a08a-6942bc2e9f6b"]);assert.equal(body.mission,"Ich sorge für gute Betreuung.");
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

test("Entlassen: Teams und Fähigkeiten sperren nicht, E-Mail und offene Aufgaben weiterhin",()=>{
 const wf=f=>JSON.parse(readFileSync("n8n/workflows/"+f+".json","utf8"));
 const prep=wf("runtime-personnel-dismiss").nodes.find(n=>n.name==="Prepare Dismissal").parameters.jsCode;
 assert.doesNotMatch(prep,/teamIds\)\.length!==0/);assert.match(prep,/r\.email!==''/);assert.match(prep,/Offene oder geplante Aufgaben/);
 const api=wf("personnel-api").nodes.find(n=>n.name==="Format Personnel").parameters.jsCode;
 assert.doesNotMatch(api,/p\.teamIds\.length===0/);assert.match(api,/dismissibleMemberIds=items\.filter/);
});
