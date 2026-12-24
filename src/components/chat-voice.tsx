"use client";
import { useVoiceRecorder, type VoicePhase } from "@/components/use-voice-recorder";

const announce: Record<VoicePhase, string> = { idle: "", starting: "Mikrofon wird geöffnet", recording: "Aufnahme läuft", transcribing: "Sprachnachricht wird umgewandelt" };

/**
 * Mikrofon im Chat: Klick startet die Aufnahme, zweiter Klick beendet sie (spätestens nach 5 Minuten), ✕ oder Esc verwirft.
 * Die Aufnahme wird im Portal transkribiert (Systemmodell Transkription); der Text geht sofort als Nachricht hinaus.
 * Der Elternteil setzt `key` je Gespräch: ein Gesprächswechsel verwirft eine laufende Aufnahme.
 */
export function ChatVoice({ disabled, onText, onError }: { disabled: boolean; onText: (text: string) => void; onError: (message: string) => void }) {
  const { phase, time, supported, retry, start, stop, upload } = useVoiceRecorder({ onText, onError });
  if (!supported) return null;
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
