// Plugins API: Prüfregeln für Katalog und Plugin-Paket direkt aus der Vorlage (ohne n8n).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/plugins-api.json");
const code = (name) => wf.nodes.find((n) => n.name === name).parameters.jsCode;
const install = read("n8n/install/install.json");
function run(name, input, nodes) {
  const items = (rows) => rows.map((json) => ({ json }));
  const $ = (n) => ({ isExecuted: n in nodes, first: () => items(nodes[n])[0], all: () => items(nodes[n]) });
  return new Function("$input", "$", code(name))({ first: () => items(input)[0], all: () => items(input) }, $).map((i) => i.json);
}
const cfg = { n8nApiBaseUrl: "http://n8n/api/v1", catalogUrl: "https://raw.example.org/catalog.json", agentToolsId: "AT1", pluginsTableId: "PT1", pluginApi: 1, personnelUrl: "http://n8n/webhook/ai-xforce/personnel" };
const tool = (name, target = "{{PLUGIN_WORKFLOW:Main}}") => ({ name, node: { name, type: "@n8n/n8n-nodes-langchain.toolWorkflow", typeVersion: 2.2, position: [0, 0],
  parameters: { workflowId: { __rl: true, mode: "id", value: "{{WORKFLOW:Autonomy Gate}}" }, workflowInputs: { value: { tool: name, target, effect: "read" } } } } });
const bundle = (over = {}) => ({ format: 1, id: "demo", name: "Demo", version: "1.0.0", pluginApi: 1, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth"],
  tables: [{ key: "Links", name: "Demo Links", columns: [{ name: "memberId", type: "number" }] }],
  credentials: [{ key: "Key", name: "Demo Key", type: "httpHeaderAuth", data: { name: "X", value: "not-configured" } }],
  workflows: [{ key: "Main", workflow: { name: "Demo Main", nodes: [{ name: "Start", type: "n8n-nodes-base.executeWorkflowTrigger", parameters: {} }], connections: {} } },
    { key: "API", workflow: { name: "Demo API", nodes: [{ name: "Hook", type: "n8n-nodes-base.webhook", parameters: { path: "ai-xforce/plugin/demo" }, credentials: { httpHeaderAuth: { id: "{{CREDENTIAL:Portal Header Auth}}" } } },
      { name: "Respond", type: "n8n-nodes-base.respondToWebhook", parameters: {} }], connections: {} } }],
  tools: [tool("Demo_Read")], api: "API", ...over });
const hash = (b) => createHash("sha256").update(JSON.stringify(b)).digest("hex");
const registry = [{ id: 1, key: "WORKFLOW:Autonomy Gate", refId: "G1" }, { id: 2, key: "CREDENTIAL:Portal Header Auth", refId: "C1" }, { id: 3, key: "CONFIG:n8n API Base URL", refId: "http://n8n:5678/api/v1" }];
const agentTools = { statusCode: 200, body: { name: "Agent Tools", nodes: [{ name: "Agent Tools", type: "@n8n/n8n-nodes-langchain.mcpTrigger", position: [0, 0] }, { name: "Web_Search", type: "x.toolWorkflow" }], connections: {} } };
function plan(b, { sha = hash(b), action = "install", installed = [], rows = [] } = {}) {
  const entry = { id: "demo", name: "Demo", version: b.version, pluginApi: 1, sha256: sha };
  return run("Plan Apply", [], { Configuration: [cfg], "Plan Request": [{ action, actor: "Admin", installed }], "Check Catalog": [{ entry }],
    "Canonical Bundle": [{ statusCode: 200, canon: JSON.stringify(b) }], "Hash Bundle": [{ bundleHash: hash(b) }], "Get Agent Tools": [agentTools],
    "Read Registry": registry, "Read Plugins": rows })[0];
}

test("Plugins API ist Kern-Workflow mit Katalog-URL und Header-Auth", () => {
  assert.ok(install.workflows.some((w) => w.slug === "plugins-api"));
  assert.match(install.config["Plugin Catalog URL"], /^https:\/\//);
  const hook = wf.nodes.find((n) => n.type === "n8n-nodes-base.webhook");
  assert.equal(hook.parameters.path, "ai-xforce/plugins");
  assert.equal(hook.parameters.authentication, "headerAuth");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
});

test("Katalog: nur gültige Einträge, Bundle-Adresse https oder gleicher Ursprung", () => {
  const p = (over) => ({ id: "demo", name: "Demo", version: "1.0.0", description: "D", author: "A", license: "MIT", tier: "official", pluginApi: 1, bundleUrl: "https://example.org/demo.json", sha256: "a".repeat(64), ...over });
  const body = JSON.stringify({ format: 1, plugins: [p(), p({ id: "bad", bundleUrl: "http://evil.example/x.json" }), p({ id: "same", bundleUrl: "https://raw.example.org/x.json" }), p({ id: "nohash", sha256: "x" })] });
  const out = run("Check Catalog", [{ statusCode: 200, data: body }], { Configuration: [cfg], "Plan Request": [{ action: "catalog", installed: [] }] })[0];
  assert.deepEqual(out.body.plugins.map((x) => x.id), ["demo", "same"]);
});

test("Gültiges Paket: Phase A legt Tabelle, Zugang und zwei Workflow-IDs an", () => {
  const out = plan(bundle());
  assert.equal(out.route, "apply", JSON.stringify(out.body));
  assert.deepEqual(out.ops.map((o) => o.ref), ["TABLE:Links", "CREDENTIAL:Key", "WORKFLOW:Main", "WORKFLOW:API"]);
  assert.deepEqual(out.plan.registry, { "WORKFLOW:Autonomy Gate": "G1", "CREDENTIAL:Portal Header Auth": "C1" });
});

test("Abgelehnt: falsche Prüfsumme, nicht deklarierter Kernbezug, fremder Webhook-Pfad, CONFIG, Kollision", () => {
  assert.equal(plan(bundle(), { sha: "b".repeat(64) }).status, 409);
  assert.match(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate"] })).body.error, /requires/);
  const hook = bundle(); hook.workflows[1].workflow.nodes[0].parameters.path = "ai-xforce/personnel";
  assert.match(plan(hook).body.error, /Webhook-Pfade/);
  const conf = bundle(); conf.workflows[0].workflow.nodes[0].parameters.x = "{{CONFIG:Internal n8n URL}}";
  assert.match(plan(conf).body.error, /CONFIG/);
  assert.match(plan(bundle({ tools: [tool("Web_Search")] })).body.error, /bereits vergeben/);
  assert.equal(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "TABLE:Unbekannt"] })).status, 409);
  assert.match(plan(bundle({ tools: [tool("Demo_Read", "{{PLUGIN_WORKFLOW:Fehlt}}")] })).body.error, /Unbekannter Plugin-Bezug/);
});

test("Update: eigene Werkzeuge dürfen wieder belegt werden, vorhandene IDs werden weiterverwendet", () => {
  const state = { tables: { Links: "T9" }, credentials: { Key: "K9" }, workflows: { Main: "W1", API: "W2" }, tools: ["Web_Search"] };
  const out = plan(bundle({ tools: [tool("Web_Search")] }), { action: "update", installed: [{ pluginId: "demo" }], rows: [{ id: 1, pluginId: "demo", state: JSON.stringify(state) }] });
  assert.equal(out.route, "apply", JSON.stringify(out.body));
  assert.deepEqual(out.ops.map((o) => o.ref), ["noop"]);
});

test("Phase B: Platzhalter aufgelöst, Werkzeug am MCP-Trigger, Schritte in fester Reihenfolge", () => {
  const p = plan(bundle());
  const ids = { TABLE: { Links: "T1" }, CREDENTIAL: { Key: "K1" }, WORKFLOW: { Main: "W1", API: "W2" } };
  const ops = run("Ops B", [], { Configuration: [cfg], "Check A": [{ plan: { ...p.plan, ids }, created: [] }], "Get Agent Tools": [agentTools] });
  assert.deepEqual(ops.map((o) => o.phase + ":" + o.ref), ["1:put:Main", "1:put:API", "2:activate:Main", "2:activate:API", "3:agentTools", "3:row"]);
  const at = ops.find((o) => o.ref === "agentTools").body;
  const t = at.nodes.find((n) => n.name === "Demo_Read");
  assert.equal(t.parameters.workflowId.value, "G1");
  assert.equal(t.parameters.workflowInputs.value.target, "W1");
  assert.equal(at.connections.Demo_Read.ai_tool[0][0].node, "Agent Tools");
  assert.equal(ops.find((o) => o.ref === "put:API").body.nodes[0].credentials.httpHeaderAuth.id, "C1");
  assert.equal(JSON.parse(ops.find((o) => o.ref === "row").body.data[0].state).tools[0], "Demo_Read");
});

test("CONFIG: nur die n8n-Adressen, nur über requires; werden in Phase B eingesetzt", () => {
  const b = bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "CONFIG:n8n API Base URL"] });
  b.workflows[0].workflow.nodes[0].parameters.url = "{{CONFIG:n8n API Base URL}}/credentials";
  const p = plan(b);
  assert.equal(p.route, "apply", JSON.stringify(p.body));
  const ids = { TABLE: { Links: "T1" }, CREDENTIAL: { Key: "K1" }, WORKFLOW: { Main: "W1", API: "W2" } };
  const ops = run("Ops B", [], { Configuration: [cfg], "Check A": [{ plan: { ...p.plan, ids }, created: [] }], "Get Agent Tools": [agentTools] });
  assert.equal(ops.find((o) => o.ref === "put:Main").body.nodes[0].parameters.url, "http://n8n:5678/api/v1/credentials");
  const secret = bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "CONFIG:Owner Email Aliases"] });
  assert.match(plan(secret).body.error, /n8n-Adressen/);
});
