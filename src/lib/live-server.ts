import { createHash } from "node:crypto";
import { Client } from "pg";
import { readPortalConfig } from "@/lib/setup-config";
import { ensureChatSchema } from "@/lib/chat-store";
import { inboxFor } from "@/lib/inbox-server";
import { LIVE_CHANNEL, parseLiveNotice, type LiveEvent } from "@/lib/live-policy";

/**
 * Live-Signale an offene Portal-Tabs (Server-Sent Events). Über den Stream gehen nur Hinweise „es gibt Neues“
 * (Gesprächs-ID oder „Nachrichtenzentrale“); Inhalte lädt der Browser wie bisher mit allen Rechteprüfungen.
 * - Chat: PostgreSQL-Trigger auf den Portal-Tabellen senden NOTIFY an alle Beteiligten; funktioniert auch mit mehreren Portal-Containern.
 * - Freigaben, Team-Sprints, Aufträge: Die Listen der Workforce sind personenbezogen. Das Portal prüft sie je angemeldeter Person
 *   einmal pro Minute (nicht je Tab) und meldet nur Änderungen. n8n kennt das Portal dafür nicht.
 */
type User = { id: string; name: string; role?: string | null };
type Listener = (event: LiveEvent) => void;
type Entry = { user: User; listeners: Set<Listener>; fingerprint: string | null; timer: ReturnType<typeof setInterval> | null };

export const INBOX_CHECK_MS = 60_000;

type State = { users: Map<string, Entry>; client: Client | null; connecting: Promise<void> | null; retry: ReturnType<typeof setTimeout> | null };
// Ein Zustand je Prozess, auch wenn Next.js das Modul in mehrere Bündel packt.
const KEY = Symbol.for("ai-xforce.live-server");
const state: State = ((globalThis as Record<symbol, State | undefined>)[KEY] ??= { users: new Map(), client: null, connecting: null, retry: null });

function emit(userId: string, event: LiveEvent) {
  for (const listener of state.users.get(userId)?.listeners ?? []) {
    try { listener(event); } catch { /* ein defekter Stream darf andere nicht stören */ }
  }
}

async function connect(): Promise<void> {
  if (state.client || state.connecting) return state.connecting ?? undefined;
  state.connecting = (async () => {
    const config = readPortalConfig();
    if (!config || config.stage !== "complete") throw new Error("Portal ist noch nicht eingerichtet.");
    await ensureChatSchema(); // legt Tabellen und Trigger an, bevor zugehört wird
    const client = new Client({ connectionString: config.databaseUrl, connectionTimeoutMillis: 6000 });
    const drop = () => {
      if (state.client !== client) return;
      state.client = null;
      client.end().catch(() => {});
      scheduleReconnect();
    };
    client.on("error", drop);
    client.on("end", drop);
    client.on("notification", message => {
      if (message.channel !== LIVE_CHANNEL) return;
      const notice = parseLiveNotice(message.payload);
      if (!notice) return;
      for (const userId of notice.users) emit(userId, { kind: "chat", conversationId: notice.conversationId });
    });
    await client.connect();
    await client.query("LISTEN " + LIVE_CHANNEL);
    state.client = client;
  })().finally(() => { state.connecting = null; });
  return state.connecting;
}

function scheduleReconnect() {
  if (state.retry || !state.users.size) return;
  state.retry = setTimeout(() => {
    state.retry = null;
    if (!state.users.size) return;
    // Nach einer Lücke könnte etwas verpasst worden sein: alle offenen Tabs laden einmal nach.
    connect().then(() => { for (const id of state.users.keys()) emit(id, { kind: "inbox" }); }).catch(scheduleReconnect);
  }, 5000);
}

function fingerprint(ids: string[]): string {
  return createHash("sha256").update([...ids].sort().join("\0")).digest("hex");
}

async function checkInbox(entry: Entry) {
  try {
    const { messages } = await inboxFor(entry.user);
    const next = fingerprint(messages.map(m => m.id));
    if (entry.fingerprint !== null && entry.fingerprint !== next) emit(entry.user.id, { kind: "inbox" });
    entry.fingerprint = next;
  } catch { /* gestörte Quelle: beim nächsten Durchlauf erneut */ }
}

/** Meldet einen offenen Tab an. Rückgabe: Abmelden. Wirft, wenn die Datenbank nicht erreichbar ist. */
export async function subscribeLive(user: User, listener: Listener): Promise<() => void> {
  await connect();
  let entry = state.users.get(user.id);
  if (!entry) {
    entry = { user, listeners: new Set(), fingerprint: null, timer: null };
    state.users.set(user.id, entry);
    const current = entry;
    void checkInbox(current); // Ausgangsstand, ohne Meldung
    current.timer = setInterval(() => void checkInbox(current), INBOX_CHECK_MS);
  }
  entry.user = user;
  entry.listeners.add(listener);
  const current = entry;
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size || state.users.get(user.id) !== current) return;
    if (current.timer) clearInterval(current.timer);
    state.users.delete(user.id);
    if (!state.users.size && state.client) {
      const client = state.client;
      state.client = null;
      client.end().catch(() => {});
    }
  };
}
