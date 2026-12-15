// Plugin-Grundlage im Installer: Registry-Zeilen und Erhalt der Plugin-Werkzeuge in Agent Tools.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keepPluginTools, pluginToolNames, registryRows, PLUGIN_CONFIG_KEYS } from "../ops/n8n/plugin-tools.mjs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const tpl = read("n8n/workflows/agent-tools.json");
const trigger = tpl.nodes.find((n) => /mcpTrigger/.test(n.type)).name;
const tool = (name) => ({ id: "x-" + name, name, type: "@n8n/n8n-nodes-langchain.toolWorkflow", typeVersion: 2.2, position: [0, 0], parameters: {} });
const live = (...extra) => ({ nodes: [...tpl.nodes, ...extra], connections: { ...tpl.connections, ...Object.fromEntries(extra.map((n) => [n.name, { ai_tool: [[{ node: trigger, type: "ai_tool", index: 0 }]] }])) } });

test("pluginToolNames liest Werkzeuge aus state und ignoriert Ungültiges", () => {
  const rows = [{ state: JSON.stringify({ tools: ["Google_Calendar_Read", "Google_Calendar_Write"] }) }, { state: "kaputt" }, { state: JSON.stringify({ tools: ["bad name"] }) }];
  assert.deepEqual([...pluginToolNames(rows)], ["Google_Calendar_Read", "Google_Calendar_Write"]);
});

test("Kern-Update behält Plugin-Werkzeuge und deren Verbindung zum MCP-Trigger", () => {
  const out = keepPluginTools(tpl, live(tool("Google_Calendar_Read"), tool("Fremd_Tool")), new Set(["Google_Calendar_Read"]));
  assert.ok(out.nodes.some((n) => n.name === "Google_Calendar_Read" && !("id" in n)));
  assert.ok(!out.nodes.some((n) => n.name === "Fremd_Tool"), "nicht registrierte Live-Knoten verschwinden");
  assert.deepEqual(out.connections.Google_Calendar_Read.ai_tool[0][0].node, trigger);
  assert.equal(out.nodes.length, tpl.nodes.length + 1);
});

test("Ohne Plugins bleibt die Vorlage unverändert; ein Namenskonflikt mit einem Kernwerkzeug bricht ab", () => {
  assert.equal(keepPluginTools(tpl, live(tool("Old_Core_Tool")), new Set()), tpl);
  const core = tpl.nodes.find((n) => /toolWorkflow$/.test(n.type)).name;
  assert.throws(() => keepPluginTools(tpl, live(), new Set([core])), /zugleich Kern- und Plugin-Werkzeug/, "Namenskonflikt bricht ab statt still zu verwerfen");
});

test("Agent Tools nutzt keepTools plugins; Tabellen Core Registry und Plugins sind angelegt", () => {
  assert.equal(read("n8n/install/install.json").workflows.find((w) => w.slug === "agent-tools").keepTools, "plugins");
  const tables = read("n8n/seed/data-tables.json").tables.map((t) => t.key);
  assert.ok(tables.includes("Core Registry") && tables.includes("Plugins"));
});

test("registryRows: nur IDs je Platzhalter, sortiert", () => {
  const rows = registryRows({ tables: { Personnel: "t1" }, workflows: { "Autonomy Gate": "w1" }, credentials: { "Portal PostgreSQL": "c1", Leer: "" } });
  assert.deepEqual(rows, [
    { key: "CREDENTIAL:Portal PostgreSQL", kind: "CREDENTIAL", refId: "c1" },
    { key: "TABLE:Personnel", kind: "TABLE", refId: "t1" },
    { key: "WORKFLOW:Autonomy Gate", kind: "WORKFLOW", refId: "w1" },
  ]);
});

test("registryRows: nur freigegebene Adressen als CONFIG, nie andere Werte", () => {
  const rows = registryRows({ tables: {}, workflows: {}, credentials: {} }, { "n8n API Base URL": "http://n8n:5678/api/v1", "Owner Email Aliases": "a@b.de" });
  assert.deepEqual(rows, [{ key: "CONFIG:n8n API Base URL", kind: "CONFIG", refId: "http://n8n:5678/api/v1" }]);
  assert.deepEqual(PLUGIN_CONFIG_KEYS, ["n8n API Base URL", "Internal n8n URL", "Public n8n URL"]);
});
