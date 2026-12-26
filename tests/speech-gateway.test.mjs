// Vorlesen mit KI-Stimme: Portal → OpenAI Realtime (WebSocket), wörtlich, ohne Schlüssel oder Text im Protokoll.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const g = await import("data:text/javascript;base64," + Buffer.from(ts.transpileModule(read("src/lib/speech-gateway.ts"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText).toString("base64"));

/** Gegenstelle: `play(sent, emit)` läuft nach `response.create`. */
function openAi(play) {
  const log = { sent: [], keys: [], closed: 0, count: 0 };
  return { log, connect: (url, key) => {
    const on = {}, emit = e => on.message?.({ data: JSON.stringify(e) }); log.count++; log.url = url; log.keys.push(key);
    queueMicrotask(() => on.open?.());
    return { addEventListener: (n, f) => { on[n] = f; }, close: () => { log.closed++; }, send: raw => { const e = JSON.parse(raw); log.sent.push(e); if (e.type === "response.create") queueMicrotask(() => play(emit, log.count, on)); } };
  } };
}
const pcm = Buffer.alloc(4800, 1), speak = (emit, transcript, status = "completed") => {
  emit({ type: "response.output_audio.delta", delta: pcm.subarray(0, 2400).toString("base64") }); emit({ type: "response.output_audio.delta", delta: pcm.subarray(2400).toString("base64") });
  emit({ type: "response.output_audio_transcript.done", transcript }); emit({ type: "response.done", response: { status } });
};
const quiet = async run => { const out = [], warn = console.warn; console.warn = m => out.push(m); try { await run(); } finally { console.warn = warn; } return out; };
process.env.OPENAI_SPEECH_KEY = "sk-geheim";

test("spricht wörtlich: Sitzung, Text als Daten, WAV zurück, Verbindung zu", async () => {
  const o = openAi(emit => speak(emit, "Soll ich den Termin verschieben?"));
  let wav; const out = await quiet(async () => { wav = await g.createSpeech("Soll ich den Termin verschieben?", undefined, o.connect); });
  const [session, response] = o.log.sent;
  assert.match(o.log.url, /^wss:\/\/api\.openai\.com\/v1\/realtime\?model=gpt-realtime-2\.1-mini$/); assert.doesNotMatch(o.log.url, /geheim/); assert.deepEqual(o.log.keys, ["sk-geheim"]);
  assert.equal(session.session.type, "realtime"); assert.equal(session.session.audio.output.voice, "marin"); assert.equal(session.session.audio.input.turn_detection, null);
  assert.equal(response.response.conversation, "none"); assert.deepEqual(JSON.parse(response.response.input[0].content[0].text), { vorlesen: "Soll ich den Termin verschieben?" });
  assert.ok(response.response.max_output_tokens <= 4096);
  assert.equal(wav.toString("latin1", 0, 4), "RIFF"); assert.equal(wav.readUInt32LE(24), 24000); assert.equal(wav.readUInt32LE(40), 4800); assert.ok(wav.subarray(44).equals(pcm));
  assert.equal(o.log.closed, 1); assert.deepEqual(out, []);
});

test("Wortlaut: kleine Abweichung nur ins Protokoll, Antwort statt Vorlesen ein zweiter Versuch, dann kein Ton", async () => {
  assert.equal(g.deviation("Zwei Aufgaben, eine ist fällig.", "zwei aufgaben eine ist fällig"), 0); assert.ok(g.deviation("Wie spät ist es?", "Ich kann dir leider keine Uhrzeit nennen.") > .4);
  const text = "Heute sind drei Aufgaben offen, davon ist eine für dich fällig.";
  const small = openAi(emit => speak(emit, "Heute sind drei Aufgaben offen, davon ist eine fällig."));
  const out = await quiet(() => g.createSpeech(text, undefined, small.connect)); assert.equal(small.log.count, 1); assert.equal(out.length, 1); assert.doesNotMatch(out[0], /Aufgaben/);
  const second = openAi((emit, n) => speak(emit, n === 1 ? "Klar, das mache ich gern." : text)); await quiet(() => g.createSpeech(text, undefined, second.connect)); assert.equal(second.log.count, 2);
  const never = openAi(emit => speak(emit, "Klar, das mache ich gern.")); await quiet(() => assert.rejects(g.createSpeech(text, undefined, never.connect), /Wortlaut/)); assert.equal(never.log.count, 2);
});

test("Fehler: OpenAI-Fehler, Abbruch, unvollständig, ohne Schlüssel im Text", async () => {
  await assert.rejects(g.createSpeech("Hallo", undefined, openAi(emit => emit({ type: "error", error: { code: "invalid_api_key", message: "sk-geheim falsch" } })).connect), e => /invalid_api_key/.test(e.message) && !/geheim/.test(e.message));
  await assert.rejects(g.createSpeech("Hallo", undefined, openAi(emit => speak(emit, "Hallo", "incomplete")).connect), /incomplete/);
  await assert.rejects(g.createSpeech("Hallo", undefined, openAi((_e, _n, on) => on.close()).connect), /vorzeitig/);
  const stop = new AbortController(), o = openAi(() => stop.abort()); await assert.rejects(g.createSpeech("Hallo", stop.signal, o.connect), /abgebrochen/); assert.equal(o.log.closed, 1);
});

test("Einrichtung: ohne Schlüssel aus, unbekannte Stimme fällt auf den Standard zurück", async () => {
  process.env.OPENAI_SPEECH_VOICE = "gibtsnicht"; const o = openAi(emit => speak(emit, "Hallo")); await g.createSpeech("Hallo", undefined, o.connect); assert.equal(o.log.sent[0].session.audio.output.voice, "marin");
  process.env.OPENAI_SPEECH_VOICE = "Cedar"; const c = openAi(emit => speak(emit, "Hallo")); await g.createSpeech("Hallo", undefined, c.connect); assert.equal(c.log.sent[0].session.audio.output.voice, "cedar");
  assert.equal(g.speechReady(), true); process.env.OPENAI_SPEECH_KEY = " "; assert.equal(g.speechReady(), false);
  const route = read("src/app/api/chat/speech/route.ts"), page = read("src/app/dashboard/page.tsx");
  assert.match(route, /guardWorkforceRequest\(request, \{ write: true \}\)/); assert.match(route, /SPEECH_TEXT_MAX/); assert.match(page, /speechReady\(\) \? "online" : "device"/);
  assert.doesNotMatch(read("src/lib/speech.ts") + read("src/components/mobile-home.tsx"), /OPENAI_SPEECH_KEY|speech-gateway/);
});
