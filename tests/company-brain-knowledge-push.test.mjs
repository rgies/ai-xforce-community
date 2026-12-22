import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const load=f=>JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}`,import.meta.url),"utf8"));
const byName=wf=>Object.fromEntries(wf.nodes.map(x=>[x.name,x]));
const push=byName(load("company-brain-knowledge-push.json"));
const runtime=byName(load("agent-master-runtime.json")),tools=byName(load("agent-tools.json"));
const ingestion=readFileSync(new URL("../n8n/seed/prompts/brain-ingestion.md",import.meta.url),"utf8");

test("knowledge push has no team restriction",()=>{
 assert.equal(push["Validate Knowledge Scope"],undefined);
});

test("knowledge push forwards the verified requester to the ingestion check",()=>{
 const inputs=push["UrgentAgentKnowledge"].parameters.workflowInputs.values.map(v=>v.name);
 assert.ok(inputs.includes("requestedBy"));
 const prompt=push["Set Prompt1"].parameters.assignments.assignments[0].value;
 assert.match(prompt,/## AUFTRAGGEBER/);
 assert.match(prompt,/im Auftrag von/);
 assert.doesNotMatch(prompt,/\$\('UrgentAgentKnowledge'\)/,"Prompt nutzt nur die geprüften Angaben");
 assert.match(ingestion,/verifizierte Person als AUFTRAGGEBER/);
});

const check=json=>new Function("$",push["Check Trigger Run"].parameters.jsCode)(()=>({first:()=>({json})}))[0].json;
test("identity and requester come from the checked gate context, never from the model",()=>{
 const xforce={version:1,agentName:"Eva",sourceChannel:"PortalChat",userContext:{type:"human",displayName:"Robin"}};
 assert.deepEqual(check({knowledge:"F",xforce}),{knowledge:"F",agentName:"Eva",teamId:"",requestedBy:"Robin"});
 assert.deepEqual(check({knowledge:"F",agentName:"Mallory",requestedBy:"Chef",xforce:JSON.stringify(xforce)}),{knowledge:"F",agentName:"Eva",teamId:"",requestedBy:"Robin"});
 assert.equal(check({knowledge:"F",xforce:{...xforce,userContext:{type:"agent",displayName:"Tim"}}}).requestedBy,"");
 // direkte Aufrufer ohne Gate bleiben möglich
 assert.deepEqual(check({knowledge:"F",agentName:"Eva",teamId:"global",requestedBy:"Robin",triggerRun:"false"}),{knowledge:"F",agentName:"Eva",teamId:"global",requestedBy:"Robin"});
 for(const sourceChannel of ["Email","whatsapp"])assert.throws(()=>check({knowledge:"F",xforce:{...xforce,sourceChannel}}),/Auslösern/);
});

test("Company Brain is a catalog tool, not wired into the runtime",()=>{
 assert.equal(runtime["Company Brain Ask"],undefined);assert.equal(runtime["Company Brain Knowledge Push"],undefined);
 const v=n=>tools[n].parameters.workflowInputs.value;
 assert.equal(v("Company_Brain_Ask").target,"{{WORKFLOW:Company Brain Ask}}");assert.equal(v("Company_Brain_Capture").target,"{{WORKFLOW:Company Brain Knowledge Push}}");
 assert.doesNotMatch(v("Company_Brain_Capture").args,/agentName|requestedBy/);
 for(const n of ["Innovation_Brain_Ask","Innovation_Brain_Get","Innovation_Brain_Capture"])assert.doesNotMatch(tools[n].parameters.description+v(n).args,/Robert/);
});
