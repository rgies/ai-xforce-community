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
 assert.match(q,/\$10, \(\$3 = 'PortalChatRestricted'\)\)/);
 assert.doesNotMatch(q,/\$10 <> 'global'/);
});
