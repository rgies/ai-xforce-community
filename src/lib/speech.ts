"use client";
import { localGermanVoice, speechParts } from "@/lib/mobile-home-policy";

/**
 * Vorlesen mit der deutschen Stimme des Geräts (Web Speech API), ohne Server und ohne Kosten.
 * iOS lässt Ton nur nach einem Tipp zu und blockiert ihn, wenn die Antwort erst Sekunden später kommt (Test auf dem iPhone, 2026-12-23).
 * Deshalb startet `primeSpeech` beim Tippen eine stumme Ausgabe; danach darf die Seite auch verspätet sprechen.
 */
const synth = () => typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? window.speechSynthesis : null;
export const speechSupported = () => !!synth();
// Laufende Äußerungen festhalten: Browser verwerfen sie sonst samt Ereignissen.
let active: { stopped: boolean; parts: SpeechSynthesisUtterance[] } | null = null;
let primer: SpeechSynthesisUtterance | null = null;

/** Nur aus einem Tipp heraus aufrufen. */
export function primeSpeech() {
  const s = synth();
  if (!s || active) return;
  s.getVoices();
  primer = new SpeechSynthesisUtterance("Moment");
  primer.lang = "de-DE"; primer.volume = 0;
  primer.onend = primer.onerror = () => { primer = null; };
  s.speak(primer);
}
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
