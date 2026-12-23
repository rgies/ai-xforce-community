"use client";
import { useEffect, useRef, useState } from "react";
import { VOICE_MAX_BYTES, VOICE_MAX_SECONDS } from "@/lib/voice-policy";

export type VoicePhase = "idle" | "starting" | "recording" | "transcribing";
/** mic: kein Zugriff oder nicht unterstützt; audio: aufgenommen, aber nicht in Text umgewandelt. */
export type VoiceProblem = "mic" | "audio";
// Ohne Zeitscheiben aufnehmen: Safari liefert sonst fragmentiertes MP4.
const pickMime = () => typeof MediaRecorder === "undefined" ? null
  : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find(t => MediaRecorder.isTypeSupported(t)) ?? null;

/** Aufnahme und Umwandlung in Text, gemeinsam für das Mikrofon im Chat und die mobile Startseite. Das Audio wird nicht gespeichert. */
export function useVoiceRecorder({ onText, onError }: { onText: (text: string) => void; onError: (message: string, problem: VoiceProblem) => void }) {
  const [phase, setPhase] = useState<VoicePhase>("idle"), [seconds, setSeconds] = useState(0), [supported, setSupported] = useState(false), [retry, setRetry] = useState<Blob | null>(null);
  const recorder = useRef<MediaRecorder | null>(null), stream = useRef<MediaStream | null>(null), chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined), cancelled = useRef(false), unmounted = useRef(false), upRun = useRef(0);
  // Immer die aktuelle Sende-Funktion (Empfänger, Gespräch, Sperren) verwenden, nicht die vom Aufnahmestart.
  const onTextRef = useRef(onText), onErrorRef = useRef(onError);
  useEffect(() => { onTextRef.current = onText; onErrorRef.current = onError; });
  useEffect(() => { setSupported(!!pickMime() && !!navigator.mediaDevices?.getUserMedia); }, []);
  useEffect(() => { unmounted.current = false; return () => { unmounted.current = true; cancelled.current = true; window.clearInterval(timer.current);
    if (recorder.current?.state === "recording") recorder.current.stop(); stream.current?.getTracks().forEach(t => t.stop()); }; }, []);

  const release = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; window.clearInterval(timer.current); };
  async function upload(blob: Blob) {
    const run = ++upRun.current, stale = () => unmounted.current || run !== upRun.current;
    setPhase("transcribing"); setRetry(null);
    try {
      if (blob.size < 1 || blob.size > VOICE_MAX_BYTES) throw new Error("Aufnahme leer oder zu groß.");
      const form = new FormData(); form.set("audio", blob, "voice");
      const response = await fetch("/api/chat/transcribe", { method: "POST", body: form, cache: "no-store" });
      const data = await response.json().catch(() => null) as { text?: unknown; error?: unknown } | null;
      if (stale()) return;
      if (!response.ok || typeof data?.text !== "string" || !data.text.trim()) {
        // Bei vorübergehenden Fehlern die Aufnahme behalten und „Erneut umwandeln“ anbieten.
        if (response.status >= 500 || response.status === 429) setRetry(blob);
        throw new Error(typeof data?.error === "string" ? data.error : "Transkription derzeit nicht verfügbar.");
      }
      onTextRef.current(data.text.trim());
    } catch (e) {
      if (stale()) return;
      if (!(e instanceof Error) || e.name === "TypeError") setRetry(blob);
      onErrorRef.current(e instanceof Error && e.name !== "TypeError" ? e.message : "Transkription derzeit nicht verfügbar.", "audio");
    } finally { if (!stale()) { setPhase("idle"); setSeconds(0); } }
  }
  async function start() {
    const mimeType = pickMime();
    if (!mimeType || phase !== "idle") return;
    setPhase("starting"); setRetry(null); cancelled.current = false;
    let media: MediaStream;
    try { media = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { if (!unmounted.current) { setPhase("idle"); onErrorRef.current("Kein Zugriff auf das Mikrofon. Bitte im Browser erlauben.", "mic"); } return; }
    if (unmounted.current || cancelled.current) { media.getTracks().forEach(t => t.stop()); if (!unmounted.current) setPhase("idle"); return; }
    let rec: MediaRecorder;
    try { rec = new MediaRecorder(media, { mimeType }); }
    catch { media.getTracks().forEach(t => t.stop()); setPhase("idle"); onErrorRef.current("Aufnahme wird von diesem Browser nicht unterstützt.", "mic"); return; }
    stream.current = media; recorder.current = rec; chunks.current = [];
    rec.ondataavailable = e => { if (e.data.size) chunks.current.push(e.data); };
    rec.onerror = () => { cancelled.current = true; release(); if (!unmounted.current) { setPhase("idle"); setSeconds(0); onErrorRef.current("Aufnahme abgebrochen.", "audio"); } };
    rec.onstop = () => { release();
      if (!cancelled.current && !unmounted.current) void upload(new Blob(chunks.current, { type: rec.mimeType || mimeType }));
      else if (!unmounted.current) { setPhase("idle"); setSeconds(0); } };
    rec.start(); setPhase("recording"); setSeconds(0);
    const began = Date.now();
    timer.current = window.setInterval(() => { const s = Math.floor((Date.now() - began) / 1000); setSeconds(s); if (s >= VOICE_MAX_SECONDS && rec.state === "recording") rec.stop(); }, 500);
  }
  const stop = (cancel = false) => { cancelled.current = cancel; if (recorder.current?.state === "recording") recorder.current.stop(); };
  /** Laufende Umwandlung verwerfen: Ein später eintreffender Text wird nicht mehr gesendet. */
  const abandon = () => { if (phase !== "transcribing") return; upRun.current++; setPhase("idle"); setSeconds(0); };
  const time = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return { phase, time, supported, retry, start, stop, upload, abandon };
}
