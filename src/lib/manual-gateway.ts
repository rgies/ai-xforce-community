import type { WorkforceConfig } from "@/lib/workforce-config";

// Systemhandbuch (n8n: 🔌 AI-XForce - Manual API). GET meldet die Fähigkeit, POST beantwortet eine Frage.
export const maxManualQuestionLength = 1000;

export class ManualGatewayError extends Error {
  constructor(message: string) { super(message); this.name = "ManualGatewayError"; }
}

export type ManualAnswer = { answer: string; sources: string[] };

export function validManualQuestion(question: unknown): question is string {
  return typeof question === "string" && question.length <= maxManualQuestionLength && question.trim().length > 0;
}

function manualUrl(config: WorkforceConfig): URL {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new ManualGatewayError("Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/manual";
  return url;
}

const headers = (config: WorkforceConfig, body: boolean) => ({
  "X-Internal-Token": config.headerToken, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}),
});

// Fehlt das Signal (404, Fehler, falsches Format), blendet das Portal den Hilfe-Dialog aus.
export async function manualAvailable(config: WorkforceConfig): Promise<boolean> {
  try {
    const response = await fetch(manualUrl(config), { method: "GET", headers: headers(config, false), signal: AbortSignal.timeout(4000), cache: "no-store", redirect: "error" });
    if (!response.ok) return false;
    const data = await response.json() as { version?: unknown; manualVersion?: unknown };
    return data?.version === 1 && data.manualVersion === 1;
  } catch { return false; }
}

// portalGuide: Bedienleitfaden des Portals; das Handbuch antwortet damit für Menschen im Portal statt für Agenten.
export async function askManual(config: WorkforceConfig, question: string, portalGuide: string): Promise<ManualAnswer> {
  if (!validManualQuestion(question)) throw new ManualGatewayError("Ungültige Frage.");
  let response: Response;
  try {
    response = await fetch(manualUrl(config), {
      method: "POST", headers: headers(config, true), body: JSON.stringify({ question: question.trim(), audience: "portal", portalGuide }),
      signal: AbortSignal.timeout(90000), cache: "no-store", redirect: "error",
    });
  } catch (error) {
    if (error instanceof ManualGatewayError) throw error;
    throw new ManualGatewayError("Das Systemhandbuch hat nicht rechtzeitig geantwortet.");
  }
  if (!response.ok) throw new ManualGatewayError(response.status === 404
    ? "Das Systemhandbuch ist in dieser Installation nicht eingerichtet."
    : "Das Systemhandbuch meldet HTTP " + response.status + ".");
  let data: unknown;
  try { data = await response.json(); } catch { throw new ManualGatewayError("Ungültige Antwort des Systemhandbuchs."); }
  const result = (data && typeof data === "object" ? data : {}) as { version?: unknown; answer?: unknown; sources?: unknown };
  if (result.version !== 1 || typeof result.answer !== "string" || !result.answer.trim() || result.answer.length > 20000)
    throw new ManualGatewayError("Ungültige Antwort des Systemhandbuchs.");
  const sources = Array.isArray(result.sources) ? result.sources.filter((s): s is string => typeof s === "string" && s.length <= 200).slice(0, 10) : [];
  return { answer: result.answer, sources };
}
