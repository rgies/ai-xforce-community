"use client";
import { localGermanVoice, speechParts, speechSegments } from "@/lib/mobile-home-policy";

/**
 * Vorlesen auf Tipp: mit der KI-Stimme des Portals (`/api/chat/speech`, falls eingerichtet) oder der deutschen Stimme des Geräts (Web Speech API, kostenlos).
 * `speak` nur direkt aus einem Tipp aufrufen: iOS blockiert Ton, der erst Sekunden später kommt (Test auf dem iPhone, 2026-12-23).
 * Die Gerätestimme schweigt im Stummmodus des iPhones; Sitzungsart `playback` und stummes Audioelement halfen nicht (Test 2026-12-26).
 */
export type SpeechVoice = "online" | "device";
export type SpeechFailure = "voice" | "blocked" | "service";
type Events = { start: () => void; end: () => void; fail: (reason: SpeechFailure) => void };
const synth = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? window.speechSynthesis : null;
/** Beim Laden der Seite aufrufen: Browser liefern die Stimmen verspätet, der erste Tipp auf „Vorlesen“ fände sonst keine. */
export function speechSupported() { const s = synth(); s?.getVoices(); return !!s; }

let active: { stop: () => void } | null = null;
export function stopSpeech() { const run = active; active = null; run?.stop(); }
export function speak(text: string, voice: SpeechVoice, on: Events) { stopSpeech(); if (voice === "online") speakOnline(text, on); else speakDevice(text, on); }

/** 0,5 Sekunden Stille als WAV (8 kHz, mono, 8 Bit). */
function silentWav() {
  const n = 4000, head = new DataView(new ArrayBuffer(44)), put = (at: number, s: string) => { for (let i = 0; i < s.length; i++) head.setUint8(at + i, s.charCodeAt(i)); };
  put(0, "RIFF"); head.setUint32(4, 36 + n, true); put(8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, 8000, true); head.setUint32(28, 8000, true); head.setUint16(32, 1, true); head.setUint16(34, 8, true); put(36, "data"); head.setUint32(40, n, true);
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...new Uint8Array(head.buffer)) + "\x80".repeat(n));
}
// Medienton statt Hinweiston, damit der Stummschalter nicht gilt. Danach immer zurück: „playback“ sperrt das Mikrofon.
function mediaSession(type: "playback" | "auto") { try { const s = (navigator as { audioSession?: { type: string } }).audioSession; if (s) s.type = type; } catch { /* ältere Browser */ } }
async function fetchSpeech(text: string, signal: AbortSignal) {
  const r = await fetch("/api/chat/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }), signal });
  if (!r.ok) throw Error("speech");
  return r.blob();
}
let player: HTMLAudioElement | null = null;
// Dieselbe Antwort noch einmal hören kostet nichts.
let last: { text: string; blobs: Blob[] } | null = null;

function speakOnline(text: string, on: Events) {
  const segments = speechSegments(text);
  if (!segments.length) { on.end(); return; }
  const audio = player ??= new Audio(), abort = new AbortController();
  let done = false, url = "", started = false;
  const close = () => { done = true; abort.abort(); audio.onended = audio.onerror = audio.onpause = null; audio.pause(); if (url) URL.revokeObjectURL(url); mediaSession("auto"); };
  const run = { stop: close }; active = run;
  const finish = (reason: SpeechFailure | null) => { if (done) return; close(); if (active === run) active = null; if (reason) on.fail(reason); else on.end(); };
  // Stille sofort im Tipp starten: Dasselbe Element darf danach auch später erlaubten Ton abspielen.
  mediaSession("playback"); audio.src = silentWav(); audio.loop = true;
  void audio.play().catch(() => { if (!started) finish("blocked"); });
  const jobs = last?.text === text ? last.blobs.map(b => Promise.resolve(b)) : segments.map(s => fetchSpeech(s, abort.signal));
  void Promise.all(jobs).then(blobs => { last = { text, blobs }; }, () => { /* meldet der betroffene Abschnitt */ });
  const next = async (i: number) => {
    let blob: Blob;
    try { blob = await jobs[i]; } catch { finish("service"); return; }
    if (done) return;
    audio.onpause = null; audio.loop = false; if (url) URL.revokeObjectURL(url); audio.src = url = URL.createObjectURL(blob);
    audio.onerror = () => finish("service");
    audio.onended = () => { if (i + 1 < jobs.length) void next(i + 1); else finish(null); };
    started = true;
    try { await audio.play(); } catch { finish("blocked"); return; }
    if (done) return;
    if (!i) on.start();
    // Hält das System den Ton an (Anruf, Kopfhörer gezogen), endet auch die Anzeige.
    audio.onpause = () => { if (!audio.ended) finish(null); };
  };
  void next(0);
}

function speakDevice(text: string, on: Events) {
  const s = synth(), voice = s ? localGermanVoice(s.getVoices()) : null;
  if (!s || !voice) { on.fail("voice"); return; }
  // Äußerungen festhalten: Browser verwerfen sie sonst samt Ereignissen.
  const parts = speechParts(text).map(part => { const u = new SpeechSynthesisUtterance(part); u.lang = voice.lang; u.voice = voice; return u; });
  if (!parts.length) { on.end(); return; }
  let done = false, started = false;
  const run = { parts, stop: () => { done = true; window.clearTimeout(guard); s.cancel(); } }; active = run;
  const finish = (failed: boolean) => {
    if (done) return;
    done = true; window.clearTimeout(guard); if (active === run) active = null;
    if (failed) { s.cancel(); if (!started) { on.fail("blocked"); return; } }
    on.end();
  };
  // Blockiert der Browser den Ton, meldet er oft gar nichts: nach kurzer Zeit den Text stehen lassen.
  const guard = window.setTimeout(() => { if (!started) finish(true); }, 4000);
  parts[0].onstart = () => { started = true; if (!done) on.start(); };
  parts.forEach(u => { u.onerror = () => finish(true); });
  parts[parts.length - 1].onend = () => finish(false);
  parts.forEach(u => s.speak(u));
}
