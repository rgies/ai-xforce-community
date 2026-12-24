// Mikrofon im Portal-Chat: Aufnahme → Portal Transcribe API → Model Transcribe → Text als normale Chat-Nachricht (🎙️).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const js = (p) => ts.transpileModule(read(p), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const url = (code) => "data:text/javascript;base64," + Buffer.from(code).toString("base64");
const policyUrl = url(js("src/lib/voice-policy.ts"));
const policy = await import(policyUrl);
const gateway = await import(url(js("src/lib/transcribe-gateway.ts").replace('"@/lib/voice-policy"', JSON.stringify(policyUrl))));
const cfg = { directoryUrl: "https://example.test/webhook/directory", headerToken: "test" };

test("Sprachaufnahme: Formate, Grenzen und Markierung", () => {
  assert.equal(policy.voiceMime("audio/webm;codecs=opus"), "audio/webm");
  assert.equal(policy.voiceMime("Audio/MP4"), "audio/mp4");
  assert.equal(policy.voiceMime("image/png"), null);
  assert.equal(policy.VOICE_MAX_BYTES, 25 * 1024 * 1024);
  assert.equal(policy.VOICE_PREFIX, "🎙️ ");
});

test("Gateway: nur Text zurück, feste Adresse, Header-Token, keine Weiterleitung", async () => {
  let seen;
  globalThis.fetch = async (u, o) => { seen = { u: u.href, o, q: JSON.parse(o.body.get("payload")), f: o.body.get("data") }; return Response.json({ version: 1, status: "ready", text: "  Hallo Eva  " }); };
  assert.equal(await gateway.transcribeVoice(cfg, Buffer.from("abc"), "audio/webm;codecs=opus"), "Hallo Eva");
  assert.equal(seen.u, "https://example.test/webhook/transcribe-v1");
  assert.equal(seen.o.headers["X-Internal-Token"], "test"); assert.equal(seen.o.redirect, "error");
  assert.deepEqual(seen.q, { version: 1 }); assert.equal(seen.f.type, "audio/webm"); assert.equal(seen.f.name, "voice.webm");
  globalThis.fetch = async () => new Response(JSON.stringify({ version: 1, status: "invalid" }), { status: 422 });
  await assert.rejects(gateway.transcribeVoice(cfg, Buffer.from("abc"), "audio/ogg"), (e) => e.status === 422);
  globalThis.fetch = async () => Response.json({ version: 1, status: "ready", text: 5 });
  await assert.rejects(gateway.transcribeVoice(cfg, Buffer.from("abc"), "audio/ogg"), (e) => e.status === 503);
  await assert.rejects(gateway.transcribeVoice(cfg, Buffer.from(""), "audio/ogg"), (e) => e.status === 400);
  await assert.rejects(gateway.transcribeVoice(cfg, Buffer.from("x"), "video/x-matroska"), (e) => e.status === 400);
  await assert.rejects(gateway.transcribeVoice({ ...cfg, directoryUrl: "https://example.test/other" }, Buffer.from("x"), "audio/ogg"), (e) => e.status === 503);
});

test("Route und Chat: angemeldet, Schreibrecht, Text geht als normale Nachricht mit 🎙️", () => {
  const route = read("src/app/api/chat/transcribe/route.ts"), panel = read("src/components/chat-panel.tsx"), voice = read("src/components/chat-voice.tsx") + read("src/components/use-voice-recorder.ts");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/);
  assert.match(route, /getSession/); assert.match(route, /boundedBody\(request, VOICE_MAX_BYTES \+ 64 \* 1024\)/); assert.match(route, /active\.has\(session\.user\.id\)/); assert.match(route, /finally \{ if \(user\) active\.delete\(user\); \}/);
  assert.doesNotMatch(route, /export async function (GET|PUT|PATCH|DELETE)/);
  assert.match(panel, /async function sendMessage\(spoken\?: string\)/);
  assert.match(panel, /VOICE_PREFIX \+ spoken/);
  assert.match(panel, /<ChatVoice key=\{activeConversationId \?\? "new"\}/, "Gesprächswechsel verwirft die Aufnahme");
  assert.match(panel, /const selectedFiles=spoken===undefined\?files:\[\];/, "Anhänge gehen nicht mit der Sprachnachricht");
  assert.match(panel, /if\(spoken===undefined\)\{setInput\(""\); setCaret\(0\); setFiles\(\[\]\);\}/, "Entwurf bleibt");
  assert.match(voice, /onTextRef\.current\(/); assert.match(voice, /if \(unmounted\.current \|\| cancelled\.current\) \{ media\.getTracks/);
  assert.match(voice, /rec\.start\(\);/); assert.doesNotMatch(voice, /role="status" aria-live="polite">●/);
  assert.match(panel, /<ChatVoice [^>]*onText=\{t => void sendMessage\(t\)\}/);
  assert.match(voice, /fetch\("\/api\/chat\/transcribe"/); assert.match(voice, /VOICE_MAX_SECONDS/);
  assert.match(voice, /getTracks\(\)\.forEach\(t => t\.stop\(\)\)/, "Mikrofon wird freigegeben");
});

test("Portal Transcribe API: Header-Auth, nur Model Transcribe, keine gespeicherten Läufe, nur Text zurück", () => {
  const w = JSON.parse(read("n8n/workflows/portal-transcribe-api.json")), n = (x) => w.nodes.find((y) => y.name === x);
  assert.equal(n("POST Portal Transcribe").parameters.path, "ai-xforce/transcribe-v1");
  assert.equal(n("POST Portal Transcribe").parameters.authentication, "headerAuth");
  assert.equal(n("POST Portal Transcribe").credentials.httpHeaderAuth.id, "{{CREDENTIAL:Portal Header Auth}}");
  assert.equal(n("Call Model Transcribe").parameters.workflowId.value, "{{WORKFLOW:Model Transcribe}}");
  assert.equal(w.settings.saveDataSuccessExecution, "none"); assert.equal(w.settings.saveDataErrorExecution, "none");
  const run = (name, input) => new Function("$input", "$", n(name).parameters.jsCode)({ first: () => input[0] }, () => ({}));
  const ok = run("Validate Request", [{ json: { body: { payload: '{"version":1}' } }, binary: { data: { mimeType: "audio/webm" } } }])[0];
  assert.deepEqual(ok.json, { operation: "transcribe" });
  assert.throws(() => run("Validate Request", [{ json: { body: { payload: '{"version":1,"x":1}' } }, binary: { data: {} } }]), /Ungültiger/);
  assert.throws(() => run("Validate Request", [{ json: { body: { payload: '{"version":1}' } }, binary: { data: {}, other: {} } }]), /Genau eine/);
  assert.deepEqual(run("Format Response", [{ json: { text: "Hallo", provider: "openai", bytes: 3 } }])[0].json, { version: 1, status: "ready", httpStatus: 200, text: "Hallo" });
  assert.equal(run("Format Response", [{ json: { error: { message: "Model Transcribe: Audioformat x wird nicht unterstützt" } } }])[0].json.httpStatus, 422);
  assert.equal(run("Format Response", [{ json: { error: { message: "Model Transcribe: Transkription fehlgeschlagen (500)" } } }])[0].json.httpStatus, 503);
});
