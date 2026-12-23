import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const install = read("n8n/install/install.json");
const seed = read("n8n/seed/data-tables.json");
const files = readdirSync(new URL("../n8n/workflows/", import.meta.url)).filter((f) => f.endsWith(".json"));
const PH = /\{\{(TABLE|WORKFLOW|CREDENTIAL|CONFIG):([^{}]+)\}\}/g;

// Values the installer derives itself (ops/n8n-install.mjs: buildConfig, ensureCredentials).
const derivedConfig = ["Email Sender", "Owner Email", "Public n8n URL", "Internal n8n URL", "Company Name", "Company Description", "Team Mission",
  "Owner Email Aliases", "Owner Phone Aliases", "Owner Person ID", "Default Model", "Allowed Models",
  "Model Descriptions", "MCP Path Tools", "MCP Path Skills", "MCP Path Stakeholder", "MCP Path Experts"];
const credentials = ["SMTP", "OpenAI Admin", "Portal PostgreSQL", "OpenAI", "Google Gemini", "Anthropic", "Portal Header Auth", "Internal Agent Webhook Auth",
  "MCP Server Auth", "Internal MCP Auth", "n8n API", "n8n API - XForce Management"];

test("every workflow template is installed exactly once", () => {
  const slugs = install.workflows.map((w) => w.slug + ".json").sort();
  assert.deepEqual(slugs, [...files].sort());
  assert.equal(new Set(install.workflows.map((w) => w.key)).size, install.workflows.length);
});

test("every placeholder in templates and configuration resolves", () => {
  const known = {
    TABLE: new Set(seed.tables.map((t) => t.key)),
    WORKFLOW: new Set(install.workflows.map((w) => w.key)),
    CREDENTIAL: new Set(credentials),
    CONFIG: new Set([...derivedConfig, ...Object.keys(install.config)]),
  };
  const sources = [...files.map((f) => readFileSync(new URL("../n8n/workflows/" + f, import.meta.url), "utf8")),
    JSON.stringify(install.config), JSON.stringify(seed)];
  for (const s of sources) for (const [, kind, name] of s.matchAll(PH)) assert.ok(known[kind].has(name), `${kind}:${name}`);
});

test("node ids are unique within a template (n8n rejects duplicates on install)", () => {
  for (const f of files) {
    const ids = read("n8n/workflows/" + f).nodes.map((n) => n.id).filter(Boolean);
    assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], f);
  }
});

test("templates contain no raw instance identifiers", () => {
  for (const f of files) {
    const s = readFileSync(new URL("../n8n/workflows/" + f, import.meta.url), "utf8");
    const ids = [...s.matchAll(/(?<![A-Za-z0-9_-])([A-Za-z0-9]{16})(?![A-Za-z0-9_-])/g)].map((m) => m[1])
      .filter((x) => /[A-Z]/.test(x) && /[a-z]/.test(x) && /[0-9]/.test(x));
    assert.deepEqual(ids, [], f);
  }
});

test("templates carry no instance metadata at the top level", () => {
  const allowed = new Set(["active", "connections", "description", "name", "nodeGroups", "nodes", "settings"]);
  for (const f of readdirSync(new URL("../n8n/workflows/", import.meta.url)).filter((x) => x.endsWith(".json"))) {
    const extra = Object.keys(JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}`, import.meta.url), "utf8"))).filter((k) => !allowed.has(k));
    assert.deepEqual(extra, [], `${f}: ${extra.join(", ")}`);
  }
});

test("canvas groups name existing nodes (node ids are not part of a template)", () => {
  for (const f of readdirSync(new URL("../n8n/workflows/", import.meta.url)).filter((x) => x.endsWith(".json"))) {
    const wf = JSON.parse(readFileSync(new URL(`../n8n/workflows/${f}`, import.meta.url), "utf8"));
    const names = new Set(wf.nodes.map((n) => n.name));
    for (const g of wf.nodeGroups ?? []) {
      assert.equal(g.nodeIds, undefined, `${f}: ${g.name} uses nodeIds`);
      assert.ok(g.nodeNames?.length && g.nodeNames.every((n) => names.has(n)), `${f}: ${g.name}`);
    }
  }
});

test("installer gives every canvas group an id (n8n rejects groups without one)", () => {
  const installer = readFileSync(new URL("../ops/n8n-install.mjs", import.meta.url), "utf8");
  assert.match(installer, /\(\{ nodeNames = \[\], id, \.\.\.g \}\) => \(\{ id: id \|\| randomUUID\(\)/);
});

test("retired columns are neither seeded nor used by templates and are dropped after publishing", () => {
  const installer = readFileSync(new URL("../ops/n8n-install.mjs", import.meta.url), "utf8");
  assert.ok(installer.indexOf("await dropRetiredColumns(ctx)") > installer.indexOf("await activateWorkflows(ctx, templates)"));
  for (const t of seed.tables) for (const c of t.retiredColumns ?? []) {
    assert.ok(!t.columns.some((x) => x.name === c), `${t.name}.${c} still seeded`);
    for (const f of files) assert.doesNotMatch(readFileSync(new URL("../n8n/workflows/" + f, import.meta.url), "utf8"), new RegExp(`\\b${c}\\b`), `${f} uses ${t.name}.${c}`);
  }
});

test("every database function the Smart Files template calls is created by the seed", () => {
  const sql = readFileSync(new URL("../n8n/seed/postgres.sql", import.meta.url), "utf8");
  const wf = read("n8n/workflows/smart-files.json");
  const calls = new Set();
  for (const n of wf.nodes.filter((x) => x.name !== "Create Registry"))
    for (const [, fn] of JSON.stringify(n.parameters ?? {}).matchAll(/public\.(ai_xforce_files?_[a-z_]+)\(/g)) calls.add(fn);
  assert.ok(calls.size >= 3);
  for (const fn of calls) assert.match(sql, new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`), fn);
});
