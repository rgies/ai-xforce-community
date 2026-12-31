// Keeps the documentation in step with the code: CI fails when a fact drifts.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

const root = new URL("../", import.meta.url).pathname;
const read = (f) => readFileSync(join(root, f), "utf8");
const docs = ["README.md", "AGENTS.md", "n8n/README.md", ...readdirSync(join(root, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];

test("relative links in the documentation resolve", () => {
  for (const f of docs) {
    for (const [, target] of read(f).matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g)) {
      if (/^[a-z]+:/i.test(target)) continue;
      assert.ok(existsSync(join(root, dirname(f), target)), `${f}: Link ${target} zeigt ins Leere`);
    }
  }
});

test("README states the current number of core workflows", () => {
  const count = JSON.parse(read("n8n/install/install.json")).workflows.length;
  assert.match(read("README.md"), new RegExp(`\\b${count} Workflow-Vorlagen`), `README muss ${count} Workflow-Vorlagen nennen`);
});

test("every workforce-instance.sh command is documented", () => {
  const commands = read("ops/workforce-instance.sh").match(/=~ \^\(([a-z0-9|-]+)\)/)[1].split("|");
  const doc = read("docs/workforce-installation.md");
  for (const c of commands) assert.match(doc, new RegExp(`workforce-instance\\.sh ${c}\\b`), `Befehl ${c} fehlt in docs/workforce-installation.md`);
});

test("every core webhook is listed in the contract table", () => {
  const doc = read("docs/workforce-integration.md");
  const dir = join(root, "n8n/workflows");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    const wf = JSON.parse(read(`n8n/workflows/${f}`));
    for (const n of wf.nodes.filter((x) => x.type === "n8n-nodes-base.webhook")) {
      const path = String(n.parameters.path ?? "").replace(/^ai-xforce\//, "");
      if (path.startsWith("{{")) continue;
      assert.match(doc, new RegExp("`[^`]*\\/" + path.replace(/[-/]/g, "\\$&") + "[`,]"), `Webhook /${path} (${f}) fehlt in docs/workforce-integration.md`);
      assert.ok(doc.includes("`" + f.slice(0, -5) + "`"), `Workflow ${f} fehlt in docs/workforce-integration.md`);
    }
  }
});
