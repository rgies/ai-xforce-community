// Plugin Files: öffentliche Smart-Files-Schnittstelle für Plugins (Plugin-Vertrag 4), Prüfcode direkt aus der Vorlage.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/plugin-files.json");
const install = read("n8n/install/install.json");
const node = (name) => wf.nodes.find((n) => n.name === name);
const TOKEN = "v1.0123abcd-0000-4000-8000-0123456789ab";
const ASSET = "1b2c3d4e-0000-4000-8000-0123456789ab";
function run(name, input, nodes = {}, executionId = "4711") {
  const $ = (n) => ({ first: () => nodes[n][0], all: () => nodes[n] });
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
  return new AsyncFunction("$input", "$", "$execution", node(name).parameters.jsCode)({ first: () => input[0], all: () => input }, $, { id: executionId });
}
const cfg = [{ json: { maxFileBytes: 20971520 } }];
const file = { data: { fileName: "Angebot.pdf", mimeType: "application/pdf", fileSize: 1200 } };
const ctx = (over = {}) => ({ version: 1, purpose: "agent-task", callerWorkflowId: "runtime-14", smartFiles: { available: true, ownerId: "portal:" + "a".repeat(40), scopeId: "portal:global:runtime-14:" + "b".repeat(40), assets: [] }, ...over });

test("Plugin Files ist Kern-Workflow: durchgereichter Eingang, gleicher Besitzer, keine gespeicherten Executions", () => {
  assert.ok(install.workflows.some((w) => w.slug === "plugin-files" && w.key === "Plugin Files"));
  assert.match(install.config["Smart Files Caller IDs 1"], /\{\{WORKFLOW:Plugin Files\}\}/);
  assert.equal(node("When Executed by Another Workflow").parameters.inputSource, "passthrough");
  assert.equal(wf.settings.callerPolicy, "workflowsFromSameOwner");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  assert.equal(node("Call Smart Files").parameters.workflowId.value, "{{WORKFLOW:Smart Files}}");
  // Set-Knoten mit include "none" verwirft die Eingabefelder (operation fehlte auf Stage): Eingang immer vom Trigger.
  assert.equal(node("Configuration").parameters.include, undefined);
  assert.match(node("Validate Request").parameters.jsCode, /\$\('When Executed by Another Workflow'\)\.all\(\)/);
  assert.match(node("Resolve MCP Context").parameters.query, /expires_at>now\(\) AND context->>'purpose'='agent-task'/);
});

test("Validate Request: nur fetch mit Asset-ID oder store mit genau einer Datei", async () => {
  const v = (json, binary) => run("Validate Request", [{ json: { maxFileBytes: 1 } }], { Configuration: cfg, "When Executed by Another Workflow": [{ json, binary }] });
  assert.deepEqual((await v({ operation: "fetch", mcpContextHeader: TOKEN, assetId: ASSET.toUpperCase() }))[0].json.assetId, ASSET);
  assert.ok((await v({ operation: "store", mcpContextHeader: TOKEN }, file))[0].binary.data);
  await assert.rejects(v({ operation: "list", mcpContextHeader: TOKEN }), /fetch oder store/);
  await assert.rejects(v({ operation: "fetch", mcpContextHeader: "frei" , assetId: ASSET }), /Laufzeitkontext/);
  await assert.rejects(v({ operation: "fetch", mcpContextHeader: TOKEN, assetId: "x" }), /Asset-ID/);
  await assert.rejects(v({ operation: "store", mcpContextHeader: TOKEN }), /Binärdatei/);
  await assert.rejects(v({ operation: "store", mcpContextHeader: TOKEN }, { data: { ...file.data, bytes: 30e6 } }), /größer/);
  assert.ok((await v({ operation: "store", mcpContextHeader: TOKEN }, { data: { ...file.data, fileSize: "30 MB" } }))[0].binary, "Text in fileSize wird nicht als Zahl gelesen; Smart Files prüft selbst");
});

test("Verify Context: Owner und Scope nur aus dem Laufkontext, Teamplan nur für den Schrittagenten", async () => {
  const fetch = [{ json: { operation: "fetch", assetId: ASSET } }], store = [{ json: { operation: "store" }, binary: file }];
  const v = (c, val = fetch) => run("Verify Context", [{ json: { context: c } }], { "Validate Request": val });
  const r = (await v(ctx()))[0].json;
  assert.deepEqual(r, { operation: "resolve", ownerId: ctx().smartFiles.ownerId, scopeId: ctx().smartFiles.scopeId, assetId: ASSET });
  const s = (await v(ctx(), store))[0];
  assert.equal(s.json.operation, "register");
  assert.match(s.json.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(s.json.requestId, (await v(ctx(), store))[0].json.requestId, "gleicher Aufruf, gleiche Request-ID");
  assert.ok(s.binary.data);
  await assert.rejects(v(null), /Laufkontext/);
  await assert.rejects(v(ctx({ smartFiles: null })), /keine Smart Files/);
  await assert.rejects(v(ctx({ smartFiles: { ...ctx().smartFiles, available: false } })), /keine Smart Files/);
  await assert.rejects(v(ctx({ smartFiles: { ...ctx().smartFiles, scopeAccess: "team-plan", teamStepAgentId: "runtime-9" } })), /anderen Planschritt/);
  assert.equal((await v(ctx({ smartFiles: { ...ctx().smartFiles, scopeAccess: "team-plan", teamStepAgentId: "runtime-14" } })))[0].json.operation, "resolve");
});

test("Result: Referenz asset:UUID, Binärdatei nur bei fetch", async () => {
  const out = { status: "ready", assetId: ASSET, fileName: "Angebot.pdf", mimeType: "application/pdf", sizeBytes: 1200, expiresAt: "2026-12-28T00:00:00Z" };
  const res = (op) => run("Result", [{ json: out, binary: file }], { "Validate Request": [{ json: { operation: op } }] });
  const f = (await res("fetch"))[0];
  assert.equal(f.json.reference, "asset:" + ASSET);
  assert.ok(f.binary.data);
  assert.equal((await res("store"))[0].binary, undefined);
  await assert.rejects(run("Result", [{ json: { status: "pending" } }], { "Validate Request": [{ json: { operation: "store" } }] }), /nicht verfügbar/);
});
