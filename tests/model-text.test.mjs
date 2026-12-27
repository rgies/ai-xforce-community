// Model Text: öffentliche Kernschnittstelle für Texte (Plugin-Vertrag 8), Prüfcode direkt aus der Vorlage.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/model-text.json"), install = read("n8n/install/install.json"), manifest = read("n8n/core-manifest.json");
const node = (name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node("Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));
const run = (name, input, nodes) => new Function("$input", "$", node(name).parameters.jsCode)({ first: () => input[0], all: () => input }, (n) => ({ first: () => nodes[n][0], all: () => nodes[n] }));
const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"], additionalProperties: false };
const validate = (json, rows = [{ json: { classKey: "fast", modelId: "gpt-x" } }]) => run("Validate Request", [{ json }], { Configuration: [{ json: cfg }], "Resolve Model Classes": rows })[0].json;
const result = (json, price = {}) => run("Text Result", [{ json: price }], { "OpenAI Extract": [{ json }], "Validate Request": [{ json: { model: "gpt-x" } }] })[0].json;

test("Model Text ist Kern-Workflow: gleicher Besitzer, keine gespeicherten Läufe, keine Speicherung beim Anbieter, keine Werkzeuge", () => {
  assert.ok(install.workflows.some((w) => w.slug === "model-text" && w.key === "Model Text"));
  assert.ok(manifest.workflows.includes("model-text") && manifest.placeholders.includes("WORKFLOW:Model Text"));
  assert.deepEqual([wf.settings.callerPolicy, wf.settings.saveDataSuccessExecution, wf.settings.saveDataErrorExecution, wf.settings.saveManualExecutions], ["workflowsFromSameOwner", "none", "none", false]);
  const m = node("OpenAI Extract");
  assert.deepEqual(m.credentials, { openAiApi: { id: "{{CREDENTIAL:OpenAI}}", name: "OpenAi account" } });
  assert.equal(m.parameters.options.store, false); assert.deepEqual(m.parameters.builtInTools, {});
  assert.deepEqual(m.parameters.responses.values.map((v) => [v.role, v.content]), [["system", "={{ $json.instructions }}"], ["user", "={{ $json.input }}"]], "Anweisung und fremder Text getrennt");
});

test("Model Text: Systemmodell Schnell, Pflichtangaben und Grenzen", () => {
  const ok = { operation: "extract", instructions: "Werte aus.", input: "Text", schema };
  assert.deepEqual(validate(ok), { ref: "", model: "gpt-x", instructions: "Werte aus.", input: "Text", schema: JSON.stringify(schema) });
  assert.equal(validate(ok, []).model, "gpt-6-luna", "Ersatzmodell ohne Klasse");
  for (const [bad, re] of [[{ operation: "chat" }, /operation/], [{ instructions: " " }, /instructions/], [{ input: "" }, /input/], [{ input: "x".repeat(cfg.maxInputChars + 1) }, /input/], [{ ref: "x".repeat(101) }, /ref/], [{ schema: undefined }, /schema/], [{ schema: { type: "array" } }, /schema/]]) assert.throws(() => validate({ ...ok, ...bad }), re);
});

test("Model Text: Daten und Verbrauch; unvollständige oder unlesbare Antwort ist ein Fehler", () => {
  const out = (text) => ({ status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text }] }], usage: { input_tokens: 12, output_tokens: 3 } });
  assert.deepEqual(result(out({ ok: true })), { data: { ok: true }, provider: "openai", model: "gpt-x", usage: { inputTokens: 12, outputTokens: 3 }, costUsd: null });
  assert.equal(run("Text Result", [{ json: {} }], { "OpenAI Extract": [{ json: out({ ok: true }) }], "Validate Request": [{ json: { ...validate({ operation: "extract", instructions: "a", input: "b", schema, ref: "g1" }) } }] })[0].json.ref, "g1", "Kennung kommt zurück");
  assert.deepEqual(result(out('{"ok":false}')).data, { ok: false }, "auch als Text");
  for (const bad of [out("kein JSON"), out([1]), { output: [] }, {}, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }]) assert.throws(() => result(bad), /Model Text/);
});

test("Model Text: Preis je Aufruf aus ModelPricing; ohne Preis null statt 0", () => {
  const json = { status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: '{"ok":true}' }] }], usage: { input_tokens: 2000, output_tokens: 100, input_tokens_details: { cached_tokens: 500 } } };
  const price = { unit_tokens: 1000000, input_usd: 0.1, cached_usd: 0.01, output_usd: 0.5 };
  assert.equal(result(json, price).costUsd, 0.000205); assert.equal(result(json, { ...price, cached_usd: null }).costUsd, 0.00025, "ohne Cache-Preis voller Eingabepreis");
  for (const bad of [{}, { ...price, output_usd: null }, { ...price, unit_tokens: 0 }, { error: "Tabelle fehlt" }]) assert.equal(result(json, bad).costUsd, null);
  const p = node("Read Price"); assert.deepEqual([p.onError, p.alwaysOutputData, p.parameters.filters.conditions[0].keyName], ["continueRegularOutput", true, "price_key"]);
  assert.equal(node("OpenAI Extract").parameters.options.serviceTier, "default", "der Preis gilt für den Standard-Tarif");
});
