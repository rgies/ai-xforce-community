"use client";
import { useEffect, useRef, useState } from "react";
import { VOICE_MAX_BYTES, VOICE_MAX_SECONDS } from "@/lib/voice-policy";

type Phase = "idle" | "starting" | "recording" | "transcribing";
// Ohne Zeitscheiben aufnehmen: Safari liefert sonst fragmentiertes MP4.
const pickMime = () => typeof MediaRecorder === "undefined" ? null
  : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t)) ?? null;
const announce: Record<Phase, string> = { idle: "", starting: "Mikrofon wird geöffnet", recording: "Aufnahme läuft", transcribing: "Sprachnachricht wird umgewandelt" };

/**
 * Mikrofon im Chat: Klick startet die Aufnahme, zweiter Klick beendet sie (spätestens nach 5 Minuten), ✕ oder Esc verwirft.
 * Die Aufnahme wird im Portal transkribiert (Systemmodell Transkription); der Text geht sofort als Nachricht hinaus.
 * Der Elternteil setzt `key` je Gespräch: ein Gesprächswechsel verwirft eine laufende Aufnahme.
 */
export function ChatVoice({ disabled, onText, onError }: { disabled: boolean; onText: (text: string) => void; onError: (message: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle"), [seconds, setSeconds] = useState(0), [supported, setSupported] = useState(false), [retry, setRetry] = useState<Blob | null>(null);
  const recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null), chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined), cancelled = useRef(false), unmounted = useRef(false);
  // Immer die aktuelle Sende-Funktion (Empfänger, Gespräch, Sperren) verwenden, nicht die vom Aufnahmestart.
  const onTextRef = useRef(onText), onErrorRef = useRef(onError);
  useEffect(() => { onTextRef.current = onText; onErrorRef.current = onError; });
  useEffect(() => { setSupported(!!pickMime() && !!navigator.mediaDevices?.getUserMedia); }, []);
  useEffect(() => { unmounted.current = false; return () => { unmounted.current = true; cancelled.current = true; window.clearInterval(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop(); stream.current?.getTracks().forEach(t => t.stop()); }; }, []);
  if (!supported) return null;

  const release = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; window.clearInterval(timer.current); };
  async function upload(blob: Blob) {
    setPhase("transcribing"); setRetry(null);
    try {
      if (blob.size < 1 || blob.size > VOICE_MAX_BYTES) throw new Error("Aufnahme leer oder zu groß.");
      const form = new FormData(); form.set("audio", blob, "voice");
      const response = await fetch("/api/chat/transcribe", { method: "POST", body: form, cache: "no-store" });
      const data = await response.json().catch(() => null) as { text?: unknown; error?: unknown } | null;
      if (unmounted.current) return;
      if (!response.ok || typeof data?.text !== "string" || !data.text.trim()) {
        // Bei vorübergehenden Fehlern die Aufnahme behalten und „Erneut umwandeln“ anbieten.
        if (response.status >= 500 || response.status === 429) setRetry(blob);
        throw new Error(typeof data?.error === "string" ? data.error : "Transkription derzeit nicht verfügbar.");
      }
      onTextRef.current(data.text.trim());
    } catch (e) {
      if (unmounted.current) return;
      if (!(e instanceof Error) || e.name === "TypeError") setRetry(blob);
      onErrorRef.current(e instanceof Error && e.name !== "TypeError" ? e.message : "Transkription derzeit nicht verfügbar.");
    } finally { if (!unmounted.current) { setPhase("idle"); setSeconds(0); } }
  }
  async function start() {
    const mimeType = pickMime();
    if (!mimeType || phase !== "idle") return;
    setPhase("starting"); setRetry(null); cancelled.current = false;
    let media: MediaStream;
    try { media = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { if (!unmounted.current) { setPhase("idle"); onErrorRef.current("Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben."); } return; }
    if (unmounted.current || cancelled.current) { media.getTracks().forEach(t => t.stop()); if (!unmounted.current) setPhase("idle"); return; }
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(media, { mimeType }); }
    catch { media.getTracks().forEach(t => t.stop()); setPhase("idle"); onErrorRef.current("Aufnahme wird von diesem Browser nicht unterstützt."); return; }
    stream.current = media; recorder.current = rec; chunks.current = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
    rec.onerror = () => { cancelled.current = true; release(); if (!unmounted.current) { setPhase("idle"); setSeconds(0); onErrorRef.current("Aufnahme abgebrochen."); } };
    rec.onstop = () => { release();
      if (!cancelled.current && !unmounted.current) void upload(new Blob(chunks.current, { type: rec.mimeType || mimeType }));
      else if (!unmounted.current) { setPhase("idle"); setSeconds(0); } };
    rec.start(); setPhase("recording"); setSeconds(0);
    const began = Date.now();
    timer.current = window.setInterval(() => { const s = Math.floor((Date.now() - began) / 1000); setSeconds(s); if (s >= VOICE_MAX_SECONDS && rec.state === "recording") rec.stop(); }, 500);
  }
  const stop = (cancel = false) => { cancelled.current = cancel; if (recorder.current?.state === "recording") recorder.current.stop(); };
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return <span className="chat-voice" onKeyDown={e => { if (e.key === "Escape" && phase === "recording") { e.preventDefault(); stop(true); } }}>
    <span className="chat-visually-hidden" role="status">{announce[phase]}</span>
    {phase === "recording" && <><span className="chat-voice-time" aria-hidden="true">● {time}</span>
      <button type="button" className="chat-icon-button" aria-label="Aufnahme verwerfen" title="Verwerfen (Esc)" onClick={() => stop(true)}>✕</button></>}
    {retry && phase === "idle" && <button type="button" className="chat-icon-button chat-voice-retry" aria-label="Sprachnachricht erneut umwandeln" title="Erneut umwandeln" disabled={disabled} onClick={() => void upload(retry)}>↻</button>}
    <button type="button" className={"chat-icon-button" + (phase === "recording" ? " chat-voice-active" : "")} disabled={disabled && phase === "idle" || phase === "starting" || phase === "transcribing"}
      aria-label={phase === "recording" ? "Aufnahme beenden und senden" : phase === "transcribing" ? "Sprachnachricht wird umgewandelt" : "Sprachnachricht aufnehmen"}
      title={phase === "recording" ? "Beenden und senden" : phase === "transcribing" ? "Wird umgewandelt …" : "Sprachnachricht (wird als Text gesendet)"}
      onClick={() => phase === "recording" ? stop() : void start()}>
      {phase === "transcribing" || phase === "starting" ? <span className="chat-voice-busy" aria-hidden="true">…</span>
        : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{phase === "recording" ? <rect x="7" y="7" width="10" height="10" rx="1.5"/> : <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></>}</svg>}
    </button>
  </span>;
}
