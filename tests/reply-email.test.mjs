// Reply_email: Antwort in E-Mail-Läufen über das Autonomy Gate, Empfänger nur aus Beleg, Freigabeempfänger oder Whitelist.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const send = read("email-send"), rt = read("agent-master-runtime"), gate = read("autonomy-gate"), sgc = read("set-global-context");
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const ctx = (extra = {}) => JSON.stringify({ sourceChannel: "Email", teamId: "global", ingressId: 7, memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21", ...extra });
function validate(input = {}, { ingress = [{ id: 7, member_id: 21, sender: "Anna@Kunde.de", status: "processing", fresh: true }], allow = [], mode = 2 } = {}) {
  const cfg = { callerWorkflowId: "runtime-21", toEmail: "", subject: "Re: Termin", html: "<p>Dienstag passt.</p>", attachmentIds: "", maxSubjectChars: 200, maxHtmlChars: 200000, maxAttachments: 3, fileContext: "null", runtimeMailContext: ctx(), recipientType: "reply", ...input };
  const data = { Configuration: [cfg], "Read Email Settings": [{ id: 1, mode, senderEmail: "system@example.com", approvalRecipient: "admin@example.com" }], "Read Email Accounts": [], "Read Ingress": ingress, "Read Allowlist": allow };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  return new Function("$", node(send, "Validate Request").parameters.jsCode)($)[0].json;
}

test("Email Send: reply goes only to the sender of this agent's receipt", () => {
  assert.equal(validate().toEmail, "anna@kunde.de");
  assert.equal(validate({}, { ingress: [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "done", fresh: true }] }).toEmail, "anna@kunde.de", "also after the run (approval later)");
  for (const ingress of [[], [{ id: 7, member_id: 22, sender: "anna@kunde.de", status: "processing", fresh: true }], [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "ignored", fresh: true }], [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "done", fresh: false }]])
    assert.equal(validate({}, { ingress }).valid, false);
  assert.match(validate({ toEmail: "x@evil.org" }).error, /nur an den Absender/);
  assert.match(validate({ attachmentIds: "11111111-2222-3333-4444-555555555555" }).error, /Anhänge/);
});

test("Email Send: internal and whitelist recipients in e-mail runs", () => {
  assert.equal(validate({ recipientType: "internal" }).toEmail, "admin@example.com");
  assert.equal(validate({ recipientType: "internal", toEmail: "x@y.de" }).valid, false);
  const allow = [{ id: 1, pattern: "*@partner.de", use: "recipient" }, { id: 2, pattern: "chef@firma.de", use: "sender" }];
  assert.equal(validate({ recipientType: "whitelist", toEmail: "Max@Partner.de" }, { allow }).toEmail, "max@partner.de");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "chef@firma.de" }, { allow }).valid, false, "sender-only entries are no recipients");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "a@sub.partner.de" }, { allow }).valid, false);
  assert.equal(validate({ recipientType: "other" }).valid, false);
  assert.equal(validate({ runtimeMailContext: ctx({ workflowId: "wfCustom" }), callerWorkflowId: "wfCustom" }).valid, false, "runtime agents only");
  assert.equal(validate({ runtimeMailContext: ctx({ ingressId: 0 }) }).valid, false);
  assert.equal(validate({}, { mode: 1 }).valid, false, "mode 1 never sends");
});

test("Email Send: portal chat unchanged and callable by runtime and gate", () => {
  const portal = validate({ recipientType: "", runtimeMailContext: JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-21", agentName: "Eva" }) });
  assert.equal(portal.valid, true); assert.equal(portal.toEmail, "admin@example.com");
  assert.equal(send.settings.callerIds, "{{WORKFLOW:Agent Master Runtime}},{{WORKFLOW:Autonomy Gate}}");
  assert.match(node(send, "Read Ingress").parameters.query, /channel = 'Email'/);
});

test("Runtime: Reply email goes through the gate with a fixed recipient context and an effect from the receipt", () => {
  const n = node(rt, "Reply email"), v = n.parameters.workflowInputs.value;
  assert.equal(n.parameters.workflowId.value, "{{WORKFLOW:Autonomy Gate}}");
  assert.equal(v.tool, "Reply_email");
  assert.match(v.args, /runtimeMailContext: JSON\.stringify\(\{ sourceChannel: 'Email'/);
  assert.match(v.args, /replyTo: \$\('Resolve Agent Identity'\)\.first\(\)\.json\.emailSender/);
  const effect = (t, cls) => new Function("$", "$fromAI", "return " + v.effect.slice(3, -2))(() => ({ first: () => ({ json: { emailSenderClass: cls } }) }), () => t);
  assert.equal(effect("reply", "internal"), "internal"); assert.equal(effect("reply", "allowlist"), "external");
  assert.equal(effect("internal", "allowlist"), "internal"); assert.equal(effect("whitelist", "internal"), "external");
  assert.equal(JSON.parse(v.display).fields[0].path, "recipientType");
  assert.match(node(rt, "Send email").parameters.description, /emailRun !== true/, "Send email is unavailable in e-mail runs");
  assert.deepEqual(rt.connections["Reply email"].ai_tool[0].map((c) => c.node), ["AI Agent"]);
});

test("Gate and context: Reply_email is a core tool only for runtime e-mail runs; e-mail runs always get a run context", () => {
  const d = node(gate, "Decide").parameters.jsCode;
  assert.match(d, /const core=call\.tool==='Reply_email'&&ctx\.sourceChannel==='Email'&&\/\^runtime-\[0-9\]\+\$\/\.test\(ctx\.callerWorkflowId\)/);
  const cond = node(sgc, "Email Run Context?").parameters.conditions.conditions[0].leftValue;
  assert.match(cond, /\$json\.sourceChannel === 'Email' && \/\^runtime-\[0-9\]\+\$\/\.test/);
  assert.deepEqual(sgc.connections["Finalize Agent Context"].main[0].map((c) => c.node), ["Email Run Context?"]);
  assert.deepEqual(sgc.connections["Email Run Context?"].main.map((b) => b[0].node), ["Issue MCP Context", "MCP Context Required?"]);
});
