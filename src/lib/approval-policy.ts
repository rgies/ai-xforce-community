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
  /** Verständliche Beschreibung, die das Werkzeug selbst deklariert; null, wenn es keine hat. */
  display: ApprovalDisplay | null;
  /** Herkunft der Anfrage, nur für die auslösende Person: Portal-Sitzung des Gesprächs, KI-Mitarbeiter, Team. */
  origin: ApprovalOrigin | null;
  /** Antwort des KI-Mitarbeiters, der nach der Entscheidung weitergearbeitet hat (n8n `Autonomy - Continue`); nur für die auslösende Person. */
  followup: ApprovalFollowup | null;
};
export type ApprovalFollowup = { status: "running" | "done" | "failed"; reply: string | null };
export type ApprovalOrigin = { session: string | null; agentId: string; teamId: string };
/** Vom Werkzeug deklarierte Anzeige (siehe n8n/README, „Tools and the Autonomy Gate“). */
export type DisplayField = { label: string; path: string; kind?: "member" | "date" | "html"; map?: Record<string, string> };
export type ApprovalDisplay = { version: 1; action: string | { path: string; map: Record<string, string>; default: string }; fields: DisplayField[] };
export type ApprovalDecision = { id: number; decision: "approve" | "reject"; note: string };
export type InboxMessage = { id: string; kind: "approval" | "sprint" | "task" | "direct" | "reminder" | "usage" | "improvement"; label: string; title: string; context: string; href: string; at: string | null };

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
    display: parseDisplay(r.display),
    origin: r.requestedByMe === true ? parseOrigin(r.origin) : null,
    followup: r.requestedByMe === true ? parseFollowup(r.followup) : null,
  };
}
function parseFollowup(raw: unknown): ApprovalFollowup | null {
  const f = obj(raw);
  if (!["running", "done", "failed"].includes(f.status as string)) return null;
  return { status: f.status as ApprovalFollowup["status"], reply: f.status === "done" ? text(f.reply, 8000) : null };
}
/** Antwort des KI-Mitarbeiters nach der Entscheidung als zweite Nachricht im Ursprungsgespräch; null, solange keine vorliegt. */
export function approvalFollowupText(a: Approval): string | null {
  return a.followup?.status === "done" ? a.followup.reply : null;
}
const ID = /^[A-Za-z0-9_-]{1,80}$/;
function parseOrigin(raw: unknown): ApprovalOrigin | null {
  const o = obj(raw);
  if (typeof o.agentId !== "string" || !ID.test(o.agentId)) return null;
  return { session: typeof o.session === "string" && /^[0-9a-f]{40}$/.test(o.session) ? o.session : null,
    agentId: o.agentId, teamId: typeof o.teamId === "string" && ID.test(o.teamId) ? o.teamId : "global" };
}

/**
 * Nachricht für das Ursprungsgespräch, sobald eine Freigabe abgeschlossen ist (ausgeführt, fehlgeschlagen, abgelehnt,
 * abgelaufen). Ohne Modellaufruf; „Wird ausgeführt“ meldet nichts, weil der Ausgang noch unklar ist.
 */
export function approvalOutcomeText(a: Approval): string | null {
  const what = displayAction(a) ?? "„" + toolLabel(a.tool) + "“ ausführen";
  const hint = approvalPreview(a);
  const subject = what + (hint ? " – " + hint : "");
  const link = "[Freigabe Nr. " + a.id + "](/dashboard/inbox/approvals/" + a.id + ")", task = createdTaskId(a);
  const open = task ? " · [Aufgabe öffnen](/dashboard/tasks?task=" + task + ")" : "";
  if (isTaskProposal(a)) {
    const title = hint || "Aufgabe", first = Array.isArray(a.result) ? a.result[0] : a.result;
    if (a.status === "executed" && obj(first).ok === false) return "**Aufgabe nicht angelegt:** " + title + " · Fehler: " + failureMessage(first) + " · " + link;
    if (a.status === "executed") return "**Aufgabe angelegt:** " + title + open + " · " + link;
    if (a.status === "failed") return "**Aufgabe nicht angelegt:** " + title + " · Fehler: " + failureMessage(a.result) + " · " + link;
    if (a.status === "rejected") return "**Vorschlag abgelehnt:** " + title + (a.note ? " · Grund: " + a.note : "") + " · " + link;
    if (a.status === "expired") return "**Vorschlag abgelaufen:** " + title + " · " + link;
    return null;
  }
  switch (a.status) {
    case "executed": return "**Ausgeführt:** " + subject + open + " · " + link;
    case "failed": return "**Nicht ausgeführt:** " + subject + " · Fehler: " + failureMessage(a.result) + " · " + link;
    case "rejected": return "**Abgelehnt:** " + subject + " · nicht ausgeführt" + (a.note ? " · Grund: " + a.note : "") + " · " + link;
    case "expired": return "**Abgelaufen:** " + subject + " · nicht ausgeführt · " + link;
    default: return null;
  }
}
/** Nummer des Auftrags, den eine ausgeführte Freigabe von `Task_Create` angelegt hat; sonst null. */
export function createdTaskId(a: Pick<Approval, "tool" | "status" | "result">): number | null {
  if (a.tool !== "Task_Create" || a.status !== "executed") return null;
  const r = obj(Array.isArray(a.result) ? a.result[0] : a.result), id = obj(r.task).id;
  return r.ok === true && Number.isSafeInteger(id) && (id as number) > 0 ? id as number : null;
}
/** Fehlertext eines Ergebnisses für Menschen. */
export function failureMessage(v: unknown): string {
  if (typeof v === "string" && v.trim()) return v.trim().slice(0, 500);
  const o = obj(v);
  for (const k of ["error", "message", "reason"]) if (typeof o[k] === "string" && (o[k] as string).trim()) return (o[k] as string).trim().slice(0, 500);
  return "Die Aktion konnte nicht ausgeführt werden.";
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
export const effectLabel: Record<ApprovalEffect, string> = { read: "Lesen", internal: "Änderung im System", external: "Wirkung nach außen" };
export const levelName: Record<number, string> = { 1: "Beobachten", 2: "Vorbereiten", 3: "Ausführen mit Freigabe", 4: "Freigabe bei Außenwirkung", 5: "Vollautonom" };
export const statusLabel: Record<ApprovalStatus, string> = {
  pending: "Wartet auf Entscheidung", expired: "Abgelaufen", approved: "Freigegeben", executing: "Wird ausgeführt",
  executed: "Ausgeführt", failed: "Ausführung fehlgeschlagen", rejected: "Abgelehnt", changes_requested: "Änderung verlangt",
};
/** Auftragsvorschlag eines KI-Mitarbeiters: braucht auf jeder Autonomiestufe eine Zustimmung. Nur dieses Werkzeug, damit kein anderes eine Freigabe als Vorschlag ausgibt. */
export const isTaskProposal = (a: Pick<Approval, "tool" | "effect" | "args">): boolean => a.tool === "Task_Create" && a.effect === "internal" && a.args.mode === "propose";
/** Warum braucht diese Aktion eine Freigabe? Ein ganzer Satz für Menschen, die Stufe in Klammern. */
export function approvalReason(a: Pick<Approval, "agentName" | "level" | "effect" | "tool" | "args">): string {
  if (isTaskProposal(a)) return "Vorschlag von " + a.agentName + ". Die Aufgabe wird erst angelegt, wenn du sie annimmst. Ohne Zeitplan startest du sie danach unter Aufgaben.";
  const what = a.effect === "external" ? "Aktionen mit Wirkung nach außen" : a.effect === "internal" ? "Änderungen im System" : "diese Aktion";
  return a.agentName + " darf " + what + " nur mit Zustimmung ausführen" + (a.level ? " (Autonomiestufe " + a.level + " „" + levelName[a.level] + "“)." : ".");
}

// ---------- Vom Werkzeug deklarierte Anzeige ----------
// Feldnamen dürfen Bindestriche enthalten (z. B. `image-link`); Punkte trennen Ebenen.
const PATH = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){0,8}$/;
const label = (v: unknown, max: number) => typeof v === "string" && v.trim() && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v) ? v.trim() : null;
function valueMap(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const entries = Object.entries(v);
  if (entries.length > 60) return null;
  const out: Record<string, string> = {};
  for (const [k, x] of entries) { const t = label(x, 160); if (k.length > 80 || !t) return null; out[k] = t; }
  return out;
}
/** Streng prüfen: Eine fehlerhafte Beschreibung fällt ganz weg, dann zeigt die Seite die Angaben allgemein. */
export function parseDisplay(raw: unknown): ApprovalDisplay | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const d = raw as Record<string, unknown>;
  if (d.version !== 1 || !Array.isArray(d.fields) || d.fields.length > 40) return null;
  let action: ApprovalDisplay["action"] | null = label(d.action, 120);
  if (!action && d.action && typeof d.action === "object") {
    const a = d.action as Record<string, unknown>, map = valueMap(a.map), def = label(a.default, 120);
    action = typeof a.path === "string" && PATH.test(a.path) && map && def ? { path: a.path, map, default: def } : null;
  }
  if (!action) return null;
  const fields: DisplayField[] = [];
  for (const f of d.fields as unknown[]) {
    const x = f && typeof f === "object" && !Array.isArray(f) ? f as Record<string, unknown> : {};
    const l = label(x.label, 60);
    if (!l || typeof x.path !== "string" || !PATH.test(x.path) || (x.kind !== undefined && x.kind !== "member" && x.kind !== "date" && x.kind !== "html")) return null;
    const map = x.map === undefined ? undefined : valueMap(x.map);
    if (map === null) return null;
    fields.push({ label: l, path: x.path, ...(x.kind ? { kind: x.kind as "member" | "date" | "html" } : {}), ...(map ? { map } : {}) });
  }
  return { version: 1, action, fields };
}
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
/**
 * HTML (z. B. E-Mail-Text) als lesbarer Klartext: Tags entfernt, Absätze und Umbrüche erhalten, Links als „Text (URL)“.
 * Das Ergebnis wird als Text angezeigt, nie als HTML gerendert.
 */
export function htmlText(html: string): string {
  const entity = (m: string, e: string) => {
    if (Object.hasOwn(ENTITIES, e)) return ENTITIES[e];
    const n = /^#x[0-9a-f]+$/i.test(e) ? parseInt(e.slice(2), 16) : /^#\d+$/.test(e) ? Number(e.slice(1)) : NaN;
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  };
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a\s*>/gi, (_m, _q: string, href: string, inner: string) => {
      const t = inner.replace(/<[^>]*>/g, "").trim();
      return !t ? href : t === href || "mailto:" + t === href ? t : t + " (" + href + ")";
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li\b[^>]*>/gi, "• ")
    .replace(/<\/(li|tr|h[1-6])\s*>/gi, "\n")
    .replace(/<\/(p|div|ul|ol|table|blockquote)\s*>/gi, "\n\n")
    .replace(/<hr\b[^>]*>/gi, "\n———\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(#?[a-z0-9]+);/gi, entity)
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
const at = (root: unknown, path: string): unknown => path.split(".").reduce<unknown>((v, k) => v && typeof v === "object" ? (v as Record<string, unknown>)[k] : undefined, root);
const blank = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
/** Satzende „… möchte <action>“; hängt die Aktion von einem Parameter ab, entscheidet dessen Wert. */
export function displayAction(a: Pick<Approval, "display" | "args">): string | null {
  const act = a.display?.action;
  if (!act) return null;
  if (typeof act === "string") return act;
  const v = at(unwrap(a.args, 0), act.path);
  return typeof v === "string" && Object.hasOwn(act.map, v) ? act.map[v] : act.default;
}
export const approvalTitle = (a: Pick<Approval, "agentName" | "tool" | "display" | "args">) =>
  a.agentName + " möchte " + (displayAction(a) ?? "„" + toolLabel(a.tool) + "“ ausführen");
/** IDs, die das Portal in Namen von KI-Mitarbeitern oder Teams umsetzen soll. */
export function displayMemberIds(a: Pick<Approval, "display" | "args">): string[] {
  const root = unwrap(a.args, 0), ids = new Set<string>();
  for (const f of a.display?.fields ?? []) if (f.kind === "member") { const v = at(root, f.path); if (typeof v === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(v)) ids.add(v); }
  return [...ids].slice(0, 40);
}
/**
 * Felder in der Reihenfolge des Werkzeugs, leere weggelassen. Namen statt IDs, übersetzte Werte, Zeiten über `formatDate`
 * (im Browser, damit die Zeitzone des Benutzers gilt). Werte werden nicht gekürzt.
 */
export function displayFields(a: Pick<Approval, "display" | "args">, names: Record<string, string>, formatDate: (iso: string) => string): { label: string; value: string; long: boolean }[] | null {
  if (!a.display) return null;
  const root = unwrap(a.args, 0);
  return a.display.fields.flatMap(f => {
    const raw = at(root, f.path);
    if (blank(raw)) return [];
    const one = (v: unknown): string => {
      if (f.map && (typeof v === "string" || typeof v === "number") && Object.hasOwn(f.map, String(v))) return f.map[String(v)];
      if (f.kind === "member" && typeof v === "string") return names[v] ?? v;
      if (f.kind === "date" && typeof v === "string" && Number.isFinite(Date.parse(v))) return formatDate(new Date(v).toISOString());
      if (f.kind === "html" && typeof v === "string") return htmlText(v);
      if (typeof v === "boolean") return v ? "Ja" : "Nein";
      return typeof v === "string" || typeof v === "number" ? String(v) : JSON.stringify(v) ?? "";
    };
    const value = Array.isArray(raw) ? raw.map(one).join(", ") : one(raw);
    return value.trim() ? [{ label: f.label, value, long: value.length > 80 || value.includes("\n") }] : [];
  });
}

/**
 * Auftragsvorschlag kompakt: Titel, Begründung, wer und wann auf einen Blick; alles Übrige (Anweisung, erwartetes Ergebnis,
 * Abnahme …) als Details. Nichts wird weggelassen, was freigegeben wird. null, wenn es kein Vorschlag mit Anzeige ist.
 */
export function proposalCard(a: Pick<Approval, "tool" | "effect" | "args" | "display">, names: Record<string, string>, formatDate: (iso: string) => string): { title: string; reason: string; who: string; when: string; details: { label: string; value: string; long: boolean }[] } | null {
  if (!isTaskProposal(a) || !a.display) return null;
  const T = "payload.task.", used = new Set(["reason", ...["title", "assigneeType", "assigneeId", "triggerType", "schedule.firstAt", "schedule.frequency"].map(p => T + p)]);
  const value = (path: string) => displayFields({ display: { ...a.display!, fields: a.display!.fields.filter(f => f.path === path) }, args: a.args }, names, formatDate)?.[0]?.value ?? "";
  const title = value(T + "title"), who = value(T + "assigneeId"), kind = value(T + "assigneeType"), first = value(T + "schedule.firstAt");
  if (!title || !who) return null;
  const frequency = value(T + "schedule.frequency"), timed = ["once", "recurring"].includes(String(at(unwrap(a.args, 0), T + "triggerType")));
  return { title, reason: value("reason"), who: who + (kind ? " · " + kind : ""),
    when: timed && first ? (frequency && frequency !== "Einmalig" ? frequency + ", erstmals " : "Einmalig, ") + first : "Du startest sie selbst",
    details: displayFields({ display: { ...a.display, fields: a.display.fields.filter(f => !used.has(f.path)) }, args: a.args }, names, formatDate) ?? [] };
}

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
/** Anhaltspunkt für die Liste: das erste ausgefüllte Textfeld der Beschreibung, sonst ein allgemeiner Auszug. */
export function approvalPreview(a: Pick<Approval, "display" | "args">): string {
  const field = displayFields({ display: a.display ? { ...a.display, fields: a.display.fields.filter(f => !f.kind && !f.map) } : null, args: a.args }, {}, x => x)?.[0];
  // Eine bloße Nummer ist ohne Beschriftung nichtssagend („Auftrag Nr. 6“ statt „6“).
  const first = field && (/^\d+$/.test(field.value) ? field.label + " " + field.value : field.value);
  if (first) { const v = first.replace(/\s+/g, " ").trim(); return v.length > 160 ? v.slice(0, 159) + "…" : v; }
  return argPreview(a.args);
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
    context: [approvalPreview(a) && "„" + approvalPreview(a) + "“", effectLabel[a.effect], a.initiatorName && "ausgelöst von " + a.initiatorName].filter(Boolean).join(" · "),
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
/** Auftragszustände, die auf eine Handlung des Auftraggebers warten: Label der Nachricht und Satz zur Handlung. */
const TASK_WAITS: Record<string, { label: string; action: string }> = {
  review: { label: "Abnahme", action: "wartet auf deine Abnahme" },
  approval: { label: "Planfreigabe", action: "Plan wartet auf deine Freigabe" },
};
/**
 * Eine Nachricht je eigenem Auftrag, der auf den Auftraggeber wartet. Nur eigene Aufträge mit Verwaltungsrecht:
 * Administratoren dürfen fremde Aufträge abnehmen, bekommen sie aber nicht als Nachricht (sonst wartete jeder Auftrag auf alle Admins).
 */
export function taskMessages(rows: readonly { id: number; title: string; status: string; mine: boolean; canManage: boolean; delegated?: boolean; updatedAt: string; assignee: string }[]): InboxMessage[] {
  // Mit benanntem Prüfer bekommt nur dieser die Nachricht (reviewMessages).
  return rows.filter(r => r.mine && r.canManage && !(r.delegated && r.status === "review") && Object.hasOwn(TASK_WAITS, r.status) && Number.isSafeInteger(r.id) && r.id > 0).map(r => {
    const w = TASK_WAITS[r.status];
    return {
      id: "task:" + r.id, kind: "task" as const, label: w.label, title: r.title,
      context: (r.assignee ? r.assignee + " · " : "") + (r.status === "review" ? "Ergebnis " : "") + w.action,
      href: "/dashboard/tasks?task=" + r.id, at: time(r.updatedAt),
    };
  });
}
const WORK_NOTICES = { assigned: "Neue Aufgabe", returned: "Zurückgegeben", resolved: "Blockade gelöst", slot: "Aufgabe ist dran", due: "Heute fällig" } as const;
/**
 * Aufgaben an diesen Menschen: neu zugewiesen, Termin erreicht oder fällig, solange er sie noch nicht geöffnet hat.
 * Den Anlass bestimmt n8n (`work.notice`); jeder Anlass ist eine eigene Nachricht, damit E-Mail und Push ihn einmal melden.
 */
export function workMessages(rows: readonly { id: number; title: string; assigned: boolean; work: { assignedBy: string; missed: number; returned?: { reason: string } | null; notice: { kind: keyof typeof WORK_NOTICES; at: string } | null } | null }[]): InboxMessage[] {
  return rows.flatMap(r => {
    const n = r.work?.notice;
    if (!r.assigned || !n || !Number.isSafeInteger(r.id) || r.id < 1) return [];
    return [{
      id: "work:" + r.id + ":" + Date.parse(n.at), kind: "task" as const, label: WORK_NOTICES[n.kind], title: r.title,
      context: n.kind === "assigned" ? "von " + (r.work?.assignedBy || "einem anderen Menschen") : n.kind === "returned" ? r.work?.returned?.reason || "Bitte überarbeiten" : n.kind === "resolved" ? "Es kann weitergehen" : n.kind === "slot" ? (r.work?.missed ? r.work.missed + (r.work.missed === 1 ? " weiterer Termin ist" : " weitere Termine sind") + " seitdem fällig geworden" : "steht jetzt in deinem To-do") : "Fälligkeit erreicht",
      href: "/dashboard/tasks?task=" + r.id, at: time(n.at),
    }];
  });
}
/** Wartet auf genau diesen Menschen, obwohl er weder Auftraggeber noch Zuständiger sein muss: Abnahme als benannter Prüfer oder eine Blockade, die er lösen soll. */
export function reviewMessages(rows: readonly { id: number; title: string; status: string; reviewing: boolean; canReview: boolean; ownerName: string; lastRunAt: string | null; updatedAt: string; work: { assigneeName: string; submittedAt: string | null; block: { reason: string; at: string | null; by: string; mine: boolean } | null } | null }[], assignee: (id: number) => string): InboxMessage[] {
  return rows.flatMap(r => {
    if (!Number.isSafeInteger(r.id) || r.id < 1) return [];
    const href = "/dashboard/tasks?task=" + r.id, block = r.work?.block;
    if (r.status === "blocked" && block?.mine) return [{ id: "block:" + r.id + ":" + (Date.parse(block.at ?? "") || 0), kind: "task" as const, label: "Blockade", title: r.title, context: (block.by ? block.by + " wartet auf dich: " : "Wartet auf dich: ") + block.reason, href, at: time(block.at) }];
    if (r.status !== "review" || !r.reviewing || !r.canReview) return [];
    // Jede Einreichung ist eine eigene Nachricht, damit eine überarbeitete Fassung wieder meldet.
    const at = r.work?.submittedAt ?? r.lastRunAt ?? r.updatedAt;
    return [{ id: "review:" + r.id + ":" + (Date.parse(at) || 0), kind: "task" as const, label: "Abnahme", title: r.title, context: [r.work?.assigneeName || assignee(r.id), "Ergebnis wartet auf deine Abnahme"].filter(Boolean).join(" · "), href, at: time(at) }];
  });
}
// ---------- Freigabe im Chat ----------
/** Stände, in denen die Freigabekarte im Gespräch steht; abgeschlossene erscheinen als Ergebnis-Nachricht. */
const CHAT_OPEN = new Set<ApprovalStatus>(["pending", "approved", "executing"]);
/** Wie lange nach der Entscheidung „arbeitet weiter“ gezeigt wird, solange die Fortsetzung läuft. */
export const CHAT_CONTINUE_MS = 15 * 60_000;
/**
 * Freigaben eines Chat-Gesprächs (zusätzlich zur Nachrichtenzentrale): nur selbst ausgelöste aus genau dieser
 * Portal-Sitzung. Offene und laufende als Karte, älteste zuerst; `continuing` nennt KI-Mitarbeiter, die nach einer
 * Entscheidung in diesem Gespräch gerade weiterarbeiten. Herkunft, Fortsetzung und Ergebnis gehen nicht an den Browser.
 */
export function chatApprovals(list: readonly Approval[], session: string, now: number): { approvals: Approval[]; continuing: string[] } {
  const own = list.filter(a => a.requestedByMe && a.origin?.session === session);
  const approvals = own.filter(a => CHAT_OPEN.has(a.status))
    .sort((a, b) => (a.createdAt ? Date.parse(a.createdAt) : 0) - (b.createdAt ? Date.parse(b.createdAt) : 0) || a.id - b.id)
    .map(a => ({ ...a, origin: null, followup: null, result: null }));
  const continuing = [...new Set(own.filter(a => !CHAT_OPEN.has(a.status) && a.followup?.status === "running" && a.decidedAt &&
    now - Date.parse(a.decidedAt) < CHAT_CONTINUE_MS).map(a => a.agentName))];
  return { approvals, continuing };
}
/** Antwort an den Browser prüfen (Chat-Karte): nur gültige Freigaben, Namen als Text. */
export function parseChatApprovals(value: unknown): { approvals: Approval[]; continuing: string[]; names: Record<string, string>; delivered: number } {
  const v = obj(value);
  if (v.version !== 1 || !Array.isArray(v.approvals) || v.approvals.length > 200) throw Error("Ungültige Antwort.");
  const names = Object.fromEntries(Object.entries(obj(v.names)).flatMap(([k, n]) => { const t = text(n, 120); return t ? [[k, t]] : []; }));
  return {
    approvals: v.approvals.flatMap(raw => { const a = parseApproval(raw); return a && CHAT_OPEN.has(a.status) ? [a] : []; }),
    continuing: Array.isArray(v.continuing) ? v.continuing.flatMap(n => { const t = text(n, 120); return t ? [t] : []; }).slice(0, 10) : [],
    names, delivered: Number.isSafeInteger(v.delivered) && (v.delivered as number) > 0 ? v.delivered as number : 0,
  };
}

/** Neueste zuerst; Nachrichten ohne Zeit ans Ende. */
export const sortInbox = (messages: readonly InboxMessage[]) =>
  [...messages].sort((a, b) => (b.at ? Date.parse(b.at) : 0) - (a.at ? Date.parse(a.at) : 0) || a.id.localeCompare(b.id));
