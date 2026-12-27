import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
const dir=new URL("../n8n/workflows/",import.meta.url);
const workflows=readdirSync(dir).filter(f=>f.endsWith(".json")).map(f=>({f,w:JSON.parse(readFileSync(new URL(f,dir),"utf8"))}));

test("Portal facades (webhook with header token) never store successful runs: the token would sit in the execution data",()=>{
 const facades=workflows.filter(({w})=>w.nodes.some(n=>n.type==="n8n-nodes-base.webhook"&&n.parameters?.authentication==="headerAuth"));
 assert.ok(facades.length>=20,"expected the portal facades");
 const open=facades.filter(({w})=>w.settings?.saveDataSuccessExecution!=="none").map(({f})=>f);
 assert.deepEqual(open,[]);
});

test("Agent Log - Write leaves every channel except the restricted portal dialog to Nightly Learn (team and portal chats included)",()=>{
 const {w}=workflows.find(({f})=>f==="agent-log-write.json");
 const q=w.nodes.find(n=>n.name==="Insert Agent Log").parameters.query;
 assert.match(q,/\(private OR \$3::text = 'PortalChatRestricted'\),/);
 assert.doesNotMatch(q,/\$10 <> 'global'/);
});

test("Agent Log - Write stores origin from one rule; Tasks API sessions count as automation",()=>{
 const {w}=workflows.find(({f})=>f==="agent-log-write.json");
 const q=w.nodes.find(n=>n.name==="Insert Agent Log").parameters.query;
 assert.match(q,/CASE WHEN \$11::text IN \('human','automation'\) THEN \$11::text ELSE agent_log_origin\(\$3::text, \$4::text\) END/);
 const m=w.nodes.find(n=>n.name==="Create or Migrate Agent Log Table").parameters.query;
 assert.match(m,/CREATE OR REPLACE FUNCTION agent_log_origin/);
 assert.match(m,/portal_chat_0\{7\}\[01\]\[a-f0-9\]\{32\}\$/);
 const tasks=JSON.stringify(workflows.find(({f})=>f==="tasks-api.json").w);
 assert.match(tasks,/'00000000'\+r\.runId/);
 assert.match(tasks,/'00000001'\+r\.runId/);
 const fn=t=>t.match(/CREATE OR REPLACE FUNCTION agent_log_origin[\s\S]*?\$fn\$;/)[0];
 assert.equal(fn(m),fn(readFileSync(new URL("../n8n/seed/postgres.sql",import.meta.url),"utf8")),"installer schema and workflow migration must share the rule");
});
