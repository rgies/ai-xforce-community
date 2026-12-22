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

test("Scout reads only what humans wrote and keeps its state in the schema seed",()=>{
 const scout=wf("learning-brain-scout.json");
 const q=node(scout,"Read Eligible Logs").parameters.query;
 assert.match(q,/a\.origin='human' AND a\.source_channel<>'PortalChatRestricted'/);
 assert.doesNotMatch(q,/agent_output/,"the agent's answer is no human observation");
 assert.match(node(scout,"Configuration").parameters.jsCode,/promptKey:'learning\.extraction\.v2'/);
 const seed=readFileSync(new URL("../n8n/seed/brains.sql",import.meta.url),"utf8");
 for(const s of ["learning_brain_scout_state","learning_brain_scout_processed","FUNCTION learning_brain_scout_commit"])assert.ok(seed.includes(s),s);
});

test("Task acceptance rating feeds the Learning Brain without blocking the acceptance",()=>{
 const tasks=wf("tasks-api.json");
 assert.deepEqual(tasks.connections["Prepare Action"].main[0].map(c=>c.node),["Apply Review"]);
 assert.deepEqual(tasks.connections["Apply Review"].main[0].map(c=>c.node),["Route Task Action"]);
 const code=node(tasks,"Apply Review").parameters.jsCode;
 assert.match(code,/client_key:'task:'\+r\.id\+':'\+r\.runId/);
 assert.match(code,/source:'tasks\.task: '\+r\.id/,"one task is one independent source for the curator");
 assert.match(code,/reviewRatingAvailable:true/);
 const capture=node(tasks,"Capture Task Observation");
 assert.equal(capture.onError,"continueRegularOutput");
 assert.equal(capture.parameters.workflowId.value,"{{WORKFLOW:Learning Brain Access}}");
 assert.match(node(curator,"Read Curation Input").parameters.query,/r\.client_key LIKE 'task:%'/);
});
