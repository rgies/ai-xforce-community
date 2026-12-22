// Modellliste je Anbieter: Prüfcode direkt aus der n8n-Vorlage, Vertrag und Suche aus dem Portal.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const text = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const wf = JSON.parse(text("n8n/workflows/provider-keys-api.json"));
const node = (name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node("Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));
const run = (name, input, nodes) => new Function("$input", "$", node(name).parameters.jsCode)({ first: () => input }, (n) => ({ first: () => nodes[n] }))[0].json;
const validate = (body) => run("Validate Request", {}, { "POST Provider Keys": { json: { body } }, Configuration: { json: cfg } });
const list = (provider, json) => run("Build Model List", { json }, { Configuration: { json: cfg }, "Validate Request": { json: { provider } } }).body;
const out = await build({ entryPoints: ["src/lib/provider-keys.ts"], bundle: true, write: false, platform: "node", format: "esm" });
const lib = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

test("models: nur Anbieter mit Modellliste, eigener Weg ohne Statusänderung", () => {
  for (const provider of ["openai", "gemini", "anthropic"]) assert.deepEqual(validate({ action: "models", provider }), { route: "models", provider });
  assert.equal(validate({ action: "models", provider: "openai-admin" }).status, 400);
  assert.equal(validate({ action: "models", provider: "x" }).status, 400);
  const at = node("Route Request").parameters.rules.values.findIndex((r) => r.outputKey === "models");
  assert.deepEqual(wf.connections["Route Request"].main[at].map((c) => c.node), ["Route Model List"]);
  const outputs = node("Route Model List").parameters.rules.values.map((r) => r.outputKey);
  assert.deepEqual(outputs, ["openai", "gemini", "anthropic"]);
  assert.deepEqual(wf.connections["Route Model List"].main.map((m) => m[0].node), ["List OpenAI Models", "List Gemini Models", "List Anthropic Models"]);
  for (const n of ["List OpenAI Models", "List Gemini Models", "List Anthropic Models"]) assert.deepEqual(wf.connections[n].main[0].map((c) => c.node), ["Build Model List"]);
  assert.deepEqual(wf.connections["Build Model List"].main[0].map((c) => c.node), ["Respond JSON"]);
});

test("models: OpenAI nur Textmodelle, neueste zuerst", () => {
  const ids = ["gpt-6-luna", "gpt-image-2", "gpt-6.2-sol", "text-embedding-3-large", "gpt-realtime-2", "gpt-4o-mini-tts", "gpt-4o-transcribe", "gpt-4o-search-preview", "gpt-3.5-turbo-instruct", "whisper-1", "dall-e-3", "o3", "omni-moderation-latest", "ft:gpt-4o:firma::x"];
  const body = list("openai", { statusCode: 200, body: { data: ids.map((id, i) => ({ id, created: 1000 + i, owned_by: "geheim" })) } });
  assert.deepEqual(body, { version: 1, provider: "openai", status: "ok", models: [{ id: "o3", label: "o3" }, { id: "gpt-6.2-sol", label: "gpt-6.2-sol" }, { id: "gpt-6-luna", label: "gpt-6-luna" }] });
});

test("models: Gemini ohne Bild-, Audio- und Embeddingmodelle, Claude mit Anzeigename", () => {
  const g = (id, displayName, methods = ["generateContent"]) => ({ name: "models/" + id, displayName, supportedGenerationMethods: methods });
  const gemini = list("gemini", { statusCode: 200, body: { models: [g("gemini-3.8-flash", "Gemini 3.8 Flash"), g("gemini-nano-banana-2.1", "Nano Banana"), g("gemini-3.1-flash-image", "Bild"), g("gemini-embedding-2", "E", ["embedContent"]), g("gemini-3.8-live", "Live"), g("gemini-alt", "Ohne Text", ["countTokens"]), g("imagen-4", "Imagen"), g("gemma-4", "Gemma")] } });
  assert.deepEqual(gemini.models, [{ id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" }]);
  const claude = list("anthropic", { statusCode: 200, body: { data: [{ id: "claude-a", display_name: "Claude A", created_at: "2026-01-01T00:00:00Z" }, { id: "claude-b", display_name: "Claude B", created_at: "2026-06-01T00:00:00Z" }] } });
  assert.deepEqual(claude.models, [{ id: "claude-b", label: "Claude B" }, { id: "claude-a", label: "Claude A" }]);
});

test("models: fehlender Schlüssel und Ausfall sind unterscheidbar", () => {
  for (const statusCode of [400, 401, 403]) assert.equal(list("gemini", { statusCode, body: {} }).status, "not-configured");
  for (const json of [{ statusCode: 500 }, { error: "timeout" }, { statusCode: 200, body: "<html>" }]) assert.deepEqual(list("openai", json), { version: 1, provider: "openai", status: "error", models: [] });
});

test("Portal prüft die Liste streng, sucht über ID und Name und schreibt nichts per GET", () => {
  const ok = { version: 1, provider: "gemini", status: "ok", models: [{ id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", extra: "x" }] };
  assert.deepEqual(lib.parseProviderModelList(ok, "gemini"), { provider: "gemini", status: "ok", models: [{ id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" }] });
  assert.equal(lib.parseProviderModelList(ok, "openai"), null);
  for (const bad of [{ ...ok, version: 2 }, { ...ok, status: "x" }, { ...ok, models: [{ id: "a b", label: "" }] }, { ...ok, models: [ok.models[0], ok.models[0]] }]) assert.equal(lib.parseProviderModelList(bad, "gemini"), null);
  assert.equal(lib.filterProviderModels(ok.models, " FLASH gemini ").length, 1);
  assert.equal(lib.filterProviderModels(ok.models, "pro").length, 0);
  assert.equal(lib.isModelListProvider("openai-admin"), false);
  assert.equal(lib.parseProviderKeyRequest({ action: "models", provider: "gemini" }), null);
  assert.match(text("src/app/api/workforce/provider-keys/route.ts"), /req\.action==="models"&&response\.status===400\)throw new FacadeError\(404/);
});
