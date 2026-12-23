// Email_Send in E-Mail-Läufen (Runtime → Gate → Context Access → Email Send); Empfänger nur aus Beleg oder Whitelist.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => JSON.parse(readFileSync(new URL("../n8n/workflows/" + f + ".json", import.meta.url), "utf8"));
const send = read("email-send"), rt = read("agent-master-runtime"), gate = read("autonomy-gate"), sgc = read("set-global-context"), tools = read("agent-tools"), access = read("agent-tools-context-access");
const install = JSON.parse(readFileSync(new URL("../n8n/install/install.json", import.meta.url), "utf8"));
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const ctx = (extra = {}) => JSON.stringify({ sourceChannel: "Email", teamId: "global", ingressId: 7, memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21", ...extra });
function validate(input = {}, { ingress = [{ id: 7, member_id: 21, sender: "Anna@Kunde.de", status: "processing", fresh: true }], allow = [], mode = 2 } = {}) {
  const cfg = { callerWorkflowId: "runtime-21", toEmail: "", subject: "Re: Termin", html: "<p>Dienstag passt.</p>", attachmentIds: "", maxSubjectChars: 200, maxHtmlChars: 200000, maxAttachments: 3, fileContext: "null", runtimeMailContext: ctx(), recipientType: "requester", ...input };
  const data = { Configuration: [cfg], "Read Email Settings": [{ id: 1, mode, senderEmail: "system@example.com" }], "Read Email Accounts": [], "Read Ingress": ingress, "Read Allowlist": allow };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  return new Function("$", node(send, "Validate Request").parameters.jsCode)($)[0].json;
}

test("Email Send: reply goes only to the sender of this agent's receipt", () => {
  assert.equal(validate().toEmail, "anna@kunde.de");
  assert.equal(validate({}, { ingress: [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "done", fresh: true }] }).toEmail, "anna@kunde.de", "also after the run (approval later)");
  for (const ingress of [[], [{ id: 7, member_id: 22, sender: "anna@kunde.de", status: "processing", fresh: true }], [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "ignored", fresh: true }], [{ id: 7, member_id: 21, sender: "anna@kunde.de", status: "done", fresh: false }]])
    assert.equal(validate({}, { ingress }).valid, false);
  assert.match(validate({ toEmail: "x@evil.org" }).error, /nicht wählbar/);
  assert.match(validate({ attachmentIds: "11111111-2222-3333-4444-555555555555" }).error, /Anhänge/);
});

test("Email Send: whitelist recipients in e-mail runs", () => {
  assert.match(validate({ recipientType: "internal" }).error, /Empfängertyp/, "no general internal recipient any more");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "anna@kunde.de" }).toEmail, "anna@kunde.de", "naming the sender is a reply");
  const allow = [{ id: 1, pattern: "*@partner.de", use: "recipient" }, { id: 2, pattern: "chef@firma.de", use: "sender" }];
  assert.equal(validate({ recipientType: "whitelist", toEmail: "Max@Partner.de" }, { allow }).toEmail, "max@partner.de");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "chef@firma.de" }, { allow }).valid, false, "sender-only entries are no recipients");
  assert.equal(validate({ recipientType: "whitelist", toEmail: "a@sub.partner.de" }, { allow }).valid, false);
  assert.equal(validate({ recipientType: "other" }).valid, false);
  assert.equal(validate({ runtimeMailContext: ctx({ workflowId: "wfCustom" }), callerWorkflowId: "wfCustom" }).valid, false, "runtime agents only");
  assert.equal(validate({ runtimeMailContext: ctx({ ingressId: 0 }) }).valid, false);
  assert.equal(validate({}, { mode: 1 }).valid, false, "mode 1 never sends");
});

test("Email Send: only Context Access may call it", () => {
  assert.equal(send.settings.callerIds, "{{WORKFLOW:Agent Tools - Context Access}}");
  assert.match(node(send, "Read Ingress").parameters.query, /channel = 'Email'/);
});

test("Runtime: Email_Send is one basic ability for chat and e-mail runs, always through the gate", () => {
  const p = node(rt, "Email_Send").parameters, v = p.workflowInputs.value;
  assert.equal(p.workflowId.value, "={{ $('Configuration').first().json.autonomyGateWorkflowId }}");
  assert.ok(node(rt, "Configuration").parameters.assignments.assignments.some((a) => a.name === "autonomyGateWorkflowId" && a.value === "{{WORKFLOW:Autonomy Gate}}"));
  assert.equal(v.tool, "Email_Send");
  assert.equal(v.target, "{{WORKFLOW:Agent Tools - Context Access}}");
  assert.equal(v.mcpContextHeader, "={{ $('Set System Context').first().json.mcpContextHeader ?? '' }}");
  assert.deepEqual(JSON.parse(v.effect), { field: "recipientType", map: { requester: "requester", whitelist: "recipient" }, address: "toEmail", default: "external" });
  const call = (vals, emailSender = "anna@kunde.de") => new Function("$", "$fromAI", "return " + v.args.slice(3, -2))(() => ({ first: () => ({ json: { emailSender } }) }), (name, _d, _t, def) => (name in vals ? vals[name] : def));
  const r = call({ Subject: "Re: Termin", HTML: "<p>Gern</p>" });
  assert.deepEqual({ ...r, payload: JSON.parse(r.payload) }, { tool: "Email_Send", recipientType: "requester", toEmail: "", recipient: "anna@kunde.de", payload: { recipientType: "requester", toEmail: "", subject: "Re: Termin", html: "<p>Gern</p>", attachmentIds: "" } });
  // Das Gate stuft nach der obersten Adresse ein, Email Send nutzt die im Paket, die Freigabe zeigt `recipient`: alle aus demselben Wert.
  const w = call({ To_Email: " bob@firma.de ", Subject: "s", HTML: "h" });
  assert.deepEqual([w.recipientType, w.toEmail, w.recipient, JSON.parse(w.payload).toEmail], ["whitelist", "bob@firma.de", "bob@firma.de", "bob@firma.de"]);
  assert.equal((v.args.match(/\$fromAI\('To_Email'/g) ?? []).length, 1);
  assert.doesNotMatch(v.args, /replyTo|runtimeMailContext|ingressId/, "no identity or receipt fields from the model");
  assert.doesNotMatch(v.display, /fromAI/); assert.equal(JSON.parse(v.display).fields[0].path, "recipient");
  const shown = (mailIdentityConfigured) => new Function("$", "return " + p.description.slice(3, -2))(() => ({ first: () => ({ json: { mailIdentityConfigured } }) }));
  assert.match(shown(true), /To_Email leer lassen/); assert.match(shown(false), /Nicht aufrufen/);
  assert.equal(node(tools, "Email_Reply"), undefined, "no second mail tool in the catalog");
  assert.ok(!JSON.parse(install.config["MCP Context Tools"]).includes("Email_Reply"));
});

test("a runtime agent without catalog tools still gets a run context for Email_Send", () => {
  const expr = node(sgc, "MCP Context Required?").parameters.conditions.conditions[0].leftValue.slice(3, -2);
  const need = (agentWorkflowId, Tools) => !!new Function("$json", "return " + expr)({ sourceChannel: "Email", agentName: "Eva", agentWorkflowId, sessionId: "x", portalUser: null, capabilityPolicy: { groups: { Tools } } });
  assert.equal(need("runtime-21", []), true);
  assert.equal(need("eigenerWorkflow", []), false);
  assert.equal(need("eigenerWorkflow", ["Web_Search"]), true);
});

test("Context Access: identity, receipt and files come from the verified context, never from the model", () => {
  const cfg = (payload, tool = "Email_Send") => new Function("$input", node(access, "Configuration").parameters.jsCode)({ first: () => ({ json: { tool, payload: JSON.stringify(payload), mcpContextHeader: "v1.12345678-1234-1234-1234-123456789abc" } }) })[0].json;
  const c = cfg({ recipientType: "requester", toEmail: "", subject: "Re: x", html: "<p>x</p>", attachmentIds: "" });
  assert.equal(c.workflowId, "{{WORKFLOW:Email Send}}");
  assert.throws(() => cfg({ recipientType: "requester", replyTo: "evil@x.de", subject: "s", html: "h" }), /unzulässige Parameter/);
  assert.throws(() => cfg({ recipientType: "reply" }, "Email_Reply"), /Laufzeitkontext/);
  const row = { id: 1, memberId: 21, workflowId: "runtime-21", name: "Eva", email: "eva@example.com", profile: '{"employeeType":"AI"}', tools: "[]" };
  const ctx = { callerWorkflowId: "runtime-21", agentName: "Eva", sourceChannel: "Email", sessionId: "Eva_dialog_email_anna@kunde.de" };
  const prep = (context = ctx, receipts = [{ id: 7, sender: "anna@kunde.de" }], conf = c, rows = [row]) => new Function("$", "$input", node(access, "Prepare Authorized Tool Input").parameters.jsCode)(
    (n) => ({ first: () => ({ json: { Configuration: conf, "Resolve MCP Context": { context } }[n] }), all: () => (n === "Read Caller Personnel" ? rows : []).map((json) => ({ json })) }),
    { all: () => receipts.map((json) => ({ json })) })[0].json;
  const p = prep();
  assert.deepEqual({ ...p, runtimeMailContext: JSON.parse(p.runtimeMailContext) }, { attachmentIds: "", fileContext: "null", recipientType: "requester", toEmail: "", subject: "Re: x", html: "<p>x</p>", callerWorkflowId: "runtime-21", replyTo: "anna@kunde.de",
    runtimeMailContext: { sourceChannel: "Email", teamId: "global", ingressId: 7, memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21" } });
  assert.throws(() => prep(ctx, []), /Berechtigung oder Kontext/, "claimed receipt required");
  assert.throws(() => prep({ ...ctx, callerWorkflowId: "runtime-22" }, undefined, c, [{ ...row, workflowId: "runtime-22" }]), /Berechtigung oder Kontext/, "receipt of another agent");
  assert.throws(() => prep({ ...ctx, sourceChannel: "whatsapp" }), /Berechtigung oder Kontext/, "no mail from plugin channels");
  assert.throws(() => prep({ ...ctx, callerWorkflowId: "eigenerWorkflow" }, undefined, c, [{ ...row, workflowId: "eigenerWorkflow" }]), /Berechtigung oder Kontext/, "basic ability of the runtime only");
  assert.throws(() => prep(ctx, undefined, cfg({ recipientType: "internal", toEmail: "", subject: "s", html: "h" })), /Berechtigung oder Kontext/);
  const user = { type: "human", role: "admin", personId: "portal:" + "a".repeat(40), email: "robin@example.com" }, files = { available: true, assets: [] };
  const chat = prep({ ...ctx, sourceChannel: "PortalChat", teamId: "global", sessionId: "Eva_portal_chat_" + "a".repeat(40), userContext: user, smartFiles: files }, []);
  assert.deepEqual(JSON.parse(chat.fileContext), files);
  assert.deepEqual(JSON.parse(chat.runtimeMailContext), { memberId: 21, agentName: "Eva", email: "eva@example.com", workflowId: "runtime-21", sourceChannel: "PortalChat", teamId: "global", role: "admin", personId: user.personId, personEmail: "robin@example.com", sessionId: "Eva_portal_chat_" + "a".repeat(40) });
  assert.throws(() => prep({ ...ctx, sourceChannel: "PortalChat", userContext: { ...user, type: "agent" } }), /Berechtigung oder Kontext/);
  const q = node(access, "Read Email Receipt").parameters.query;
  assert.match(q, /\$1::text = 'Email_Send' AND channel = 'Email' AND member_id = \$2::int AND sender = \$3::text AND \(status = 'processing' OR \(\$4::text = 'approved' AND status = 'done' AND received_at > now\(\) - interval '7 days'\)\)/);
  // Freigegebene Antwort läuft nach Ende des E-Mail-Laufs: abgeschlossener Beleg nur mit xforce.approved aus der Freigabe.
  assert.match(node(access, "Read Email Receipt").parameters.options.queryReplacement, /context\?\.xforce\?\.approved === true \? 'approved' : ''/);
});

test("Verify Context: Email_Send needs no entry in the tool list of the run context, other tools and own workflows do", () => {
  const verify = (tool, callerWorkflowId = "runtime-21", Tools = []) => new Function("$", "$input", node(access, "Verify Context").parameters.jsCode)(() => ({ first: () => ({ json: { tool } }) }),
    { first: () => ({ json: { context: { version: 1, purpose: "agent-task", agentName: "Eva", callerWorkflowId, capabilityPolicy: { version: 1, groups: { Tools } } } } }) })[0].json;
  assert.deepEqual(verify("Email_Send"), { callerWorkflowId: "runtime-21", agentName: "Eva" });
  assert.throws(() => verify("Email_Send", "eigenerWorkflow"), /freigegebener Kontext/);
  assert.throws(() => verify("Office_File_Create"), /freigegebener Kontext/);
  assert.equal(verify("Office_File_Create", "runtime-21", ["Office_File_Create"]).agentName, "Eva");
});

test("Gate and context: no second mail tool and no extra e-mail branch", () => {
  assert.doesNotMatch(node(gate, "Decide").parameters.jsCode, /Reply_email|Email_Reply/);
  assert.equal(node(sgc, "Email Run Context?"), undefined);
  assert.deepEqual(sgc.connections["Finalize Agent Context"].main[0].map((c) => c.node), ["MCP Context Required?"]);
});
