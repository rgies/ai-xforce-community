import type { WorkforceConfig } from "@/lib/workforce-config";

// Team-Sprints: geschützte Order-API in n8n (`…/order`, Header X-Internal-Token), nur serverseitig.
export class SprintGatewayError extends Error {
  readonly status: number; readonly unavailable: boolean;
  constructor(status: number, message: string, unavailable = false) { super(message); this.name = "SprintGatewayError"; this.status = status; this.unavailable = unavailable; }
}

export function orderUrl(config: WorkforceConfig): URL {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new SprintGatewayError(409, "Team-Sprints sind nicht konfiguriert.", true);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/order";
  return url;
}

const clean = (v: unknown) => typeof v === "string" && v.trim() && v.length <= 300 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null;

/**
 * Ein Aufruf, keine automatische Wiederholung. Fachliche Fehler der Order-API ({ok:false,error})
 * werden mit ihrem deutschen Text weitergegeben; ein fehlender Webhook gilt als „nicht verfügbar“.
 */
export async function postOrderRequest(config: WorkforceConfig, payload: Record<string, unknown>, timeoutMs = 30000): Promise<unknown> {
  const write = !["get", "list"].includes(String(payload.action));
  let response: Response;
  try {
    response = await fetch(orderUrl(config), {
      method: "POST", body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
    });
  } catch (error) {
    if (error instanceof SprintGatewayError) throw error;
    throw new SprintGatewayError(502, write
      ? "Sprint-Aktion nicht bestätigt. Bitte den Stand neu laden und prüfen; nicht blind wiederholen."
      : "Team-Sprints sind gerade nicht erreichbar.");
  }
  const raw = await response.text().catch(() => "");
  if (raw.length > 8_000_000) throw new SprintGatewayError(502, "Sprint-Antwort zu groß.");
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* unten behandelt */ }
  const body = data && typeof data === "object" ? data as { ok?: unknown; error?: unknown } : null;
  const contractError = body?.ok === false ? clean(body.error) : null;
  if (!response.ok) {
    if (response.status === 404 && !contractError) throw new SprintGatewayError(404, "Team-Sprints sind in dieser Installation nicht verfügbar.", true);
    if (response.status === 401) throw new SprintGatewayError(503, "Team-Sprints: Zugang zur Workforce abgelehnt. Bitte n8n-Verbindung prüfen.");
    if ([400, 403, 404, 409].includes(response.status))
      throw new SprintGatewayError(response.status, contractError ?? (response.status === 403 ? "Für diese Sprint-Aktion fehlt die Berechtigung." : response.status === 409 ? "Der Sprint hat sich geändert. Bitte neu laden und prüfen." : "Sprint-Eingabe wurde abgelehnt."));
    throw new SprintGatewayError(502, contractError ?? (write ? "Sprint-Aktion nicht bestätigt. Bitte den Stand neu laden und prüfen; nicht blind wiederholen." : "Team-Sprints sind gerade nicht erreichbar."));
  }
  if (!body || body.ok !== true) throw new SprintGatewayError(502, write ? "Sprint-Aktion nicht bestätigt. Bitte den Stand neu laden und prüfen." : "Ungültige Antwort der Team-Sprints.");
  return data;
}

/**
 * Fähigkeit „Team-Sprints“: Die Order-API hat kein eigenes Capability-Signal. Geprüft wird darum
 * lesend mit einer `list`-Anfrage eines Betrachters ohne Teams und Aufträge (liefert `rows: []`).
 * Fehlt der Webhook (404) oder passt die Antwort nicht, blendet das Portal Team-Sprints aus.
 */
export const CAPABILITY_PROBE_VIEWER = { personId: "portal:capability-probe", role: "member", teamIds: [] as string[] };
export async function orderApiAvailable(config: WorkforceConfig): Promise<boolean> {
  try {
    const data = await postOrderRequest(config, { action: "list", viewer: CAPABILITY_PROBE_VIEWER }, 5000) as { rows?: unknown };
    return Array.isArray(data.rows);
  } catch { return false; }
}

const capabilityTtlMs = 60000;
let capability: { url: string; available: boolean; at: number } | null = null;
export async function sprintCapability(config: WorkforceConfig | null): Promise<boolean> {
  if (!config) return false;
  if (!capability || capability.url !== config.directoryUrl || Date.now() - capability.at > capabilityTtlMs)
    capability = { url: config.directoryUrl, available: await orderApiAvailable(config), at: Date.now() };
  return capability.available;
}
/** Nach einem 404 des Webhooks sofort neu prüfen statt bis zu 60 s falsch anzuzeigen. */
export function forgetSprintCapability() { capability = null; }
