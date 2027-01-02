// Plugins API: Prüfregeln für Katalog und Plugin-Paket (Plugin-Vertrag 12: Skills ab 3, Plugin Files ab 4, Model Image ab 5, Auslöser über Plugin Ingress ab 6, Hauptmenü ab 7, Model Text und managed ab 8, Search Index ab 9, Reiter im Profil ab 10, Zusatzpakete ab 12) direkt aus der Vorlage (ohne n8n).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/plugins-api.json");
const node = (name) => wf.nodes.find((n) => n.name === name);
const code = (name) => node(name).parameters.jsCode;
const install = read("n8n/install/install.json");
function run(name, input, nodes) {
  const items = (rows) => rows.map((json) => ({ json }));
  const $ = (n) => ({ isExecuted: n in nodes, first: () => items(nodes[n])[0], all: () => items(nodes[n]) });
  return new Function("$input", "$", code(name))({ first: () => items(input)[0], all: () => items(input) }, $).map((i) => i.json);
}
const cfg = { n8nApiBaseUrl: "http://n8n/api/v1", catalogUrl: "https://raw.example.org/catalog.json", agentToolsId: "AT1", agentSkillsId: "AS1", pluginsTableId: "PT1", triggersTableId: "TR1", pluginApi: 9, personnelUrl: "http://n8n/webhook/ai-xforce/personnel" };
const HEADER = "={{ $json.headers?.['x-xforce-context'] ?? '' }}";
const legacyTool = (name, over = {}) => ({ name, node: { name, type: "@n8n/n8n-nodes-langchain.toolWorkflow", typeVersion: 2.2, position: [0, 0],
  parameters: { workflowId: { __rl: true, mode: "id", value: "{{WORKFLOW:Autonomy Gate}}" }, workflowInputs: { value: { tool: name, target: "{{PLUGIN_WORKFLOW:Main}}", effect: "read", mcpContextHeader: HEADER, ...over } } } } });
const tool = (name, over = {}) => ({ name, description: "Liest Demo-Daten.", workflow: "Main", effect: "read",
  params: [{ name: "query", type: "string", description: "Suchbegriff", required: true }, { name: "limit", type: "number", description: "Anzahl", default: 10 }], ...over });
const bundle = (over = {}) => ({ format: 1, id: "demo", name: "Demo", version: "1.0.0", pluginApi: 2, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth"],
  tables: [{ key: "Links", columns: [{ name: "memberId", type: "number" }, { name: "name", type: "string" }] }],
  credentials: [{ key: "Key", type: "httpHeaderAuth", data: { name: "X", value: "not-configured" } }],
  workflows: [{ key: "Main", workflow: { name: "Demo Main", nodes: [{ name: "Start", type: "n8n-nodes-base.executeWorkflowTrigger", parameters: {} }], connections: {} } },
    { key: "API", workflow: { name: "Demo API", nodes: [{ name: "Hook", type: "n8n-nodes-base.webhook", parameters: { path: "ai-xforce/plugin/demo", authentication: "headerAuth" }, credentials: { httpHeaderAuth: { id: "{{CREDENTIAL:Portal Header Auth}}" } } },
      { name: "Respond", type: "n8n-nodes-base.respondToWebhook", parameters: {} }], connections: {} } }],
  tools: [tool("Demo_Read")], api: "API", ...over });
const hash = (b) => createHash("sha256").update(JSON.stringify(b)).digest("hex");
const registry = [{ id: 1, key: "WORKFLOW:Autonomy Gate", refId: "G1" }, { id: 2, key: "CREDENTIAL:Portal Header Auth", refId: "C1" }, { id: 3, key: "CONFIG:n8n API Base URL", refId: "http://n8n:5678/api/v1" },
  { id: 4, key: "TABLE:Agent Logs", refId: "L1" }, { id: 5, key: "CREDENTIAL:Portal PostgreSQL", refId: "P1" }];
const agentTools = { statusCode: 200, body: { name: "Agent Tools", nodes: [{ name: "Agent Tools", type: "@n8n/n8n-nodes-langchain.mcpTrigger", position: [0, 0] }, { name: "Web_Search", type: "x.toolWorkflow" }], connections: {} } };
const agentSkills = { statusCode: 200, body: { name: "Agent Skills", nodes: [{ name: "Agent Skills", type: "@n8n/n8n-nodes-langchain.mcpTrigger", position: [0, 0] }, { name: "Brainstorm Product", type: "@n8n/n8n-nodes-langchain.toolCode", typeVersion: 1.3 }],
  connections: { "Brainstorm Product": { ai_tool: [[{ node: "Agent Skills", type: "ai_tool", index: 0 }]] } } } };
const skill = (name, over = {}) => ({ name, description: "Laden, wenn Demo-Daten auszuwerten sind.", text: "# Skill\n\nSo wertest du `Demo`-Daten aus: ${nichts} \\ \"zitiert\"", ...over });
const entryOf = (b, sha = hash(b)) => ({ id: "demo", name: "Demo", version: b.version, pluginApi: b.pluginApi, bundleUrl: "https://raw.example.org/demo.json", sha256: sha });
function plan(b, { sha = hash(b), action = "install", row = null, columns = [], at = agentTools, as = agentSkills } = {}) {
  return run("Plan Apply", columns.map((c) => c.res), { Configuration: [cfg], "Lock Gate": [{ action, actor: "Admin", row }], "Check Catalog": [{ entry: entryOf(b, sha) }],
    "Canonical Bundle": [{ statusCode: 200, canon: JSON.stringify(b) }], "Hash Bundle": [{ bundleHash: hash(b) }], "Get Agent Tools": [at], "Get Agent Skills": [as],
    "Read Registry": registry, "Ops Columns": columns.length ? columns.map((c) => c.op) : [{ key: null }] })[0];
}
const phaseB = (p, ids = { TABLE: { Links: "T1" }, CREDENTIAL: { Key: "K1" }, WORKFLOW: { Main: "W1", API: "W2" } }) =>
  run("Ops B", [], { Configuration: [cfg], "Check A": [{ plan: { ...p.plan, ids }, created: [] }], "Get Agent Tools": [agentTools], "Get Agent Skills": [agentSkills] });

test("Plugins API ist Kern-Workflow mit Katalog-URL, Header-Auth und Plugin-Vertrag 12", () => {
  assert.ok(install.workflows.some((w) => w.slug === "plugins-api"));
  assert.match(install.config["Plugin Catalog URL"], /^https:\/\//);
  const hook = wf.nodes.find((n) => n.type === "n8n-nodes-base.webhook");
  assert.equal(hook.parameters.path, "ai-xforce/plugins");
  assert.equal(hook.parameters.authentication, "headerAuth");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  assert.equal(node("Configuration").parameters.assignments.assignments.find((a) => a.name === "pluginApi").value, 12);
  assert.equal(node("Configuration").parameters.assignments.assignments.find((a) => a.name === "agentSkillsId").value, "{{WORKFLOW:Agent Skills}}");
  // Der Installer ersetzt {{KIND:key}} in Kern-Workflows: Prüfcode darf solche Platzhalter nicht wörtlich enthalten.
  for (const n of ["Plan Apply", "Check Catalog", "Ops B"]) assert.doesNotMatch(code(n), /'\{\{(WORKFLOW|CREDENTIAL|TABLE|CONFIG):/, n);
});

test("Sperre: verändernde Aufträge nur einzeln, jede Antwort gibt die Sperre frei", () => {
  assert.match(node("Acquire Lock").parameters.query, /CREATE TABLE IF NOT EXISTS public\.ai_xforce_plugin_jobs/);
  assert.match(node("Acquire Lock").parameters.query, /until < now\(\)/);
  const gate = (mutating, locked) => run("Lock Gate", [{ locked }], { "Plan Request": [{ route: "fetch", mutating }] })[0];
  assert.equal(gate(true, 0).status, 409);
  assert.equal(gate(true, 1).route, "fetch");
  assert.equal(gate(false, 0).route, "fetch", "Katalog und Liste sperren nicht");
  const into = Object.values(wf.connections).flatMap((c) => (c.main ?? []).flat()).filter((c) => c?.node === "Respond JSON");
  assert.equal(into.length, 1, "nur Release Lock führt zur Antwort");
  assert.deepEqual(wf.connections["Release Lock"].main[0][0].node, "Respond JSON");
  assert.match(node("Release Lock").parameters.query, /holder = \$1/);
});

test("Anfrage: removed-Zeilen gelten als nicht installiert; repair, rollback, Reste löschen", () => {
  const rows = [{ id: 1, pluginId: "demo", name: "Demo", version: "1.2.0", status: "ready", state: JSON.stringify({ tools: ["Demo_Read"], previous: { version: "1.1.0" } }) },
    { id: 2, pluginId: "old", name: "Old", version: "2.0.0", status: "removed", state: JSON.stringify({ tables: { Links: "T7" } }) }];
  const req = (body) => run("Plan Request", [], { Configuration: [cfg], "POST Plugins": [{ body }], "Read Plugins": rows })[0];
  assert.deepEqual(req({ action: "list" }).body.plugins.map((p) => [p.pluginId, p.previousVersion]), [["demo", "1.1.0"]]);
  assert.equal(req({ action: "install", pluginId: "demo" }).status, 409);
  assert.equal(req({ action: "install", pluginId: "old" }).row.status, "removed", "Neuinstallation sieht die Reste");
  assert.equal(req({ action: "update", pluginId: "old" }).status, 404);
  assert.equal(req({ action: "rollback", pluginId: "demo" }).route, "fetch");
  assert.equal(req({ action: "remove", pluginId: "old" }).status, 409, "Reste nur mit purge");
  assert.equal(req({ action: "remove", pluginId: "old", purge: true }).route, "remove");
  assert.equal(req({ action: "catalog" }).mutating, false);
  assert.equal(req({ action: "repair", pluginId: "demo" }).mutating, true);
});

test("Katalog: ungültige Einträge werden ausgelassen; Icon und Reste werden gemeldet", () => {
  const p = (over) => ({ id: "demo", name: "Demo", version: "1.0.0", description: "D", author: "A", license: "MIT", tier: "official", pluginApi: 1, bundleUrl: "https://example.org/demo.json", sha256: "a".repeat(64), ...over });
  const body = JSON.stringify({ format: 1, plugins: [p({ icon: "data:image/png;base64,iVBORw0KGgo=" }), p({ id: "bad", bundleUrl: "http://evil.example/x.json" }), p({ id: "same", bundleUrl: "https://raw.example.org/x.json", icon: "https://x/y.png" }), p({ id: "nohash", sha256: "x" }), null, "x"] });
  const out = run("Check Catalog", [{ statusCode: 200, data: body }], { Configuration: [cfg], "Lock Gate": [{ action: "catalog", installed: [], leftovers: [{ pluginId: "same", version: "0.9.0" }] }] })[0];
  assert.deepEqual(out.body.plugins.map((x) => [x.id, x.icon ?? null, x.leftoverVersion]), [["demo", "data:image/png;base64,iVBORw0KGgo=", null], ["same", null, "0.9.0"]]);
  const many = JSON.stringify({ format: 1, plugins: Array.from({ length: 600 }, (_, i) => p({ id: "p" + i })) });
  assert.equal(run("Check Catalog", [{ statusCode: 200, data: many }], { Configuration: [cfg], "Lock Gate": [{ action: "catalog", installed: [], leftovers: [] }] })[0].body.plugins.length, 500);
});

test("Katalog: Hauptversion, Reparatur und Rückfall wählen die richtige Version", () => {
  const prev = [{ version: "1.1.0", pluginApi: 1, bundleUrl: "https://example.org/d-1.1.0.json", sha256: "b".repeat(64) }];
  const cat = (version = "1.2.0") => JSON.stringify({ format: 1, plugins: [{ id: "demo", name: "Demo", version, description: "D", author: "A", license: "MIT", tier: "official", pluginApi: 2, bundleUrl: "https://example.org/d.json", sha256: "a".repeat(64), previous: prev }] });
  const check = (action, row, version) => run("Check Catalog", [{ statusCode: 200, data: cat(version) }], { Configuration: [cfg], "Lock Gate": [{ action, pluginId: "demo", installed: [], leftovers: [], row }] })[0];
  assert.match(check("update", { version: "1.1.0", state: {} }, "2.0.0").body.error, /neue Hauptversion/);
  assert.equal(check("update", { version: "1.1.0", state: {} }).entry.version, "1.2.0");
  assert.equal(check("repair", { version: "1.1.0", state: {} }).entry.sha256, "b".repeat(64), "Reparatur nimmt die installierte Version");
  assert.equal(check("rollback", { version: "1.2.0", state: { previous: { version: "1.1.0" } } }).entry.bundleUrl, "https://example.org/d-1.1.0.json");
  assert.match(check("repair", { version: "0.5.0", state: {} }).body.error, /nicht mehr verfügbar/);
  assert.match(check("install", { version: "0.5.0", status: "removed", state: {} }).body.error, /Reste/);
});

test("Gültiges Paket: Phase A legt Tabelle, Zugang und Workflow-IDs mit Namensraum an", () => {
  const out = plan(bundle());
  assert.equal(out.route, "apply", JSON.stringify(out.body));
  assert.deepEqual(out.ops.map((o) => o.ref + "=" + o.body.name), ["TABLE:Links=plugin demo · Links", "CREDENTIAL:Key=plugin demo · Key", "WORKFLOW:Main=plugin demo · Main", "WORKFLOW:API=plugin demo · API"]);
  assert.deepEqual(out.plan.registry, { "WORKFLOW:Autonomy Gate": "G1", "CREDENTIAL:Portal Header Auth": "C1" });
  assert.deepEqual(out.plan.current, { version: "1.0.0", pluginApi: 2, bundleUrl: "https://raw.example.org/demo.json", sha256: hash(bundle()) });
});

test("Abgelehnt: Prüfsumme, requires, Kernschnittstelle, Webhooks, CONFIG, Kollision", () => {
  assert.equal(plan(bundle(), { sha: "b".repeat(64) }).status, 409);
  assert.match(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate"] })).body.error, /requires/);
  assert.match(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "TABLE:Agent Logs"] })).body.error, /öffentlicher Kernbaustein/);
  assert.match(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "CREDENTIAL:Portal PostgreSQL"] })).body.error, /öffentlicher Kernbaustein/, "Datenbankzugang nur noch für Vertrag 1");
  // Smart Files nur über Plugin Files und erst ab Vertrag 4.
  const files = ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Plugin Files"];
  assert.match(plan(bundle({ requires: files, pluginApi: 3 })).body.error, /öffentlicher Kernbaustein/, "Plugin Files erst ab Vertrag 4");
  assert.match(plan(bundle({ requires: [...files.slice(0, 2), "WORKFLOW:Smart Files"], pluginApi: 4 })).body.error, /öffentlicher Kernbaustein/, "Smart Files nie direkt");
  assert.equal(plan(bundle({ requires: files, pluginApi: 4 })).status, 409, "Kern ohne Plugin Files in der Registry: verständlicher Konflikt");
  // Bilder nur über Model Image und erst ab Vertrag 5.
  const image = ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Model Image"];
  assert.match(plan(bundle({ requires: image, pluginApi: 4 })).body.error, /öffentlicher Kernbaustein/, "Model Image erst ab Vertrag 5");
  assert.equal(plan(bundle({ requires: image, pluginApi: 5 })).status, 409, "Kern ohne Model Image in der Registry: verständlicher Konflikt");
  assert.match(plan(bundle({ requires: [...image.slice(0, 2), "CREDENTIAL:OpenAI"], pluginApi: 5 })).body.error, /öffentlicher Kernbaustein/, "Kern-Zugänge zu Modellanbietern nie");
  const hook = bundle(); hook.workflows[1].workflow.nodes[0].parameters.path = "ai-xforce/personnel";
  assert.match(plan(hook).body.error, /Webhook-Pfade/);
  const noAuth = bundle(); delete noAuth.workflows[1].workflow.nodes[0].parameters.authentication;
  assert.match(plan(noAuth).body.error, /Header-Auth/);
  const pub = bundle(); pub.workflows[0].workflow.nodes.push({ name: "Hook", type: "n8n-nodes-base.webhook", parameters: { path: "ai-xforce/plugin/demo/public/callback" } });
  assert.equal(plan(pub).route, "apply", "öffentliche Endpunkte unter /public/");
  const conf = bundle(); conf.workflows[0].workflow.nodes[0].parameters.x = "{{CONFIG:Internal n8n URL}}";
  assert.match(plan(conf).body.error, /requires/);
  assert.match(plan(bundle({ tools: [tool("Demo_Read"), tool("Demo_Read")] })).body.error, /Werkzeuge/);
  const at = { ...agentTools, body: { ...agentTools.body, nodes: [...agentTools.body.nodes, { name: "Demo_Read", type: "x.toolWorkflow" }] } };
  assert.match(plan(bundle(), { at }).body.error, /bereits vergeben/);
  assert.equal(plan(bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "TABLE:Personnel"] })).status, 409, "öffentlich, aber hier unbekannt");
  assert.match(plan(bundle(), { at: { statusCode: 403 } }).body.error, /Rechte/);
});

test("Werkzeuge: Name mit Plugin-ID, reservierte Parameter, Wirkung, kein Weg am Autonomy Gate vorbei", () => {
  const err = (t) => plan(bundle({ tools: [t] })).body?.error ?? "";
  assert.match(err(tool("Web_Search")), /Name Web_Search/);
  assert.match(err(tool("Demo_Read", { params: [{ name: "xforce", type: "string", description: "x" }] })), /Werkzeuge/);
  assert.match(err(tool("Demo_Read", { params: [{ name: "mcpContextHeader", type: "string", description: "x" }] })), /Werkzeuge/);
  assert.match(err(tool("Demo_Read", { description: "Liest {{ $json.x }}" })), /Werkzeuge/);
  assert.match(err(tool("Demo_Read", { workflow: "Fehlt" })), /Werkzeuge/);
  assert.match(err(tool("Demo_Read", { effect: { field: "action", map: { read: "read" } } })), /Wirkung/);
  assert.equal(plan(bundle({ tools: [tool("Demo", { params: [{ name: "action", type: "string", description: "a", required: true }], effect: { field: "action", map: { read: "read", write: "internal" }, default: "external" } })] })).route, "apply");
  // Altform (Vertrag 1): nur mit Gate, eigenem Ziel und Kern-Header.
  assert.equal(plan(bundle({ pluginApi: 1, tools: [legacyTool("Demo_Read")] })).route, "apply");
  assert.match(err(legacyTool("Demo_Read", { target: "W99" })), /Autonomy Gate/);
  const bypass = legacyTool("Demo_Read"); bypass.node.parameters.workflowId.value = "{{PLUGIN_WORKFLOW:Main}}";
  assert.match(err(bypass), /Autonomy Gate/);
  assert.match(err(legacyTool("Demo_Read", { mcpContextHeader: "x" })), /Autonomy Gate/);
});

test("Vorige Version: neuere Tabellen und Zugänge bleiben vermerkt, das nächste Update legt nichts doppelt an", () => {
  const ref = (version) => ({ version, pluginApi: 2, bundleUrl: "https://x/" + version, sha256: "c".repeat(64) });
  const state = { tables: { Links: "T9", Neu: "T10" }, credentials: { Key: "K9", Zweit: "K10" }, workflows: { Main: "W1", API: "W2" }, tools: ["Demo_Read"], current: ref("1.1.0"), previous: ref("1.0.0") };
  const cols = ["Links", "Neu"].map((key) => ({ op: { key, id: state.tables[key] }, res: { statusCode: 200, body: [{ name: "memberId" }, { name: "name" }] } }));
  const back = plan(bundle(), { action: "rollback", row: { id: 1, version: "1.1.0", status: "ready", state }, columns: cols });
  assert.deepEqual([back.plan.ids.TABLE, back.plan.ids.CREDENTIAL, back.ops.map((o) => o.ref)], [state.tables, state.credentials, ["noop"]]);
  const b = bundle(), again = plan(bundle({ tables: [...b.tables, { key: "Neu", columns: [{ name: "name", type: "string" }] }], credentials: [...b.credentials, { ...b.credentials[0], key: "Zweit" }] }), { action: "update", row: { id: 1, version: "1.0.0", status: "ready", state: { ...state, tables: back.plan.ids.TABLE, credentials: back.plan.ids.CREDENTIAL } }, columns: cols });
  assert.deepEqual(again.ops.map((o) => o.ref), ["noop"], JSON.stringify(again.body));
});

test("Update: Spalten ergänzen, gelöschte Tabelle neu anlegen, entfallende Werkzeuge nur mit neuer Hauptversion", () => {
  const state = { tables: { Links: "T9" }, credentials: { Key: "K9" }, workflows: { Main: "W1", API: "W2" }, tools: ["Demo_Read"], current: { version: "0.9.0", pluginApi: 2, bundleUrl: "https://x/y", sha256: "c".repeat(64) } };
  const row = { id: 1, version: "0.9.0", status: "ready", state };
  const cols = (status, names) => [{ op: { key: "Links", id: "T9" }, res: { statusCode: status, body: names?.map((name) => ({ name })) } }];
  const up = plan(bundle(), { action: "update", row, columns: cols(200, ["memberId"]) });
  assert.equal(up.route, "apply", JSON.stringify(up.body));
  assert.deepEqual(up.ops.map((o) => o.ref), ["COLUMN:Links:name"]);
  assert.deepEqual(up.ops[0].body, { name: "name", type: "string" });
  assert.deepEqual(up.plan.previous, state.current);
  assert.deepEqual(plan(bundle(), { action: "update", row, columns: cols(404) }).ops.map((o) => o.ref), ["TABLE:Links"]);
  assert.match(plan(bundle({ tools: [tool("Demo_Write")] }), { action: "update", row, columns: cols(200, ["memberId", "name"]) }).body.error, /entfallen Werkzeuge/);
  // Neuinstallation nach Entfernen ohne purge: Tabellen und Zugang werden übernommen, Workflows neu angelegt.
  const removed = { id: 1, version: "1.0.0", status: "removed", state: { tables: { Links: "T9" }, credentials: { Key: "K9" }, workflows: {}, tools: [] } };
  const again = plan(bundle(), { action: "install", row: removed, columns: cols(200, ["memberId", "name"]) });
  assert.deepEqual(again.ops.map((o) => o.ref), ["WORKFLOW:Main", "WORKFLOW:API"]);
  assert.equal(again.plan.adopted, true);
});

test("Phase B: Werkzeugknoten aus der Kernvorlage, Platzhalter maskiert, Zeile mit Versionen", () => {
  const p = plan(bundle({ tools: [tool("Demo_Read", { display: { version: 1, action: "lesen" } })] }));
  const ops = phaseB(p);
  assert.deepEqual(ops.map((o) => o.phase + ":" + o.ref), ["1:put:Main", "1:put:API", "2:activate:Main", "2:activate:API", "3:agentTools", "3:row"]);
  assert.equal(ops.find((o) => o.ref === "put:Main").body.name, "plugin demo · Main");
  const at = ops.find((o) => o.ref === "agentTools").body;
  const t = at.nodes.find((n) => n.name === "Demo_Read");
  assert.equal(t.type, "@n8n/n8n-nodes-langchain.toolWorkflow");
  assert.equal(t.parameters.workflowId.value, "G1");
  const v = t.parameters.workflowInputs.value;
  assert.deepEqual([v.tool, v.target, v.effect, v.mcpContextHeader], ["Demo_Read", "W1", "read", HEADER]);
  assert.equal(v.args, '={{ { query: $fromAI("query", "Suchbegriff", "string"), limit: $fromAI("limit", "Anzahl", "number", 10) } }}');
  assert.deepEqual(JSON.parse(v.display), { version: 1, action: "lesen" });
  assert.equal(at.connections.Demo_Read.ai_tool[0][0].node, "Agent Tools");
  assert.equal(ops.find((o) => o.ref === "put:API").body.nodes[0].credentials.httpHeaderAuth.id, "C1");
  const st = JSON.parse(ops.find((o) => o.ref === "row").body.data[0].state);
  assert.equal(st.tools[0], "Demo_Read"); assert.equal(st.current.version, "1.0.0");
  const map = plan(bundle({ tools: [tool("Demo", { params: [{ name: "action", type: "string", description: "a", required: true }], effect: { field: "action", map: { read: "read" }, default: "external" } })] }));
  assert.deepEqual(JSON.parse(phaseB(map).find((o) => o.ref === "agentTools").body.nodes.find((n) => n.name === "Demo").parameters.workflowInputs.value.effect), { field: "action", map: { read: "read" }, default: "external" });
});

test("CONFIG: nur die n8n-Adressen, nur über requires; Werte maskiert eingesetzt", () => {
  const b = bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "CONFIG:n8n API Base URL"] });
  b.workflows[0].workflow.nodes[0].parameters.url = "{{CONFIG:n8n API Base URL}}/credentials";
  const p = plan(b);
  assert.equal(p.route, "apply", JSON.stringify(p.body));
  assert.equal(phaseB(p).find((o) => o.ref === "put:Main").body.nodes[0].parameters.url, "http://n8n:5678/api/v1/credentials");
  const quoted = phaseB({ plan: { ...p.plan, registry: { ...p.plan.registry, "CONFIG:n8n API Base URL": 'http://x"y\\z' } } });
  assert.equal(quoted.find((o) => o.ref === "put:Main").body.nodes[0].parameters.url, 'http://x"y\\z/credentials', "Anführungszeichen zerstören das JSON nicht");
  const secret = bundle({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "CONFIG:Owner Email Aliases"] });
  assert.match(plan(secret).body.error, /öffentlicher Kernbaustein/);
});

test("Fehler: 403 wird verständlich, gescheitertes Update meldet repair, Entfernen ohne purge behält die Zeile", () => {
  const a = { plan: { action: "update", bundle: { id: "demo" } }, errors: ["TABLE:Links (HTTP 403)"], created: [] };
  const res = run("Rollback Result", [], { "Check A": [a], "Check B": [{ errors: [] }] })[0];
  assert.match(res.body.error, /fehlen Rechte/); assert.equal(res.body.repair, true);
  assert.equal(run("Rollback Result", [], { "Check A": [{ ...a, plan: { action: "install", bundle: {} } }] })[0].body.repair, undefined);
  assert.equal(run("Rollback Result", [], { "Check A": [{ ...a, plan: { action: "repair", bundle: {} } }], "Check B": [{ errors: [] }] })[0].body.repair, undefined, "Reparatur ruft sich nicht selbst");
  const req = { pluginId: "demo", purge: false, state: { tables: { Links: "T1" }, credentials: { Key: "K1" }, workflows: { Main: "W1" }, tools: ["Demo_Read"], current: { version: "1.0.0" } } };
  const ops = run("Ops Remove 2", [], { Configuration: [cfg], "Plan Request": [req], "Ops Remove 1": [{ ref: "agentTools" }], "Run Remove 1": [{ statusCode: 200 }] });
  assert.deepEqual(ops.map((o) => o.ref + ":" + o.method), ["workflow:DELETE", "row:PATCH"]);
  const kept = JSON.parse(ops[1].body.data.state);
  assert.deepEqual([ops[1].body.data.status, kept.tables, kept.tools], ["removed", { Links: "T1" }, []]);
  const purge = run("Ops Remove 2", [], { Configuration: [cfg], "Plan Request": [{ ...req, purge: true }], "Ops Remove 1": [{ ref: "agentTools" }], "Run Remove 1": [{ statusCode: 200 }] });
  assert.deepEqual(purge.map((o) => o.ref + ":" + o.method), ["workflow:DELETE", "credential:DELETE", "table:DELETE", "row:DELETE"]);
  assert.match(node("Reject Approvals").parameters.query, /'approved'/);
});

test("Skills (Vertrag 3): geprüft, als nur lesbares Code-Werkzeug in Agent Skills, Name mit Plugin-ID", () => {
  const b = bundle({ pluginApi: 3, skills: [skill("Demo_Analyse")] });
  const p = plan(b);
  assert.equal(p.route, "apply", JSON.stringify(p.body));
  const ops = phaseB(p);
  assert.deepEqual(ops.map((o) => o.phase + ":" + o.ref), ["1:put:Main", "1:put:API", "2:activate:Main", "2:activate:API", "3:agentTools", "3:agentSkills", "3:row"]);
  const as = ops.find((o) => o.ref === "agentSkills");
  assert.equal(as.url, "http://n8n/api/v1/workflows/AS1");
  const n = as.body.nodes.find((x) => x.name === "Demo_Analyse");
  assert.deepEqual([n.type, n.typeVersion, n.notes, n.parameters.description], ["@n8n/n8n-nodes-langchain.toolCode", 1.3, "Plugin demo", "Laden, wenn Demo-Daten auszuwerten sind."]);
  // Text als JSON-String: Backticks, ${…}, Backslash und Anführungszeichen bleiben wörtlich erhalten.
  assert.equal(new Function(n.parameters.jsCode)(), skill("x").text);
  assert.ok(as.body.nodes.some((x) => x.name === "Brainstorm Product"), "eigene Skills bleiben");
  assert.equal(as.body.connections.Demo_Analyse.ai_tool[0][0].node, "Agent Skills");
  assert.deepEqual(JSON.parse(ops.find((o) => o.ref === "row").body.data[0].state).skills, ["Demo_Analyse"]);
  assert.deepEqual(phaseB(plan(bundle())).map((o) => o.ref).filter((r) => r === "agentSkills"), [], "ohne Skills bleibt Agent Skills unberührt");
  assert.equal(plan(bundle(), { as: { statusCode: 500 } }).route, "apply", "ohne Skills wird Agent Skills nicht gebraucht");
});

test("Skills abgelehnt: Vertrag 2, Name ohne Plugin-ID, Text zu lang, Ausdruck, Konflikt, entfallende Skills", () => {
  const err = (skills, opt) => plan(bundle({ pluginApi: 3, skills }), opt).body?.error ?? "";
  assert.match(plan(bundle({ skills: [skill("Demo_Analyse")] })).body.error, /Plugin-Vertrag 3/);
  assert.match(err([skill("Brainstorm_Product")]), /Skills: Brainstorm_Product/);
  assert.match(err([skill("Demo_Analyse", { text: "x".repeat(20001) })]), /Skills/);
  assert.match(err([skill("Demo_Analyse", { text: "= $json.x" })]), /Skills/);
  assert.match(err([skill("Demo_Analyse", { description: "Lädt {{ $json.x }}" })]), /Skills/);
  assert.match(err([skill("Demo_Analyse"), skill("Demo_Analyse")]), /Skills/);
  const taken = { ...agentSkills, body: { ...agentSkills.body, nodes: [...agentSkills.body.nodes, { name: "Demo Analyse", type: "@n8n/n8n-nodes-langchain.toolCode" }] } };
  assert.match(err([skill("Demo_Analyse")], { as: taken }), /Skill-Name bereits vergeben/);
  assert.match(err([skill("Demo_Analyse")], { as: { statusCode: 500 } }), /Agent Skills nicht lesbar/);
  const row = { id: 1, version: "1.0.0", status: "ready", state: { workflows: { Main: "W1", API: "W2" }, tools: ["Demo_Read"], skills: ["Demo_Alt", "Demo_Analyse"] } };
  assert.match(plan(bundle({ pluginApi: 3, version: "1.1.0", skills: [skill("Demo_Analyse")] }), { action: "update", row }).body.error, /entfallen Skills/);
  // Eigene Skills des Plugins kollidieren beim Update nicht mit sich selbst; der alte Knoten wird ersetzt.
  const own = { ...agentSkills, body: { ...agentSkills.body, nodes: [...agentSkills.body.nodes, { name: "Demo_Analyse", type: "@n8n/n8n-nodes-langchain.toolCode" }] } };
  const up = plan(bundle({ pluginApi: 3, version: "1.1.0", skills: [skill("Demo_Analyse")] }), { action: "update", row: { ...row, state: { ...row.state, skills: ["Demo_Analyse"] } }, as: own });
  assert.equal(up.route, "apply", JSON.stringify(up.body));
  const nodes = run("Ops B", [], { Configuration: [cfg], "Check A": [{ plan: { ...up.plan, ids: { TABLE: { Links: "T1" }, CREDENTIAL: { Key: "K1" }, WORKFLOW: { Main: "W1", API: "W2" } } }, created: [] }], "Get Agent Tools": [agentTools], "Get Agent Skills": [own] })
    .find((o) => o.ref === "agentSkills").body.nodes.filter((n) => n.name === "Demo_Analyse");
  assert.equal(nodes.length, 1);
});

test("Skills: Katalog, Liste, Rücknahme und Entfernen samt Freigaben", () => {
  const body = JSON.stringify({ format: 1, plugins: [{ id: "demo", name: "Demo", version: "1.0.0", description: "D", author: "A", license: "MIT", tier: "official", pluginApi: 3, bundleUrl: "https://example.org/demo.json", sha256: "a".repeat(64), skills: ["Demo_Analyse"] }] });
  assert.deepEqual(run("Check Catalog", [{ statusCode: 200, data: body }], { Configuration: [cfg], "Lock Gate": [{ action: "catalog", installed: [], leftovers: [] }] })[0].body.plugins[0].skills, ["Demo_Analyse"]);
  const rows = [{ id: 1, pluginId: "demo", name: "Demo", version: "1.0.0", status: "ready", state: JSON.stringify({ tools: [], skills: ["Demo_Analyse"] }) }];
  assert.deepEqual(run("Plan Request", [], { Configuration: [cfg], "POST Plugins": [{ body: { action: "list" } }], "Read Plugins": rows })[0].body.plugins[0].skills, ["Demo_Analyse"]);
  const rb = run("Ops Rollback 1", [], { Configuration: [cfg], "Check A": [{ created: [] }], "Check B": [{ atWritten: false, asWritten: true }], "Get Agent Skills": [agentSkills] });
  assert.deepEqual(rb.map((o) => o.method + " " + o.url), ["PUT http://n8n/api/v1/workflows/AS1"]);
  const req = { pluginId: "demo", state: { tools: ["Demo_Read"], skills: ["Demo_Analyse"], workflows: { Main: "W1" } } };
  const personnel = [{ id: 1, memberId: 7, tools: "[]", skills: '["Demo_Analyse","Brainstorm_Product"]' }, { id: 2, memberId: 8, tools: "[]", skills: "[]" }];
  assert.deepEqual(run("Plan Remove", [], { Configuration: [cfg], "Plan Request": [req], "Read Personnel": personnel }).map((m) => m.memberId), [7]);
  const live = { memberId: 7, policyEditable: true, personnelVersion: 3, workflowVersion: "v", capabilities: [{ name: "Tools", selected: [] }, { name: "Skills", selected: ["Demo_Analyse", "Brainstorm_Product"] }] };
  const pub = run("Plan Publish", [{ statusCode: 200, body: live }], { "Plan Request": [req] })[0].body;
  assert.deepEqual(pub.changes.groups.Skills, ["Brainstorm_Product"]);
  const withSkill = { ...agentSkills.body, nodes: [...agentSkills.body.nodes, { name: "Demo_Analyse", type: "@n8n/n8n-nodes-langchain.toolCode" }], connections: { ...agentSkills.body.connections, Demo_Analyse: { ai_tool: [] } } };
  const r1 = run("Ops Remove 1", [], { Configuration: [cfg], "Plan Request": [req], "Get Agent Tools R": [agentTools], "Get Agent Skills R": [{ statusCode: 200, body: withSkill }] });
  const putSkills = r1.find((o) => o.ref === "agentSkills");
  assert.deepEqual(putSkills.body.nodes.map((n) => n.name), ["Agent Skills", "Brainstorm Product"]);
  assert.equal(putSkills.body.connections.Demo_Analyse, undefined);
  assert.equal(run("Ops Remove 1", [], { Configuration: [cfg], "Plan Request": [req], "Get Agent Tools R": [agentTools], "Get Agent Skills R": [{ statusCode: 500 }] })[0].abort, true);
  const failedSkills = run("Ops Remove 2", [], { Configuration: [cfg], "Plan Request": [{ ...req, purge: false }], "Ops Remove 1": r1, "Run Remove 1": [{ statusCode: 200 }, { statusCode: 500 }] });
  assert.equal(failedSkills[0].abort, true, "Agent Skills nicht geändert: nichts löschen");
});

test("Plugin-Vertrag 5: Modelle nur über Kern-Workflows, keine Modell-Knoten und keine eigenen Zugänge zu Modellanbietern (alle Verträge)", () => {
  for (const type of ["@n8n/n8n-nodes-langchain.lmChatOpenAi", "@n8n/n8n-nodes-langchain.openAi", "@n8n/n8n-nodes-langchain.googleGemini", "@n8n/n8n-nodes-langchain.agent", "@n8n/n8n-nodes-langchain.embeddingsOpenAi"]) {
    const b = bundle(); b.workflows[0].workflow.nodes.push({ name: "Modell", type, parameters: {} });
    assert.match(plan(b).body.error, /Modelle nur über Kern-Workflows/, type);
  }
  for (const pluginApi of [2, 5]) {
    const own = bundle({ pluginApi }); own.credentials.push({ key: "Own", type: "openAiApi", data: { apiKey: "not-configured" } });
    assert.match(plan(own).body.error, /Modellanbietern/, "eigener OpenAI-Zugang, Vertrag " + pluginApi);
  }
  const ok = bundle(); ok.workflows[0].workflow.nodes.push({ name: "Trigger", type: "@n8n/n8n-nodes-langchain.mcpTrigger", parameters: { path: "ai-xforce/plugin/demo/public/mcp" } });
  assert.equal(plan(ok).route, "apply", "andere KI-Knoten (z. B. MCP-Trigger) bleiben erlaubt");
});

test("Plugin-Vertrag 6: Auslöser nur mit Plugin Ingress, im Namensraum des Plugins und nie email", () => {
  registry.push({ id: 9, key: "WORKFLOW:Plugin Ingress", refId: "PI1" });
  const t = (over = {}) => ({ type: "demo", label: "Demo-Nachrichten", workflow: "Main", ...over });
  const b = (over = {}) => bundle({ pluginApi: 6, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Plugin Ingress"], triggers: [t()], ...over });
  const ok = plan(b());
  assert.equal(ok.route, "apply", JSON.stringify(ok.body));
  assert.deepEqual(ok.plan.bundle.triggers, [{ type: "demo", label: "Demo-Nachrichten", workflow: "Main" }]);
  const state = JSON.parse(phaseB(ok).find((o) => o.ref === "row").body.data[0].state);
  assert.deepEqual(state.triggers, [{ type: "demo", label: "Demo-Nachrichten", workflowId: "W1" }]);
  assert.match(plan(bundle({ pluginApi: 5, triggers: [t()] })).body.error, /erst ab Plugin-Vertrag 6/);
  assert.match(plan(b({ requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth"] })).body.error, /Plugin Ingress/);
  for (const bad of [{ type: "email" }, { type: "other" }, { type: "Demo" }, { workflow: "Nope" }, { label: "" }])
    assert.match(plan(b({ triggers: [t(bad)] })).body.error, /Auslöser/, JSON.stringify(bad));
  assert.match(plan(b({ triggers: [t(), t()] })).body.error, /Auslöser/, "doppelte Art");
  assert.equal(plan(b({ triggers: [t({ type: "demo-voice" })] })).route, "apply", "Art mit Plugin-Präfix");
  registry.pop();
  registry.push({ id: 10, key: "WORKFLOW:Model Transcribe", refId: "MT1" });
  assert.equal(plan(bundle({ pluginApi: 6, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Model Transcribe"] })).route, "apply", "Model Transcribe öffentlich ab 6");
  assert.match(plan(bundle({ pluginApi: 5, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Model Transcribe"] })).body.error, /Model Transcribe|Kernbez/);
  registry.pop();
});

test("Auslöser überstehen Entfernen und Neuinstallation ohne purge; purge löscht sie", () => {
  registry.push({ id: 9, key: "WORKFLOW:Plugin Ingress", refId: "PI1" });
  const b = bundle({ pluginApi: 6, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Plugin Ingress"], triggers: [{ type: "demo", label: "Demo-Nachrichten", workflow: "Main" }] });
  const live = JSON.parse(phaseB(plan(b)).find((o) => o.ref === "row").body.data[0].state);
  const remove = (purge, state = live) => run("Ops Remove 2", [], { Configuration: [cfg], "Plan Request": [{ pluginId: "demo", state, purge }], "Ops Remove 1": [{ ref: "agentTools" }], "Run Remove 1": [{ statusCode: 200 }] });
  const kept = remove(false); assert.ok(!kept.some((o) => o.ref === "trigger"));
  const left = JSON.parse(kept.find((o) => o.ref === "row").body.data.state); assert.deepEqual(left.triggers.map((t) => t.type), ["demo"]);
  const dels = remove(true, left).filter((o) => o.ref === "trigger");
  assert.equal(dels.length, 1); assert.equal(dels[0].method, "DELETE"); assert.match(decodeURIComponent(dels[0].url), /TR1\/rows\/delete\?filter=.*"columnName":"type","condition":"eq","value":"demo"/);
  const legacy = { ...left }; delete legacy.triggers; assert.ok(!remove(true, legacy).some((o) => o.ref === "trigger"));
  const triggers = [{ id: 1, memberId: 21, type: "demo", workflowId: "OLD0", routeKey: "R1", status: "active" }, { id: 2, memberId: 21, type: "demo", workflowId: "OLD1", routeKey: "R1", status: "paused" }, { id: 3, memberId: 22, type: "demo", workflowId: "OLD1", routeKey: "R2", status: "active" }, { id: 4, memberId: 21, type: "email", workflowId: "M1", routeKey: "a@b.de" }];
  const again = (row) => run("Ops B", [], { Configuration: [cfg], "Check A": [{ plan: { ...plan(b, { row, columns: row ? [{ op: { key: "Links" }, res: { statusCode: 200, body: [{ name: "memberId" }, { name: "name" }] } }] : [] }).plan, ids: { TABLE: { Links: "T1" }, CREDENTIAL: { Key: "K1" }, WORKFLOW: { Main: "NEW", API: "W2" } } }, created: [] }], "Get Agent Tools": [agentTools], "Get Agent Skills": [agentSkills], "Read Agent Triggers": triggers }).filter((o) => o.ref === "trigger");
  const ops = again({ id: 5, status: "removed", version: "1.0.0", state: left });
  assert.deepEqual(ops.map((o) => o.body.filter.filters.map((f) => f.value)), [["demo", "OLD1", "R2"], ["demo", "OLD1", "R1"]], "neueste Zeile je Kennung und KI-Mitarbeiter, E-Mail nie");
  assert.ok(ops.every((o) => o.phase === 3 && JSON.stringify(o.body.data) === '{"workflowId":"NEW"}'), "nur der Workflow ändert sich, Pause bleibt");
  assert.deepEqual(again(null), [], "erste Installation oder nach purge: nichts übernehmen");
  registry.pop();
});

test("Plugin-Vertrag 7: Hauptmenüpunkt mit Unterseiten geprüft, in der Plugins-Zeile gemerkt und mit der Liste gemeldet", () => {
  const menu = (over = {}) => ({ label: "Demo", pages: [{ key: "liste", label: "Liste" }, { key: "pflege", label: "Pflege", level: "editor" }], levels: { reader: "Liste ansehen." }, ...over });
  const err = (m, over = {}) => plan(bundle({ pluginApi: 7, menu: m, ...over })).body?.error ?? "";
  const out = plan(bundle({ pluginApi: 7, menu: menu() }));
  assert.equal(out.route, "apply");
  assert.deepEqual(out.plan.bundle.menu.pages, [{ key: "liste", label: "Liste", level: "reader" }, { key: "pflege", label: "Pflege", level: "editor" }]);
  const state = JSON.parse(phaseB(out).find((o) => o.ref === "row").body.data[0].state);
  assert.deepEqual(state.menu, { label: "Demo", pages: out.plan.bundle.menu.pages, levels: { reader: "Liste ansehen." } });
  assert.equal(JSON.parse(phaseB(plan(bundle())).find((o) => o.ref === "row").body.data[0].state).menu, null, "ohne Menü wie bisher");
  assert.match(err(menu(), { pluginApi: 6 }), /erst ab Plugin-Vertrag 7/);
  assert.match(err(menu(), { api: undefined }), /braucht die Plugin-Seite/);
  for (const bad of [null, menu({ label: "" }), menu({ label: "x".repeat(21) }), menu({ pages: [] }), menu({ pages: Array.from({ length: 7 }, (_, i) => ({ key: "p" + i, label: "P" })) }),
    menu({ pages: [{ key: "../x", label: "X" }] }), menu({ pages: [{ key: "a", label: "A" }, { key: "a", label: "B" }] }), menu({ pages: [{ key: "a", label: "A", level: "none" }] }), menu({ levels: { admin: "x" } })])
    assert.match(err(bad), /Menüpunkt/, JSON.stringify(bad));
  const list = (st, status = "ready") => run("Plan Request", [], { Configuration: [cfg], "POST Plugins": [{ body: { action: "list" } }], "Read Plugins": [{ id: 1, pluginId: "demo", name: "Demo", version: "1.0.0", status, state: JSON.stringify(st) }] })[0].body.plugins;
  assert.equal(list({ api: "API", menu: state.menu })[0].menu.label, "Demo");
  assert.equal(list({ api: "API" })[0].menu, null);
  assert.deepEqual(list({ api: null, menu: state.menu }, "removed"), [], "entfernte Plugins haben keinen Menüpunkt");
});

test("Plugin-Vertrag 8: Model Text öffentlich, selbst angelegte Workflows und Zugänge (managed) räumt der Kern mit auf", () => {
  registry.push({ id: 11, key: "WORKFLOW:Model Text", refId: "MX1" });
  const boxes = { key: "Links", columns: [{ name: "memberId", type: "number" }, { name: "workflowId", type: "string" }, { name: "credentialId", type: "string" }] };
  const managed = { table: "Links", workflow: "workflowId", credential: "credentialId" };
  const b = (over = {}) => bundle({ pluginApi: 8, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Model Text"], tables: [boxes], managed, ...over });
  const p = plan(b());
  assert.equal(p.route, "apply", JSON.stringify(p.body));
  assert.match(plan(b({ pluginApi: 7, managed: undefined })).body.error, /öffentlicher Kernbaustein.*Model Text/, "Model Text erst ab 8");
  assert.match(plan(b({ pluginApi: 7, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth"] })).body.error, /erst ab Plugin-Vertrag 8/);
  for (const m of [{ table: "Fremd", workflow: "workflowId" }, { table: "Links" }, { table: "Links", workflow: "memberId" }, { table: "Links", credential: "gibtsnicht" }, "Links", null]) assert.match(plan(b({ managed: m })).body.error, /managed/, JSON.stringify(m));
  const state = JSON.parse(phaseB(p).find((o) => o.ref === "row").body.data[0].state);
  assert.deepEqual(state.managed, managed);

  const rows = { statusCode: 200, body: { data: [{ id: 1, workflowId: "RD1", credentialId: "CR1" }, { id: 2, workflowId: "", credentialId: "CR2" }, { id: 3, workflowId: "G1", credentialId: "../x" }] } };
  const remove = (purge, got = rows, st = state) => {
    const nodes = { Configuration: [cfg], "Plan Request": [{ pluginId: "demo", purge, state: st }], "Read Registry": registry, "Get Managed": [got], "Get Agent Tools R": [agentTools], "Get Agent Skills R": [agentSkills] };
    const first = run("Ops Remove 1", [], nodes);
    return { first, second: run("Ops Remove 2", [], { ...nodes, "Ops Remove 1": first, "Run Remove 1": first.map(() => ({ statusCode: 200 })) }) };
  };
  const urls = (ops, ref) => ops.filter((o) => o.ref === ref).map((o) => o.url.split("/api/v1")[1]);
  const keep = remove(false);
  assert.deepEqual(urls(keep.first, "deactivate"), ["/workflows/W1/deactivate", "/workflows/W2/deactivate", "/workflows/RD1/deactivate"], "Kern-IDs (G1) und Leeres nie");
  assert.deepEqual(urls(keep.second, "workflow"), ["/workflows/W1", "/workflows/W2", "/workflows/RD1"]);
  assert.deepEqual(urls(keep.second, "credential"), [], "ohne purge bleiben die Zugänge");
  const left = JSON.parse(keep.second.find((o) => o.ref === "row").body.data.state);
  assert.deepEqual(left.managed, managed, "spätere Löschung der Reste kennt die Zugänge noch");
  assert.deepEqual(urls(remove(true, rows, left).second, "credential"), ["/credentials/K1", "/credentials/CR1", "/credentials/CR2"]);
  assert.equal(remove(true, { statusCode: 500 }).first[0].abort, true, "Liste nicht lesbar: nichts halb entfernen");
  assert.equal(remove(true, { statusCode: 404 }).first[0].ref, "agentTools", "Tabelle gelöscht: Entfernen bleibt möglich");
  // Die Liste liest der Kern aus der Tabelle des Plugins, vor jedem Löschen.
  const url = new Function("$", "return " + node("Get Managed").parameters.url.slice(3, -2));
  const at = (st) => url((n) => ({ first: () => ({ json: n === "Configuration" ? cfg : { state: st } }) }));
  assert.equal(at(state), "http://n8n/api/v1/data-tables/T1/rows?limit=250");
  assert.equal(at({ tables: {} }), "http://n8n/api/v1/workflows/AT1", "ohne managed harmlos");
  assert.equal(wf.connections["Get Managed"].main[0][0].node, "Ops Remove 1");
  registry.pop();
});

test("Plugin-Vertrag 9: Search Index öffentlich, Entfernen mit Daten leert den Suchindex des Plugins", () => {
  registry.push({ id: 12, key: "WORKFLOW:Search Index", refId: "SX1" });
  const b = (pluginApi) => bundle({ pluginApi, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Search Index"] });
  assert.equal(plan(b(9)).route, "apply"); assert.match(plan(b(8)).body.error, /öffentlicher Kernbaustein.*Search Index/, "erst ab 9");
  const clear = node("Clear Index"), args = (purge, abort) => new Function("$", "return " + clear.parameters.options.queryReplacement.slice(3, -2))((n) => ({ first: () => ({ json: n === "Plan Request" ? { pluginId: "demo", purge } : { abort } }) }));
  assert.deepEqual([args(true), args(false), args(true, true)], [["demo", true], ["demo", false], ["demo", false]], "nur mit purge und nur, wenn das Plugin wirklich entfernt wird");
  assert.equal(clear.onError, "continueRegularOutput");
  const result = (index, purge = true) => run("Remove Result", [index], { "Plan Request": [{ pluginId: "demo", purge }], "Reject Approvals": [{}], "Ops Remove 2": [{ ref: "row" }], "Run Remove 2": [{ statusCode: 200 }] })[0];
  assert.equal(result({ cleared: 3 }).status, 200); assert.equal(result({ cleared: 0 }, false).status, 200);
  assert.deepEqual([result({ error: "connection refused" }).status, result({ error: "connection refused" }).body.details], [207, ["Suchindex"]], "Reste nie verschweigen");
  assert.equal(result({ message: "function public.ai_xforce_index_clear(unknown) does not exist" }).status, 200, "Kern ohne Schema");
});

test("Plugin-Vertrag 11: Web Search öffentlich, erst ab 11", () => {
  registry.push({ id: 13, key: "WORKFLOW:Web Search", refId: "WS1" });
  const b = (pluginApi) => bundle({ pluginApi, requires: ["WORKFLOW:Autonomy Gate", "CREDENTIAL:Portal Header Auth", "WORKFLOW:Web Search"] });
  assert.equal(plan(b(11)).route, "apply"); assert.match(plan(b(10)).body.error, /öffentlicher Kernbaustein.*Web Search/);
  registry.pop();
});

test("Plugin-Vertrag 10: Reiter im Profil nur ab 10, mit Plugin-Seite und kurzem Namen", () => {
  const p = (over) => plan(bundle({ pluginApi: 10, profile: { label: " Mein Postfach " }, ...over })), err = (over) => p(over).body?.error ?? "";
  assert.deepEqual(p({}).plan.bundle.profile, { label: "Mein Postfach" });
  assert.match(err({ pluginApi: 9 }), /ab Plugin-Vertrag 10/);
  for (const profile of [null, {}, { label: "" }, { label: "x".repeat(31) }]) assert.match(err({ profile }), /Reiter im Profil/, JSON.stringify(profile));
  assert.match(err({ api: undefined }), /Reiter im Profil/);
});

test("Plugin-Vertrag 12: Zusatzpakete nur ab 12, nur n8n-Knotenpakete, nur mit fester Version", () => {
  const pk = (name = "n8n-nodes-imap", version = "3.2.0") => ({ name, version }), p = (packages, pluginApi = 12) => plan(bundle({ pluginApi, packages }));
  assert.deepEqual(p([pk(), pk("@firma/n8n-nodes-demo", "1.0.0")]).plan.bundle.packages, [pk(), pk("@firma/n8n-nodes-demo", "1.0.0")]); assert.deepEqual(plan(bundle()).plan.bundle.packages, [], "ohne Zusatzpaket wie bisher");
  assert.match(p([pk()], 11).body.error, /ab Plugin-Vertrag 12/);
  for (const bad of [[pk("lodash")], [pk("n8n-nodes-imap", "latest")], [pk("n8n-nodes-imap", "^3.0.0")], [pk("n8n-nodes-imap@3.2.0")], [pk("../n8n-nodes-x")], [pk("git+https://x/n8n-nodes-x")], [pk(), pk()], [null], Array(6).fill(pk())]) assert.equal(p(bad).status, 422, JSON.stringify(bad));
  const entry = { id: "demo", name: "Demo", version: "1.0.0", description: "D", author: "A", license: "MIT", tier: "official", pluginApi: 1, bundleUrl: "https://example.org/demo.json", sha256: "a".repeat(64), packages: [pk(), pk("lodash"), "x"] };
  assert.deepEqual(run("Check Catalog", [{ statusCode: 200, data: JSON.stringify({ format: 1, plugins: [entry] }) }], { Configuration: [cfg], "Lock Gate": [{ action: "catalog", installed: [], leftovers: [] }] })[0].body.plugins[0].packages, [pk()]);
});

test("Zusatzpakete: fehlende installieren, ältere anheben, neuere lassen; Fehler vor jeder Änderung am Plugin", () => {
  const want = [{ name: "n8n-nodes-imap", version: "3.2.0" }], nodes = { Configuration: [cfg], "Plan Apply": [{ plan: { bundle: { packages: want } } }] };
  const check = (body, statusCode = 200) => run("Plan Packages", [{ statusCode, body }], nodes), have = (installedVersion, failedLoading = false) => [{ packageName: "n8n-nodes-imap", installedVersion, failedLoading }];
  assert.deepEqual(check([{ packageName: "n8n-nodes-anders", installedVersion: "9.0.0" }]).map((o) => [o.route, o.method, o.url, o.body]), [["run", "POST", "http://n8n/api/v1/community-packages", want[0]]]);
  assert.deepEqual(check(have("3.10.0")).map((o) => o.route), ["ready"], "neuer, Zahlen statt Text verglichen"); assert.equal(check(have("3.2.0"))[0].route, "ready"); assert.equal(check(have("3.2.0", true))[0].method, "POST", "lädt nicht");
  assert.deepEqual(check(have("3.1.9")).map((o) => [o.method, o.url, o.body]), [["PATCH", "http://n8n/api/v1/community-packages/n8n-nodes-imap", { version: "3.2.0" }]]);
  assert.match(check({}, 403)[0].body.error, /fehlen Rechte/); assert.match(check({}, 404)[0].body.error, /n8n aktualisieren/); assert.equal(check({}, 500)[0].status, 502);
  const result = (res) => run("Check Packages", [res], { "Plan Packages": check([]) })[0];
  assert.deepEqual(result({ statusCode: 200, body: {} }), { ok: true }); assert.match(result({ statusCode: 403 }).body.error, /fehlen Rechte/);
  const npm = result({ statusCode: 500, body: { message: "Package version does not exist" } }); assert.deepEqual([npm.status, npm.body.details], [502, ["n8n-nodes-imap (HTTP 500: Package version does not exist)"]]); assert.match(npm.body.error, /nichts verändert/); assert.equal(result({ error: "timeout" }).status, 502);
  // Reihenfolge: Phase A beginnt erst nach den Zusatzpaketen; jeder Fehlerweg gibt die Sperre frei.
  const to = (n) => wf.connections[n].main.map((o) => o.map((x) => x.node).join());
  assert.deepEqual([to("Apply Planned?"), to("Packages Needed?"), to("Route Packages"), to("Packages OK?")], [["Packages Needed?", "Release Lock"], ["List Packages", "Ops A"], ["Run Packages", "Ops A", "Release Lock"], ["Ops A", "Release Lock"]]);
  assert.ok(!wf.nodes.some((n) => /community-packages/.test(JSON.stringify(n.parameters)) && /DELETE/.test(JSON.stringify(n.parameters))), "nie deinstallieren");
});
