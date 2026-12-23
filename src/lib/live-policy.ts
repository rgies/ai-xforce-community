/** Live-Signale: reine Regeln, ohne Server- oder Browserabhängigkeiten (testbar). */
export const LIVE_CHANNEL = "ai_portal_live";
/** Browser-Ereignis für den Chat: `detail.conversationId` hat sich geändert. */
export const LIVE_CHAT_EVENT = "aix:live-chat";
/** Browser-Ereignis: Stream verbunden (`detail.connected`), damit Ansichten ihr Nachfragen abschalten oder wieder aufnehmen. */
export const LIVE_STATUS_EVENT = "aix:live-status";
/** Browser-Ereignis: Hilfe-Dialog (XForce AI Bot) öffnen, etwa aus dem Menü der mobilen Startseite. */
export const HELP_EVENT = "aix:help";
export const LIVE_PING_MS = 25_000;
export const LIVE_MAX_MS = 10 * 60_000;

export type LiveEvent = { kind: "chat"; conversationId: string } | { kind: "inbox" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const USER = /^[A-Za-z0-9_-]{1,128}$/;

/** NOTIFY-Nutzlast der Trigger: {"c":"<Gespräch>","u":["<Benutzer>",…]}. Alles andere wird verworfen. */
export function parseLiveNotice(payload: string | undefined): { conversationId: string; users: string[] } | null {
  if (!payload || payload.length > 8000) return null;
  try {
    const value = JSON.parse(payload) as { c?: unknown; u?: unknown };
    if (typeof value.c !== "string" || !UUID.test(value.c) || !Array.isArray(value.u)) return null;
    const users = [...new Set(value.u.filter((u): u is string => typeof u === "string" && USER.test(u)))];
    return users.length ? { conversationId: value.c, users } : null;
  } catch { return null; }
}

/** Ein SSE-Ereignis. Nur Kennungen, nie Inhalte. */
export function sseFrame(event: LiveEvent): string {
  return event.kind === "chat"
    ? "event: chat\ndata: " + JSON.stringify({ conversationId: event.conversationId }) + "\n\n"
    : "event: inbox\ndata: {}\n\n";
}
