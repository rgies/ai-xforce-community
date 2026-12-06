import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const code = (lines) => {
  const run = spawnSync(process.execPath,
    ["--experimental-strip-types", "--input-type=module", "-e", lines.join("\n")],
    { encoding: "utf8" });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PASS/);
};

test("@agent mention completion preserves surrounding text and caret", () => {
  const moduleUrl = new URL("../src/lib/chat-mentions.ts", import.meta.url).href;
  code([
    'import { findMention, insertMention, leadingAgentMention } from ' + JSON.stringify(moduleUrl) + ';',
    'const text = "Bitte @Cl heute";',
    'const candidate = findMention(text, 9);',
    'if (!candidate || candidate.query !== "Cl") throw Error("missing mention");',
    'const next = insertMention(text, candidate, "Clara");',
    'if (next.text !== "Bitte @Clara heute" || next.caret !== 13) throw Error(JSON.stringify(next));',
    'if (findMention("email@domain.de", 8)) throw Error("email is not a mention");',
    'if (!findMention("@", 1)) throw Error("bare @ should show the menu");',
    'const agents=[{id:"a",name:"Alex"},{id:"b",name:"Alex Test"}];',
    'if(leadingAgentMention("@Alex Test Aufgabe",agents)?.id!=="b"||leadingAgentMention("@Alex Aufgabe",agents)?.id!=="a"||leadingAgentMention("@AlexPlus",agents)||leadingAgentMention("@Alex Aufgabe",[agents[0],{...agents[0],id:"c"}]))throw Error("leading mention routing");',
    'console.log("PASS");',
  ]);
});

test("chat requests use ONLY protected adjacent facade path, not n8n REST API", () => {
  const moduleUrl = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;
  code([
    'import { createWorkforceGateway } from ' + JSON.stringify(moduleUrl) + ';',
    'let calls = [];',
    'globalThis.fetch = async (url, opts) => {',
    ' calls.push({url: String(url), opts});',
    ' return new Response(JSON.stringify({version:2, mode:"operational", agentId:"mia-workflow",',
    ' agentName:"Mia",reply:"Auftrag erhalten."}), {status:200});',
    '};',
    'const c={version:2, directoryUrl:"http://n8n:5678/webhook/ai-xforce/directory",',
    ' headerToken:"demo-secret", updatedAt:""};',
    'const g=createWorkforceGateway(c);',
    'const result=await g.sendMessage({agentId:"mia-workflow",',
    ' message:"Erstelle drei Vorschläge.", sessionId:"a".repeat(40),userContext:{personId:"portal:"+"b".repeat(40),displayName:"Anna",role:"admin",type:"human",channel:"PortalChat"}});',
    'if (result.reply !== "Auftrag erhalten.") throw Error("invalid response");',
    'if (calls.length !== 1 || calls[0].url !==',
    ' "http://n8n:5678/webhook/ai-xforce/chat-v2") throw Error("wrong path");',
    'if (calls[0].opts.method !== "POST" ||',
    ' calls[0].opts.headers["X-Internal-Token"] !== "demo-secret") throw Error("auth mismatch");',
    'const sent=JSON.parse(calls[0].opts.body);',
    'if (sent.agentId !== "mia-workflow" || sent.sessionId !== "a".repeat(40) || sent.userContext.displayName !== "Anna" || sent.userContext.personId !== "portal:"+"b".repeat(40)) throw Error("payload");',
    'console.log("PASS");',
  ]);
});

test("chat rejects malformed n8n replies and impossible recipient IDs", () => {
  const moduleUrl = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;
  code([
    'import { createWorkforceGateway } from ' + JSON.stringify(moduleUrl) + ';',
    'globalThis.fetch = async () => new Response(JSON.stringify({version:2,mode:"operational",',
    ' agentId:"someone-else",agentName:"Other",reply:"Hello"}),{status:200});',
    'const g=createWorkforceGateway({version:2,',
    ' directoryUrl:"https://example.test/webhook/directory",headerToken:"token",updatedAt:""});',
    'for(const args of [{agentId:"../../x",message:"Hi",sessionId:"a".repeat(40)},',
    '                   {agentId:"mia-workflow",message:"Hi",sessionId:"a".repeat(40),userContext:{personId:"portal:"+"b".repeat(40),displayName:"Anna",role:"admin",type:"human",channel:"PortalChat"}}]) {',
    ' try { await g.sendMessage(args); throw Error("accepted invalid call"); }',
    ' catch(e) { if(!String(e.message).includes("Ungültig")) throw e; }',
    '}',
    'console.log("PASS");',
  ]);
});

test("Chat session identity comes from authenticated user and conversation", () => {
  const server = readFileSync(new URL("../src/app/api/workforce/chat/route.ts", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../src/components/chat-panel.tsx", import.meta.url), "utf8");
  assert.match(server, /session\.user\.id/);
  assert.match(server, /body\.conversationId/);
  assert.match(server, /createHash\("sha256"\)/);
  assert.doesNotMatch(server, /sourceChannel:\s*"InternalChat"/);
  assert.match(panel, /crypto\.randomUUID\(\)/);
  assert.match(panel, /activeConversationId/);
  assert.match(panel, /requestId = crypto\.randomUUID\(\)/);
});

test("User Context is server-derived and the gateway validates the human response contract", () => {
  const server = readFileSync(new URL("../src/app/api/workforce/chat/route.ts", import.meta.url), "utf8");
  assert.match(server, /personId: "portal:" \+ createHash\("sha256"\)\.update\(userId\)/);
  assert.match(server, /displayName: session\.user\.name/);
  assert.doesNotMatch(server, /body\.userContext/);
  assert.match(server, /isAdministrator\(session\.user\.role\)/);
  assert.match(readFileSync(new URL("../src/lib/workforce-gateway.ts", import.meta.url), "utf8"), /result\.mode !== "operational" && result\.mode !== "conversation"/);
});

test("Both human roles accept the operational contract; legacy conversation replies remain compatible", () => {
  const moduleUrl = new URL("../src/lib/workforce-gateway.ts", import.meta.url).href;
  code([
    'import { createWorkforceGateway } from ' + JSON.stringify(moduleUrl) + ';',
    'let mode = "operational", version = 2;',
    'globalThis.fetch = async (url,opts) => {',
    ' if(!String(url).endsWith("/chat-v2")) throw Error("legacy path");',
    ' return new Response(JSON.stringify({version,mode,agentId:"mia-workflow",agentName:"Mia",reply:"Hallo Anna"}),{status:200});',
    '};',
    'const g=createWorkforceGateway({version:2,directoryUrl:"https://example.test/webhook/directory",headerToken:"token",updatedAt:""});',
    'const args={agentId:"mia-workflow",message:"Hi",sessionId:"a".repeat(40),userContext:{personId:"portal:"+"b".repeat(40),displayName:"Anna",role:"user",type:"human",channel:"PortalChat"}};',
    'for (const role of ["user","admin"]) { args.userContext.role=role; for (const expected of ["operational","conversation"]) { mode=expected; if((await g.sendMessage(args)).mode!==expected)throw Error("wrong mode"); } }',
    'for (const state of [{version:2,mode:"review"},{version:2,mode:"unknown"},{version:1,mode:"conversation"}]) {',
    ' ({version,mode}=state); try {await g.sendMessage(args);throw Error("accepted unsafe response");}',
    ' catch(e){if(!String(e.message).includes("Ungültige Chat-Antwort")) throw e;}',
    '}',
    'console.log("PASS");',
  ]);
});

test("Named team chat forwards the selected scope and rejects missing or mismatched echo",()=>{
 const moduleUrl=new URL("../src/lib/workforce-gateway.ts",import.meta.url).href;
 code([
  'import {createWorkforceGateway} from '+JSON.stringify(moduleUrl)+';',
  'const teamId="12345678-1234-1234-1234-123456789abc";let echoed=teamId,actual;',
  'globalThis.fetch=async(url,opts)=>{actual=JSON.parse(opts.body);return new Response(JSON.stringify({version:2,mode:"operational",agentId:"agent-mia",agentName:"Mia",reply:"ok",teamId:echoed}));};',
  'const g=createWorkforceGateway({version:2,directoryUrl:"https://example.test/directory",headerToken:"test",updatedAt:""});',
  'const args={agentId:"agent-mia",message:"Hi",sessionId:"a".repeat(40),teamId,userContext:{personId:"portal:"+"b".repeat(40),displayName:"Test",role:"admin",type:"human",channel:"PortalChat"}};',
  'if((await g.sendMessage(args)).teamId!==teamId||actual.teamId!==teamId)throw Error("scope lost");',
  'for(const bad of [undefined,"global","default"]){echoed=bad;let rejected=false;try{await g.sendMessage(args)}catch{rejected=true}if(!rejected)throw Error("scope mismatch accepted");}',
  'console.log("PASS");'
 ]);
});
