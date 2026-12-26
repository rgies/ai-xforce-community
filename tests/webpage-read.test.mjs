import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const load = (name) => JSON.parse(readFileSync(new URL(`../n8n/workflows/${name}.json`, import.meta.url), "utf8"));
const workflow = load("webpage-read");
const code = workflow.nodes.find((node) => node.name === "Format Output").parameters.jsCode;
const run = (data, search, config = { maxChars: 1000, contextChars: 50 }) =>
  new Function("$", "$input", code)(() => ({ first: () => ({ json: { ...config, search } }) }), { first: () => ({ json: { data } }) })[0].json.content;

const long = "Anfang " + "x ".repeat(2000) + "Gilt ab dem 2.Februar 2025." + " y".repeat(2000);

test("Kurze Seiten kommen unverändert und vollständig, auch mit Suchwort", () => {
  assert.equal(run("Kurzer Text", ""), "Kurzer Text");
  assert.equal(run("Kurzer Text", "fehlt"), "Kurzer Text");
  assert.equal(run(undefined, ""), "");
});

test("Lange Seiten kommen mit Hinweis gekürzt", () => {
  const out = run(long, undefined);
  assert.match(out, /^\[Gekürzt: Zeichen 1–1\.000 von [\d.]+\..*`search`/);
  assert.ok(out.includes("Anfang ") && !out.includes("Februar") && out.length < 1200);
});

test("Das Suchwort liefert die Fundstelle, Leerzeichen sind beliebig, Sonderzeichen harmlos", () => {
  const out = run(long, "2. Februar 2025");
  assert.match(out, /1 von 1 Fundstellen/);
  assert.ok(out.includes("Gilt ab dem 2.Februar 2025.") && out.length < 300);
  assert.match(run(long, "a(b[*"), /kommt auf der Seite nicht vor/);
});

test("Viele Fundstellen bleiben im Limit und werden gezählt", () => {
  const out = run(long, "x");
  assert.match(out, /„x“: \d+ von 2000 Fundstellen/);
  assert.ok(out.length < 1300);
});

test("Agent Tools reicht das optionale Suchwort als Text mit leerem Standard durch", () => {
  const tool = load("agent-tools").nodes.find((node) => node.name === "Webpage Read").parameters;
  assert.match(tool.workflowInputs.value.args, /search: \$fromAI\('search', `[^`]+`, 'string', ''\)/);
  assert.deepEqual(workflow.nodes.find((node) => node.type.endsWith("executeWorkflowTrigger")).parameters.workflowInputs.values.map((v) => v.name), ["url", "search"]);
});
