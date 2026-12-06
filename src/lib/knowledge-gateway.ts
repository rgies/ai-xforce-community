import type { WorkforceConfig } from "@/lib/workforce-config";

export class KnowledgeGatewayError extends Error {
  constructor(message: string) { super(message); this.name = "KnowledgeGatewayError"; }
}

export function validKnowledgeQuestion(question: unknown): question is string {
  return typeof question === "string" && question.length <= 8000 && question.trim().length > 0;
}

export async function askCompanyBrain(config: WorkforceConfig, question: string): Promise<string> {
  if (!validKnowledgeQuestion(question)) throw new KnowledgeGatewayError("Ungültige Frage.");
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new KnowledgeGatewayError("Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/knowledge";
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ question: question.trim() }),
      signal: AbortSignal.timeout(180000), cache: "no-store", redirect: "error",
    });
  } catch {
    throw new KnowledgeGatewayError("Die Wissensabfrage konnte nicht bestätigt werden. Bitte nicht automatisch erneut senden.");
  }
  if (!response.ok) {
    throw new KnowledgeGatewayError(response.status === 404
      ? "Die Company-Brain-Schnittstelle ist noch nicht eingerichtet oder aktiv."
      : "Die Company-Brain-Schnittstelle meldet HTTP " + response.status + ".");
  }
  let data: unknown;
  try { data = await response.json(); } catch { throw new KnowledgeGatewayError("Ungültige Antwort des Company Brain."); }
  if (!data || typeof data !== "object") throw new KnowledgeGatewayError("Ungültige Antwort des Company Brain.");
  const result = data as { version?: unknown; answer?: unknown };
  if (result.version !== 1 || typeof result.answer !== "string" || !result.answer.trim() || result.answer.length > 100000)
    throw new KnowledgeGatewayError("Ungültige Antwort des Company Brain.");
  return result.answer;
}
