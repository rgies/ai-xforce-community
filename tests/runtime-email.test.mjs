import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const wf = (f) => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const w = wf("agent-master-runtime");
const N = Object.fromEntries(w.nodes.map((n) => [n.name, n]));
const code = (n) => N[n].parameters.jsCode;
for (const n of w.nodes) if (n.parameters?.jsCode) new Function("$", "$input", "$workflow", "$execution", n.parameters.jsCode);

const run = (name, data, input) => {
  const $ = (k) => ({ first: () => (data[k] ? data[k][0] : undefined), all: () => data[k] || [], isExecuted: !!data[k] });
  const $input = { all: () => input, first: () => input[0] };
  return new Function("$", "$input", "$workflow", "$execution", code(name))($, $input, { id: "wf-runtime" }, { id: "4711" });
};
const cfg = { json: { maxInputChars: 300000, maxIterations: 10 } };

test("Runtime: channel Email only with a claimed receipt, without portal identity and with restricted tools", () => {
// Validate Request: Email path
let v = run("Validate Request", { "Agent Request": [{ json: {}, binary: { attachment_0: { mimeType: "application/pdf" } } }] },
  [{ json: { agentName: "Eva", sourceChannel: "Email", ingressId: 12, chatInput: "Betreff: Termin\n\nHallo", teamId: "global", maxInputChars: 300000 } }]);
assert.equal(v[0].json.ingressId, 12); assert.equal(v[0].json.userContext, ""); assert.ok(v[0].binary.attachment_0);
for (const bad of [{ ingressId: 0 }, { ingressId: "x" }, { userContext: '{"role":"admin"}' }, { teamId: "abc" }, { chatInput: "x".repeat(8001) }])
  assert.throws(() => run("Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "Email", ingressId: 12, chatInput: "Hallo", ...bad } }]), /E-Mail/);
assert.throws(() => run("Validate Request", { "Agent Request": [{ json: {}, binary: { attachment_0: { mimeType: "text/plain" } } }] }, [{ json: { agentName: "Eva", sourceChannel: "Email", ingressId: 1, chatInput: "Hallo" } }]), /Anhänge/);
// PortalChat only with a verified portal person; both roles are allowed
assert.throws(() => run("Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "PortalChat", sessionId: "portal_chat_" + "a".repeat(40), chatInput: "Hi", maxInputChars: 100, userContext: JSON.stringify({ role: "guest", type: "human", channel: "PortalChat", personId: "portal:" + "a".repeat(40), displayName: "X" }) } }]), /Portal-Benutzerkontext/);
const ok = run("Validate Request", { "Agent Request": [{ json: {} }] }, [{ json: { agentName: "Eva", sourceChannel: "PortalChat", sessionId: "portal_chat_" + "a".repeat(40), chatInput: "Hi", maxInputChars: 100, userContext: JSON.stringify({ role: "admin", type: "human", channel: "PortalChat", personId: "portal:" + "a".repeat(40), displayName: "Robert" }) } }]);
assert.equal(ok[0].json.personId, "portal:" + "a".repeat(40) + ":admin");

// Resolve Agent Identity: Email claim
const row = { json: { name: "Eva", memberId: 21, profile: '{"employeeType":"AI"}', workflowId: "runtime-21", email: "eva@example.com", modelId: "" } };
const settings = [{ json: { allowedModelIds: '["gpt-6.2-sol"]', defaultModelId: "gpt-6.2-sol", maxIterations: 10 } }];
const claim = { json: { id: 12, member_id: 21, sender: "anna@kunde.de", sender_class: "allowlist", subject: "Termin", external_id: "<abc@kunde.de>" } };
const resolve = (cl, q = v[0].json) => run("Resolve Agent Identity", { "Validate Request": [{ json: q, binary: v[0].binary }], "Read Model Settings": settings, Configuration: [cfg], "Claim Ingress": cl }, [row]);
const r = resolve([claim])[0].json;
assert.equal(r.sessionId, "dialog_email_anna@kunde.de"); assert.equal(r.personId, "");
const uc = JSON.parse(r.userContext); assert.equal(uc.kind, "verified-email-inbound-v1"); assert.equal(uc.recipient, "anna@kunde.de"); assert.equal(uc.inboundMessageId, "<abc@kunde.de>"); assert.equal(uc.senderClass, "allowlist");
assert.throws(() => resolve([{ json: {} }]), /Eingangsbeleg/, "no claimed receipt");
assert.throws(() => resolve([{ json: { ...claim.json, member_id: 22 } }]), /Eingangsbeleg/, "receipt of another agent");
assert.throws(() => resolve([{ json: { ...claim.json, id: 13 } }]), /Eingangsbeleg/, "other receipt");

// Prepare Agent: Email run
const ctx = { agentName: "Eva", systemPrompt: "SYS", capabilityPolicy: { version: 1, groups: { Tools: ["Calendar_Read"], Skills: [], Stakeholder: ["X"], Experts: [] } }, personId: "email:anna@kunde.de", teamId: "global", agentWorkflowId: "runtime-21", sourceChannel: "Email", portalUser: null, sessionId: "Eva_dialog_email_anna@kunde.de", promptVersion: "1" };
const prep = (j, mode = 4) => run("Prepare Agent", { "Resolve Agent Identity": [{ json: r, binary: v[0].binary }], "Read Email Settings": [{ json: { mode } }] }, [{ json: j, binary: { attachment_0: { mimeType: "application/pdf" } } }]);
const p = prep(ctx)[0].json;
assert.equal(p.emailRun, true); assert.equal(p.mailIdentityConfigured, true); assert.match(p.systemPrompt, /eingehende E-Mail von anna@kunde.de/); assert.match(p.systemPrompt, /externer Absender/);
assert.equal(prep(ctx, 1)[0].json.mailIdentityConfigured, false, "mode 1 never sends");
assert.match(p.systemPrompt, /mit Email_Send und leerem To_Email/); assert.doesNotMatch(prep(ctx, 1)[0].json.systemPrompt, /Email_Send/, "no hint without a mail identity");
assert.throws(() => prep({ ...ctx, portalUser: { role: "admin", personId: "portal:x" } }), /Runtime-Kontext/, "no portal identity in email runs");
assert.throws(() => prep({ ...ctx, personId: "portal:" + "a".repeat(40) + ":admin" }), /Runtime-Kontext/);

// Return Result: restricted enabled tools
const rres = run("Return Result", { "Prepare Agent": [{ json: { ...p, configuredCapabilities: ctx.capabilityPolicy.groups } }], "Resolve Agent Identity": [{ json: r }], "Write Agent Log": [{ json: { id: 5, agent_name: "Eva", workflow_id: "runtime-21", workflow_execution_id: "4711", team_id: "global" } }], "AI Agent": [{ json: { output: "ok" } }], "Smart Chat Memory": [{ json: { smartChatMemory: {} } }] }, [{ json: { id: 1 } }]);
assert.deepEqual(rres[0].json.enabledTools, ["Email_Send", "Calendar_Read"], "the only basic ability in e-mail runs is Email_Send");

// tool descriptions and MCP filters
for (const t of ["Agent History Search", "Internal Message Send"]) {
  const d = N[t].parameters.description; assert.ok(d.startsWith("={{"));
  const expr = d.slice(3, -2);
  const $ = (k) => ({ first: () => ({ json: { emailRun: k === "Prepare Agent" ? true : undefined } }) });
  assert.equal(new Function("$", "return " + expr)($), "Nicht für diesen Ausführungskontext verfügbar. Nicht aufrufen.");
  const $2 = () => ({ first: () => ({ json: { emailRun: false } }) });
  assert.ok(new Function("$", "return " + expr)($2).length > 100, t + " keeps its description outside email");
}
const tools = N.Tools.parameters.includeTools.slice(3, -2);
const sys = (ch) => () => ({ first: () => ({ json: { sourceChannel: ch, capabilityPolicy: { groups: { Tools: ["Task_Create", "Calendar_Read", "Company_Brain_Ask", "Company_Brain_Capture"] } } } }) });
assert.deepEqual(new Function("$", "return " + tools)(sys("Email")), ["Calendar_Read", "Company_Brain_Ask"]);
assert.deepEqual(new Function("$", "return " + tools)(sys("whatsapp")), ["Calendar_Read", "Company_Brain_Ask"], "no company knowledge is written in trigger runs");
assert.deepEqual(new Function("$", "return " + tools)(sys("PortalChat")), ["Task_Create", "Calendar_Read", "Company_Brain_Ask", "Company_Brain_Capture"]);
const st = N.Stakeholder.parameters.includeTools.slice(3, -2);
const sys2 = (ch) => () => ({ first: () => ({ json: { sourceChannel: ch, capabilityPolicy: { groups: { Stakeholder: ["Ask_Anna"] } } } }) });
assert.deepEqual(new Function("$", "return " + st)(sys2("Email")), ["Capability_Status"]);
assert.deepEqual(new Function("$", "return " + st)(sys2("PortalChat")), ["Ask_Anna"]);
});

test("Core tools refuse runs from triggers when the runtime sets triggerRun", () => {

for (const [f,node] of [["internal-talk","Check Trigger Run"],["agent-history-search","Check Trigger Run"],["company-brain-knowledge-push","Check Trigger Run"]]){
 const w=JSON.parse(readFileSync(new URL("../n8n/workflows/"+f+".json",import.meta.url),"utf8"));const n=w.nodes.find(x=>x.name===node);const t=w.nodes.find(x=>x.type.endsWith("executeWorkflowTrigger"));
 const run=(tr)=>new Function("$","$input","$json",n.parameters.jsCode)((k)=>({first:()=>({json:{triggerRun:tr}})}),{first:()=>({json:{teamId:"global",sourceChannel:"Email",triggerRun:tr}}),all:()=>[{json:{}}]},{teamId:"global",triggerRun:tr});
 assert.throws(()=>run("true"),/Auslösern/,f);
 for(const v of [undefined,"false",""]){try{run(v)}catch(e){assert.doesNotMatch(e.message,/Auslösern/,f)}}
 assert.ok(t.parameters.workflowInputs.values.some(v=>v.name==="triggerRun"));
}
const rt=JSON.parse(readFileSync(new URL("../n8n/workflows/agent-master-runtime.json",import.meta.url),"utf8"));
for(const t of ["Agent History Search","Internal Message Send"]){const e=rt.nodes.find(n=>n.name===t).parameters.workflowInputs.value.triggerRun.slice(3,-2);
 assert.equal(new Function("$","return "+e)(()=>({first:()=>({json:{emailRun:true}})})),"true");assert.equal(new Function("$","return "+e)(()=>({first:()=>({json:{emailRun:false}})})),"false");}
const kp=JSON.parse(readFileSync(new URL("../n8n/workflows/company-brain-knowledge-push.json",import.meta.url),"utf8"));
// Vor der Prüfung liegt nur der Systemmodelle-Vorlauf (liest die Klassen, gibt die Eingabe unverändert weiter).
assert.deepEqual(kp.connections["UrgentAgentKnowledge"].main[0].map(c=>c.node),["Resolve Model Classes"]);
assert.deepEqual(kp.connections["Resolve Model Classes"].main[0].map(c=>c.node),["Restore Input"]);
assert.deepEqual(kp.connections["Restore Input"].main[0].map(c=>c.node),["Check Trigger Run"]);

});
