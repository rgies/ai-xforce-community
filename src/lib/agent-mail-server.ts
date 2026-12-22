import { readWorkforceConfig } from "@/lib/workforce-config";
import { parseAgentMailStatus, parseMailAccounts, type AccountRequest, type AgentMailSet, type AgentMailStatus, type AgentMailTest, type MailAccount } from "@/lib/agent-mail";

export class AgentMailError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Ruft die n8n-Fassade `email-settings-api` auf (Pfad neben dem Verzeichnis-Webhook). Passwörter werden nie protokolliert. */
export async function callAgentMail(req: { action: "list" } | (AgentMailTest & { to: string }) | AgentMailSet): Promise<{ status: AgentMailStatus | null; message?: string; ok?: boolean }> {
  const config = readWorkforceConfig();
  if (!config) throw new AgentMailError(503, "AI-Workforce nicht verbunden.");
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new AgentMailError(409, "Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/email-settings";
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(req), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(45000) });
  } catch {
    throw new AgentMailError(502, req.action === "set" ? "Speichern in n8n nicht bestätigt. Stand prüfen und nicht blind wiederholen." : "E-Mail-Einstellungen in n8n nicht erreichbar.");
  }
  const value: unknown = await response.json().catch(() => null);
  const v = value && typeof value === "object" ? value as { version?: unknown; error?: unknown; message?: unknown } : null;
  if (!response.ok) {
    if (response.status === 404) throw new AgentMailError(404, "Die E-Mail-Einstellungen sind in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).");
    if (v?.version === 1 && typeof v.error === "string" && [400, 409, 422, 502].includes(response.status)) throw new AgentMailError(response.status, v.error.slice(0, 300));
    throw new AgentMailError(502, req.action === "set" ? "Speichern in n8n nicht bestätigt. Stand prüfen und nicht blind wiederholen." : "E-Mail-Einstellungen in n8n nicht verfügbar.");
  }
  if (req.action === "test") return { status: null, ok: (value as { ok?: unknown })?.ok !== false, message: typeof v?.message === "string" ? v.message.slice(0, 300) : "Testmail über n8n gesendet." };
  const status = parseAgentMailStatus(value);
  if (!status) throw new AgentMailError(502, "Ungültige Antwort der Workforce.");
  return { status };
}

/** Ruft die n8n-Fassade `email-accounts-api` auf (Modus 4). */
export async function callMailAccounts(req: { action: "list" } | AccountRequest): Promise<{ accounts: MailAccount[]; message?: string }> {
  const config = readWorkforceConfig();
  if (!config) throw new AgentMailError(503, "AI-Workforce nicht verbunden.");
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new AgentMailError(409, "Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/email-accounts";
  let response: Response;
  try {
    response = await fetch(url, { method: "POST", headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(req), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(80000) });
  } catch {
    throw new AgentMailError(502, req.action === "list" ? "Postfächer in n8n nicht erreichbar." : "Speichern in n8n nicht bestätigt. Stand prüfen und nicht blind wiederholen.");
  }
  const value: unknown = await response.json().catch(() => null);
  const v = value && typeof value === "object" ? value as { version?: unknown; error?: unknown; message?: unknown } : null;
  if (!response.ok) {
    if (response.status === 404 && v?.version !== 1) throw new AgentMailError(404, "Postfächer je KI-Mitarbeiter sind in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).");
    if (v?.version === 1 && typeof v.error === "string" && [400, 404, 409, 422, 502].includes(response.status)) throw new AgentMailError(response.status, v.error.slice(0, 300));
    throw new AgentMailError(502, "Postfächer in n8n nicht verfügbar.");
  }
  const accounts = parseMailAccounts(value);
  if (!accounts) throw new AgentMailError(502, "Ungültige Antwort der Workforce.");
  return { accounts, ...(typeof v?.message === "string" && v.message ? { message: v.message.slice(0, 300) } : {}) };
}
