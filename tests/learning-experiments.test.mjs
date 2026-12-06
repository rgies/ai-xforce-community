import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import ts from "typescript";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
const {outputText}=ts.transpileModule(read("src/lib/learning-experiments.ts"),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}});
const {parseProposalRef,parseExperimentRequest,parseExperimentDetail,parseExperimentSummary}=await import("data:text/javascript;base64,"+Buffer.from(outputText).toString("base64"));
const id="11111111-1111-4111-8111-111111111111",transfer="22222222-2222-4222-8222-222222222222";
const plan={metric:"Laufzeit",unit:"s",baseline:10,target:8,direction:"lower",method:"Gleiche Testfälle",guard:"Qualität gleich",baseline_evidence:"Test"};
test("measurement plan requires explicit approval and genuine target",()=>{
 const payload={...parseProposalRef(transfer+":1"),approved:true,plan};
 assert.ok(parseExperimentRequest({action:"plan",payload}));
 assert.equal(parseExperimentRequest({action:"plan",payload:{...payload,approved:false}}),null);
 assert.equal(parseExperimentRequest({action:"plan",payload:{...payload,plan:{...plan,target:12}}}),null);
 assert.equal(parseProposalRef(transfer+":0"),null);
 assert.equal(parseExperimentRequest({action:"evaluate",payload:{approved:true,experiment_id:id,task_id:1,evaluation:{actual:7,guard_passed:true,evidence:"",assessment:"Test"}}}),null);
});
test("task draft keeps immutable reference and manual approval",()=>{
 const x={found:true,experiment_id:id,task_created:false,already_evaluated:false,experiment:{id,transfer_id:transfer,proposal_index:1,plan,created_at:"2026-12-03T00:00:00Z",task_id:null,learning_id:null,evaluated_at:null,evaluation:null},task_draft:{title:"Test",description:"[Learning Experiment: "+id+"]\nTest",expectedOutcome:"Test",triggerType:"manual",completionMode:"review"}};
 assert.ok(parseExperimentDetail(x));
 assert.deepEqual(parseExperimentDetail(parseExperimentDetail(x)),parseExperimentDetail(x));
 assert.equal(parseExperimentDetail({...x,task_draft:{...x.task_draft,completionMode:"auto"}}),null);
 assert.equal(parseExperimentDetail({...x,task_draft:{...x.task_draft,description:"Kein Bezug"}}),null);
 assert.equal(parseExperimentSummary({planned:2,pending:1,evaluated:1,target_met:1,target_missed:0,guard_failed:0}).target_met,1);
});
test("experiment writes are origin and admin protected; task creation stays in existing form",()=>{
 const api=read("src/app/api/workforce/knowledge/experiments/route.ts"),page=read("src/app/dashboard/tasks/page.tsx"),ui=read("src/components/learning-experiment.tsx");
 assert.match(api,/guardWorkforceRequest\(request,\{admin:true,write:true\}\)/);
 assert.match(page,/isAdministrator\(session.user.role\)/);
 assert.match(ui,/\/dashboard\/tasks\?experiment=/);
 assert.doesNotMatch(ui,/action:\s*["']start["']/);
});
