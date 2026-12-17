/** Vertrag mit der n8n-Fassade `system-halt-api` (Notaus). Ohne Node-Abhängigkeiten, auch im Browser nutzbar. */
export type SystemHaltAction = "status" | "preview" | "halt" | "resume";
export type SystemHaltResult = {
  action?: "halt" | "resume"; paused?: number; failedPause?: string[]; stopped?: number; failedStop?: number;
  restored?: number; failedRestore?: string[];
};
export type SystemHaltStatus = { halted: boolean; changedAt: string | null; changedBy: string | null; reason: string; result: SystemHaltResult };
export type SystemHaltPreview = { workflows: string[]; running: number | null; unknownVersion: number };

export const MAX_HALT_REASON = 300;
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number) => typeof v === "string" ? v.slice(0, max) : "";
const names = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").map(x => x.slice(0, 200)).slice(0, 500) : [];
const count = (v: unknown) => typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : undefined;

/** Portal-Anfrage: nur Aktion und Grund; die auslösende Person setzt der Server aus der Sitzung. */
export function parseSystemHaltRequest(v: unknown): { action: Exclude<SystemHaltAction, "status">; reason: string } | null {
  if (!isRecord(v) || !["preview", "halt", "resume"].includes(String(v.action))) return null;
  const reason = typeof v.reason === "string" ? v.reason.trim() : "";
  if (reason.length > MAX_HALT_REASON || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(reason)) return null;
  return { action: v.action as Exclude<SystemHaltAction, "status">, reason: v.action === "halt" ? reason : "" };
}

export function parseSystemHaltStatus(v: unknown): SystemHaltStatus | null {
  if (!isRecord(v) || v.version !== 1 || typeof v.halted !== "boolean") return null;
  const r = isRecord(v.result) ? v.result : {};
  const result: SystemHaltResult = {};
  if (r.action === "halt" || r.action === "resume") result.action = r.action;
  for (const key of ["paused", "stopped", "failedStop", "restored"] as const) { const n = count(r[key]); if (n !== undefined) result[key] = n; }
  if (Array.isArray(r.failedPause)) result.failedPause = names(r.failedPause);
  if (Array.isArray(r.failedRestore)) result.failedRestore = names(r.failedRestore);
  const changedAt = typeof v.changedAt === "string" && !Number.isNaN(Date.parse(v.changedAt)) ? v.changedAt : null;
  return { halted: v.halted, changedAt, changedBy: text(v.changedBy, 120) || null, reason: text(v.reason, MAX_HALT_REASON), result };
}

export function parseSystemHaltPreview(v: unknown): SystemHaltPreview | null {
  if (!isRecord(v) || v.version !== 1 || !isRecord(v.preview) || !Array.isArray(v.preview.workflows)) return null;
  const p = v.preview;
  return { workflows: names(p.workflows), running: count(p.running) ?? null, unknownVersion: count(p.unknownVersion) ?? 0 };
}
