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

export function stopSpeech() {
  if (!active) return;
  active.stopped = true; active = null;
  synth()?.cancel();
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
    if (failed) { s.cancel(); if (!started) { on.fail("blocked"); return; } }
    on.end();
  };
  // Blockiert der Browser den Ton, meldet er oft gar nichts: nach kurzer Zeit den Text stehen lassen und Vorlesen per Tipp anbieten.
  const guard = window.setTimeout(() => { if (!started) finish(true); }, 4000);
  run.parts[0].onstart = () => { started = true; if (!run.stopped) on.start(); };
  run.parts.forEach(u => { u.onerror = () => finish(true); });
  run.parts[run.parts.length - 1].onend = () => finish(false);
  run.parts.forEach(u => s.speak(u));
}
