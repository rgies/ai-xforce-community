import { readWorkforceConfig } from "@/lib/workforce-config";
import { getAuth } from "@/lib/auth";
import { getDirectoryAccess } from "@/lib/agent-access";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { readPersonnelRows } from "@/lib/personnel-metadata";

export class FacadeError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Ruft eine n8n-Fassade neben dem Verzeichnis-Webhook auf (`triggers`, `email-allowlist`). Fehlertexte der Fassade (version 1) werden durchgereicht. */
export async function callFacade(path: "triggers" | "email-allowlist", body: object, write: boolean): Promise<unknown> {
  const config = readWorkforceConfig();
  if (!config) throw new FacadeError(503, "AI-Workforce nicht verbunden.");
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new FacadeError(409, "Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/" + path;
  const what = path === "triggers" ? "Auslöser" : "Whitelist";
  let response: Response;
  try {
    // Anlegen prüft den IMAP-Zugang und aktiviert einen Workflow: großzügige Zeitgrenze, nie automatisch wiederholen.
    response = await fetch(url, { method: "POST", headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(write ? 90000 : 30000) });
  } catch {
    throw new FacadeError(502, write ? "Änderung in n8n nicht bestätigt. Stand prüfen und nicht blind wiederholen." : what + " in n8n nicht erreichbar.");
  }
  const value: unknown = await response.json().catch(() => null);
  const v = value && typeof value === "object" ? value as { version?: unknown; error?: unknown } : null;
  if (!response.ok) {
    if (response.status === 404 && v?.version !== 1) throw new FacadeError(404, what + " sind in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).");
    if (v?.version === 1 && typeof v.error === "string" && [400, 404, 409, 422, 502].includes(response.status)) throw new FacadeError(response.status, v.error.slice(0, 300));
    throw new FacadeError(502, what + " in n8n nicht verfügbar.");
  }
  return value;
}

/** Darf der angemeldete Benutzer (ohne Verwaltungsrolle) die Personalakte sehen? Gleiche Regel wie die Personalakten-Route. */
export async function canSeeMember(headers: Headers, memberId: number): Promise<boolean> {
  const config = readWorkforceConfig();
  if (!config) return false;
  const session = await getAuth().api.getSession({ headers });
  if (!session) return false;
  const directory = await createWorkforceGateway(config).getDirectory();
  const { grants } = await getDirectoryAccess(session.user.id, session.user.role, config.directoryUrl, directory.agents.map(a => a.id));
  if (!grants?.length) return false;
  const rows = (await readPersonnelRows(config)) as { memberId?: unknown; workflowId?: unknown }[];
  const mine = rows.filter(r => r && r.memberId === memberId);
  return mine.length === 1 && typeof mine[0].workflowId === "string" && grants.includes(mine[0].workflowId);
}
