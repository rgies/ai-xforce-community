import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const load = (name) => JSON.parse(readFileSync(new URL(`../n8n/workflows/${name}.json`, import.meta.url), "utf8"));
const workflow = load("webpage-read");
const code = workflow.nodes.find((node) => node.name === "Format Output").parameters.jsCode;
const config = { maxChars: 1000, contextChars: 50 };
/** `http` und `browser` sind die Antworten der beiden Abrufe; ohne `browser` lief der zweite nicht. */
const output = (http, browser, search) =>
  new Function("$", "$input", code)((name) => ({
    Configuration: { first: () => ({ json: { ...config, search } }) },
    "Jina Reader API": { isExecuted: true, first: () => ({ json: http }) },
    "Browser Fallback": { isExecuted: browser !== undefined, first: () => ({ json: browser }) },
  })[name], {})[0].json.content;
const run = (data, search) => output({ data }, undefined, search);

const long = "Anfang " + "x ".repeat(2000) + "Gilt ab dem 2.Februar 2025." + " y".repeat(2000);

test("Kurze Seiten kommen unverändert und vollständig, auch mit Suchwort", () => {
  assert.equal(run("Kurzer Text", ""), "Kurzer Text");
  assert.equal(run("Kurzer Text", "fehlt"), "Kurzer Text");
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

test("Erst HTTP-Abruf, Browser nur bei Fehler, Fehlerseite oder zu wenig Text und ohne Zwischenspeicher", () => {
  const node = (name) => workflow.nodes.find((n) => n.name === name);
  const headers = (name) => Object.fromEntries(node(name).parameters.headerParameters.parameters.map((h) => [h.name, h.value]));
  assert.equal(headers("Jina Reader API")["X-Engine"], "direct");
  assert.equal(headers("Browser Fallback")["X-Engine"], "browser");
  assert.equal(headers("Browser Fallback")["X-No-Cache"], "true");
  for (const name of ["Jina Reader API", "Browser Fallback"]) assert.equal(node(name).onError, "continueRegularOutput");
  const expression = node("Text Usable?").parameters.conditions.conditions[0].leftValue.replace(/^=\{\{|\}\}$/g, "");
  const usable = ($json) => new Function("$json", "$", "return (" + expression + ")")($json, () => ({ first: () => ({ json: { minChars: 500 } }) }));
  assert.equal(usable({ data: "Text ".repeat(200) }), true);
  assert.equal(usable({ error: { message: "x" } }), false);
  assert.equal(usable({ data: "Warning: Target URL returned error 503: Service Unavailable\n" + "x".repeat(900) }), false);
  assert.equal(usable({ data: "[Menü](https://example.org/" + "x".repeat(900) + ")" }), false, "Links zählen nicht als Text");
  const [yes, no] = workflow.connections["Text Usable?"].main;
  assert.deepEqual([yes[0].node, no[0].node], ["Format Output", "Browser Fallback"]);
});

test("Der längere Text gewinnt; sind beide Abrufe gescheitert, kommt eine klare Meldung statt eines Fehlers", () => {
  const timeout = { error: { message: "Request failed: Timeout was reached" } };
  assert.equal(output({ data: "Menü" }, { data: "Menü und Inhalt" }, ""), "Menü und Inhalt");
  assert.equal(output({ data: "Kurze Seite" }, timeout, ""), "Kurze Seite");
  assert.match(output(timeout, timeout, ""), /^\[Seite zurzeit nicht lesbar: Zeitüberschreitung\. Nicht erneut abrufen/);
  const down = { data: "Warning: Target URL returned error 503: Service Unavailable\n\nText" };
  assert.match(output(down, down, ""), /nicht lesbar: Fehler 503\./);
});
