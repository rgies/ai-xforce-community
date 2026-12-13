"use client";
import { INBOX_EVENT } from "@/lib/approval-policy";
import { LIVE_CHAT_EVENT, LIVE_STATUS_EVENT } from "@/lib/live-policy";

/**
 * Ein Live-Stream je Tab (Server-Sent Events, /api/live). Leitet Hinweise als Browser-Ereignisse weiter:
 * jede Änderung lädt die Nachrichtenzentrale nach (INBOX_EVENT), Chat-Änderungen zusätzlich LIVE_CHAT_EVENT.
 * EventSource verbindet nach Abbrüchen selbst neu; bis dahin fragen die Ansichten wie früher selbst nach.
 */
let source: EventSource | null = null;
let connected = false;

function setConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  window.dispatchEvent(new CustomEvent(LIVE_STATUS_EVENT, { detail: { connected } }));
}

export function isLiveConnected(): boolean { return connected; }

export function startLive(): void {
  if (source || typeof window === "undefined" || typeof EventSource === "undefined") return;
  source = new EventSource("/api/live");
  // „ready“ kommt erst, wenn der Server zuhört; dann einmal nachladen, in der Lücke kann etwas passiert sein.
  source.addEventListener("ready", () => {
    if (connected) return;
    setConnected(true);
    window.dispatchEvent(new Event(INBOX_EVENT));
  });
  source.onerror = () => setConnected(false);
  source.addEventListener("inbox", () => window.dispatchEvent(new Event(INBOX_EVENT)));
  source.addEventListener("chat", event => {
    let conversationId = "";
    try { conversationId = String((JSON.parse((event as MessageEvent).data) as { conversationId?: unknown }).conversationId ?? ""); } catch { /* ignorieren */ }
    window.dispatchEvent(new Event(INBOX_EVENT));
    if (conversationId) window.dispatchEvent(new CustomEvent(LIVE_CHAT_EVENT, { detail: { conversationId } }));
  });
}
