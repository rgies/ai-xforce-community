/**
 * Benachrichtigungen je Benutzer: reine Regeln ohne Imports (testbar mit node --experimental-strip-types).
 * Die Nachrichten selbst kommen aus der Nachrichtenzentrale (`inboxFor`); hier steht nur, wann und mit welchem Inhalt
 * eine E-Mail entsteht. Die E-Mail nennt Art, Titel und Link, nie Angaben einer Freigabe oder Texte eines Team-Sprints.
 */
export type NotificationMode = "off" | "instant" | "daily";
export type NotificationSettings = { mode: NotificationMode; dailyTime: string; timeZone: string };
/** Ausschnitt aus `InboxMessage` (approval-policy), damit diese Datei ohne Imports testbar bleibt. */
export type NotifiableMessage = { id: string; kind: "approval" | "sprint" | "task" | "direct" | "reminder" | "usage" | "improvement"; label: string; title: string; context: string; href: string };
export type NotificationMail = { subject: string; text: string; html: string };

export const NOTIFICATION_MODES: readonly NotificationMode[] = ["off", "instant", "daily"];
export const DAILY_TIMES = ["06:00", "07:00", "08:00", "09:00", "10:00", "12:00", "14:00", "17:00", "19:00"] as const;
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = { mode: "off", dailyTime: "08:00", timeZone: "UTC" };
/** Abstand der Versandläufe; „Sofort“ bündelt alles, was in diesem Fenster neu ist. */
export const NOTIFICATION_INTERVAL_MS = 5 * 60 * 1000;

export function validTimeZone(v: unknown): v is string {
  if (typeof v !== "string" || !v || v.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(v)) return false;
  try { new Intl.DateTimeFormat("de-DE", { timeZone: v }); return true; } catch { return false; }
}

/** Eingabe aus dem Browser: genau diese drei Felder. Unbekannte Felder oder Werte werden abgelehnt. */
export function parseNotificationSettings(input: unknown): NotificationSettings | string {
  const v = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : null;
  if (!v || Object.keys(v).some(k => !["mode", "dailyTime", "timeZone"].includes(k))) return "Ungültige Anfrage.";
  if (!NOTIFICATION_MODES.includes(v.mode as NotificationMode)) return "Ungültige Versandart.";
  if (!(DAILY_TIMES as readonly string[]).includes(v.dailyTime as string)) return "Ungültige Uhrzeit.";
  if (!validTimeZone(v.timeZone)) return "Ungültige Zeitzone.";
  return { mode: v.mode as NotificationMode, dailyTime: v.dailyTime as string, timeZone: v.timeZone };
}

/** Gespeicherte Zeile → Einstellungen; Unlesbares fällt auf „Aus“ zurück. */
export function storedSettings(row: { mode?: unknown; daily_time?: unknown; time_zone?: unknown } | undefined): NotificationSettings {
  if (!row) return { ...DEFAULT_NOTIFICATION_SETTINGS };
  const parsed = parseNotificationSettings({ mode: row.mode, dailyTime: row.daily_time, timeZone: row.time_zone });
  return typeof parsed === "string" ? { ...DEFAULT_NOTIFICATION_SETTINGS } : parsed;
}

/** Kalendertag und Uhrzeit „HH:MM“ in der Zeitzone des Benutzers. */
export function localClock(now: Date, timeZone: string): { date: string; time: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(now).filter(p => p.type !== "literal").map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

/** Tägliche Zusammenfassung fällig: an diesem Kalendertag noch keine, und die gewählte Uhrzeit ist erreicht. */
export function dailyDue(settings: NotificationSettings, lastDigestOn: string | null, now: Date): { due: boolean; date: string } {
  const { date, time } = localClock(now, settings.timeZone);
  return { due: settings.mode === "daily" && lastDigestOn !== date && time >= settings.dailyTime, date };
}

/**
 * Beim Speichern: Ist die Uhrzeit heute schon vorbei, gilt der heutige Tag als erledigt.
 * Sonst käme direkt nach dem Umstellen eine Zusammenfassung, die niemand erwartet.
 */
export function initialDigestDate(settings: NotificationSettings, now: Date): string | null {
  const { date, time } = localClock(now, settings.timeZone);
  return settings.mode === "daily" && time >= settings.dailyTime ? date : null;
}

/** Nachrichten, zu denen noch keine E-Mail ging (Sofort-Versand). */
export const unsentMessages = <T extends { id: string }>(messages: readonly T[], sent: ReadonlySet<string>): T[] => messages.filter(m => !sent.has(m.id));

/**
 * Was eine E-Mail von einer Nachricht zeigen darf. Freigaben und Team-Sprints nur mit Art und Titel: ihr Untertitel kann Angaben
 * der Aktion oder Texte von KI-Mitarbeitern enthalten. Aufträge zusätzlich mit Zuständigem und Status.
 */
export function mailLine(m: NotifiableMessage): { label: string; title: string; context: string; href: string } {
  return { label: m.label, title: m.title, context: m.kind === "task" || m.kind === "direct" || m.kind === "usage" || m.kind === "improvement" ? m.context : "", href: m.href };
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const absolute = (base: string, href: string) => href.startsWith("/") && !href.startsWith("//") ? base + href : base + "/dashboard/inbox";
const count = (n: number) => n === 1 ? "1 Nachricht" : n + " Nachrichten";

/**
 * Inhalt der E-Mail. `messages` sind die gemeldeten (Sofort: neue; Täglich: alle offenen), `openCount` die gerade offenen.
 * Nur Text und Links aus der Nachrichtenzentrale; jede Angabe wird für HTML maskiert.
 */
export function notificationMail(mode: "instant" | "daily" | "test", messages: readonly NotifiableMessage[], openCount: number, baseUrl: string): NotificationMail {
  const lines = messages.map(mailLine);
  const subject = mode === "test" ? "AI-XForce – Testmail für Benachrichtigungen"
    : mode === "daily" ? `AI-XForce – Tägliche Zusammenfassung: ${count(messages.length)} offen`
    : `AI-XForce – ${count(messages.length)} ${messages.length === 1 ? "wartet" : "warten"} auf dich`;
  const heading = mode === "test" ? "So sehen deine Benachrichtigungen aus"
    : mode === "daily" ? `${count(messages.length)} ${messages.length === 1 ? "ist" : "sind"} noch offen`
    : `${count(messages.length)} ${messages.length === 1 ? "wartet" : "warten"} auf dich`;
  const intro = mode === "test" ? "Diese Testmail bestätigt, dass das Portal dir Benachrichtigungen schicken kann. Gerade offen:"
    : mode === "daily" ? "Das wartet noch auf dich. Ein Klick führt nach der Anmeldung direkt an die Stelle, an der du handelst."
    : "Seit der letzten E-Mail ist Folgendes neu. Ein Klick führt nach der Anmeldung direkt an die Stelle, an der du handelst.";
  const reason = mode === "test" ? "Du hast diese Testmail selbst angefordert."
    : `Du bekommst diese E-Mail, weil unter Profil › Benachrichtigungen „${mode === "daily" ? "Tägliche Zusammenfassung" : "Sofort (gebündelt)"}“ eingestellt ist.`;
  const inbox = baseUrl + "/dashboard/inbox", settings = baseUrl + "/dashboard/profile?tab=notifications";
  const expiry = messages.some(m => m.kind === "approval") ? "Freigaben verfallen nach 7 Tagen ohne Entscheidung." : "";
  const total = `Insgesamt ${openCount === 1 ? "ist" : "sind"} gerade ${count(openCount)} offen.`;
  const text = [heading, "", intro, "",
    ...(lines.length ? lines.flatMap(l => [`${l.label}: ${l.title}${l.context ? " (" + l.context + ")" : ""}`, absolute(baseUrl, l.href), ""]) : ["Keine offenen Nachrichten.", ""]),
    `Alle offenen Nachrichten: ${inbox}`, [total, expiry].filter(Boolean).join(" "), "", reason, `Einstellungen ändern: ${settings}`,
    "Die E-Mail enthält keine Inhalte der Vorgänge, nur Titel und Links."].join("\n");
  const item = (l: ReturnType<typeof mailLine>) =>
    `<tr><td style="padding:0 0 12px"><a href="${esc(absolute(baseUrl, l.href))}" style="display:block;border:1px solid #e2e8ef;border-radius:12px;padding:14px 16px;color:#172234;text-decoration:none">` +
    `<span style="display:block;font-size:12px;font-weight:700;color:#8a4a0e">${esc(l.label)}</span>` +
    `<span style="display:block;font-size:15px;font-weight:700;margin-top:2px">${esc(l.title)}</span>` +
    (l.context ? `<span style="display:block;font-size:13px;color:#64748b;margin-top:2px">${esc(l.context)}</span>` : "") +
    `<span style="display:block;font-size:14px;font-weight:700;color:#2457c5;margin-top:6px">Prüfen →</span></a></td></tr>`;
  const html = `<!doctype html><html lang="de"><body style="margin:0;background:#e9edf2;font-family:Inter,Segoe UI,Arial,sans-serif;color:#172234">` +
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e9edf2;padding:24px 12px"><tr><td align="center">` +
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #e2e8ef;border-radius:14px">` +
    `<tr><td style="background:#172f4b;padding:20px 28px;border-radius:14px 14px 0 0;color:#fff;font-weight:800;font-size:17px">AI-XForce <span style="font-weight:500;color:#d6e0ec">Portal</span></td></tr>` +
    `<tr><td style="padding:26px 28px 6px"><h1 style="margin:0 0 8px;font-size:22px;line-height:1.3">${esc(heading)}</h1><p style="margin:0;color:#64748b;font-size:15px;line-height:1.55">${esc(intro)}</p></td></tr>` +
    `<tr><td style="padding:16px 28px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${lines.length ? lines.map(item).join("") : `<tr><td style="color:#64748b;font-size:14px;padding-bottom:12px">Keine offenen Nachrichten.</td></tr>`}</table></td></tr>` +
    `<tr><td style="padding:8px 28px 24px"><a href="${esc(inbox)}" style="display:inline-block;background:#172234;color:#fff;border-radius:9px;padding:12px 20px;font-weight:600;font-size:15px;text-decoration:none">Alle offenen Nachrichten öffnen</a>` +
    `<p style="margin:12px 0 0;color:#64748b;font-size:13px;line-height:1.5">${esc([total, expiry].filter(Boolean).join(" "))}</p></td></tr>` +
    `<tr><td style="border-top:1px solid #e2e8ef;padding:16px 28px 22px;color:#64748b;font-size:12px;line-height:1.55">${esc(reason)} <a href="${esc(settings)}" style="color:#2457c5">Einstellungen ändern</a><br>Die E-Mail enthält keine Inhalte der Vorgänge, nur Titel und Links.</td></tr>` +
    `</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
