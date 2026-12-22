import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {build} from "esbuild";
const out=await build({entryPoints:["src/lib/stakeholder-contract.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {normalizeStakeholderRequest,parseStakeholderCatalog,confirmStakeholderResult}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const id="00000000-0000-4000-8000-000000000001",draft={name:"Test Persona",description:"Kundensicht",systemPrompt:"Du bist eine fiktive Persona."},s={id,toolName:"Test_Persona",enabled:true,...draft};
const state={version:1,workflowVersion:"v1",activeVersion:"v1",active:true,writeEnabled:true,capabilities:{create:true,update:true,delete:true,generate:true,test:true},stakeholders:[s]};
test("Catalog is explicit and fail closed for inactive, duplicated or stale data",()=>{assert.equal(parseStakeholderCatalog(state).capabilities.create,true);assert.equal(parseStakeholderCatalog({...state,activeVersion:"v0"}).capabilities.delete,false);assert.throws(()=>parseStakeholderCatalog({...state,stakeholders:[s,s]}));assert.throws(()=>parseStakeholderCatalog({...state,capabilities:{create:true}}));});
test("Only exact bounded requests are accepted; existing MCP identity cannot be renamed",()=>{assert.deepEqual(normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft}),{action:"create",expectedVersion:"v1",draft});assert.throws(()=>normalizeStakeholderRequest({action:"update",expectedVersion:"v1",id,draft}));assert.throws(()=>normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft:{...draft,systemPrompt:"={{ $env.SECRET }}"}}));assert.throws(()=>normalizeStakeholderRequest({action:"delete",expectedVersion:"v1",id,workflowId:"other"}));assert.throws(()=>normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft:{...draft,name:"Capability Status"}}));});
test("Confirmation checks identity, version and exact content",()=>{const req={action:"create",expectedVersion:"v1",draft};const ack={version:1,ok:true,changed:true,workflowVersion:"v2",activeVersion:"v2",stakeholder:s};assert.equal(confirmStakeholderResult(ack,req).ok,true);assert.throws(()=>confirmStakeholderResult({...ack,activeVersion:"v1"},req));assert.throws(()=>confirmStakeholderResult({...ack,stakeholder:{...s,systemPrompt:"other"}},req));assert.throws(()=>confirmStakeholderResult({...ack,changed:false},req));});
test("Management is administrator-only, same-origin and uses the existing gateway credential",()=>{const route=readFileSync("src/lib/persona-management-route.ts","utf8"),ui=readFileSync("src/components/teams-workspace.tsx","utf8");assert.match(route,/guardWorkforceRequest\(req,\{admin:true\}\)/);assert.match(route,/guardWorkforceRequest\(req,\{admin:true,write:true\}\)/);assert.match(route,/"X-Internal-Token":config.headerToken/);assert.match(ui,/canManage&&stakeholderCatalog&&<button/);assert.doesNotMatch(route,/api\/v1\/workflows/);});

test("Expert management reuses guarded routes and the same persona editor",()=>{const route=readFileSync("src/lib/persona-management-route.ts","utf8"),expert=readFileSync("src/app/api/workforce/experts/route.ts","utf8"),stakeholder=readFileSync("src/app/api/workforce/stakeholders/route.ts","utf8"),ui=readFileSync("src/components/teams-workspace.tsx","utf8"),panel=readFileSync("src/components/stakeholder-panel.tsx","utf8");assert.match(expert,/personaManagementRoutes\("experts"\)/);assert.match(stakeholder,/personaManagementRoutes\("stakeholders"\)/);assert.match(route,/url\.pathname=.*\+kind/);assert.match(route,/experts:stakeholders|stakeholders:experts/);assert.match(ui,/canManage&&expertCatalog&&<button/);assert.match(ui,/key="experts" kind="experts"/);assert.match(panel,/fetch\("\/api\/workforce\/"\+kind/);});

test("Skills use the same guarded management, with their own bounded long text",()=>{const draft={name:"Long Skill",description:"Arbeitsanweisung",systemPrompt:"x".repeat(40661)};const long={...s,...draft};assert.throws(()=>parseStakeholderCatalog({...state,stakeholders:[long]}));assert.equal(parseStakeholderCatalog({...state,stakeholders:[long]},100000).stakeholders[0].systemPrompt.length,40661);assert.throws(()=>normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft}));assert.equal(normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft},100000).draft.systemPrompt.length,40661);assert.throws(()=>normalizeStakeholderRequest({action:"create",expectedVersion:"v1",draft:{...draft,systemPrompt:"x".repeat(100001)}},100000));const route=readFileSync("src/app/api/workforce/skills/route.ts","utf8"),ui=readFileSync("src/components/teams-workspace.tsx","utf8");assert.match(route,/personaManagementRoutes\("skills"\)/);assert.match(ui,/canManage&&skillCatalog&&<button/);assert.match(ui,/key="skills" kind="skills"/);});
test("Skills aus Plugins: Herkunft aus der Knotennotiz, im Portal nur lesbar, zählen nicht beim Skill-Limit",()=>{
 assert.equal(parseStakeholderCatalog({...state,stakeholders:[{...s,plugin:"demo"}]}).stakeholders[0].plugin,"demo");
 assert.equal(parseStakeholderCatalog(state).stakeholders[0].plugin,null,"ältere Fassade ohne Feld");
 assert.throws(()=>parseStakeholderCatalog({...state,stakeholders:[{...s,plugin:"../x"}]}));
 const wf=JSON.parse(readFileSync("n8n/workflows/stakeholder-api.json","utf8")),code=n=>wf.nodes.find(x=>x.name===n).parameters.jsCode;
 for(const n of ["Project Stakeholders","Plan Mutation"])assert.match(code(n),/plugin:\(\/\^Plugin \(\[a-z\]/,n);
 assert.equal((code("Plan Mutation").match(/project\(source\)\.plugin\)return err\(409,'Kommt aus einem Plugin/g)??[]).length,2,"Ändern und Löschen gesperrt");
 const route=readFileSync("src/lib/persona-management-route.ts","utf8"),panel=readFileSync("src/components/stakeholder-panel.tsx","utf8");
 assert.match(route,/ownCount=\(c:StakeholderCatalog\)=>c\.stakeholders\.filter\(s=>!s\.plugin\)\.length/);
 assert.match(route,/checkPortalLimit\(kind,ownCount\(catalog\)\)/);
 assert.match(route,/"Kommt aus einem Plugin"\]/);
 assert.match(panel,/Als eigenen \{singular\} kopieren/);
 assert.match(panel,/catalog\.capabilities\.delete&&!s\.plugin/);
});
test("Sprachmodell: nur mit Modellkatalog der Fassade, streng geprüft und bestätigt",()=>{
 const models={defaultModelId:"gpt-a",allowedModelIds:["gpt-a","claude-b"],modelDescriptions:{"gpt-a":"Standard"}};
 const c=parseStakeholderCatalog({...state,models,stakeholders:[{...s,modelId:"gpt-a"}]});
 assert.deepEqual(c.models,models);assert.equal(c.stakeholders[0].modelId,"gpt-a");
 assert.deepEqual(parseStakeholderCatalog(JSON.parse(JSON.stringify(c))),c,"der Browser liest die Antwort der Portal-Route erneut");
 const old=parseStakeholderCatalog(state);assert.equal(old.models,null,"ältere Fassade");assert.equal(old.stakeholders[0].modelId,null);
 assert.equal(parseStakeholderCatalog({...state,models:{...models,defaultModelId:"x"}}).models,null,"ungültiger Katalog sperrt die Verwaltung nicht");
 const create={action:"create",expectedVersion:"v1",draft:{...draft,modelId:"claude-b"}};
 assert.deepEqual(normalizeStakeholderRequest(create),create);
 for(const modelId of ["","={{1}}",null,"a b"])assert.throws(()=>normalizeStakeholderRequest({...create,draft:{...draft,modelId}}));
 const ack={version:1,ok:true,changed:true,workflowVersion:"v2",activeVersion:"v2",stakeholder:{...s,modelId:"claude-b"}};
 assert.equal(confirmStakeholderResult(ack,create).stakeholder.modelId,"claude-b");
 assert.throws(()=>confirmStakeholderResult({...ack,stakeholder:{...s,modelId:"gpt-a"}},create));
 assert.throws(()=>confirmStakeholderResult({...ack,stakeholder:s},create));
});
// Führt den Code der n8n-Vorlage aus: Modell setzen, Anbieter wechseln, Freigabe und Rücklesen.
const api=JSON.parse(readFileSync("n8n/workflows/stakeholder-api.json","utf8")),jsCode=n=>api.nodes.find(x=>x.name===n).parameters.jsCode;
const LC="@n8n/n8n-nodes-langchain.",link=(node,type)=>({[type]:[[{node,type,index:0}]]});
function personaWorkflow(modelNode){
 const nodes=[{id:"t",name:"Expert Agents",type:LC+"mcpTrigger",parameters:{path:"p"}},{id,name:"Anna",type:LC+"agentTool",typeVersion:3,position:[0,0],parameters:{toolDescription:"Alt",text:"x",options:{systemMessage:"Prompt"}}},modelNode];
 const connections={Anna:link("Expert Agents","ai_tool"),[modelNode.name]:link("Anna","ai_languageModel")};
 return {id:"wf",name:"Experts",active:true,versionId:"v1",activeVersionId:"v1",nodes,connections,activeVersion:{nodes,connections},settings:{}};
}
const openAi={id:"mmmmmmmm-1",name:"OpenAI Chat Model",type:LC+"lmChatOpenAi",typeVersion:1.3,position:[0,0],parameters:{model:{__rl:true,mode:"list",value:"gpt-a"},builtInTools:{webSearch:{}},options:{maxTokens:7}},credentials:{openAiApi:{id:"own",name:"Eigener"}}};
function plan(w,request,extra={}){
 const run=(code,nodes,input)=>new Function("$","$input",code)(n=>({isExecuted:Object.hasOwn(nodes,n),first:()=>({json:nodes[n]}),all:()=>[nodes[n]].flat().map(json=>({json}))}),{first:()=>({json:input}),all:()=>[{json:input}]});
 const trigger={"Change Experts":{body:request}};
 const cfg={...run(jsCode("Configuration"),trigger,{body:request})[0].json,workflowId:"wf",...extra};
 const nodes={Configuration:cfg,"Read Mutation Base":{statusCode:200,body:w},"Read Model Settings":{id:1,defaultModelId:"gpt-a",allowedModelIds:'["gpt-a","gpt-b","gemini-c","claude-d"]',modelDescriptions:""}};
 return {result:run(jsCode("Plan Mutation"),nodes,{})[0].json,cfg,run};
}
const update=modelId=>({action:"update",id,expectedVersion:"v1",draft:{description:"Alt",systemPrompt:"Prompt",...(modelId?{modelId}:{})}});
const modelOf=r=>r.payload.nodes.find(n=>/lmChat/.test(n.type));
test("Vorlage: gleicher Anbieter behält Einstellungen und Zugang, anderer Anbieter bekommt eigenen Knoten",()=>{
 const same=plan(personaWorkflow(openAi),update("gpt-b")).result;
 assert.equal(modelOf(same).parameters.model.value,"gpt-b");assert.deepEqual(modelOf(same).parameters.options,{maxTokens:7});assert.equal(modelOf(same).credentials.openAiApi.id,"own");assert.equal(same.stakeholder.modelId,"gpt-b");
 for(const [m,type,cred] of [["gemini-c","lmChatGoogleGemini","googlePalmApi"],["claude-d","lmChatAnthropic","anthropicApi"]]){
  const r=plan(personaWorkflow(openAi),update(m)).result,n=modelOf(r);
  assert.equal(n.type,LC+type);assert.deepEqual(Object.keys(n.credentials),[cred]);assert.equal(n.id,openAi.id);assert.equal(r.stakeholder.modelId,m);
  assert.equal(r.payload.connections[openAi.name],undefined);assert.equal(r.payload.connections[n.name].ai_languageModel[0][0].node,"Anna");
  const back=plan(personaWorkflow(n),update("gpt-a")).result;
  assert.deepEqual(modelOf(back).parameters.builtInTools,{webSearch:{searchContextSize:"high"}},"zurück zu OpenAI: Experten haben wieder Websuche");
 }
});
test("Vorlage: nicht freigegebene Modelle werden abgelehnt, ohne modelId bleibt alles unverändert",()=>{
 const denied=plan(personaWorkflow(openAi),update("gpt-x")).result;assert.equal(denied.commit,false);assert.equal(denied.status,409);assert.match(denied.body.error,/^Sprachmodell/);
 assert.equal(plan(personaWorkflow(openAi),update()).result.body.changed,false);
 assert.equal(plan(personaWorkflow(openAi),update("gpt-a")).result.body.changed,false);
 const create=m=>({action:"create",expectedVersion:"v1",draft:{name:"Neu",description:"d",systemPrompt:"p",...(m?{modelId:m}:{})}});
 assert.equal(plan(personaWorkflow(openAi),create("claude-d")).result.stakeholder.modelId,"claude-d");
 assert.equal(plan(personaWorkflow(openAi),create()).result.stakeholder.modelId,"gpt-a","älteres Portal: Modell der Vorlage");
 assert.equal(plan(personaWorkflow(openAi),create("gpt-x")).result.status,409);
 assert.equal(plan(personaWorkflow(openAi),create("gpt-a"),{skill:true}).result.status,400);
});
test("Vorlage: Rücklesen vergleicht Zugänge nach ID, nicht nach dem von n8n gesetzten Namen",()=>{
 const {result,cfg,run}=plan(personaWorkflow(openAi),update("claude-d"));
 const check=change=>{const nodes=JSON.parse(JSON.stringify(result.payload.nodes)),n=nodes.find(x=>/lmChat/.test(x.type));change(n.credentials.anthropicApi);
  return run(jsCode("Check Draft"),{Configuration:cfg,"Plan Mutation":result},{statusCode:200,body:{...result.payload,nodes,id:"wf",versionId:"v2",activeVersionId:"v1"}})[0].json.publish;};
 assert.equal(check(c=>{c.name="Anderer Name";}),true);
 assert.equal(check(c=>{c.id="fremd";}),false);
});
test("Testantwort: n8n-Hülle wird entfernt, Klartext und Unbekanntes bleiben unverändert",()=>{
 const request={action:"test",id,expectedVersion:"v1",prompt:"Frage"};
 const answer=response=>confirmStakeholderResult({version:1,ok:true,id,response},request).response;
 assert.equal(answer(JSON.stringify([{output:"## Titel\n\n- **Punkt** ([Quelle](https://example.com))"}])),"## Titel\n\n- **Punkt** ([Quelle](https://example.com))");
 assert.equal(answer('{"output":"Hallo"}'),"Hallo");
 for(const raw of ["# Skill: Test\nText",'[{"output":""}]','[{"foo":"bar"}]',"[]","42"])assert.equal(answer(raw),raw);
 assert.match(readFileSync("src/components/stakeholder-panel.tsx","utf8"),/<ChatMarkdown text=\{test\.response\}\/>/);
});
test("Verwerfen-Abfrage: nur bei Editor-Entwürfen, nicht nach einem Test; Auto-Sync schützt den Test weiter",()=>{
 const panel=readFileSync("src/components/stakeholder-panel.tsx","utf8");
 assert.match(panel,/onEditState\(dirty\|\|!!brief,/);assert.match(panel,/if\(dirty\|\|brief\)confirmAction/);
 assert.match(panel,/blocked:lock\.current\|\|!!editor\|\|!!test\|\|/);
});
