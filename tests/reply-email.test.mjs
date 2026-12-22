// Email_Reply: Katalog-Werkzeug für Antworten in E-Mail-Läufen (Agent Tools → Gate → Context Access → Email Send); Empfänger nur aus Beleg oder Whitelist.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const send = read("email-send"), rt = read("agent-master-runtime"), gate = read("autonomy-gate"), sgc = read("set-global-context"), tools = read("agent-tools"), access = read("agent-tools-context-access");
const install = JSON.parse(readFileSync(new URL("../n8n/install/install.json", import.meta.url), "utf8"));
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const ctx = (extra = {}) => JSON.stringify({ sourceChannel: "Email", teamId: "global", ingressId: 7, memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21", ...extra });
function validate(input = {}, { ingress = [{ id: 7, member_id: 21, sender: "Anna@Kunde.de", status: "processing", fresh: true }], allow = [], mode = 2 } = {}) {
  const cfg = { callerWorkflowId: "runtime-21", toEmail: "", subject: "Re: Termin", html: "<p>Dienstag passt.</p>", attachmentIds: "", maxSubjectChars: 200, maxHtmlChars: 200000, maxAttachments: 3, fileContext: "null", runtimeMailContext: ctx(), recipientType: "reply", ...input };
  const data = { Configuration: [cfg], "Read Email Settings": [{ id: 1, mode, senderEmail: "system@example.com" }], "Read Email Accounts": [], "Read Ingress": ingress, "Read Allowlist": allow };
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

test("Email Send: whitelist recipients in e-mail runs", () => {
  assert.match(validate({ recipientType: "internal" }).error, /Empfängertyp/, "no general internal recipient any more");
  const allow = [{ id: 1, pattern: "*@partner.de", use: "recipient" }, { id: 2, pattern: "chef@firma.de", use: "sender" }];
  assert.equal(validate({ recipientType: "whitelist", toEmail: "Max@Partner.de" }, { allow }).toEmail, "max@partner.de");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "chef@firma.de" }, { allow }).valid, false, "sender-only entries are no recipients");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "a@sub.partner.de" }, { allow }).valid, false);
  assert.equal(validate({ recipientType: "other" }).valid, false);
  assert.equal(validate({ runtimeMailContext: ctx({ workflowId: "wfCustom" }), callerWorkflowId: "wfCustom" }).valid, false, "runtime agents only");
  assert.equal(validate({ runtimeMailContext: ctx({ ingressId: 0 }) }).valid, false);
  assert.equal(validate({}, { mode: 1 }).valid, false, "mode 1 never sends");
});

test("Email Send: portal chat unchanged and callable by runtime, gate and Context Access", () => {
  const portal = validate({ recipientType: "", runtimeMailContext: JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-21", agentName: "Eva", personEmail: "robin@example.com" }) });
  assert.equal(portal.valid, true); assert.equal(portal.toEmail, "robin@example.com");
  assert.equal(send.settings.callerIds, "{{WORKFLOW:Agent Master Runtime}},{{WORKFLOW:Autonomy Gate}},{{WORKFLOW:Agent Tools - Context Access}}");
  assert.match(node(send, "Read Ingress").parameters.query, /channel = 'Email'/);
});

test("Agent Tools: Email_Reply is a catalog tool through gate and Context Access, effect from recipientType", () => {
  const v = node(tools, "Email_Reply").parameters.workflowInputs.value;
  assert.equal(node(tools, "Email_Reply").parameters.workflowId.value, "{{WORKFLOW:Autonomy Gate}}");
  assert.equal(v.tool, "Email_Reply");
  assert.equal(v.target, "{{WORKFLOW:Agent Tools - Context Access}}");
  assert.deepEqual(JSON.parse(v.effect), { field: "recipientType", map: { reply: "sender", whitelist: "recipient" }, address: "toEmail", default: "external" });
  const call = (vals) => new Function("$fromAI", "return " + v.args.slice(3, -2))((name, _d, _t, def) => (name in vals ? vals[name] : def));
  const r = call({ subject: "Re: Termin", html: "<p>Gern</p>" });
  assert.deepEqual({ ...r, payload: JSON.parse(r.payload) }, { tool: "Email_Reply", recipientType: "reply", toEmail: "", payload: { recipientType: "reply", toEmail: "", subject: "Re: Termin", html: "<p>Gern</p>" } });
  assert.doesNotMatch(v.args, /replyTo|runtimeMailContext|ingressId/, "no identity or receipt fields from the model");
  // Das Gate stuft nach der obersten Adresse ein, Email Send nutzt die im Paket: beide aus demselben $fromAI-Wert.
  const w = call({ recipientType: "whitelist", toEmail: "bob@firma.de", subject: "s", html: "h" });
  assert.equal(w.toEmail, JSON.parse(w.payload).toEmail);
  assert.equal((v.args.match(/\$fromAI\('toEmail'/g) ?? []).length, 1);
  assert.deepEqual(tools.connections.Email_Reply.ai_tool[0].map((c) => c.node), ["Agent Tools"]);
  assert.ok(JSON.parse(install.config["MCP Context Tools"]).includes("Email_Reply"));
  assert.equal(node(rt, "Reply email"), undefined, "no fixed runtime tool");
  assert.match(node(rt, "Email_Send").parameters.description, /emailRun !== true/, "Email_Send is unavailable in e-mail runs");
});

test("Context Access: Email_Reply only in runtime e-mail runs, recipient context from the claimed receipt and the personnel file", () => {
  const cfg = (tool, payload) => new Function("$input", node(access, "Configuration").parameters.jsCode)({ first: () => ({ json: { tool, payload: JSON.stringify(payload), mcpContextHeader: "v1.12345678-1234-1234-1234-123456789abc" } }) })[0].json;
  const c = cfg("Email_Reply", { recipientType: "reply", toEmail: "", subject: "Re: x", html: "<p>x</p>" });
  assert.equal(c.workflowId, "{{WORKFLOW:Email Send}}");
  assert.throws(() => cfg("Email_Reply", { recipientType: "reply", replyTo: "evil@x.de", subject: "s", html: "h" }), /unzulässige Parameter/);
  const row = { id: 1, memberId: 21, workflowId: "runtime-21", name: "Eva", email: "eva@example.com", profile: '{"employeeType":"AI"}', tools: '["Email_Reply"]' };
  const ctx = { callerWorkflowId: "runtime-21", agentName: "Eva", sourceChannel: "Email", sessionId: "Eva_dialog_email_anna@kunde.de" };
  const prep = (context = ctx, receipts = [{ id: 7, sender: "anna@kunde.de" }], conf = c, rows = [row]) => new Function("$", "$input", node(access, "Prepare Authorized Tool Input").parameters.jsCode)(
    (n) => ({ first: () => ({ json: { Configuration: conf, "Resolve MCP Context": { context } }[n] }), all: () => (n === "Read Caller Personnel" ? rows : []).map((json) => ({ json })) }),
    { all: () => receipts.map((json) => ({ json })) })[0].json;
  const p = prep();
  assert.deepEqual({ ...p, runtimeMailContext: JSON.parse(p.runtimeMailContext) }, { attachmentIds: "", fileContext: "null", recipientType: "reply", toEmail: "", subject: "Re: x", html: "<p>x</p>", callerWorkflowId: "runtime-21", replyTo: "anna@kunde.de",
    runtimeMailContext: { sourceChannel: "Email", teamId: "global", ingressId: 7, memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21" } });
  assert.throws(() => prep({ ...ctx, sourceChannel: "PortalChat" }), /Berechtigung oder Kontext/, "only e-mail runs");
  assert.throws(() => prep(ctx, []), /Berechtigung oder Kontext/, "claimed receipt required");
  assert.throws(() => prep({ ...ctx, callerWorkflowId: "runtime-22" }, undefined, c, [{ ...row, workflowId: "runtime-22" }]), /Berechtigung oder Kontext/, "receipt of another agent");
  assert.throws(() => prep(ctx, undefined, c, [{ ...row, tools: '["Office_File_Create"]' }]), /Berechtigung oder Kontext/, "not granted");
  assert.equal(prep(ctx, undefined, cfg("Email_Reply", { recipientType: "reply", toEmail: "x@y.de", subject: "s", html: "h" })).toEmail, "", "only whitelist takes an address");
  assert.throws(() => prep(ctx, undefined, cfg("Email_Reply", { recipientType: "internal", toEmail: "", subject: "s", html: "h" })), /Berechtigung oder Kontext/);
  const q = node(access, "Read Email Receipt").parameters.query;
  assert.match(q, /\$1::text = 'Email_Reply' AND channel = 'Email' AND member_id = \$2::int AND sender = \$3::text AND \(status = 'processing' OR \(\$4::text = 'approved' AND status = 'done' AND received_at > now\(\) - interval '7 days'\)\)/);
  // Freigegebene Antwort läuft nach Ende des E-Mail-Laufs: abgeschlossener Beleg nur mit xforce.approved aus der Freigabe.
  assert.match(node(access, "Read Email Receipt").parameters.options.queryReplacement, /context\?\.xforce\?\.approved === true \? 'approved' : ''/);
});

test("Gate and context: no special case for e-mail replies", () => {
  assert.doesNotMatch(node(gate, "Decide").parameters.jsCode, /Reply_email|Email_Reply|core/);
  assert.equal(node(sgc, "Email Run Context?"), undefined);
  assert.deepEqual(sgc.connections["Finalize Agent Context"].main[0].map((c) => c.node), ["MCP Context Required?"]);
});
