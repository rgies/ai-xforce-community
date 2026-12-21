import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const wf=f=>JSON.parse(readFileSync(new URL("../n8n/workflows/"+f,import.meta.url),"utf8"));
const node=(w,n)=>w.nodes.find(x=>x.name===n);
const curator=wf("learning-brain-curator.json"),adopt=wf("learning-insight-adopt.json");

test("Curator proposes hypotheses only as an approval of Learning_Insight_Adopt; adopting is the tool's job",()=>{
 const schema=node(curator,"Ensure Curation Schema").parameters.query;
 assert.match(schema,/INSERT INTO public\.ai_xforce_approvals/);
 assert.match(schema,/VALUES\('Learning_Insight_Adopt',p_cfg->>'adoptWorkflowId','internal'/);
 assert.doesNotMatch(schema,/company_brain_capture|WORKFLOW:Company Brain/,"the curator never writes the Company Brain itself");
 assert.match(node(curator,"Configuration").parameters.jsCode,/adoptWorkflowId:'\{\{WORKFLOW:Learning Insight - Adopt\}\}'/);
});

test("Curator thresholds live in configuration and the database, not in the model",()=>{
 const cfg=node(curator,"Configuration").parameters.jsCode;
 for(const k of ["minSupport:3","minSources:2","validatedSupport:10","approvalTtlDays:7"])assert.ok(cfg.includes(k),k);
 const schema=node(curator,"Ensure Curation Schema").parameters.query;
 assert.match(schema,/h\.decision='rejected' AND nsup<=coalesce\(h\.proposed_support,0\)/,"rejected without new evidence is not proposed again");
 assert.match(schema,/&&allids\) THEN RAISE EXCEPTION/,"one observation belongs to at most one hypothesis");
 assert.equal(node(curator,"Prepare Test Schema").parameters.query,"{{ $('Ensure Curation Schema').params.query }}");
});

test("Learning Insight - Adopt runs only after approval through the Autonomy Gate and stores the approved sentence",()=>{
 assert.equal(adopt.settings.callerPolicy,"workflowsFromAList");
 assert.equal(adopt.settings.callerIds,"{{WORKFLOW:Autonomy Gate}}");
 assert.match(node(adopt,"Validate Approved Call").parameters.jsCode,/j\.xforce\?\.approved!==true/);
 assert.equal(node(adopt,"Capture Knowledge").parameters.workflowId.value,"{{WORKFLOW:Company Brain - Capture}}");
 assert.match(node(adopt,"Prepare Capture").parameters.jsCode,/client_key:'learning-insight:'\+c\.hypothesis_id/);
});
