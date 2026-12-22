/**
 * Erinnerungen in der Nachrichtenzentrale: reine Regeln ohne Imports (testbar mit node --experimental-strip-types).
 * Fachlich führend ist die Reminders API in n8n (Pfad `reminders`); angelegt werden Erinnerungen von KI-Mitarbeitern
 * über das Werkzeug `Reminder_Manage`. Erinnerungen sind persönlich: Jede Person sieht und erledigt nur ihre eigenen.
 */
export type Reminder = { id: number; text: string; dueAt: string; agentName: string | null; due: boolean };
/** Ausschnitt aus `InboxMessage` (approval-policy), damit diese Datei ohne Imports testbar bleibt. */
export type ReminderMessage = { id: string; kind: "reminder"; label: string; title: string; context: string; href: string; at: string | null };

export const REMINDER_ID = /^[1-9]\d{0,14}$/;
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown, max: number): string | null => typeof v === "string" && v.trim() && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v) ? v.trim() : null;
const time = (v: unknown): string | null => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;

/** Antwort von `list`; ungültige Einträge entfallen, ein fehlender Vertrag ist ein Fehler. */
export function parseReminderList(value: unknown): Reminder[] {
  const v = obj(value);
  if (v.version !== 1 || !Array.isArray(v.reminders)) throw Error("Ungültige Antwort der Erinnerungen.");
  return v.reminders.flatMap(raw => {
    const r = obj(raw), id = r.id, t = text(r.text, 2000), dueAt = time(r.dueAt);
    if (!Number.isSafeInteger(id) || (id as number) < 1 || !t || !dueAt || typeof r.due !== "boolean") return [];
    return [{ id: id as number, text: t, dueAt, agentName: text(r.agentName, 120), due: r.due }];
  });
}

/** Eine Nachricht je fälliger Erinnerung; geplante erscheinen erst zum Zeitpunkt. */
export function reminderMessages(list: readonly Reminder[]): ReminderMessage[] {
  return list.filter(r => r.due).map(r => ({
    id: "reminder:" + r.id, kind: "reminder" as const, label: "Erinnerung", title: r.text,
    context: r.agentName ? "angelegt von " + r.agentName : "", href: "/dashboard/inbox", at: r.dueAt,
  }));
}

/** Eingabe aus dem Browser: genau `id`. Identität kommt nie aus dem Browser. */
export function parseReminderDone(input: unknown): { id: number } | string {
  const v = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
  if (!v || Object.keys(v).some(k => k !== "id") || !Number.isSafeInteger(v.id) || (v.id as number) < 1) return "Ungültige Anfrage.";
  return { id: v.id as number };
}

/** Nachrichten-ID → Erinnerungsnummer (nur für Nachrichten der Art `reminder`). */
export function reminderIdOf(messageId: string): number | null {
  const m = /^reminder:([1-9]\d{0,14})$/.exec(messageId);
  return m ? Number(m[1]) : null;
}
