import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const wf=JSON.parse(readFileSync(new URL("../n8n/workflows/company-brain-nightly-learn.json",import.meta.url),"utf8"));
const n=Object.fromEntries(wf.nodes.map(x=>[x.name,x]));

test("nightly learn reads recent logs incl. portal chats, never the restricted dialog",()=>{
 const q=n["Load Unprocessed Logs"].parameters.query;
 assert.match(q,/processed_for_wiki = false/);
 assert.match(q,/<> 'PortalChatRestricted'/);
 assert.doesNotMatch(q,/NOT IN \('PortalChat'/);
 assert.match(q,/interval '1 hour'/);
 assert.match(q,/LIMIT \$1::int/);
});

test("logs are marked processed only after the capture branch, and capture is versioned",()=>{
 assert.deepEqual(wf.connections["Parse Candidates"].main[0].map(c=>c.node),["Split Candidates","Mark Logs Processed"]);
 assert.ok(n["Split Candidates"].position[1]<n["Mark Logs Processed"].position[1],"Capture-Zweig muss in v1-Reihenfolge zuerst laufen");
 assert.equal(n["Capture Knowledge"].parameters.workflowId.value,"{{WORKFLOW:Company Brain - Capture}}");
 assert.equal(n["Capture Knowledge"].parameters.mode,"each");
 assert.match(n["Parse Candidates"].parameters.jsCode,/slice\(0, 5\)/);
 assert.match(n["Parse Candidates"].parameters.jsCode,/'gültig bis '/);
});

test("expired nightly learnings are archived via curate, not deleted",()=>{
 assert.match(n["Read Expired Learnings"].parameters.query,/gültig bis/);
 assert.equal(n["Archive Expired Learning"].parameters.workflowInputs.value.action,"archive");
 assert.ok(!wf.nodes.some(x=>/DELETE FROM/i.test(x.parameters.query??"")));
});
