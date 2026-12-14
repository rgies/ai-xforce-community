import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const api = JSON.parse(text("n8n/workflows/triggers-api.json"));
const tpl = JSON.parse(text("n8n/workflows/email-trigger-template.json"));
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const people = [
  { id: 1, memberId: 13, name: "Lena", profile: '{"employeeType":"AI"}' },
  { id: 2, memberId: 14, name: "Otto", profile: '{"employeeType":"AI"}' },
  { id: 3, memberId: 15, name: "Hans", profile: '{"employeeType":"Human"}' },
];
const account = { id: 1, memberId: 13, address: "Lena@Example.com", imapCredentialId: "Cred13abc", imapHost: "imap.example.com" };

function plan(body, { triggers = [], accounts = [account] } = {}) {
  const data = {
    "POST Triggers": [{ body }], Configuration: [{ n8nApiBaseUrl: "http://n8n/api/v1", templateWorkflowId: "Tpl1" }],
    "Read Triggers": triggers, "Read Accounts": accounts, "Read Personnel": people,
  };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  return new Function("$", node(api, "Plan Request").parameters.jsCode)($)[0].json;
}
const create = (extra = {}) => ({ action: "create", memberId: 13, type: "email", settings: { authservId: "MX.Example.com" }, ...extra });

test("Triggers API: create checks agent, mailbox, duplicates and authserv-id", () => {
  const ok = plan(create());
  assert.equal(ok.route, "create");
  assert.equal(ok.routeKey, "lena@example.com");
  assert.equal(ok.settings, '{"authservId":"mx.example.com"}');
  assert.equal(ok.name, "E-Mail-Eingang");
  assert.deepEqual(ok.credential, { id: "Cred13abc", name: "AI-XForce Mailbox 13 IMAP" });
  assert.equal(ok.testUrl, "http://n8n/api/v1/credentials/Cred13abc/test");
  assert.equal(ok.templateUrl, "http://n8n/api/v1/workflows/Tpl1");
  const err = (b, o) => { const r = plan(b, o); return [r.status, r.body?.error]; };
  assert.equal(err(create({ type: "whatsapp" }))[0], 400);
  assert.equal(err(create({ settings: {} }))[0], 400);
  assert.equal(err(create({ settings: { authservId: "mx.example.com", password: "x" } }))[0], 400);
  assert.equal(err(create({ extra: 1 }))[0], 400);
  assert.equal(err(create({ memberId: 14 }))[0], 409);
  assert.equal(err(create({ memberId: 15 }))[0], 409);
  assert.equal(err(create(), { accounts: [{ ...account, imapCredentialId: "" }] })[0], 409);
  assert.equal(err(create(), { triggers: [{ id: 1, memberId: 13, type: "email", routeKey: "x@y.de", workflowId: "W1" }] })[0], 409);
  assert.equal(err(create(), { triggers: [{ id: 1, memberId: 14, type: "email", routeKey: "lena@example.com", workflowId: "W1" }] })[0], 409);
  assert.equal(err(create({ name: "a\nb" }))[0], 400);
});

test("Triggers API: list and remove", () => {
  assert.deepEqual(plan({ action: "list" }), { route: "list", memberId: null });
  assert.deepEqual(plan({ action: "list", memberId: 13 }), { route: "list", memberId: 13 });
  assert.equal(plan({ action: "delete" }).status, 400);
  const t = { id: 4, memberId: 13, type: "email", workflowId: "Wf4abc" };
  const r = plan({ action: "remove", id: 4 }, { triggers: [t] });
  assert.equal(r.route, "remove");
  assert.equal(r.deleteUrl, "http://n8n/api/v1/workflows/Wf4abc");
  assert.equal(plan({ action: "remove", id: 5 }, { triggers: [t] }).status, 404);
  assert.equal(plan({ action: "remove", id: 4 }, { triggers: [{ ...t, workflowId: "" }] }).status, 409);
});

test("Triggers API: row is written before activation, failed activation is undone", () => {
  const c = api.connections, next = (n, o = 0) => c[n].main[o].map((x) => x.node);
  assert.deepEqual(next("Created?"), ["Save Trigger"]);
  assert.deepEqual(next("Save Trigger"), ["Activate"]);
  assert.deepEqual(next("Active?", 1), ["Remove New Workflow"]);
  assert.deepEqual(next("Remove New Workflow"), ["Remove New Row"]);
  assert.deepEqual(next("Removed?"), ["Delete Trigger"]);
  assert.match(node(api, "Check Activation").parameters.jsCode, /r\.body\?\.active === true/);
  assert.match(node(api, "Check Removal").parameters.jsCode, /code === 200 \|\| code === 404/);
  const save = node(api, "Save Trigger").parameters.columns.value;
  assert.equal(save.status, "active");
  assert.match(save.resumedAt, /Check Created/);
  assert.match(node(api, "Check Created").parameters.jsCode, /Math\.floor\(Date\.now\(\) \/ 1000\) \* 1000/);
  assert.equal(api.settings.saveDataSuccessExecution, "none");
  assert.equal(node(api, "POST Triggers").parameters.authentication, "headerAuth");
});

test("Triggers API: the workflow copy gets the mailbox credential and nothing else changes", () => {
  const $ = (n) => ({ first: () => ({ json: {
    "Plan Request": { agentName: "Lena", credential: { id: "C1", name: "AI-XForce Mailbox 13 IMAP" } },
    "Test Access": { statusCode: 200, body: { status: "OK" } },
  }[n] }) });
  const tplBody = { ...tpl, nodes: tpl.nodes.map((n, i) => ({ id: "n" + i, ...n })), settings: { ...tpl.settings, availableInMCP: true } };
  const run = (testRes, t = { statusCode: 200, body: tplBody }) => new Function("$", "$input", node(api, "Build Workflow").parameters.jsCode)(
    (n) => (n === "Test Access" ? { first: () => ({ json: testRes }) } : $(n)), { first: () => ({ json: t }) })[0].json;
  const r = run({ statusCode: 200, body: { status: "OK" } });
  assert.equal(r.ok, true);
  assert.equal(r.body.name, "✉️ Auslöser – Lena (E-Mail)");
  assert.deepEqual(r.body.nodes.find((n) => n.name === "Mailbox").credentials, { imap: { id: "C1", name: "AI-XForce Mailbox 13 IMAP" } });
  assert.equal(r.body.settings.availableInMCP, undefined);
  assert.equal(r.body.settings.saveDataSuccessExecution, "none");
  assert.equal(run({ statusCode: 200, body: { status: "Error" } }).status, 409);
  assert.equal(run({ statusCode: 200, body: { status: "OK" } }, { statusCode: 404 }).status, 502);
});

test("Email trigger template: one IMAP trigger that hands each mail to Email Receive, never active", () => {
  const imap = node(tpl, "Mailbox"), call = node(tpl, "Receive Mail");
  assert.equal(imap.type, "n8n-nodes-base.emailReadImap");
  assert.equal(imap.parameters.format, "simple");
  assert.equal(imap.parameters.downloadAttachments, true);
  assert.equal(imap.credentials, undefined);
  assert.equal(call.parameters.workflowId.value, "{{WORKFLOW:Email Receive}}");
  assert.equal(call.parameters.mode, "each");
  assert.deepEqual(call.parameters.workflowInputs.value, { triggerWorkflowId: "={{ $workflow.id }}", mail: "={{ $json }}" });
  const install = JSON.parse(text("n8n/install/install.json")).workflows;
  assert.equal(install.find((w) => w.slug === "email-trigger-template").activate, false);
  assert.equal(node(api, "Configuration").parameters.assignments.assignments.find((a) => a.name === "templateWorkflowId").value, "{{WORKFLOW:Email Trigger Template}}");
});
