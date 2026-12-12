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
