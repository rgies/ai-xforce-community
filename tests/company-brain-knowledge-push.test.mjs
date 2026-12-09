import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const load=f=>JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}`,import.meta.url),"utf8"));
const byName=wf=>Object.fromEntries(wf.nodes.map(x=>[x.name,x]));
const push=byName(load("company-brain-knowledge-push.json"));
const runtime=byName(load("agent-master-runtime.json"));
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
 const wi=runtime["Company Brain Knowledge Push"].parameters.workflowInputs;
 assert.match(wi.value.requestedBy,/portalUser\?\.type === 'human'/);
 assert.match(wi.value.requestedBy,/displayName/);
 assert.ok(wi.schema.some(s=>s.id==="requestedBy"));
 assert.match(ingestion,/verifizierte Person als AUFTRAGGEBER/);
});
