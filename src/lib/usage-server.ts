import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { portalDataPool } from "@/lib/chat-store";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { portalPersonId } from "@/lib/sprint-server";
import { readProviderCosts } from "@/lib/activity-server";
import { parseUsageMe, priceBasis, type PriceBasis, type UsageBlock, type UsageSettings } from "@/lib/usage-policy";

/** Geschützte Usage API in n8n (`…/usage`, Header X-Internal-Token), nur serverseitig. n8n führt, das Portal speichert nichts. */
export class UsageError extends Error {
  constructor(readonly status: number, message: string, readonly unavailable = false) { super(message); this.name = "UsageError"; }
}
const missingTtlMs = 60_000;
let missing: { url: string; at: number } | null = null;

/** Ein Aufruf ohne Wiederholung. Ein fehlender Webhook heißt „nicht verfügbar“, nicht „0 % verbraucht“. */
export async function callUsage(payload: Record<string, unknown>, timeoutMs = 10_000): Promise<unknown> {
  const config: WorkforceConfig | null = readWorkforceConfig();
  if (!config) throw new UsageError(409, "Bitte zuerst die AI-Workforce verbinden.", true);
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new UsageError(409, "Ungültige Verzeichnis-URL.", true);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/usage";
  const read = ["me", "users", "settings", "suggest"].includes(String(payload.action));
  if (read && missing?.url === config.directoryUrl && Date.now() - missing.at < missingTtlMs) throw new UsageError(404, "Die Verbrauchsmessung ist in dieser Installation nicht eingerichtet.", true);
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", body: JSON.stringify(payload), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" } });
  } catch { throw new UsageError(502, read ? "Verbrauchsdaten sind gerade nicht erreichbar." : "Speichern nicht bestätigt. Bitte Stand prüfen."); }
  const raw = await response.text().catch(() => "");
  let data: { version?: unknown; error?: unknown } | null = null;
  try { data = raw && raw.length <= 1_000_000 ? JSON.parse(raw) : null; } catch { /* unten behandelt */ }
  const contract = data?.version === 1;
  if (response.ok && contract) { missing = null; return data; }
  if (response.status === 404 && !contract) { missing = { url: config.directoryUrl, at: Date.now() }; throw new UsageError(404, "Die Verbrauchsmessung ist in dieser Installation nicht eingerichtet.", true); }
  if (contract && [400, 403, 409, 502].includes(response.status) && typeof data?.error === "string") throw new UsageError(response.status, data.error.slice(0, 200));
  throw new UsageError(502, read ? "Verbrauchsdaten sind gerade nicht verfügbar." : "Speichern nicht bestätigt. Bitte Stand prüfen.");
}

export type UsageActor = { name: string; personId: string; role: "admin" | "operator" };
/** Handelnde Person immer aus der Sitzung, nie aus dem Browser. */
export function usageActor(user: { id: string; name?: string | null; email?: string | null; role?: string | null }): UsageActor {
  const name = String(user.name || user.email || "Unbekannt").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Unbekannt";
  return { name, personId: portalPersonId(user.id), role: isSystemAdministrator(user.role) ? "admin" : "operator" };
}
export async function readPortalUserRole(id: string): Promise<{ role: string | null } | null> {
  const { rows } = await portalDataPool().query('SELECT role FROM ai_portal."user" WHERE id = $1', [id]);
  return rows.length === 1 ? { role: typeof rows[0].role === "string" ? rows[0].role : null } : null;
}
/** Alle Portal-Benutzer als Personenkennungen; für die Anzahl je Preset. */
export async function readPortalPersonIds(): Promise<string[]> {
  const { rows } = await portalDataPool().query('SELECT id FROM ai_portal."user"');
  return rows.map(r => portalPersonId(String(r.id)));
}

/** Preis je Credit aus der OpenAI-Rechnung. Die Costs API antwortet teils sehr langsam; gewartet wird nur kurz, sonst gilt der Startwert. */
export async function usagePrice(settings: UsageSettings): Promise<PriceBasis> {
  const config = readWorkforceConfig();
  const costs = config ? await Promise.race([readProviderCosts(config).then(c => c.days, () => null), new Promise<null>(resolve => setTimeout(() => resolve(null), 6000))]) : null;
  return priceBasis(settings.openAiCreditsByDay, costs, settings.measuringSince, new Date());
}
export const USAGE_BLOCKED = 429;
export const usageBlockedText = (block: UsageBlock) => (block.scope === "installation" ? "Das Oberlimit der Installation ist erreicht." : "Dein Verbrauchslimit ist erreicht.") + " Neue Anfragen sind nach dem Reset wieder möglich; den Zeitpunkt nennt der Hinweis oben auf der Seite.";
/** Sperre vor einem neuen Agentenauftrag. Nur ein bestätigtes Limit sperrt; ist der Stand unbekannt, geht es weiter (n8n prüft selbst). */
export async function readUsageBlock(userId: string): Promise<UsageBlock | null> {
  try { return parseUsageMe(await callUsage({ action: "me", personId: portalPersonId(userId) }, 4000)).person.block; } catch { return null; }
}
