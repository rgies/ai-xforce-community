// Vertrag Runtime ↔ Personnel API: Die Fähigkeitenprüfung der Personnel API muss die Werkzeugfilter
// der ausgelieferten Runtime-Vorlage wiedererkennen. Sonst meldet der Reiter Fähigkeiten 409
// („Die Personalakte oder der Workflow wurde geändert“). Jede Änderung an den MCP-Filtern der Runtime
// braucht die passende Form in „Format Capabilities Detail“.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const personnel = read("n8n/workflows/personnel-api.json");
const runtime = read("n8n/workflows/agent-master-runtime.json");
const code = personnel.nodes.find((n) => n.name === "Format Capabilities Detail").parameters.jsCode;
const RUNTIME_ID = "{{WORKFLOW:Agent Master Runtime}}";

function check({ workflow = runtime, tools = ["Web_Search"], view = "capabilities" } = {}) {
  const expected = { workflowId: "runtime-7", memberId: 7, view, capabilityChange: false,
    capabilityPolicy: { version: 1, groups: { Tools: tools, Skills: [], Stakeholder: [], Experts: [] } } };
  const w = { ...workflow, id: RUNTIME_ID, active: true, versionId: "v1", activeVersionId: "v1" };
  const $ = (name) => (name === "Plan Personnel Change" ? { isExecuted: false } : { isExecuted: true, first: () => ({ json: expected }) });
  return new Function("$", "$input", code)($, { first: () => ({ json: w }) })[0].json;
}

test("Personnel API erkennt die Werkzeugfilter der Runtime-Vorlage", () => {
  const r = check();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.catalogRequired, true, "Runtime muss als dynamisch verwaltet gelten, sonst ist der Reiter nicht editierbar");
  assert.deepEqual(r.body.capabilities.map((c) => c.name).sort(), ["Experts", "Skills", "Stakeholder", "Tools"]);
});

test("Fähigkeiten mit Email_Reply und Task-Werkzeugen bleiben lesbar", () => {
  const r = check({ tools: ["Email_Reply", "Task_Create", "Web_Search"] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test("Unbekannter Runtime-Filter wird weiterhin abgelehnt", () => {
  const changed = structuredClone(runtime);
  const node = changed.nodes.find((n) => n.name === "Tools");
  node.parameters.includeTools = node.parameters.includeTools.replace("t!=='Email_Reply'", "t!=='Something_Else'");
  assert.equal(check({ workflow: changed }).status, 409);
});

test("Company Brain im Katalog; bei fest verbundenen Werkzeugen (eigener Workflow, ältere Runtime) nicht doppelt", () => {
  assert.equal(check({ tools: ["Company_Brain_Ask", "Company_Brain_Capture"] }).status, 200);
  const fin = personnel.nodes.find((n) => n.name === "Finalize Capability Request").parameters.jsCode;
  const catalog = { version: 1, complete: true, groups: { Tools: ["Company_Brain_Ask", "Web_Search"], Skills: [], Stakeholder: [], Experts: [] } };
  const tools = (integratedTools) => new Function("$", "$input", fin)((n) => ({ first: () => ({ json: n === "Format Personnel" ? { expectedVersion: "1.0" } : { capabilityChange: false, body: { integratedTools, mcpTaskToolsAvailable: true } } }) }), { first: () => ({ json: catalog }) })[0].json.body.catalog.Tools;
  assert.deepEqual(tools([{ id: "1", name: "Agent History Search" }]), ["Company_Brain_Ask", "Web_Search"]);
  assert.deepEqual(tools([{ id: "1", name: "Company Brain Ask" }]), ["Web_Search"]);
});
