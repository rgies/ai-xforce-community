import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const load=async f=>{const out=await build({entryPoints:[f],bundle:true,write:false,platform:"node",format:"esm",alias:{"@":"./src"}});return import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));};
const {AGENT_FILE_VERSION,agentFileName,buildAgentFile,capabilityRenames,exportCapabilities,importCreateBody,importFollowUp,planAgentImport,raisedAutonomy,readAgentFile}=await load("src/lib/agent-file.ts");
const {normalizeRuntimeAgentCreate}=await load("src/lib/personnel-management.ts");

// Eingefrorener Export der Formatversion 1: nie anpassen. Für jede neue Formatversion kommt eine weitere Datei dazu.
const v1=readFileSync("tests/fixtures/agent-file-v1.json","utf8");
const edit=fn=>{const f=JSON.parse(v1);fn(f);return JSON.stringify(f);};
const empty={Tools:[],Skills:[],Stakeholder:[],Experts:[]};
const teamId="3f5f8700-cd61-45e1-a08a-6942bc2e9f6b";
const created={memberId:7,workflowId:"runtime-7",version:"1.0",teamIds:[],profile:{name:"Mara",jobTitle:"Recherche-Assistenz",employeeType:"AI",summary:"Prüft Quellen.",image:"",email:"",color:"#2f9a8f",symbol:"🔎",phone:"",contactPerson:"",language:"Deutsch",timezone:"Europe/Berlin",mission:"Ich liefere belegte Antworten."},dna:null,responsibility:"R",behavior:"B",capabilities:[],integratedTools:[],workflowVersion:null,promptKey:null,promptSuffix:"",masterVersion:"",sourceVersion:"",mailConfiguration:{addressEditable:true,signature:""},modelConfiguration:{provider:"openai",selectedModelId:null,defaultModelId:"standard",allowedModelIds:["standard","beispiel-modell"]},autonomy:null,contactPersonId:null,reachability:"internal"};

test("alte Exporte bleiben lesbar: jede Formatversion hat eine eingefrorene Beispieldatei",()=>{
 for(let v=1;v<=AGENT_FILE_VERSION;v++){const {agent}=readAgentFile(readFileSync("tests/fixtures/agent-file-v"+v+".json","utf8"));assert.equal(agent.name,"Mara");}
 const {agent,notes,personnelVersion}=readAgentFile(v1);
 assert.deepEqual(notes,[]);assert.equal(personnelVersion,"3.4");
 assert.deepEqual(agent.capabilities,{Tools:["Reminder_Manage","Web_Search"],Skills:["Fact_Check"],Stakeholder:[],Experts:[]});
 assert.equal(agent.dna.traits.conscientiousness,5);
});
test("Umbenennungen im Installer stehen auch im Dateiimport",()=>{
 const migration=readFileSync("ops/n8n-install.mjs","utf8").match(/async function migrateCatalogTools[\s\S]*?\n}/)[0];
 const dropped=[...migration.matchAll(/t !== "([A-Za-z_]+)"/g)],renamed=[...migration.matchAll(/t === "([A-Za-z_]+)" \? "([A-Za-z_]+)"/g)];
 assert.ok(dropped.length&&renamed.length);
 for(const [,from] of dropped)assert.equal(capabilityRenames.Tools[from],null,from);
 for(const [,from,to] of renamed)assert.equal(capabilityRenames.Tools[from],to,from);
});
test("fehlende und unbekannte Angaben brechen den Import nicht ab, Unbekanntes wird genannt",()=>{
 const minimal=readAgentFile(JSON.stringify({format:"ai-xforce-agent",formatVersion:1,agent:{name:"Ada",jobTitle:"T",responsibility:"R",behavior:"B"}}));
 assert.deepEqual(minimal.notes,[]);assert.equal(minimal.agent.language,"Deutsch");assert.equal(minimal.agent.dna,null);assert.deepEqual(minimal.agent.capabilities,empty);
 const future=readAgentFile(edit(f=>{f.agent.stimme="alt";f.agent.capabilities.Neu=["X"];f.agent.dna.traits.humor=3;f.agent.color="#123456";f.agent.image="https://example.com/a.png";f.agent.timezone="Mars/Basis";}));
 assert.equal(future.agent.dna,null);assert.equal(future.agent.image,"");assert.equal(future.agent.timezone,"Europe/Berlin");
 assert.ok(future.notes.some(n=>n.includes("stimme, Neu")));assert.equal(future.notes.length,5);
});
test("neueres Format, fremde und unvollständige Dateien werden verständlich abgelehnt",()=>{
 assert.throws(()=>readAgentFile(edit(f=>{f.formatVersion=AGENT_FILE_VERSION+1;})),/neueren AI-XForce/);
 for(const bad of ["","[]","{}",'{"format":"x","formatVersion":1}',edit(f=>{f.formatVersion="1";}),edit(f=>{f.formatVersion=0;})])assert.throws(()=>readAgentFile(bad),/kein gültiger/);
 assert.throws(()=>readAgentFile(edit(f=>{delete f.agent.behavior;})),/Verhaltensregeln fehlt/);
 assert.throws(()=>readAgentFile(edit(f=>{f.agent.responsibility="x".repeat(20001);})),/länger als erlaubt/);
});
test("Abgleich: nur vorhandene Fähigkeiten, Teams nach Namen, Modell nur wenn freigegeben",()=>{
 const {agent}=readAgentFile(v1),teams=[{id:teamId,name:"redaktion"}],catalog={...empty,Tools:["Web_Search","Task_Create"]};
 const plan=planAgentImport(agent,{teams,catalog,allowedModelIds:["standard"]});
 assert.deepEqual(plan.capabilities,{...empty,Tools:["Web_Search"]});
 assert.deepEqual(plan.missing,[{group:"Tools",name:"Reminder_Manage"},{group:"Skills",name:"Fact_Check"}]);
 assert.deepEqual(plan.teamIds,[teamId]);assert.deepEqual(plan.missingTeams,["Altes Team"]);assert.equal(plan.modelMissing,true);
 const body=normalizeRuntimeAgentCreate(importCreateBody(agent,plan,"Mara 2",plan.teamIds));
 assert.equal(body.name,"Mara 2");assert.deepEqual(body.capabilities.Tools,["Web_Search"]);
 assert.equal(planAgentImport(agent,{teams,catalog:null,allowedModelIds:null}).missing.length,3);
});
test("Nach der Anlage: eine Veröffentlichung für den Rest, höhere Autonomie nur auf Wahl",()=>{
 const {agent}=readAgentFile(v1);assert.equal(raisedAutonomy(agent),true);
 const {expected,changes}=importFollowUp(created,agent,false);
 assert.equal(expected.profile.language,"Deutsch");
 assert.equal(changes.profile.language,"Englisch");assert.equal(changes.profile.timezone,"Europe/Vienna");assert.equal(changes.modelId,"beispiel-modell");
 assert.equal(changes.mail.signature,"Viele Grüße\nMara");assert.equal(changes.autonomy,null);
 assert.equal(changes.mail.email,"");assert.equal(changes.profile.phone,"");assert.equal(changes.contactPersonId,null);assert.equal(changes.reachability,"internal");
 assert.equal(importFollowUp(created,agent,true).changes.autonomy,4);
 assert.equal(importFollowUp(created,{...agent,autonomy:1},false).changes.autonomy,1);
 assert.equal(importFollowUp({...created,modelConfiguration:{...created.modelConfiguration,allowedModelIds:["standard"]}},agent,false).changes.modelId,null);
 assert.equal(importFollowUp(created,{...agent,image:"",language:"Deutsch",timezone:"Europe/Berlin",modelId:null,signature:"",autonomy:null},false),null);
});
test("Export und Import ergeben denselben Mitarbeiter; Personenbezug und Kennungen bleiben draußen",()=>{
 const {agent}=readAgentFile(v1);
 const p={...created,dna:agent.dna,teamIds:[teamId,"weg"],contactPersonId:"portal:"+"a".repeat(40),profile:{...created.profile,contactPerson:"Erika Beispiel",email:"mara@example.com"}};
 const raw=JSON.stringify(buildAgentFile(p,{...empty,Tools:["Web_Search"]},{[teamId]:"Redaktion"}));
 const back=readAgentFile(raw);
 assert.deepEqual(back.notes,[]);assert.deepEqual(back.agent.teams,["Redaktion"]);assert.deepEqual(back.agent.dna,agent.dna);assert.equal(back.agent.email,"mara@example.com");
 for(const secret of ["Erika","portal:","runtime-7",teamId])assert.ok(!raw.includes(secret),secret);
 assert.equal(agentFileName("Jörg Müller"),"joerg-mueller.xforce-agent.json");assert.equal(agentFileName("🙂"),"ki-mitarbeiter.xforce-agent.json");
});
test("Custom Agents: nur feste Auswahl wird exportiert, der Rest wird genannt",()=>{
 const cap=(name,mode,selected=[])=>({id:name,name,mode,selected,excluded:[]});
 assert.deepEqual(exportCapabilities({policyEditable:false,capabilities:[cap("Tools","selected",["B","A"]),cap("Skills","all")]}),{groups:{...empty,Tools:["A","B"]},incomplete:["Skills"]});
});
test("Oberfläche: Export nur gespeichert und für Verwalter, Import wiederholt keine unklare Anlage",()=>{
 const file=readFileSync("src/components/personnel-preview.tsx","utf8"),ui=readFileSync("src/components/import-agent.tsx","utf8");
 assert.ok(file.includes("if(!admin||!base?.workflowId||dirty||saving||exporting)return;"));
 assert.ok(ui.includes("if(![400,409,413].includes(res.status))setUncertain(true)"));
 assert.ok(ui.includes('action:"createRuntimeAgent"')&&ui.includes('action:"publish"'));
});
