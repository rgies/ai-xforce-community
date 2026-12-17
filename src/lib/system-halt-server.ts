import { readWorkforceConfig } from "@/lib/workforce-config";
import { parseSystemHaltStatus, type SystemHaltStatus } from "@/lib/system-halt";

const STATUS_TTL_MS = 15_000;
let cached: { at: number; status: SystemHaltStatus | null } | null = null;

/** Ruft die n8n-Fassade `system-halt-api` auf (gleiche Basis-URL wie das Verzeichnis). */
export async function callSystemHalt(body: Record<string, unknown>, timeoutMs: number): Promise<{ status: number; value: unknown }> {
  const config = readWorkforceConfig();
  if (!config) throw Error("AI-Workforce nicht verbunden.");
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw Error("Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/system-halt";
  const response = await fetch(url, {
    method: "POST", headers: { "X-Internal-Token": config.headerToken, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(timeoutMs),
  });
  return { status: response.status, value: await response.json().catch(() => null) };
}

/** Notaus-Zustand mit kurzem Zwischenspeicher; null, wenn unbekannt (Fassade fehlt oder n8n nicht erreichbar). */
export async function readSystemHalt(fresh = false): Promise<SystemHaltStatus | null> {
  if (!fresh && cached && Date.now() - cached.at < STATUS_TTL_MS) return cached.status;
  let status: SystemHaltStatus | null = null;
  try {
    const { status: code, value } = await callSystemHalt({ action: "status" }, 10_000);
    status = code === 200 ? parseSystemHaltStatus(value) : null;
  } catch { status = null; }
  cached = { at: Date.now(), status };
  return status;
}

export function rememberSystemHalt(status: SystemHaltStatus | null) { cached = { at: Date.now(), status }; }

/** Für Chat und andere Agentenaufrufe: nur ein bestätigter Notaus sperrt; Unbekannt lässt durch (n8n prüft selbst). */
export async function isSystemHalted(): Promise<boolean> { return (await readSystemHalt())?.halted === true; }
