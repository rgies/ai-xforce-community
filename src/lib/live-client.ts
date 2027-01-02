"use client";
import { INBOX_EVENT } from "@/lib/approval-policy";
import { LIVE_CHAT_EVENT, LIVE_STATUS_EVENT } from "@/lib/live-policy";

/**
 * Ein Live-Stream je Tab (Server-Sent Events, /api/live). Leitet Hinweise als Browser-Ereignisse weiter:
 * jede Änderung lädt die Nachrichtenzentrale nach (INBOX_EVENT), Chat-Änderungen zusätzlich LIVE_CHAT_EVENT.
 * Nach Abbrüchen verbindet EventSource selbst neu. Antwortet der Server dabei mit einem Fehler (502 beim Neustart
 * des Portals), gibt der Browser endgültig auf; dann öffnet `connect` den Stream mit wachsendem Abstand neu.
 * Bis dahin fragen die Ansichten wie früher selbst nach.
 */
const RETRY_MS = 10_000, RETRY_MAX_MS = 300_000;
let source: EventSource | null = null;
let connected = false;
let retryMs = RETRY_MS;

function setConnected(value: boolean) {
  if (connected === value) return;
  connected = value;
  window.dispatchEvent(new CustomEvent(LIVE_STATUS_EVENT, { detail: { connected } }));
}

export function isLiveConnected(): boolean { return connected; }

export function startLive(): void {
  if (source || typeof window === "undefined" || typeof EventSource === "undefined") return;
  connect();
}

function connect(): void {
  const stream = source = new EventSource("/api/live");
  // „ready“ kommt erst, wenn der Server zuhört; dann einmal nachladen, in der Lücke kann etwas passiert sein.
  stream.addEventListener("ready", () => {
    retryMs = RETRY_MS;
    if (connected) return;
    setConnected(true);
    window.dispatchEvent(new Event(INBOX_EVENT));
  });
  stream.onerror = () => {
    setConnected(false);
    if (stream.readyState !== EventSource.CLOSED) return;
    window.setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
  };
  stream.addEventListener("inbox", () => window.dispatchEvent(new Event(INBOX_EVENT)));
  stream.addEventListener("chat", event => {
    let conversationId = "";
    try { conversationId = String((JSON.parse((event as MessageEvent).data) as { conversationId?: unknown }).conversationId ?? ""); } catch { /* ignorieren */ }
    window.dispatchEvent(new Event(INBOX_EVENT));
    if (conversationId) window.dispatchEvent(new CustomEvent(LIVE_CHAT_EVENT, { detail: { conversationId } }));
  });
}
