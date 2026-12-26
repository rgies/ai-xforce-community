"use client";
import { localGermanVoice, speechParts } from "@/lib/mobile-home-policy";

/**
 * Vorlesen mit der deutschen Stimme des Geräts (Web Speech API), ohne Server und ohne Kosten.
 * `speak` nur direkt aus einem Tipp aufrufen: iOS blockiert Ton, der erst Sekunden später kommt (Test auf dem iPhone, 2026-12-23).
 */
const synth = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? window.speechSynthesis : null;
/** Beim Laden der Seite aufrufen: Browser liefern die Stimmen verspätet, der erste Tipp auf „Vorlesen“ fände sonst keine. */
export function speechSupported() { const s = synth(); s?.getVoices(); return !!s; }
// Laufende Äußerungen festhalten: Browser verwerfen sie sonst samt Ereignissen.
let active: { stopped: boolean; parts: SpeechSynthesisUtterance[] } | null = null;

/**
 * iPhone: Im Stummmodus schweigt die Gerätestimme, weil iOS sie wie einen Hinweiston behandelt. Bewusst angetipptes Vorlesen soll wie Musik klingen:
 * Sitzungsart „playback“ und dazu ein stummes Audioelement in Schleife; die Sitzungsart allein genügt laut Berichten nicht.
 * Danach immer zurückstellen: „playback“ sperrt das Mikrofon und hielte die Musik anderer Apps an.
 */
const audioSession = () => (navigator as { audioSession?: { type: string } }).audioSession;
let carrier: HTMLAudioElement | null = null;
function silentWav() {
  // 1 Sekunde Stille: WAV, 8 kHz, mono, 8 Bit.
  const n = 8000, head = new DataView(new ArrayBuffer(44)), put = (at: number, text: string) => { for (let i = 0; i < text.length; i++) head.setUint8(at + i, text.charCodeAt(i)); };
  put(0, "RIFF"); head.setUint32(4, 36 + n, true); put(8, "WAVEfmt "); head.setUint32(16, 16, true); head.setUint16(20, 1, true); head.setUint16(22, 1, true);
  head.setUint32(24, n, true); head.setUint32(28, n, true); head.setUint16(32, 1, true); head.setUint16(34, 8, true); put(36, "data"); head.setUint32(40, n, true);
  return "data:audio/wav;base64," + btoa(String.fromCharCode(...new Uint8Array(head.buffer)) + "\x80".repeat(n));
}
function likeMedia(on: boolean) {
  if (!/iPhone/.test(navigator.userAgent)) return;
  const session = audioSession();
  try {
    if (on) { if (session) session.type = "playback"; carrier ??= new Audio(silentWav()); carrier.loop = true; void carrier.play().catch(() => { /* Vorlesen geht auch ohne, dann nur bei eingeschaltetem Ton. */ }); }
    else { carrier?.pause(); if (session) session.type = "auto"; }
  } catch { /* wie oben */ }
}

export function stopSpeech() {
  if (!active) return;
  active.stopped = true; active = null;
  synth()?.cancel(); likeMedia(false);
}
export type SpeechFailure = "voice" | "blocked";
export function speak(text: string, on: { start: () => void; end: () => void; fail: (reason: SpeechFailure) => void }) {
  const s = synth(), voice = s ? localGermanVoice(s.getVoices()) : null;
  stopSpeech();
  if (!s || !voice) { on.fail("voice"); return; }
  const run = { stopped: false, parts: speechParts(text).map(part => { const u = new SpeechSynthesisUtterance(part); u.lang = voice.lang; u.voice = voice; return u; }) };
  if (!run.parts.length) { on.end(); return; }
  active = run;
  let started = false;
  const finish = (failed: boolean) => {
    window.clearTimeout(guard);
    if (run.stopped) return;
    run.stopped = true; if (active === run) active = null;
    likeMedia(false);
    if (failed) { s.cancel(); if (!started) { on.fail("blocked"); return; } }
    on.end();
  };
  // Blockiert der Browser den Ton, meldet er oft gar nichts: nach kurzer Zeit den Text stehen lassen und Vorlesen per Tipp anbieten.
  const guard = window.setTimeout(() => { if (!started) finish(true); }, 4000);
  run.parts[0].onstart = () => { started = true; if (!run.stopped) on.start(); };
  run.parts.forEach(u => { u.onerror = () => finish(true); });
  run.parts[run.parts.length - 1].onend = () => finish(false);
  likeMedia(true);
  run.parts.forEach(u => s.speak(u));
}
