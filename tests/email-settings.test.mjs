import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const seed = JSON.parse(text("n8n/seed/data-tables.json"));
const send = JSON.parse(text("n8n/workflows/email-send.json"));
const node = (name) => send.nodes.find((n) => n.name === name);

// Runs the Validate Request code of Email - Send with a table result and an input.
function validate(rows, input = {}) {
  const cfg = {
    callerWorkflowId: "runtime-1", toEmail: "", subject: "Hallo", html: "<p>Text</p>", attachmentIds: "",
    maxSubjectChars: 200, maxHtmlChars: 200000,
    runtimeMailContext: JSON.stringify({ role: "admin", sourceChannel: "PortalChat", workflowId: "runtime-1", agentName: "Lena" }),
    ...input,
  };
  const $ = (n) => n === "Configuration" ? { first: () => ({ json: cfg }) } : { all: () => rows.map((json) => ({ json })) };
  return new Function("$", node("Validate Request").parameters.jsCode)($)[0].json;
}
const row = { id: 1, mode: 2, senderEmail: "system@example.com", approvalRecipient: "admin@example.com" };

test("Email Settings is a seeded single-row table, filled only while empty", () => {
  const t = seed.tables.find((x) => x.key === "Email Settings");
  assert.ok(t);
  assert.deepEqual(t.columns.map((c) => `${c.name}:${c.type}`), ["mode:number", "senderEmail:string", "approvalRecipient:string"]);
  assert.equal(t.seedKey, undefined, "without seedKey the installer seeds only an empty table and never overwrites");
  assert.deepEqual(t.rows, [{ mode: 2, senderEmail: "{{CONFIG:Email Sender}}", approvalRecipient: "{{CONFIG:Email Approval Recipient}}" }]);
});

test("Email - Send reads sender, recipient and mode from the table at send time", () => {
  const raw = text("n8n/workflows/email-send.json");
  assert.doesNotMatch(raw, /CONFIG:Email (Sender|Approval Recipient)/);
  const read = node("Read Email Settings");
  assert.equal(read.parameters.dataTableId.value, "{{TABLE:Email Settings}}");
  assert.equal(read.executeOnce, true);
  assert.equal(read.alwaysOutputData, true);
  assert.deepEqual(send.connections.Configuration.main[0].map((c) => c.node), ["Read Email Settings"]);
  assert.deepEqual(send.connections["Read Email Settings"].main[0].map((c) => c.node), ["Validate Request"]);
});

test("mode 2 sends with the system address and needs no agent address", () => {
  const v = validate([row]);
  assert.equal(v.valid, true);
  assert.equal(v.fromEmail, '"Lena" <system@example.com>');
  assert.equal(v.toEmail, "admin@example.com");
});

test("mode 1, unsupported modes and missing or ambiguous settings are rejected", () => {
  assert.match(validate([{ ...row, mode: 1 }]).error, /ausgeschaltet/);
  for (const mode of [3, 4, 0, null, "x"]) assert.match(validate([{ ...row, mode }]).error, /noch nicht unterstützt/);
  assert.match(validate([{}]).error, /Email Settings/);
  assert.match(validate([row, row]).error, /nicht eindeutig/);
  assert.match(validate([{ ...row, senderEmail: "" }]).error, /nicht eingerichtet/);
});

test("the existing guards stay in place", () => {
  assert.match(validate([row], { runtimeMailContext: "{}" }).error, /Admin-Chat/);
  assert.match(validate([row], { toEmail: "x@example.com" }).error, /nicht wählbar/);
  assert.match(validate([row], { attachmentIds: "a" }).error, /Anhänge/);
  assert.match(validate([row], { subject: "a\nb" }).error, /Betreff/);
});

test("smtp command stores the sender in Email Settings and leaves the mode alone", () => {
  const sh = text("ops/workforce-instance.sh");
  const block = sh.slice(sh.indexOf("  smtp)"), sh.indexOf("  status)"));
  assert.match(block, /data-tables\/\{table\}\/rows\/update/);
  assert.match(block, /"data":\{"senderEmail":os\.environ\["FROM"\]\}/);
  assert.doesNotMatch(block, /rows\/update[^\n]*"mode"/);
});

test("runtime shows Send email by mode: 1 never, 2 without agent address, 3/4 and unreadable settings only with address", () => {
  const rt = JSON.parse(text("n8n/workflows/agent-master-runtime.json"));
  const n = (name) => rt.nodes.find((x) => x.name === name);
  assert.equal(n("Read Email Settings").executeOnce, true);
  assert.equal(n("Read Agent Personnel").executeOnce, true);
  assert.ok(n("Configuration").parameters.assignments.assignments.some((a) => a.name === "emailSettingsTableId" && a.value === "{{TABLE:Email Settings}}"));
  assert.deepEqual(rt.connections["Read Model Settings"].main[0].map((c) => c.node), ["Read Email Settings"]);
  assert.deepEqual(rt.connections["Read Email Settings"].main[0].map((c) => c.node), ["Read Agent Personnel"]);
  const code = n("Prepare Agent").parameters.jsCode;
  const m = code.match(/const mailRows=.*?const mailIdentityConfigured=[^;]+;/);
  assert.ok(m, "mail mode rule present");
  const decide = (rows, agentEmail, admin = true) => new Function("$", "q", "j", m[0] + "return mailIdentityConfigured;")(
    () => ({ all: () => rows.map((json) => ({ json })) }),
    { sourceChannel: "PortalChat", personId: "portal:x:admin", agentEmail },
    { portalUser: { personId: admin ? "portal:x" : "portal:y" } });
  assert.equal(decide([{ mode: 1 }], "lena@example.com"), false);
  assert.equal(decide([{ mode: 2 }], ""), true);
  assert.equal(decide([{ mode: 2 }], "", false), false);
  for (const mode of [3, 4]) { assert.equal(decide([{ mode }], ""), false); assert.equal(decide([{ mode }], "lena@example.com"), true); }
  assert.equal(decide([{}], ""), false);
  assert.equal(decide([{}], "lena@example.com"), true);
});

test("an own address blocks dismissal only in mode 4 or with unreadable settings", () => {
  const wf = JSON.parse(text("n8n/workflows/runtime-personnel-dismiss.json"));
  const code = wf.nodes.find((x) => x.name === "Prepare Dismissal").parameters.jsCode;
  assert.deepEqual(wf.connections["Read Departures"].main[0].map((c) => c.node), ["Read Email Settings"]);
  assert.deepEqual(wf.connections["Read Email Settings"].main[0].map((c) => c.node), ["Read Tasks"]);
  const profile = JSON.stringify({ employeeType: "AI" });
  const run = (settings, email) => {
    const row = { id: 1, memberId: 7, name: "Lena", workflowId: "runtime-7", version: "1.0", profile, email, emailAliases: "[]" };
    const data = { Configuration: [{ memberId: 7, expectedVersion: "1.0", masterRuntimeId: "master" }], "Read Personnel": [row], "Read Departures": [{}], "Read Email Settings": settings };
    const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
    return new Function("$", "$input", code)($, { all: () => [{ json: {} }] })[0].json.valid;
  };
  assert.equal(run([{ mode: 2 }], "lena@example.com"), true);
  assert.equal(run([{ mode: 3 }], "lena@example.com"), true);
  assert.equal(run([{ mode: 4 }], "lena@example.com"), false);
  assert.equal(run([{}], "lena@example.com"), false);
  assert.equal(run([{ mode: 4 }], ""), true);
  const api = text("n8n/workflows/personnel-api.json");
  assert.match(api, /\(r\.email===''\|\|!\[4,null\]\.includes\(mailMode\)\)/);
  assert.match(api, /Read Email Settings GET/);
});
