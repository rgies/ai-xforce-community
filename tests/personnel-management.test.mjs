import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/personnel-management.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {sameUnchangedPersonnel,parseReadOnlyModel,headerModel,normalizeEditable,editablePersonnel,editableFields,applyEditable,sameEditable,publicPersonnel,nextPersonnelVersion,parseLiveCapabilities,normalizeCapabilityPolicy,sameCapabilityPolicy,capabilityPolicyWithinCatalog,capabilityDiff,capabilityKeys,stakeholderDisplayLabels,capabilityDisplayLabel,basicAbilities,capabilityMatchesQuery,normalizeRuntimeAgentCreate,isRuntimeAgentId,confirmedRuntimeAgent,personnelDismissalAvailability,normalizePersonnelDismissal,confirmedPersonnelDismissal}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const roles=["Beobachter","Spezialist","Erfinder","Teamarbeiter","Wegbereiter","Koordinator","Umsetzer","Macher","Perfektionist"];
const p={memberId:1,workflowId:"agent",teamIds:["default"],profile:{name:"Agent",email:"agent@example.invalid",...Object.fromEntries(editableFields.map(k=>[k,k==="phone"?"":k]))},belbin:Object.fromEntries(roles.map(k=>[k,2])),dna:null,responsibility:"role",behavior:"behavior",promptSuffix:"private legacy",capabilities:[{}],integratedTools:[{}],version:"3.7"};
test("Editable projection excludes routing, membership, capabilities and legacy prompt",()=>{const e=editablePersonnel(p);assert.equal(e.profile.name,undefined);assert.equal(e.profile.email,undefined);assert.equal(e.teamIds,undefined);assert.equal(publicPersonnel(p).promptSuffix,"");assert.deepEqual(publicPersonnel(p).capabilities,[]);const restored=applyEditable(p,{...e,behavior:"new"});assert.equal(restored.behavior,"new");assert.equal(restored.profile.name,"Agent");assert.deepEqual(restored.teamIds,["default"]);});
test("Rejects unauthorized fields and legacy Belbin",()=>{const e=editablePersonnel(p);assert.throws(()=>normalizeEditable({...e,profile:{...e.profile,email:"other"}}));assert.throws(()=>normalizeEditable({...e,belbin:Object.fromEntries(roles.map(k=>[k,2]))}));assert.ok(sameEditable(e,normalizeEditable(e)));assert.equal(nextPersonnelVersion("3.7"),"3.8");});
test("Live capabilities distinguish exclusions and selected none",()=>{const data={version:1,memberId:1,workflowVersion:"v",editable:false,capabilities:[{id:"a",name:"Tools",mode:"except",selected:[],excluded:["A"]}],integratedTools:[]};assert.equal(parseLiveCapabilities(data,1).capabilities[0].mode,"except");assert.throws(()=>parseLiveCapabilities({...data,memberId:2},1));assert.throws(()=>parseLiveCapabilities({...data,editable:true},1));});

const policy=groups=>({version:1,groups:{Tools:[],Skills:[],Stakeholder:[],Experts:[],...groups}});
test("Explicit dynamic policies are canonical, unique and protect scoped replacements",()=>{
 const a=normalizeCapabilityPolicy(policy({Tools:["B","A"]}));assert.deepEqual(a.groups.Tools,["A","B"]);
 assert.ok(sameCapabilityPolicy(a,policy({Tools:["B","A"]})));
 for(const name of ["Agent_History_Search","Internal_Message_Send","Capability_Status","invalid name"])assert.throws(()=>normalizeCapabilityPolicy(policy({Tools:[name]})));
 assert.throws(()=>normalizeCapabilityPolicy(policy({Tools:["A","A"]})));
 assert.throws(()=>normalizeCapabilityPolicy({version:1,groups:{Tools:[]}}));
 assert.throws(()=>normalizeCapabilityPolicy({...a,workflowId:"other"}));
 assert.ok(capabilityPolicyWithinCatalog(a,{...a.groups,Tools:["A","B","C"]}));
 assert.ok(!capabilityPolicyWithinCatalog(a,{...a.groups,Tools:["A"]}));
 assert.deepEqual(capabilityDiff(a,policy({Tools:["B","C"]})),[{group:"Tools",name:"C",kind:"add"},{group:"Tools",name:"A",kind:"remove"}]);
});
test("Dynamic editor requires affirmative catalog and exact four selected groups; empty remains empty",()=>{
 const v={version:1,memberId:1,workflowVersion:"v",editable:false,policyEditable:true,personnelVersion:"1.2",catalog:{Tools:["A"],Skills:["S"],Stakeholder:[],Experts:["E"]},capabilities:capabilityKeys.map(k=>({id:k,name:k,mode:"selected",selected:[],excluded:[]})),integratedTools:[]};
 const result=parseLiveCapabilities(v,1);assert.equal(result.policyEditable,true);assert.deepEqual(result.policy,policy({}));assert.equal(result.personnelVersion,"1.2");
 assert.throws(()=>parseLiveCapabilities({...v,catalog:{Tools:["A"]}},1));
 assert.throws(()=>parseLiveCapabilities({...v,capabilities:v.capabilities.slice(1)},1));
 assert.throws(()=>parseLiveCapabilities({...v,capabilities:v.capabilities.map(c=>({...c,mode:"all"}))},1));
 assert.throws(()=>parseLiveCapabilities({...v,personnelVersion:""},1));
 assert.equal(parseLiveCapabilities({...v,policyEditable:false},1).policyEditable,false);
});

test("Runtime creation accepts only a bounded personal profile; routing and permissions remain server-owned",()=>{
 const draft={name:" Ada Test ",jobTitle:"Kreativtest",summary:"",responsibility:"Testen",behavior:"Kreativ"};
 const normalized=normalizeRuntimeAgentCreate(draft);assert.equal(normalized.name,"Ada Test");
 for(const bad of [{...draft,workflowId:"other"},{...draft,teamIds:["default"]},{...draft,name:"<bad>"},{...draft,name:" "},{...draft,behavior:""},{...draft,jobTitle:"x".repeat(121)}])assert.throws(()=>normalizeRuntimeAgentCreate(bad));
 assert.equal(isRuntimeAgentId("runtime-11"),true);assert.equal(isRuntimeAgentId("runtime-0"),false);assert.equal(isRuntimeAgentId("runtime-01"),false);assert.equal(isRuntimeAgentId("legacy"),false);
 const row={...p,memberId:11,workflowId:"runtime-11",teamIds:[],version:"1.0",profile:{...p.profile,name:normalized.name,jobTitle:normalized.jobTitle,summary:"",email:"",phone:"",employeeType:"AI"},responsibility:"Testen",behavior:"Kreativ"};
 assert.ok(confirmedRuntimeAgent(row,normalized));assert.ok(!confirmedRuntimeAgent({...row,workflowId:"runtime-12"},normalized));assert.ok(!confirmedRuntimeAgent({...row,teamIds:["default"]},normalized));
});

test("Dismissal requires authoritative capability, valid unique member IDs, and exact confirmed identity",()=>{
 const member={...p,memberId:11,workflowId:"runtime-11",profile:{...p.profile,employeeType:"AI"},version:"1.2"};
 assert.deepEqual(personnelDismissalAvailability(true,[11],[member]),{enabled:true,memberIds:[11]});
 for(const ids of [[11,11],[12],["11"],null])assert.deepEqual(personnelDismissalAvailability(true,ids,[member]),{enabled:false,memberIds:[]});
 assert.deepEqual(personnelDismissalAvailability(false,[11],[member]),{enabled:false,memberIds:[]});
 const request={action:"dismissRuntimeAgent",memberId:11,expectedVersion:"1.2"};
 assert.deepEqual(normalizePersonnelDismissal(request),request);
 for(const invalid of [{...request,workflowId:"other"},{...request,memberId:0},{...request,expectedVersion:"1"}])assert.throws(()=>normalizePersonnelDismissal(invalid));
 assert.deepEqual(normalizePersonnelDismissal({...request,purge:true}),{...request,purge:true});assert.deepEqual(normalizePersonnelDismissal({...request,purge:false}),request);assert.throws(()=>normalizePersonnelDismissal({...request,purge:"true"}));
 const receipt={version:1,ok:true,memberId:11,workflowId:"runtime-11"};
 assert.ok(confirmedPersonnelDismissal({...receipt,purged:true},member,true));assert.ok(!confirmedPersonnelDismissal(receipt,member,true));assert.ok(!confirmedPersonnelDismissal({...receipt,purged:true},member));
 assert.ok(confirmedPersonnelDismissal(receipt,member));
 assert.ok(!confirmedPersonnelDismissal({...receipt,memberId:12},member));assert.ok(!confirmedPersonnelDismissal({...receipt,workflowId:"runtime-12"},member));assert.ok(!confirmedPersonnelDismissal({...receipt,ok:false},member));
});

test("Stakeholder display names preserve Unicode and punctuation without changing MCP identity or exposing hidden names",()=>{
 const live={policyEditable:false,capabilities:[{name:"Stakeholder",selected:["Thomas_Kr_mer","Dr_Markus_Heller"],excluded:[]}]};
 const catalog=[{toolName:"Thomas_Kr_mer",name:"Thomas Krämer"},{toolName:"Dr_Markus_Heller",name:"Dr. Markus Heller"},{toolName:"Hidden",name:"Hidden Persona"}];
 const labels=stakeholderDisplayLabels(live,catalog);
 assert.deepEqual(labels,{Thomas_Kr_mer:"Thomas Krämer",Dr_Markus_Heller:"Dr. Markus Heller"});
 assert.equal(capabilityDisplayLabel("Thomas_Kr_mer","Stakeholder",labels),"Thomas Krämer");
 assert.equal(capabilityDisplayLabel("Dr_Markus_Heller","Stakeholder",labels),"Dr. Markus Heller");
 assert.equal(capabilityDisplayLabel("Thomas_Kr_mer","Tools",labels),"Thomas Kr mer");
 assert.equal(capabilityDisplayLabel("Missing","Stakeholder",labels),"Missing");
 assert.ok(capabilityMatchesQuery("Thomas_Kr_mer","Stakeholder","KRÄMER",labels));
 assert.ok(capabilityMatchesQuery("Thomas_Kr_mer","Stakeholder","Kra\u0308mer",labels));
 assert.equal(live.capabilities[0].selected[0],"Thomas_Kr_mer");
 const editable={policyEditable:true,catalog:{Stakeholder:["Thomas_Kr_mer"]},policy:{groups:{Stakeholder:["Dr_Markus_Heller"]}}};
 assert.deepEqual(stakeholderDisplayLabels(editable,catalog),labels);
});

test("Optional descriptions stay category-scoped and malformed metadata does not disable capability editing",()=>{const v={version:1,memberId:1,workflowVersion:"v",editable:false,policyEditable:true,personnelVersion:"1.2",catalog:{Tools:["A"],Skills:["A"],Stakeholder:[],Experts:["E"]},capabilities:capabilityKeys.map(k=>({id:k,name:k,mode:"selected",selected:[],excluded:[]})),integratedTools:[],descriptions:{Tools:{A:"Tool description",Hidden:"secret"},Skills:{A:"Skill description"},Experts:{E:42}}};const result=parseLiveCapabilities(v,1);assert.deepEqual(result.descriptions,{Tools:{A:"Tool description"},Skills:{A:"Skill description"}});assert.equal(parseLiveCapabilities({...v,descriptions:42},1).policyEditable,true);assert.equal(parseLiveCapabilities({...v,descriptions:undefined},1).descriptions,undefined);});


test("Optional mail configuration is backward compatible and versioned without routing changes",()=>{
 const configured={...p,mailConfiguration:{addressEditable:true,signature:"Viele Grüße\nAgent"}};
 const e=editablePersonnel(configured);assert.deepEqual(e.mail,{email:p.profile.email,signature:"Viele Grüße\nAgent"});
 const empty={...e,mail:{email:"",signature:""}};assert.ok(sameEditable(empty,normalizeEditable(empty)));
 assert.equal(applyEditable(configured,empty).profile.email,"");assert.equal(applyEditable(configured,empty).mailConfiguration.signature,"");
 const locked={...configured,mailConfiguration:{addressEditable:false,signature:"Old"}};
 assert.equal(applyEditable(locked,empty).profile.email,p.profile.email);assert.equal(applyEditable(locked,empty).mailConfiguration.signature,"");
 const old=editablePersonnel(p);assert.equal(old.mail,undefined);assert.deepEqual(applyEditable(configured,old).mailConfiguration,configured.mailConfiguration);assert.equal(applyEditable(configured,old).profile.email,p.profile.email);
 for(const mail of [{email:"bad",signature:""},{email:"a@example.invalid",signature:"x".repeat(2001)},{email:"a@example.invalid",signature:"",password:"secret"},{email:"a@example.invalid",signature:"x\u0000"}])assert.throws(()=>normalizeEditable({...e,mail}));
});

test("Optional model override is versioned, nullable, and legacy edits preserve it",()=>{const configured={...p,modelConfiguration:{provider:"openai",selectedModelId:"gpt-test",defaultModelId:"gpt-default",allowedModelIds:["gpt-test","gpt-default"]}};const e=editablePersonnel(configured);assert.equal(e.modelId,"gpt-test");assert.equal(editablePersonnel(configured,true,false).modelId,undefined);assert.equal(applyEditable(configured,{...e,modelId:null}).modelConfiguration.selectedModelId,null);assert.equal(applyEditable(configured,editablePersonnel(p)).modelConfiguration.selectedModelId,"gpt-test");assert.equal(applyEditable(configured,{...e,modelId:"unknown"}).modelConfiguration.selectedModelId,"gpt-test");assert.throws(()=>normalizeEditable({...e,modelId:" bad"}));assert.throws(()=>normalizeEditable({...e,modelId:{provider:"openai"}}));assert.ok(!sameEditable(e,{...e,modelId:null}));});

test("Custom model details are read-only and strictly validated",()=>{const v={version:1,memberId:1,model:{status:"static",provider:"OpenAI",modelId:"gpt-test"}};assert.deepEqual(parseReadOnlyModel(v,1),v.model);assert.throws(()=>parseReadOnlyModel(v,2));assert.throws(()=>parseReadOnlyModel({...v,model:{...v.model,modelId:"={{ secret }}" }},1));assert.throws(()=>parseReadOnlyModel({...v,model:{...v.model,status:"dynamic"}},1));assert.deepEqual(parseReadOnlyModel({...v,model:{status:"dynamic",provider:"OpenAI",modelId:null}},1),{status:"dynamic",provider:"OpenAI",modelId:null});});
test("Capability confirmation ignores derived counts and version, not other fields",()=>{const a={memberId:1,version:"1.2",capabilityCounts:{Tools:20,Skills:1,Experts:0,Stakeholder:0},responsibility:"x",profile:{name:"A"}};const b={...a,version:"1.3",capabilityCounts:{...a.capabilityCounts,Tools:19}};assert.equal(sameUnchangedPersonnel(a,b),true);assert.equal(sameUnchangedPersonnel(a,{...b,responsibility:"y"}),false);assert.equal(sameUnchangedPersonnel(a,{...b,profile:{name:"B"}}),false);});

test("capability descriptions show only the human summary, never the agent instructions",async()=>{
 const {capabilitySummary,visibleCapabilityDescriptions}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
 assert.equal(capabilitySummary("Erstellt Aufgaben.\n\nJSON-Parameter payload: {\"task\":{}}"),"Erstellt Aufgaben.");
 assert.equal(capabilitySummary("Beantwortet Fragen zum System. Quelle ist die Live-Konfiguration. Nur lesend."),"Beantwortet Fragen zum System.");
 assert.equal(capabilitySummary("Start z.B. 2026-09-15 im Format ISO. Mehr folgt."),"Start z.B. 2026-09-15 im Format ISO.");
 assert.equal(capabilitySummary("Ohne Satzende"),"Ohne Satzende");
 assert.deepEqual(visibleCapabilityDescriptions({Tools:{A:"Kurz.\n\nLang"}},{Tools:["A"]}),{Tools:{A:"Kurz."}});
});
test("Header shows the effective model only when it is known",()=>{
 const cfg=(selected)=>({modelConfiguration:{defaultModelId:"gpt-default",selectedModelId:selected,allowedModelIds:["claude-x"]}});
 assert.deepEqual(headerModel(cfg(null)),{label:"gpt-default",title:"OpenAI · Systemstandard"});
 assert.deepEqual(headerModel(cfg("claude-x")),{label:"claude-x",title:"Anthropic Claude · individuell gewählt"});
 assert.deepEqual(headerModel({},{status:"static",provider:"OpenAI",modelId:"gpt-test"}),{label:"gpt-test",title:"OpenAI · im n8n-Workflow verwaltet"});
 assert.equal(headerModel({},{status:"unavailable",provider:null,modelId:null}),null);
 assert.equal(headerModel({},null),null);assert.equal(headerModel({}),null);
});
test("Grundfähigkeiten: Alltagssprache statt Werkzeugnamen, alte und neue n8n-Stände, Unbekanntes bleibt lesbar",()=>{
 assert.equal(basicAbilities([{name:"Agent History Search"},{name:"Internal Message Send"},{name:"Email_Send"}]),"Eigene Gesprächshistorie durchsuchen · Andere KI-Mitarbeiter anschreiben · E-Mails schreiben und beantworten (wenn E-Mail eingerichtet ist)");
 assert.equal(basicAbilities([{name:"Send email"},{name:"Email_Send"},{name:"Company Brain Ask"},{name:"Eigenes_Werkzeug"}]),"E-Mails schreiben und beantworten (wenn E-Mail eingerichtet ist) · Firmenwissen nachschlagen · Eigenes Werkzeug");
 assert.deepEqual(normalizeCapabilityPolicy(policy({Tools:["Company_Brain_Capture","Company_Brain_Ask"]})).groups.Tools,["Company_Brain_Ask","Company_Brain_Capture"]);
});
