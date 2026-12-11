/**
 * Freigaben und Nachrichtenzentrale: reine Regeln ohne Imports (testbar mit node --experimental-strip-types).
 * Fachlich führend ist die Approvals API in n8n (Pfad `approvals`). Das Portal leitet Betrachter und
 * Handelnden nur aus der verifizierten Sitzung ab, prüft Eingaben streng und projiziert jede Freigabe
 * auf das, was der Browser braucht.
 */
export type ApprovalRole = "admin" | "operator" | "member";
export type ApprovalStatus = "pending" | "expired" | "approved" | "executing" | "executed" | "failed" | "rejected" | "changes_requested";
export type ApprovalEffect = "read" | "internal" | "external";
export type Approval = {
  id: number; status: ApprovalStatus; tool: string; effect: ApprovalEffect; args: Record<string, unknown>;
  agentName: string; level: number | null; taskId: number | null; initiatorName: string | null;
  requestedByMe: boolean; forMe: boolean; canDecide: boolean; decidedByName: string | null; note: string | null;
  result: unknown; createdAt: string | null; decidedAt: string | null; executedAt: string | null; expiresAt: string | null;
};
export type ApprovalDecision = { id: number; decision: "approve" | "reject"; note: string };
export type InboxMessage = { id: string; kind: "approval" | "sprint"; label: string; title: string; context: string; href: string; at: string | null };

const PERSON_ID = /^portal:[a-f0-9]{40}$/;
const STATUSES: readonly ApprovalStatus[] = ["pending", "expired", "approved", "executing", "executed", "failed", "rejected", "changes_requested"];
const EFFECTS: readonly ApprovalEffect[] = ["read", "internal", "external"];
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const text = (v: unknown, max: number): string | null => typeof v === "string" && v.trim() && v.length <= max && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v) ? v.trim() : null;
const time = (v: unknown): string | null => typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v)) ? new Date(v).toISOString() : null;

/** Portalrolle → Rolle der Approvals API. Administrator und Systembetreuer sehen und entscheiden alles Offene. */
export function approvalRole(role: string | null | undefined): ApprovalRole {
  const roles = String(role ?? "user").split(",").map(v => v.trim());
  return roles.includes("admin") ? "admin" : roles.includes("operator") ? "operator" : "member";
}
export function approvalViewer(personId: string, role: string | null | undefined): { personId: string; role: ApprovalRole } {
  if (!PERSON_ID.test(personId)) throw Error("Ungültige Person.");
  return { personId, role: approvalRole(role) };
}
export const APPROVAL_ID = /^[1-9]\d{0,14}$/;

/** Eingabe aus dem Browser: nur Nummer, Entscheidung und Hinweis. Identität kommt nie vom Browser. */
export function parseApprovalDecision(input: unknown): ApprovalDecision | string {
  const v = obj(input);
  if (Object.keys(v).some(k => !["id", "decision", "note"].includes(k))) return "Ungültige Anfrage.";
  if (!Number.isSafeInteger(v.id) || (v.id as number) < 1) return "Ungültige Freigabe.";
  if (v.decision !== "approve" && v.decision !== "reject") return "Ungültige Entscheidung.";
  const note = v.note ?? "";
  if (typeof note !== "string" || note.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(note)) return "Ungültiger Hinweis.";
  return { id: v.id as number, decision: v.decision, note: note.trim() };
}

/** Eine Freigabe aus der Antwort der Approvals API; null, wenn sie nicht zum Vertrag passt. */
export function parseApproval(raw: unknown): Approval | null {
  const r = obj(raw), tool = text(r.tool, 128), agentName = text(r.agentName, 120);
  if (!Number.isSafeInteger(r.id) || (r.id as number) < 1 || !STATUSES.includes(r.status as ApprovalStatus) || !EFFECTS.includes(r.effect as ApprovalEffect) ||
      !tool || !/^[A-Za-z0-9_-]+$/.test(tool) || !agentName) return null;
  const level = Number.isInteger(r.level) && (r.level as number) >= 1 && (r.level as number) <= 5 ? r.level as number : null;
  const pending = r.status === "pending";
  return {
    id: r.id as number, status: r.status as ApprovalStatus, tool, effect: r.effect as ApprovalEffect, args: obj(r.args), agentName, level,
    taskId: Number.isSafeInteger(r.taskId) && (r.taskId as number) > 0 ? r.taskId as number : null,
    initiatorName: text(r.initiatorName, 120), requestedByMe: r.requestedByMe === true,
    // Entscheiden und „für mich“ gibt es nur bei offenen Freigaben, auch wenn die Fassade mehr meldet.
    forMe: pending && r.forMe === true, canDecide: pending && r.canDecide === true,
    decidedByName: text(r.decidedByName, 120), note: text(r.note, 2000), result: r.result ?? null,
    createdAt: time(r.createdAt), decidedAt: time(r.decidedAt), executedAt: time(r.executedAt), expiresAt: time(r.expiresAt),
  };
}
export function parseApprovalList(value: unknown): Approval[] {
  const v = obj(value);
  if (v.version !== 1 || !Array.isArray(v.approvals) || v.approvals.length > 2000) throw Error("Ungültige Freigabeliste.");
  return v.approvals.flatMap(raw => { const a = parseApproval(raw); return a ? [a] : []; });
}
export function parseApprovalDetail(value: unknown, id: number): Approval {
  const v = obj(value), a = v.version === 1 ? parseApproval(v.approval) : null;
  if (!a || a.id !== id) throw Error("Ungültige Freigabe.");
  return a;
}
/** Antwort auf eine Entscheidung: Nummer und neuer Stand müssen zur Anfrage passen. */
export function parseDecisionResult(value: unknown, id: number): { id: number; status: ApprovalStatus; result: unknown } {
  const v = obj(value);
  if (v.version !== 1 || v.id !== id || !STATUSES.includes(v.status as ApprovalStatus)) throw Error("Ungültige Antwort.");
  return { id, status: v.status as ApprovalStatus, result: v.result ?? null };
}

// ---------- Darstellung ----------
export const toolLabel = (tool: string) => tool.replace(/_/g, " ");
export const effectLabel: Record<ApprovalEffect, string> = { read: "Lesen", internal: "Interne Wirkung", external: "Außenwirkung" };
export const levelName: Record<number, string> = { 1: "Beobachten", 2: "Vorbereiten", 3: "Ausführen mit Freigabe", 4: "Freigabe bei Außenwirkung", 5: "Vollautonom" };
export const statusLabel: Record<ApprovalStatus, string> = {
  pending: "Wartet auf Entscheidung", expired: "Abgelaufen", approved: "Freigegeben", executing: "Wird ausgeführt",
  executed: "Ausgeführt", failed: "Ausführung fehlgeschlagen", rejected: "Abgelehnt", changes_requested: "Änderung verlangt",
};
/** Warum braucht diese Aktion eine Freigabe? */
export function approvalReason(a: Pick<Approval, "level" | "effect">): string {
  const why = a.effect === "external" ? "nach außen nur mit Freigabe" : a.effect === "internal" ? "interne Änderungen nur mit Freigabe" : "nur mit Freigabe";
  return a.level ? "Stufe " + a.level + " (" + levelName[a.level] + ") · " + why : why;
}
export const approvalTitle = (a: Pick<Approval, "agentName" | "tool">) => a.agentName + " möchte „" + toolLabel(a.tool) + "“ ausführen";

/**
 * Angaben für die Anzeige entpacken: Manche Werkzeuge reichen ihre Parameter als JSON-Zeichenkette durch
 * (z. B. `payload`). Solche Zeichenketten werden wie Objekte behandelt, damit die einzelnen Felder lesbar sind.
 */
function unwrap(v: unknown, depth: number): unknown {
  if (typeof v === "string" && depth < 4) {
    const t = v.trim();
    if ((t.startsWith("{") && t.endsWith("}")) || (t.startsWith("[") && t.endsWith("]"))) { try { return unwrap(JSON.parse(t), depth + 1); } catch { /* bleibt Text */ } }
    return v;
  }
  if (Array.isArray(v) && depth < 4) return v.map(x => unwrap(x, depth + 1));
  if (v && typeof v === "object" && depth < 4) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unwrap(x, depth + 1)]));
  return v;
}
const empty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length) || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length);
function leaves(v: unknown, path: string[], out: { key: string; name: string; value: string }[]) {
  if (empty(v)) return;
  if (v && typeof v === "object" && !Array.isArray(v) && path.length < 4) { for (const k of Object.keys(v)) leaves((v as Record<string, unknown>)[k], [...path, k], out); return; }
  const value = typeof v === "string" ? v : Array.isArray(v) && v.every(x => typeof x === "string" || typeof x === "number") ? v.join(", ") : JSON.stringify(v, null, 1) ?? "";
  out.push({ key: path.join(" › "), name: path[path.length - 1] ?? "", value });
}
/**
 * Parameter lesbar: ein Eintrag je ausgefülltem Feld, verschachtelte Felder mit ihrem Pfad, kurze Angaben zuerst.
 * Werte werden nicht gekürzt; leere Felder stehen nur in den technischen Details.
 */
export function argEntries(args: Record<string, unknown>): { key: string; value: string; long: boolean }[] {
  const out: { key: string; name: string; value: string }[] = [];
  leaves(unwrap(args, 0), [], out);
  return out.map(e => ({ key: e.key, value: e.value, long: e.value.length > 80 || e.value.includes("\n") }))
    .sort((a, b) => Number(a.long) - Number(b.long) || a.key.localeCompare(b.key));
}
/** Kurzer Anhaltspunkt für die Liste, damit sich gleichartige Freigaben unterscheiden lassen. Der volle Text steht in der Freigabe. */
export function argPreview(args: Record<string, unknown>): string {
  const out: { key: string; name: string; value: string }[] = [];
  leaves(unwrap(args, 0), [], out);
  const texts = out.filter(e => e.value.trim()).sort((a, b) => a.key.localeCompare(b.key));
  const pick = ["title", "subject", "name", "titel", "betreff"].map(n => texts.find(e => e.name.toLowerCase() === n)).find(Boolean)
    ?? texts.find(e => e.value.length > 40) ?? texts.find(e => !["tool", "mode", "action"].includes(e.name)) ?? texts[0];
  if (!pick) return "";
  const value = pick.value.replace(/\s+/g, " ").trim();
  return value.length > 160 ? value.slice(0, 159) + "…" : value;
}

// ---------- Nachrichtenzentrale ----------
/** Browser-Ereignis: Nachrichten neu zählen (nach einer Chat-Antwort oder einer eigenen Entscheidung). */
export const INBOX_EVENT = "xforce:inbox";
/** Eine Nachricht je Freigabe, die auf genau diesen Benutzer wartet. */
export function approvalMessages(list: readonly Approval[]): InboxMessage[] {
  return list.filter(a => a.forMe && a.canDecide).map(a => ({
    id: "approval:" + a.id, kind: "approval" as const, label: "Freigabe", title: approvalTitle(a),
    context: [argPreview(a.args) && "„" + argPreview(a.args) + "“", effectLabel[a.effect], a.initiatorName && "ausgelöst von " + a.initiatorName].filter(Boolean).join(" · "),
    href: "/dashboard/inbox/approvals/" + a.id, at: a.createdAt,
  }));
}
/** Eine Nachricht je Team-Sprint, der auf eine Entscheidung dieses Benutzers wartet. */
export function sprintMessages(rows: readonly { orderId: string; title: string; updatedAt: string; context: string }[]): InboxMessage[] {
  return rows.map(r => ({
    id: "sprint:" + r.orderId, kind: "sprint" as const, label: "Team-Sprint", title: r.title,
    context: r.context, href: "/dashboard/tasks/sprints/" + r.orderId, at: time(r.updatedAt),
  }));
}
/** Neueste zuerst; Nachrichten ohne Zeit ans Ende. */
export const sortInbox = (messages: readonly InboxMessage[]) =>
  [...messages].sort((a, b) => (b.at ? Date.parse(b.at) : 0) - (a.at ? Date.parse(a.at) : 0) || a.id.localeCompare(b.id));
