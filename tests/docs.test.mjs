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
  const commands = read("ops/workforce-instance.sh").match(/=~ \^\(([a-z|-]+)\)/)[1].split("|");
  const doc = read("docs/workforce-installation.md");
  for (const c of commands) assert.match(doc, new RegExp(`workforce-instance\\.sh ${c}\\b`), `Befehl ${c} fehlt in docs/workforce-installation.md`);
});
