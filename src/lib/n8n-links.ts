/** Browser editor URL only: no API request, credentials or automatic redirects. */
export function normalizeN8nBaseUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 512 || /[\\\s]/.test(value.trim())) {
    throw new Error("Ungültige n8n-Basis-URL.");
  }
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("Ungültige n8n-Basis-URL."); }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password ||
      url.search || url.hash || /\/webhook(?:-test)?(?:\/|$)/.test(url.pathname)) {
    throw new Error("Bitte die n8n-Basis-URL ohne Webhook-Pfad, Zugangsdaten oder Parameter angeben.");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

export function safeN8nMainUrl(value: unknown): string {
  try { return value ? normalizeN8nBaseUrl(value) : ""; } catch { return ""; }
}

export function workflowEditorUrl(mainUrl: unknown, workflowId: unknown): string | null {
  const base = safeN8nMainUrl(mainUrl);
  if (!base || typeof workflowId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(workflowId)) return null;
  return base + "/workflow/" + workflowId;
}

export function executionEditorUrl(mainUrl: unknown, workflowId: unknown, executionId: unknown): string | null {
  const workflow = workflowEditorUrl(mainUrl, workflowId);
  if (!workflow || typeof executionId !== "string" || !/^\d{1,30}$/.test(executionId)) return null;
  return workflow + "/executions/" + executionId;
}
