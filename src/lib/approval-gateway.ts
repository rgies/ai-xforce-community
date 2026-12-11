import type { WorkforceConfig } from "@/lib/workforce-config";

// Freigaben: geschützte Approvals API in n8n (`…/approvals`, Header X-Internal-Token), nur serverseitig.
export class ApprovalGatewayError extends Error {
  readonly status: number; readonly unavailable: boolean;
  constructor(status: number, message: string, unavailable = false) { super(message); this.name = "ApprovalGatewayError"; this.status = status; this.unavailable = unavailable; }
}

export function approvalsUrl(config: WorkforceConfig): URL {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new ApprovalGatewayError(409, "Freigaben sind nicht konfiguriert.", true);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/approvals";
  return url;
}

const clean = (v: unknown) => typeof v === "string" && v.trim() && v.length <= 300 && !/[\u0000-\u001f\u007f<>]/.test(v) ? v.trim() : null;
const UNCONFIRMED = "Entscheidung nicht bestätigt. Bitte den Stand der Freigabe prüfen; nicht blind wiederholen.";

// Fehlt der Webhook, gilt die Fähigkeit für kurze Zeit als nicht vorhanden; so fragt die Kopfzeile nicht bei jedem Seitenwechsel erneut.
const missingTtlMs = 60000;
let missing: { url: string; at: number } | null = null;
export function forgetApprovalCapability() { missing = null; }

/**
 * Ein Aufruf, keine automatische Wiederholung. Fachliche Fehler der Approvals API ({version:1,error})
 * werden mit ihrem deutschen Text weitergegeben; ein fehlender Webhook gilt als „nicht verfügbar“.
 */
export async function postApprovalRequest(config: WorkforceConfig, payload: Record<string, unknown>, timeoutMs = 20000): Promise<unknown> {
  const write = payload.action === "decide";
  if (!write && missing && missing.url === config.directoryUrl && Date.now() - missing.at < missingTtlMs)
    throw new ApprovalGatewayError(404, "Freigaben sind in dieser Installation nicht verfügbar.", true);
  let response: Response;
  try {
    response = await fetch(approvalsUrl(config), {
      method: "POST", body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
    });
  } catch (error) {
    if (error instanceof ApprovalGatewayError) throw error;
    throw new ApprovalGatewayError(502, write ? UNCONFIRMED : "Freigaben sind gerade nicht erreichbar.");
  }
  const raw = await response.text().catch(() => "");
  if (raw.length > 4_000_000) throw new ApprovalGatewayError(502, "Antwort der Freigaben zu groß.");
  let data: unknown = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* unten behandelt */ }
  const body = data && typeof data === "object" && !Array.isArray(data) ? data as { version?: unknown; error?: unknown } : null;
  const contract = body?.version === 1;
  const contractError = contract ? clean(body?.error) : null;
  if (response.ok && contract && !contractError) { missing = null; return data; }
  if (response.status === 404 && !contract) {
    missing = { url: config.directoryUrl, at: Date.now() };
    throw new ApprovalGatewayError(404, "Freigaben sind in dieser Installation nicht verfügbar.", true);
  }
  if (response.status === 401) throw new ApprovalGatewayError(503, "Freigaben: Zugang zur Workforce abgelehnt. Bitte n8n-Verbindung prüfen.");
  if ([400, 404, 409].includes(response.status))
    throw new ApprovalGatewayError(response.status, contractError ?? (response.status === 404 ? "Freigabe nicht gefunden." : response.status === 409 ? "Die Freigabe ist nicht mehr offen. Bitte neu laden und prüfen." : "Anfrage wurde abgelehnt."));
  // 502 der Fassade nach „Freigeben“: Ausgang der Ausführung unklar. Nie automatisch wiederholen.
  throw new ApprovalGatewayError(502, contractError ?? (write ? UNCONFIRMED : "Freigaben sind gerade nicht erreichbar."));
}
