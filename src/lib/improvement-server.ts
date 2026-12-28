import { readWorkforceConfig } from "@/lib/workforce-config";
import { isSystemAdministrator } from "@/lib/agent-access-policy";

/** Geschützte Improvement API in n8n (`…/improvement`), nur serverseitig. n8n führt, das Portal speichert nichts. */
export class ImprovementError extends Error {
  constructor(readonly status: number, message: string, readonly unavailable = false) { super(message); this.name = "ImprovementError"; }
}
const missingTtlMs = 60_000;
let missing: { url: string; at: number } | null = null;

/** Ein Aufruf ohne Wiederholung. Fehlt der Webhook, ist die Funktion in dieser Installation nicht eingerichtet. */
export async function callImprovement(payload: Record<string, unknown>, timeoutMs = 10_000): Promise<unknown> {
  const config = readWorkforceConfig();
  if (!config) throw new ImprovementError(409, "Bitte zuerst die AI-Workforce verbinden.", true);
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new ImprovementError(409, "Ungültige Verzeichnis-URL.", true);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/improvement";
  const read = payload.action === "read" || payload.action === "member", absent = "Die Selbstverbesserung ist in dieser Installation noch nicht eingerichtet.";
  if (read && missing?.url === config.directoryUrl && Date.now() - missing.at < missingTtlMs) throw new ImprovementError(404, absent, true);
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" } });
  } catch { throw new ImprovementError(502, read ? "Die Selbstverbesserung ist gerade nicht erreichbar." : "Änderung nicht bestätigt. Bitte Stand prüfen."); }
  const raw = await response.text().catch(() => "");
  let data: { version?: unknown; error?: unknown } | null = null;
  try { data = raw && raw.length <= 1_000_000 ? JSON.parse(raw) : null; } catch { /* unten behandelt */ }
  if (response.ok && data?.version === 1) { missing = null; return data; }
  if (response.status === 404 && data?.version !== 1) { missing = { url: config.directoryUrl, at: Date.now() }; throw new ImprovementError(404, absent, true); }
  if (data?.version === 1 && [400, 403, 409].includes(response.status) && typeof data.error === "string") throw new ImprovementError(response.status, data.error.slice(0, 200));
  throw new ImprovementError(502, read ? "Die Selbstverbesserung ist gerade nicht verfügbar." : "Änderung nicht bestätigt. Bitte Stand prüfen.");
}

/** Handelnde Person immer aus der Sitzung, nie aus dem Browser. */
export function improvementActor(user: { name?: string | null; email?: string | null; role?: string | null }) {
  return { name: String(user.name || user.email || "Unbekannt").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Unbekannt", role: isSystemAdministrator(user.role) ? "admin" : "operator" };
}
