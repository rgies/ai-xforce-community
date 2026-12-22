"use client";
import { useEffect, useRef, useState } from "react";
import { VOICE_MAX_BYTES, VOICE_MAX_SECONDS } from "@/lib/voice-policy";

type Phase = "idle" | "recording" | "transcribing";
const pickMime = () => typeof MediaRecorder === "undefined" ? null
  : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t)) ?? null;

/**
 * Mikrofon im Chat: Klick startet die Aufnahme, zweiter Klick beendet sie (spätestens nach 5 Minuten).
 * Die Aufnahme wird im Portal transkribiert (Systemmodell Transkription); der Text geht sofort als Nachricht hinaus.
 */
export function ChatVoice({ disabled, onText, onError }: { disabled: boolean; onText: (text: string) => void; onError: (message: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle"), [seconds, setSeconds] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null), chunks = useRef<Blob[]>([]), timer = useRef<number | undefined>(undefined), cancelled = useRef(false);
  const [supported, setSupported] = useState(false);
  useEffect(() => { setSupported(!!pickMime() && !!navigator.mediaDevices?.getUserMedia); }, []);
  useEffect(() => () => { cancelled.current = true; window.clearInterval(timer.current); recorder.current?.stream.getTracks().forEach(t => t.stop()); }, []);
  if (!supported) return null;

  async function upload(blob: Blob) {
    setPhase("transcribing");
    try {
      if (blob.size < 1 || blob.size > VOICE_MAX_BYTES) throw new Error("Aufnahme leer oder zu groß.");
      const form = new FormData(); form.set("audio", blob, "voice");
      const response = await fetch("/api/chat/transcribe", { method: "POST", body: form, cache: "no-store" });
      const data = await response.json().catch(() => null) as { text?: unknown; error?: unknown } | null;
      if (!response.ok || typeof data?.text !== "string" || !data.text.trim()) throw new Error(typeof data?.error === "string" ? data.error : "Transkription derzeit nicht verfügbar.");
      onText(data.text.trim());
    } catch (e) { onError(e instanceof Error ? e.message : "Transkription derzeit nicht verfügbar."); }
    finally { setPhase("idle"); setSeconds(0); }
  }
  async function start() {
    const mimeType = pickMime();
    if (!mimeType) return;
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { onError("Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben."); return; }
    const rec = new MediaRecorder(stream, { mimeType });
    chunks.current = []; cancelled.current = false;
    rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
    rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); window.clearInterval(timer.current);
      if (!cancelled.current) void upload(new Blob(chunks.current, { type: rec.mimeType || mimeType })); else { setPhase("idle"); setSeconds(0); } };
    recorder.current = rec; rec.start(1000); setPhase("recording"); setSeconds(0);
    const began = Date.now();
    timer.current = window.setInterval(() => { const s = Math.floor((Date.now() - began) / 1000); setSeconds(s); if (s >= VOICE_MAX_SECONDS) rec.stop(); }, 500);
  }
  const stop = (cancel = false) => { cancelled.current = cancel; if (recorder.current?.state === "recording") recorder.current.stop(); };
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return <span className="chat-voice">
    {phase === "recording" && <><span className="chat-voice-time" role="status" aria-live="polite">● {time}</span>
      <button type="button" className="chat-icon-button" aria-label="Aufnahme verwerfen" title="Verwerfen" onClick={() => stop(true)}>✕</button></>}
    <button type="button" className={"chat-icon-button" + (phase === "recording" ? " chat-voice-active" : "")} disabled={disabled && phase === "idle" || phase === "transcribing"}
      aria-label={phase === "recording" ? "Aufnahme beenden und senden" : phase === "transcribing" ? "Sprachnachricht wird umgewandelt" : "Sprachnachricht aufnehmen"}
      title={phase === "recording" ? "Beenden und senden" : phase === "transcribing" ? "Wird umgewandelt …" : "Sprachnachricht (wird als Text gesendet)"}
      onClick={() => phase === "recording" ? stop() : void start()}>
      {phase === "transcribing" ? <span className="chat-voice-busy" aria-hidden="true">…</span>
        : <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{phase === "recording" ? <rect x="7" y="7" width="10" height="10" rx="1.5"/> : <><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/></>}</svg>}
    </button>
  </span>;
}
