/** Selbstverbesserung (`Agent - Coach`): Vertrag der Improvement API und Texte. Ohne Imports, damit mit node --experimental-strip-types testbar. */
export type ImproveInterval = "daily" | "several" | "weekly" | "biweekly" | "monthly";
export type FindingStatus = "open" | "done" | "rejected" | "resolved";
export type ToolGroup = "Tools" | "Skills" | "Stakeholder" | "Experts";
export type Finding = { id: number; lever: string; memberId: number | null; agentName: string | null; title: string; text: string; suggestion: string; evidence: string; tool: string | null; toolGroup: ToolGroup | null; status: FindingStatus; openedAt: string; closedAt: string | null; closedBy: string | null };
export type ImproveRun = { id: number; trigger: "schedule" | "manual"; status: "running" | "done" | "failed"; startedAt: string; checked: string[]; findings: number; calls: number; costUsd: number; note: string };
export type ImproveSettings = { enabled: boolean; interval: ImproveInterval; monthlyCapUsd: number };
/** Beobachtung eines Menschen zu einem KI-Mitarbeiter; `readAt` leer = wartet auf die nächste Prüfung. */
export type ImproveNote = { id: number; text: string; createdAt: string; createdBy: string; readAt: string | null; finding: boolean };
/** `notes` ist null, solange n8n noch keine Beobachtungen kennt; dann zeigt das Portal kein Eingabefeld. */
export type MemberImprovement = { enabled: boolean; lastChecked: string | null; nextAt: string | null; findings: Finding[]; notes: ImproveNote[] | null };
export type ImproveState = MemberImprovement & ImproveSettings & { revision: number; enabledAt: string | null; spentUsd: number; running: boolean; measuredRuns: number; digest: { at: string; count: number } | null; runs: ImproveRun[] };

export const INTERVALS: readonly { id: ImproveInterval; label: string }[] = [
  { id: "daily", label: "Täglich" }, { id: "several", label: "Mehrmals pro Woche" }, { id: "weekly", label: "Wöchentlich" }, { id: "biweekly", label: "Alle zwei Wochen" }, { id: "monthly", label: "Monatlich" }];
export const LEVER_LABELS: Record<string, string> = { check: "Prüfung", unfinished: "Nicht erledigt", claimed: "Nicht belegt", equipment: "Ausstattung", cost: "Kosten und Umwege", rounds: "Runden im Chat", tools: "Werkzeugfehler", behavior: "Arbeitsweise" };
export const STATUS_LABELS: Record<FindingStatus, string> = { open: "Offen", done: "Erledigt", rejected: "Abgelehnt", resolved: "Von selbst behoben" };
export const MAX_CAP_USD = 1000, MAX_NOTE = 300;

const obj = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== "object" || Array.isArray(v)) throw Error("Ungültige Antwort."); return v as Record<string, unknown>; };
const text = (v: unknown, max: number): string => { if (typeof v !== "string" || v.length > max) throw Error("Ungültiger Text."); return v; };
const time = (v: unknown): string => { if (typeof v !== "string" || v.length > 40 || !Number.isFinite(Date.parse(v))) throw Error("Ungültige Zeit."); return new Date(v).toISOString(); };
const count = (v: unknown): number => { if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0) throw Error("Ungültige Zahl."); return v; };
const money = (v: unknown): number => { if (typeof v !== "number" || !Number.isFinite(v) || v < 0) throw Error("Ungültiger Betrag."); return v; };
const flag = (v: unknown): boolean => { if (typeof v !== "boolean") throw Error("Ungültiger Schalter."); return v; };
const optional = <T,>(v: unknown, read: (x: unknown) => T): T | null => v === null || v === undefined ? null : read(v);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T => { if (!list.includes(v as T)) throw Error("Ungültiger Wert."); return v as T; };
const many = <T,>(v: unknown, max: number, read: (x: unknown) => T): T[] => { if (!Array.isArray(v) || v.length > max) throw Error("Ungültige Liste."); return v.map(read); };

function finding(v: unknown): Finding {
  const f = obj(v);
  return { id: count(f.id), lever: text(f.lever, 40), memberId: optional(f.memberId, count), agentName: optional(f.agentName, x => text(x, 200)), title: text(f.title, 200), text: text(f.text, 1000), suggestion: text(f.suggestion, 600), evidence: text(f.evidence, 600),
    tool: optional(f.tool, x => text(x, 128)), toolGroup: optional(f.toolGroup, x => oneOf(x, ["Tools", "Skills", "Stakeholder", "Experts"] as const)), status: oneOf(f.status, ["open", "done", "rejected", "resolved"] as const), openedAt: time(f.openedAt), closedAt: optional(f.closedAt, time), closedBy: optional(f.closedBy, x => text(x, 200)) };
}
const run = (v: unknown): ImproveRun => {
  const r = obj(v);
  return { id: count(r.id), trigger: oneOf(r.trigger, ["schedule", "manual"] as const), status: oneOf(r.status, ["running", "done", "failed"] as const), startedAt: time(r.startedAt), checked: many(r.checked, 1000, x => text(x, 200)), findings: count(r.findings), calls: count(r.calls), costUsd: money(r.costUsd), note: text(r.note, 600) };
};
const note = (v: unknown): ImproveNote => { const n = obj(v); return { id: count(n.id), text: text(n.text, MAX_NOTE), createdAt: time(n.createdAt), createdBy: text(n.createdBy, 200), readAt: optional(n.readAt, time), finding: flag(n.finding) }; };
export function parseMemberImprovement(value: unknown): MemberImprovement {
  const v = obj(value); if (v.version !== 1) throw Error("Unbekannte Fassung.");
  return { enabled: flag(v.enabled), lastChecked: optional(v.lastChecked, time), nextAt: optional(v.nextAt, time), findings: many(v.findings, 100, finding), notes: optional(v.notes, x => many(x, 50, note)) };
}
export function parseImproveState(value: unknown): ImproveState {
  const v = obj(value), digest = optional(v.digest, obj);
  return { ...parseMemberImprovement(v), interval: oneOf(v.interval, INTERVALS.map(i => i.id)), monthlyCapUsd: money(v.monthlyCapUsd), revision: count(v.revision), enabledAt: optional(v.enabledAt, time), spentUsd: money(v.spentUsd), running: flag(v.running), measuredRuns: count(v.measuredRuns),
    digest: digest && { at: time(digest.at), count: count(digest.count) }, runs: many(v.runs, 50, run) };
}

export const validCap = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= MAX_CAP_USD && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;
/** „0,50“ oder „0.5“ → 0.5; sonst null. */
export function readCap(input: string): number | null {
  const s = input.trim().replace(/^\$\s*/, "").replace(",", ".");
  return /^\d{1,4}(\.\d{1,2})?$/.test(s) && validCap(Number(s)) ? Number(s) : null;
}
/** Text einer Beobachtung, Leerraum zusammengefasst; null, wenn leer, zu lang oder mit Steuerzeichen. */
export function readNote(v: unknown): string | null {
  const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  return t && t.length <= MAX_NOTE && !/[\u0000-\u001f\u007f]/.test(t) ? t : null;
}
export type ImproveRequest = ({ action: "save"; expectedRevision: number } & ImproveSettings) | { action: "decide"; id: number; decision: "done" | "rejected"; memberId?: number } | { action: "note"; memberId: number; text: string } | { action: "removeNote"; memberId: number; id: number } | { action: "run" } | { action: "seen" };
/** Eingabe aus dem Browser: genau die Felder der Aktion, sonst Ablehnung. */
export function readImproveRequest(value: unknown): ImproveRequest {
  const v = obj(value), keys = Object.keys(v).sort().join();
  if (v.action === "save" && keys === "action,enabled,expectedRevision,interval,monthlyCapUsd" && validCap(v.monthlyCapUsd)) return { action: "save", enabled: flag(v.enabled), interval: oneOf(v.interval, INTERVALS.map(i => i.id)), monthlyCapUsd: v.monthlyCapUsd, expectedRevision: count(v.expectedRevision) };
  if (v.action === "decide" && ["action,decision,id", "action,decision,id,memberId"].includes(keys)) return { action: "decide", id: count(v.id), decision: oneOf(v.decision, ["done", "rejected"] as const), ...(v.memberId === undefined ? {} : { memberId: count(v.memberId) }) };
  if (v.action === "note" && keys === "action,memberId,text") { const t = readNote(v.text); if (t) return { action: "note", memberId: count(v.memberId), text: t }; }
  if (v.action === "removeNote" && keys === "action,id,memberId") return { action: "removeNote", id: count(v.id), memberId: count(v.memberId) };
  if ((v.action === "run" || v.action === "seen") && keys === "action") return { action: v.action };
  throw Error("Ungültige Anfrage.");
}

/** US-Dollar wie auf der Rechnung des Anbieters; unter einem US-Cent in Cent, damit kleine Beträge nicht als 0 erscheinen. */
export function formatCost(usd: number): string {
  if (usd === 0) return "0 Cent";
  if (usd < 0.01) return (usd * 100).toLocaleString("de-DE", { maximumFractionDigits: 2, minimumFractionDigits: 2 }) + " Cent";
  return "$" + usd.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export const capPercent = (spent: number, cap: number) => cap > 0 ? Math.min(100, Math.floor(spent / cap * 100)) : 100;

/** Höchstens eine gesammelte Nachricht; ob eine fällig ist, entscheidet n8n (`digest`). */
export function improvementNotice(state: Pick<ImproveState, "enabled" | "digest">): { id: string; kind: "improvement"; label: string; title: string; context: string; href: string; at: string | null }[] {
  if (!state.enabled || !state.digest || state.digest.count < 1) return [];
  const n = state.digest.count;
  return [{ id: "improvement:" + state.digest.at.slice(0, 16), kind: "improvement", label: "Selbstverbesserung", title: n === 1 ? "1 Hinweis zur Verbesserung" : n + " Hinweise zur Verbesserung", context: "Der Agenten-Coach hat etwas gefunden. Du entscheidest, was davon umgesetzt wird.", href: "/dashboard/workforce#selbstverbesserung", at: state.digest.at }];
}
