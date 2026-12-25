import {test} from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {readFileSync} from "node:fs";
const out=await build({entryPoints:["src/lib/personnel-read-access.ts"],bundle:true,write:false,platform:"node",format:"esm"});
const {agentPersonnel,scopedPersonnel,scopedCapabilities}=await import("data:text/javascript;base64,"+Buffer.from(out.outputFiles[0].text).toString("base64"));
const row=(memberId,workflowId,employeeType="AI")=>({memberId,workflowId,profile:{name:"Agent",employeeType,phone:"private",contactPerson:"private"},teamIds:["allowed","hidden"],promptSuffix:"secret",promptKey:"secret",masterVersion:"secret",sourceVersion:"secret",workflowVersion:"secret",responsibility:"role",behavior:"personality",capabilities:[{}],integratedTools:[{}]});
const teams=[{id:"allowed",agentIds:["agent","other"]}];
test("Scoped read uses exact current routing IDs, filters humans and ambiguous identities, strips hidden teams and metadata",()=>{
 const all=[row(1,"agent"),row(2,"other"),row(3,"human","Human"),row(4,"duplicate"),row(5,"duplicate"),row(6,null)];
 const result=scopedPersonnel(all,["agent","human","duplicate"],teams);
 assert.deepEqual(result.map(p=>p.memberId),[1]);assert.deepEqual(result[0].teamIds,["allowed"]);
 assert.equal(result[0].responsibility,"role");assert.equal(result[0].behavior,"personality");
 assert.doesNotMatch(JSON.stringify(result),/private|hidden|secret/);
 assert.deepEqual(scopedPersonnel(all,[],teams),[]);
});
test("Capability read omits ungranted catalog, technical IDs and management policy",()=>{
 const live={version:1,memberId:1,workflowVersion:"technical",policyEditable:true,editable:false,personnelVersion:"1.2",catalog:{Tools:["Allowed","Hidden"]},policy:{groups:{Tools:["Allowed"]}},descriptions:{Tools:{Allowed:"Visible description",Hidden:"secret",Missing:"secret"},Skills:{Other:"secret"}},capabilities:[{id:"technical",name:"Tools",mode:"selected",selected:["Allowed","Missing"],excluded:[]}],integratedTools:[{id:"technical",name:"Built-in"}]};
 const r=scopedCapabilities(live);assert.equal(r.policyEditable,false);assert.deepEqual(r.capabilities[0].selected,["Allowed"]);assert.equal(r.integratedTools[0].name,"Built-in");assert.deepEqual(r.descriptions,{Tools:{Allowed:"Visible description"}});assert.doesNotMatch(JSON.stringify(r),/Hidden|technical|Missing|catalog|"policy":/);
});
test("Read API checks current grants before detail and retains admin origin guard",()=>{
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8"),ui=readFileSync("src/components/personnel-preview.tsx","utf8"),workspace=readFileSync("src/components/teams-workspace.tsx","utf8");
 assert.match(api,/getDirectoryAccess\(session.user.id,session.user.role,config.directoryUrl/);
 assert.match(api,/!rows.some\(p=>p.memberId===id\)/);assert.match(api,/writeEnabled:false,admin:false/);
 assert.match(api,/guardWorkforceRequest\(req,\{admin:true,write:true\}\)/);
 assert.match(ui,/const writeEnabled=admin&&serverWriteEnabled/);assert.match(ui,/admin&&tab==="Versionen"/);assert.match(ui,/admin&&!isRuntimeAgentId\(base\?\.workflowId\)\?workflowEditorUrl/);assert.match(workspace,/data\?\.createEnabled===true/);assert.match(ui,/hireRequested.current/);
 assert.match(workspace,/if\(other.dirty\|\|own.dirty\)setPending/);assert.match(workspace,/onEditState=\{reportDrawerState\}/);
});

test("Personnel administration includes only executable AI records; legacy humans remain outside the portal",()=>{
 const records=[row(1,"agent"),row(2,null,"Human"),row(3,null),row(4,"unexpected","Human")];
 assert.deepEqual(agentPersonnel(records).map(p=>p.memberId),[1]);
 assert.equal(records.length,4); // no mutation or deletion of the migration source
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8");
 assert.match(api,/agentPersonnel\(parsePersonnel\(raw\)\)/);
 assert.match(api,/if\(!current\)return json\(\{error:"KI-Personalakte nicht gefunden."\},404\)/);
});

test("Dismissal and hiring require admin UI and server authorization, explicit capability and confirmation",()=>{
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8"),ui=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(api,/guardWorkforceRequest\(req,\{admin:true,write:true\}\)/);
 assert.match(api,/!state.dismissibleMemberIds.includes\(input.memberId\)/);
 assert.match(api,/current.version!==input.expectedVersion/);
 assert.match(api,/confirmedPersonnelDismissal\(data,current,purge\)/);
 assert.match(api,/remaining.rows.some\(p=>p.memberId===current.memberId\|\|p.workflowId===current.workflowId\)/);
 assert.match(ui,/admin&&dismissEnabled&&/);assert.match(ui,/dismissTarget&&/);
 assert.match(readFileSync("src/components/hire-agent.tsx","utf8"),/Neues Teammitglied einstellen/);assert.match(ui,/<HireAgent /);assert.match(ui,/Teammitglied entlassen/);
 assert.doesNotMatch(ui,/KI-Mitarbeiter anlegen/);
});

test("Agent avatar update uses the admin write gate and existing versioned Personnel publish",()=>{
 const api=readFileSync("src/app/api/workforce/personnel/route.ts","utf8"),ui=readFileSync("src/components/personnel-preview.tsx","utf8");
 assert.match(api,/guardWorkforceRequest\(req,\{admin:true,write:true\}\)/);assert.match(api,/!validPersonnelAvatar\(b.image\)/);assert.match(api,/current.version!==b.expectedVersion/);assert.match(api,/profile:\{\.\.\.expected.profile,image:b.image\}/);assert.match(ui,/avatarEditable=!!\(admin&&writeEnabled&&base&&!dirty/);assert.match(ui,/action:"publishAvatar",memberId:target.memberId,expectedVersion:target.version,image/);assert.doesNotMatch(ui,/<label>Bild-URL/);
});


test("Scoped readers never receive the optional mail-management metadata",()=>{const p={...row(1,"agent"),mailConfiguration:{addressEditable:true,signature:"private signature"}};const out=scopedPersonnel([p],["agent"],teams);assert.equal(out[0].mailConfiguration,undefined);assert.doesNotMatch(JSON.stringify(out),/private signature|addressEditable/);});

test("Scoped readers do not receive model-management metadata",()=>{const p={...row(1,"agent"),modelConfiguration:{provider:"openai",selectedModelId:null,defaultModelId:"gpt-default",allowedModelIds:["gpt-default","private-model"]}};assert.equal(scopedPersonnel([p],["agent"],teams)[0].modelConfiguration,undefined);});
