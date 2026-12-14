import type { WorkforceConfig } from "@/lib/workforce-config";

// Erinnerungen: geschützte Reminders API in n8n (`…/reminders`, Header X-Internal-Token), nur serverseitig.
export class ReminderGatewayError extends Error {
  readonly status: number; readonly unavailable: boolean;
  constructor(status: number, message: string, unavailable = false) { super(message); this.name = "ReminderGatewayError"; this.status = status; this.unavailable = unavailable; }
}

export function remindersUrl(config: WorkforceConfig): URL {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new ReminderGatewayError(409, "Erinnerungen sind nicht konfiguriert.", true);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/reminders";
  return url;
}

const clean = (v: unknown) => typeof v === "string" && v.trim() && v.length <= 300 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null;

// Fehlt der Webhook, gilt die Fähigkeit für kurze Zeit als nicht vorhanden (wie bei den Freigaben).
const missingTtlMs = 60000;
let missing: { url: string; at: number } | null = null;

/** Ein Aufruf, keine automatische Wiederholung. Ein fehlender Webhook gilt als „nicht verfügbar“, nicht als Störung. */
export async function postReminderRequest(config: WorkforceConfig, payload: Record<string, unknown>, timeoutMs = 10000): Promise<unknown> {
  const write = payload.action === "done";
  if (!write && missing && missing.url === config.directoryUrl && Date.now() - missing.at < missingTtlMs)
    throw new ReminderGatewayError(404, "Erinnerungen sind in dieser Installation nicht verfügbar.", true);
  let response: Response;
  try {
    response = await fetch(remindersUrl(config), {
      method: "POST", body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
    });
  } catch (error) {
    if (error instanceof ReminderGatewayError) throw error;
    throw new ReminderGatewayError(502, "Erinnerungen sind gerade nicht erreichbar.");
  }
  const raw = await response.text().catch(() => "");
  if (raw.length > 1_000_000) throw new ReminderGatewayError(502, "Antwort der Erinnerungen zu groß.");
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* unten behandelt */ }
  const body = data && typeof data === "object" && !Array.isArray(data) ? data as { version?: unknown; error?: unknown } : null;
  const contract = body?.version === 1;
  const contractError = contract ? clean(body?.error) : null;
  if (response.ok && contract && !contractError) { missing = null; return data; }
  if (response.status === 404 && !contract) {
    missing = { url: config.directoryUrl, at: Date.now() };
    throw new ReminderGatewayError(404, "Erinnerungen sind in dieser Installation nicht verfügbar.", true);
  }
  if (response.status === 401) throw new ReminderGatewayError(503, "Erinnerungen: Zugang zur Workforce abgelehnt. Bitte n8n-Verbindung prüfen.");
  if ([400, 404].includes(response.status)) throw new ReminderGatewayError(response.status, contractError ?? (response.status === 404 ? "Erinnerung nicht gefunden oder bereits erledigt." : "Anfrage wurde abgelehnt."));
  throw new ReminderGatewayError(502, contractError ?? "Erinnerungen sind gerade nicht erreichbar.");
}
