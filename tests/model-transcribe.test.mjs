// Model Transcribe: öffentliche Kernschnittstelle für Sprache (Plugin-Vertrag 6), Prüfcode direkt aus der Vorlage.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => JSON.parse(readFileSync(new URL("../" + p, import.meta.url), "utf8"));
const wf = read("n8n/workflows/model-transcribe.json");
const install = read("n8n/install/install.json");
const manifest = read("n8n/core-manifest.json");
const node = (name) => wf.nodes.find((n) => n.name === name);
const cfg = Object.fromEntries(node("Configuration").parameters.assignments.assignments.map((a) => [a.name, a.value]));
async function run(name, input, nodes = {}, bytes = 1000) {
  const $ = (n) => ({ first: () => nodes[n][0], all: () => nodes[n] });
  const helpers = { getBinaryDataBuffer: async () => Buffer.alloc(bytes) };
  return new Function("$input", "$", "return (async function(){" + node(name).parameters.jsCode + "}).call(this)").call({ helpers }, { first: () => input[0], all: () => input }, $);
}
const classes = [{ json: { classKey: "fast", modelId: "gpt-6-luna" } }, { json: { classKey: "transcription", modelId: "gpt-transcribe" } }];
const ogg = { data: { mimeType: "audio/ogg; codecs=opus", fileName: "x.oga" } };
const validate = (json, binary = ogg, rows = classes, bytes) => run("Validate Request", [{ json, ...(binary ? { binary } : {}) }], { Configuration: [{ json: cfg }], "Resolve Model Classes": rows }, bytes);

test("Model Transcribe ist Kern-Workflow: durchgereichter Eingang, gleicher Besitzer, keine gespeicherten Executions, Kern-Zugang OpenAI", () => {
  assert.ok(install.workflows.some((w) => w.slug === "model-transcribe" && w.key === "Model Transcribe"));
  assert.ok(manifest.workflows.includes("model-transcribe") && manifest.placeholders.includes("WORKFLOW:Model Transcribe"));
  assert.equal(node("When Executed by Another Workflow").parameters.inputSource, "passthrough");
  assert.equal(wf.settings.callerPolicy, "workflowsFromSameOwner");
  assert.equal(wf.settings.saveDataSuccessExecution, "none");
  assert.equal(wf.settings.saveDataErrorExecution, "none");
  assert.deepEqual(node("OpenAI Transcribe").credentials, { openAiApi: { id: "{{CREDENTIAL:OpenAI}}", name: "OpenAi account" } });
  assert.equal(node("OpenAI Transcribe").parameters.url, "https://api.openai.com/v1/audio/transcriptions");
});

test("Model Transcribe: Systemmodell, Formate mit Dateiendung, Größe und Modellmuster", async () => {
  const r = (await validate({ operation: "transcribe" }))[0];
  assert.equal(r.json.model, "gpt-transcribe"); assert.equal(r.binary.data.fileName, "audio.ogg"); assert.equal(r.json.mimeType, "audio/ogg");
  assert.equal((await validate({ operation: "transcribe" }, ogg, []))[0].json.model, "gpt-transcribe", "Ersatzmodell ohne Klasse");
  assert.equal((await validate({ operation: "transcribe", model: "whisper-1" }))[0].json.model, "whisper-1");
  assert.equal((await validate({ operation: "transcribe" }, { data: { mimeType: "audio/webm" } }))[0].binary.data.fileName, "audio.webm");
  assert.equal((await validate({ operation: "transcribe" }, { data: { mimeType: "audio/mp4" } }))[0].binary.data.fileName, "audio.m4a");
  await assert.rejects(validate({ operation: "list" }), /operation/);
  await assert.rejects(validate({ operation: "transcribe", model: "gpt-6-luna" }), /kein Transkriptionsmodell/);
  await assert.rejects(validate({ operation: "transcribe" }, null), /genau eine Binärdatei/);
  await assert.rejects(validate({ operation: "transcribe" }, { data: { mimeType: "image/png" } }), /Audioformat/);
  await assert.rejects(validate({ operation: "transcribe" }, ogg, classes, 30 * 1048576), /größer als 25 MB/);
});

test("Model Transcribe: Ergebnis als Text, Fehler als n8n-Fehler", async () => {
  const v = [{ json: { provider: "openai", model: "gpt-transcribe", bytes: 1000 } }];
  const ok = (await run("Transcription Result", [{ json: { statusCode: 200, body: { text: " Hallo Eva ", languages: ["de"] } } }], { "Validate Request": v }))[0].json;
  assert.deepEqual(ok, { text: "Hallo Eva", provider: "openai", model: "gpt-transcribe", languages: ["de"], bytes: 1000, usage: null });
  await assert.rejects(run("Transcription Result", [{ json: { statusCode: 400, body: { error: { message: "Invalid file format" } } } }], { "Validate Request": v }), /fehlgeschlagen \(400: Invalid file format\)/);
});

test("Review: Modellmuster ohne diarize, Klassenwechsel nur auf Transkriptionsmodelle, usage zurück", async () => {
  const re = new RegExp(cfg.openAiModelPattern);
  for (const ok of ["gpt-transcribe", "gpt-4o-transcribe", "gpt-4o-mini-transcribe", "whisper-1"]) assert.ok(re.test(ok), ok);
  for (const bad of ["gpt-4o-transcribe-diarize", "whisper-2x", "gpt-6-luna"]) assert.ok(!re.test(bad), bad);
  const pa = read("n8n/workflows/personnel-api.json").nodes.find((n) => n.name === "Plan System Model Change").parameters.jsCode;
  const plan = (modelId, kind = "transcription") => new Function("$", "$input", pa)(() => ({ first: () => ({ json: { body: { action: "publishSystemModels", expected: { classKey: "transcription", modelId: "gpt-transcribe" }, changes: { classKey: "transcription", modelId } } } }) }), { all: () => [{ json: { id: 5, classKey: "transcription", kind, modelId: "gpt-transcribe", locked: false } }] })[0].json;
  assert.equal(plan("gpt-6-luna").status, 400);
  assert.equal(plan("whisper-1").classWrite, true);
  assert.equal(plan("gpt-6-luna", "chat").classWrite, true, "andere Arten unverändert");
  const ogg = (await validate({ operation: "transcribe" }, { data: { mimeType: "application/octet-stream", fileName: "voice.oga" } }))[0];
  assert.equal(ogg.binary.data.fileName, "audio.ogg");
  const r = (await run("Transcription Result", [{ json: { statusCode: 200, body: { text: "x", usage: { type: "duration", seconds: 4 } } } }], { "Validate Request": [{ json: { provider: "openai", model: "gpt-transcribe", bytes: 1 } }] }))[0].json;
  assert.deepEqual(r.usage, { type: "duration", seconds: 4 });
});
