import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const api = JSON.parse(text("n8n/workflows/triggers-api.json"));
const tpl = JSON.parse(text("n8n/workflows/email-trigger-template.json"));
const node = (wf, name) => wf.nodes.find((n) => n.name === name);
const people = [
  { id: 1, memberId: 13, name: "Lena", workflowId: "runtime-13", profile: '{"employeeType":"AI"}' },
  { id: 2, memberId: 14, name: "Otto", workflowId: "{{WORKFLOW:Agent Master Runtime}}", profile: '{"employeeType":"AI"}' },
  { id: 3, memberId: 15, name: "Hans", workflowId: "runtime-15", profile: '{"employeeType":"Human"}' },
  { id: 4, memberId: 16, name: "Pia", workflowId: "CustomWf16", profile: '{"employeeType":"AI"}' },
];
const account = { id: 1, memberId: 13, address: "Lena@Example.com", imapCredentialId: "Cred13abc", imapHost: "imap.example.com", imapAuthservId: "mx.example.com" };

function plan(body, { triggers = [], accounts = [account], plugins = [] } = {}) {
  const data = {
    "POST Triggers": [{ body }], Configuration: [{ n8nApiBaseUrl: "http://n8n/api/v1", templateWorkflowId: "Tpl1" }],
    "Read Triggers": triggers, "Read Accounts": accounts, "Read Personnel": people, "Read Settings": [{ id: 1, mode: 4 }], "Read Plugins": plugins,
  };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  return new Function("$", node(api, "Plan Request").parameters.jsCode)($)[0].json;
}
const create = (extra = {}) => ({ action: "create", memberId: 13, type: "email", ...extra });

test("Triggers API: create checks agent, mailbox, duplicates and authserv-id", () => {
  const ok = plan(create());
  assert.equal(ok.route, "create");
  assert.equal(ok.routeKey, "lena@example.com");
  assert.equal(ok.settings, "{}");
  assert.equal(ok.name, "E-Mail-Eingang");
  assert.deepEqual(ok.credential, { id: "Cred13abc", name: "AI-XForce Mailbox 13 IMAP" });
  assert.equal(ok.testUrl, "http://n8n/api/v1/credentials/Cred13abc/test");
  assert.equal(ok.templateUrl, "http://n8n/api/v1/workflows/Tpl1");
  const err = (b, o) => { const r = plan(b, o); return [r.status, r.body?.error]; };
  assert.equal(err(create({ type: "whatsapp" }))[0], 400);
  assert.equal(err(create({ settings: { authservId: "mx.example.com" } }))[0], 400, "the authserv-id belongs to the mail account");
  assert.match(err(create(), { accounts: [{ ...account, imapAuthservId: "" }] })[1], /authserv-id/);
  assert.deepEqual(plan({ action: "types" }, { accounts: [{ ...account, imapAuthservId: null }] }).body.types[0].readyMemberIds, []);
  assert.equal(err(create({ extra: 1 }))[0], 400);
  assert.equal(err(create({ memberId: 14 }))[0], 409);
  assert.equal(err(create({ memberId: 15 }))[0], 409);
  assert.equal(err(create(), { accounts: [{ ...account, imapCredentialId: "" }] })[0], 409);
  assert.equal(err(create(), { triggers: [{ id: 1, memberId: 13, type: "email", routeKey: "x@y.de", workflowId: "W1" }] })[0], 409);
  assert.equal(err(create(), { triggers: [{ id: 1, memberId: 14, type: "email", routeKey: "lena@example.com", workflowId: "W1" }] })[0], 409);
  assert.equal(err(create({ name: "a\nb" }))[0], 400);
});

test("Triggers API: only agents of the shared runtime get triggers", () => {
  const acc16 = { ...account, id: 2, memberId: 16, address: "pia@example.com", imapCredentialId: "Cred16abc" };
  const r = plan(create({ memberId: 16 }), { accounts: [account, acc16] });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /gemeinsamen Runtime/);
  const acc14 = { ...account, id: 3, memberId: 14, address: "otto@example.com", imapCredentialId: "Cred14abc" };
  assert.equal(plan(create({ memberId: 14 }), { accounts: [account, acc14] }).route, "create");
  assert.deepEqual(plan({ action: "types" }, { accounts: [account, acc14, acc16] }).body.types[0].readyMemberIds, [13, 14]);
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

test("Installer: trigger workflows get the current template after the core workflows are published", () => {
  const installer = text("ops/n8n-install.mjs");
  assert.ok(installer.indexOf("await syncTriggers();") > installer.indexOf("await activateWorkflows(ctx, templates)"));
  assert.match(installer, /body: JSON\.stringify\(\{ action: "sync" \}\)/);
  assert.match(installer, /catch \(e\) \{ log\(`Hinweis: Auslöser nicht abgeglichen/);
});

test("Triggers API: pause, resume, update, log, types and sync are planned from the stored row", () => {
  const t = { id: 4, memberId: 13, type: "email", name: "E-Mail-Eingang", workflowId: "Wf4abc", routeKey: "lena@example.com", status: "active", statusDetail: "", resumedAt: "", settings: '{"authservId":"mx.example.com"}', checkedAt: "" };
  const o = { triggers: [t] };
  const pause = plan({ action: "pause", id: 4 }, o);
  assert.equal(pause.route, "write");
  assert.equal(pause.values.status, "paused");
  assert.equal(pause.values.settings, t.settings);
  assert.equal(plan({ action: "pause", id: 4 }, { triggers: [{ ...t, status: "paused" }] }).status, 409);
  assert.equal(plan({ action: "resume", id: 4 }, o).status, 409, "already active");
  const resume = plan({ action: "resume", id: 4 }, { triggers: [{ ...t, status: "error", statusDetail: "IMAP" }] });
  assert.equal(resume.route, "resume");
  assert.deepEqual([resume.values.status, resume.values.statusDetail], ["active", ""]);
  assert.match(resume.values.resumedAt, /T\d\d:\d\d:\d\d\.000Z$/);
  assert.equal(resume.activateUrl, "http://n8n/api/v1/workflows/Wf4abc/activate");
  const upd = plan({ action: "update", id: 4, name: " Termine " }, o);
  assert.deepEqual([upd.values.name, upd.values.settings, upd.values.status], ["Termine", t.settings, "active"]);
  assert.equal(plan({ action: "update", id: 4 }, o).status, 400);
  assert.equal(plan({ action: "update", id: 4, name: "x", settings: { authservId: "mx.example.com" } }, o).status, 400);
  assert.equal(plan({ action: "pause", id: 5 }, o).status, 404);
  assert.deepEqual(plan({ action: "log", id: 4 }, o), { route: "log", id: 4, params: [4, 20] });
  assert.equal(plan({ action: "log", id: 4, limit: 101 }, o).status, 400);
  const types = plan({ action: "types" }).body.types;
  assert.deepEqual(types.map((x) => [x.type, x.available, x.readyMemberIds]), [["email", true, [13]]]);
  assert.equal(plan({ action: "sync" }).route, "sync");
  assert.equal(plan({ action: "sync", id: 1 }).status, 400);
});

test("Triggers API: sync rebuilds every e-mail trigger from the template under its id", () => {
  const triggers = [{ id: 1, memberId: 13, type: "email", workflowId: "WfA" }, { id: 2, memberId: 14, type: "email", workflowId: "WfB" }];
  const data = { Configuration: [{ n8nApiBaseUrl: "http://n8n/api/v1" }], "Read Triggers": triggers, "Read Accounts": [account], "Read Personnel": people };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  const jobs = new Function("$", "$input", node(api, "Build Sync Jobs").parameters.jsCode)($, { first: () => ({ json: { statusCode: 200, body: tpl } }) }).map((i) => i.json);
  assert.equal(jobs[0].url, "http://n8n/api/v1/workflows/WfA");
  assert.equal(jobs[0].body.name, "✉️ Auslöser – Lena (E-Mail)");
  assert.deepEqual(jobs[0].body.nodes.find((n) => n.name === "Mailbox").credentials.imap.id, "Cred13abc");
  assert.equal(jobs[0].body.settings.errorWorkflow, "{{WORKFLOW:Trigger Error}}");
  assert.equal(jobs[1].error, "Kein IMAP-Zugang im E-Mail-Konto.");
  const check = (res) => new Function("$", "$input", node(api, "Check Sync").parameters.jsCode)(
    (n) => ({ all: () => jobs.map((json) => ({ json })) }), { all: () => res.map((json) => ({ json })) })[0].json;
  const r = check([{ statusCode: 200, body: { id: "WfA" } }, {}]);
  assert.deepEqual([r.synced, r.failed.map((f) => f.id)], [1, [2]]);
  assert.equal(check([{ statusCode: 404, body: { message: "Not found" } }, {}]).failed.length, 2);
});

test("Trigger Error: only listener errors mark the trigger, paused triggers stay paused", () => {
  const wf = JSON.parse(text("n8n/workflows/trigger-error.json"));
  const classify = (json) => new Function("$input", node(wf, "Classify Error").parameters.jsCode)({ first: () => ({ json }) });
  assert.deepEqual(classify({ workflow: { id: "WfA" }, execution: { error: { message: "x" } } }), []);
  const e = classify({ workflow: { id: "WfA" }, trigger: { error: { message: "IMAP: Invalid credentials\n(Failure)" } } })[0].json;
  assert.equal(e.detail, "IMAP: Invalid credentials (Failure)");
  const select = (rows) => new Function("$", "$input", node(wf, "Select Rows").parameters.jsCode)(() => ({ first: () => ({ json: e }) }), { all: () => rows.map((json) => ({ json })) }).map((i) => i.json.id);
  assert.deepEqual(select([{ id: 1, workflowId: "WfA", status: "active" }, { id: 2, workflowId: "WfA", status: "paused" }, { id: 3, workflowId: "WfB", status: "active" }]), [1]);
  assert.equal(node(wf, "Mark Error").parameters.columns.value.status, "error");
  assert.equal(tpl.settings.errorWorkflow, "{{WORKFLOW:Trigger Error}}");
});

test("Triggers API: Arten aus Plugins (Plugin-Vertrag 6) – nur Zeile, Workflow des Plugins bleibt", () => {
  const plugins = [{ id: 1, pluginId: "whatsapp", status: "ready", state: JSON.stringify({ triggers: [{ type: "whatsapp", label: "WhatsApp-Nachrichten", workflowId: "WaHook1" }] }) },
    { id: 2, pluginId: "old", status: "removed", state: JSON.stringify({ triggers: [{ type: "old", label: "Alt", workflowId: "Old1" }] }) }];
  const types = plan({ action: "types" }, { plugins }).body.types;
  assert.deepEqual(types.map((t) => t.type), ["email", "whatsapp"]);
  assert.deepEqual(types[1].readyMemberIds, [13, 14]);
  const ok = plan({ action: "create", memberId: 13, type: "whatsapp", routeKey: "1592260437299469" }, { plugins });
  assert.equal(ok.route, "createPlugin"); assert.equal(ok.workflowId, "WaHook1"); assert.equal(ok.name, "WhatsApp-Nachrichten");
  assert.equal(plan({ action: "create", memberId: 13, type: "old", routeKey: "1" }, { plugins }).status, 400, "entferntes Plugin");
  assert.equal(plan({ action: "create", memberId: 16, type: "whatsapp", routeKey: "1" }, { plugins }).status, 409, "eigener Agenten-Workflow");
  assert.equal(plan({ action: "create", memberId: 13, type: "whatsapp", routeKey: "a b" }, { plugins }).status, 400);
  assert.equal(plan({ action: "create", memberId: 13, type: "whatsapp", routeKey: "1", settings: {} }, { plugins }).status, 400);
  const row = { id: 7, memberId: 14, type: "whatsapp", routeKey: "1", workflowId: "WaHook1", status: "active", name: "WhatsApp" };
  assert.equal(plan({ action: "create", memberId: 13, type: "whatsapp", routeKey: "1" }, { plugins, triggers: [row] }).status, 409, "Kennung schon vergeben");
  const rm = plan({ action: "remove", id: 7 }, { plugins, triggers: [row] });
  assert.equal(rm.route, "delete"); assert.equal(rm.deleteUrl, undefined, "Workflow des Plugins wird nie gelöscht");
  const paused = { ...row, status: "paused" };
  const res = plan({ action: "resume", id: 7 }, { plugins, triggers: [paused] });
  assert.equal(res.route, "write"); assert.equal(res.values.status, "active"); assert.equal(res.activateUrl, undefined);
  assert.equal(plan({ action: "update", id: 7, settings: { authservId: "x" } }, { plugins, triggers: [row] }).status, 400);
  const sw = node(api, "Route Request").parameters.rules.values.map((v) => v.outputKey);
  const out = api.connections["Route Request"].main;
  assert.equal(out[sw.indexOf("createPlugin")][0].node, "Save Plugin Trigger");
  assert.equal(out[sw.indexOf("delete")][0].node, "Delete Trigger");
});

test("Triggers API: list shows the authserv-id of the mail account, not the old trigger setting", () => {
  const row = { id: 4, memberId: 13, type: "email", name: "E-Mail-Eingang", workflowId: "Wf4abc", routeKey: "lena@example.com", status: "active", settings: '{"authservId":"old.example.com"}' };
  const data = { "Plan Request": [{ route: "list", memberId: null }], "Read Personnel": people, "Read Accounts": [account], "Read Plugins": [], "Read Back": [row, { ...row, id: 5, memberId: 14 }] };
  const $ = (n) => ({ first: () => ({ json: data[n][0] }), all: () => data[n].map((json) => ({ json })) });
  const out = new Function("$", node(api, "Build Response").parameters.jsCode)($)[0].json;
  assert.deepEqual(out.body.triggers.map((t) => t.settings), [{ authservId: "mx.example.com" }, { authservId: "" }]);
});
