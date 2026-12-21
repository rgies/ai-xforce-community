// Model Image: öffentliche Kernschnittstelle für Bilder (Plugin-Vertrag 5), Prüfcode direkt aus der Vorlage.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/model-image.json");
const install = read("n8n/install/install.json");
const manifest = read("n8n/core-manifest.json");
const node = (name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node("Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));
function run(name, input, nodes = {}) {
  const $ = (n) => ({ first: () => nodes[n][0], all: () => nodes[n] });
  return new Function("$input", "$", node(name).parameters.jsCode)({ first: () => input[0], all: () => input }, $);
}
const classes = [{ json: { classKey: "fast", modelId: "gpt-6-luna" } }, { json: { classKey: "image", modelId: "gpt-image-2.5-flare" } }];
const validate = (json, binary, rows = classes) => run("Validate Request", [{ json, ...(binary ? { binary } : {}) }], { Configuration: [{ json: cfg }], "Resolve Model Classes": rows })[0];
const png = { data: { mimeType: "image/png", fileName: "a.png" } };

test("Model Image ist Kern-Workflow: durchgereichter Eingang, gleicher Besitzer, keine gespeicherten Executions, Kern-Zugänge", () => {
  assert.ok(install.workflows.some((w) => w.slug === "model-image" && w.key === "Model Image"));
  assert.ok(manifest.workflows.includes("model-image") && manifest.placeholders.includes("WORKFLOW:Model Image"));
  assert.equal(node("When Executed by Another Workflow").parameters.inputSource, "passthrough");
  assert.equal(wf.settings.callerPolicy, "workflowsFromSameOwner");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  for (const n of wf.nodes.filter((x) => x.credentials)) {
    const [type, ref] = Object.entries(n.credentials)[0];
    assert.equal(ref.id, type === "openAiApi" ? "{{CREDENTIAL:OpenAI}}" : "{{CREDENTIAL:Google Gemini}}", n.name);
  }
  // Prompt geht unverändert an das Modell (Plugins setzen ihn exakt zusammen).
  assert.equal(node("Gemini Generate").parameters.prompt, "={{ $json.prompt }}");
  assert.equal(node("Gemini Generate With Image").parameters.prompt, "={{ $json.prompt }}");
  assert.match(node("OpenAI Generate").parameters.jsonBody, /prompt: \$json\.prompt/);
});

test("Validate Request: Systemmodell Bild als Standard, Anbieter aus der Modell-ID, Prompt unverändert", () => {
  const sys = validate({ operation: "generate", prompt: "  Motiv\n\nStil  " }).json;
  assert.deepEqual(sys, { route: "openai", provider: "openai", model: "gpt-image-2.5-flare", prompt: "  Motiv\n\nStil  " });
  assert.equal(validate({ operation: "generate", model: "system", prompt: "x" }).json.model, "gpt-image-2.5-flare");
  assert.equal(validate({ operation: "generate", prompt: "x" }, undefined, [{ json: { error: "no table" } }]).json.model, "gpt-image-2.5-flare", "ohne Tabelle das Ersatzmodell");
  const ge = validate({ operation: "generate", model: "gemini-nano-banana-2.1", prompt: "x" }, png);
  assert.equal(ge.json.route, "gemini-reference");
  assert.ok(ge.binary.data);
  assert.equal(validate({ operation: "generate", model: "gemini-3.1-flash-image", prompt: "x" }).json.route, "gemini");
  assert.equal(validate({ operation: "generate", model: "gpt-image-2", prompt: "x" }, png).json.route, "openai-reference");
  assert.deepEqual(validate({ operation: "list" }).json, { route: "list", systemModel: "gpt-image-2.5-flare", systemProvider: "openai" });
});

test("Validate Request: abgelehnt", () => {
  assert.throws(() => validate({ operation: "edit", prompt: "x" }), /list oder generate/);
  assert.throws(() => validate({ operation: "generate", model: "gpt-6-luna", prompt: "x" }), /kein Bildmodell/);
  assert.throws(() => validate({ operation: "generate", model: "../x", prompt: "x" }), /ungültiges Modell/);
  assert.throws(() => validate({ operation: "generate", prompt: "  " }), /prompt/);
  assert.throws(() => validate({ operation: "generate", prompt: "x".repeat(cfg.maxPromptChars + 1) }), /prompt/);
  assert.throws(() => validate({ operation: "generate", prompt: "x" }, { other: png.data }), /Binärdatei data/);
  assert.throws(() => validate({ operation: "generate", prompt: "x" }, { data: { mimeType: "application/pdf" } }), /PNG, JPEG oder WebP/);
});

test("Format Models: nur Bildmodelle, Status je Anbieter", () => {
  const out = (oa, ge) => run("Format Models", [], { Configuration: [{ json: cfg }], "Validate Request": [{ json: { systemModel: "gpt-image-2.5-flare", systemProvider: "openai" } }],
    "List OpenAI Models": [{ json: oa }], "List Gemini Models": [{ json: ge }] })[0].json;
  const r = out({ statusCode: 200, body: { data: [{ id: "gpt-image-2.5-flare" }, { id: "gpt-6-luna" }, { id: "dall-e-3" }] } },
    { statusCode: 200, body: { models: [{ name: "models/gemini-nano-banana-2.1", displayName: "Nano Banana 2.1" }, { name: "models/gemini-3-pro" }, { name: "models/imagen-5" }] } });
  assert.deepEqual(r.models.map((m) => [m.provider, m.modelId, m.reference]), [["gemini", "gemini-nano-banana-2.1", true], ["gemini", "imagen-5", false], ["openai", "dall-e-3", false], ["openai", "gpt-image-2.5-flare", true]]);
  assert.deepEqual(r.providers, [{ provider: "openai", status: "ok" }, { provider: "gemini", status: "ok" }]);
  const none = out({ statusCode: 401, body: {} }, { statusCode: 400, body: {} });
  assert.deepEqual(none.providers.map((p) => p.status), ["not-configured", "not-configured"]);
  assert.deepEqual(none.models, []);
  assert.equal(out({ statusCode: 503 }, { statusCode: 200, body: { models: [] } }).providers[0].status, "error");
});

test("Check OpenAI Image und Image Result: Bild oder verständlicher Fehler", () => {
  const v = { "Validate Request": [{ json: { provider: "openai", model: "gpt-image-2.5-flare" } }] };
  assert.equal(run("Check OpenAI Image", [{ json: { statusCode: 200, body: { data: [{ b64_json: "iVBORw0KGgo=" }] } } }], v)[0].json.b64, "iVBORw0KGgo=");
  assert.throws(() => run("Check OpenAI Image", [{ json: { statusCode: 400, body: { error: { code: "moderation_blocked", message: "x" } } } }], v), /abgelehnt/);
  assert.throws(() => run("Check OpenAI Image", [{ json: { statusCode: 401, body: { error: { message: "Incorrect API key" } } } }], v), /401: Incorrect API key/);
  const r = run("Image Result", [{ json: {}, binary: { data: { mimeType: "image/jpeg" } } }], v)[0];
  assert.deepEqual(r.json, { provider: "openai", model: "gpt-image-2.5-flare", mimeType: "image/jpeg", fileName: "image.jpg" });
  assert.throws(() => run("Image Result", [{ json: {} }], v), /kein Bild/);
});
