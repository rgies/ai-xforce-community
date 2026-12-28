/**
 * Team-Sprints v1: reine Regeln ohne Imports (testbar mit node --experimental-strip-types).
 * Fachlich führend sind die Auftragsakten in n8n (🧭 Order - API, Pfad `order`). Das Portal
 * leitet Betrachter und Handelnden nur aus der verifizierten Sitzung ab, prüft Eingaben streng
 * und projiziert die Akte auf das, was der Browser braucht.
 */
export type SprintStatus = "running" | "stopped" | "cancelled" | "done";
export type SprintRole = "admin" | "operator" | "member";
export type SprintViewer = { personId: string; role: SprintRole; teamIds: string[] };
export type SprintActor = { personId: string; role: SprintRole };
export type SprintOwner = { personId: string; displayName: string };
export type PendingKind = "plan" | "approval" | "question" | "stuck" | "stalled" | "limit";
/** Agil: nach jedem Schritt neu entscheiden. Fester Plan: freigegebene Pakete der Reihe nach. Allein: ein KI-Mitarbeiter genügt. */
export type SprintApproach = "agile" | "plan" | "single";
export const SPRINT_APPROACHES: readonly SprintApproach[] = ["agile", "plan", "single"];
/** Agil: Liefergegenstand des Auftrags; `step` ist der Schritt mit der gültigen Fassung. */
export type SprintResult = { id: string; title: string; step: string | null; waived: boolean };
/** Gegenprüfung des Plans, bevor er zur Freigabe vorliegt; bei `auto` entscheidet die Auftragsleitung je Plan. */
export type PlanCheckMode = "auto" | "on" | "off";
/** `fixed` ging zur Überarbeitung an die Auftragsleitung, `open` kann nur der Auftraggeber klären. */
export type SprintPlanCheck = { mode: PlanCheckMode; running: boolean; done: boolean; failed: boolean; model: string; reason: string; fixed: string[]; open: string[] };
export type StepKind = "result" | "insight" | "challenge";
export type CriterionState = "open" | "partial" | "met" | "waived";
export type SprintCriterion = { id: string; text: string; state: CriterionState; evidence: string };
export type SprintRound = { at: string; round: number; met: number; total: number; learned: string; why: string; next: string | null };
export type SprintPending = { kind: PendingKind; packageId: string | null; text: string; at: string | null; reason?: string };
export type SprintEntry = { at: string; by: string; text: string };
export type SprintAttempt = { at: string; attempt: number; agent: string; verdict: string; reason: string; output: string; error: string | null; costUsd: number | null };
export type SprintPackage = {
  id: string; title: string; description: string; acceptance: string; type: "work" | "approval" | "action";
  assignee: string; dependsOn: string[]; status: "open" | "passed" | "dropped"; attempts: number;
  hints: SprintEntry[]; feedback: SprintEntry[]; history: SprintAttempt[];
  result: { summary: string; content: string } | null;
  /** Nur ältere Sprints: feste Veröffentlichungspakete (`action`). */
  tool?: string; notBefore?: string | null;
  execution?: { at: string; ok: boolean; detail: string } | null; hat?: string;
  /** Aktionen dieses Pakets, die auf eine Freigabe in der Nachrichtenzentrale warten. */
  awaiting?: string[];
  /** Fehler in Vorarbeiten, die der Bearbeiter selbst berichtigt hat. */
  corrections?: string[];
  /** Agil: Art des Schritts und das Ergebnis, das er liefert. */
  kind?: StepKind; target?: string;
};
export type SprintLogEntry = { at: string; actor: string; action: string; detail: string };
export type SprintOrder = {
  orderId: string; title: string; goal: string; briefing: string; status: SprintStatus; testMode: boolean;
  owner: SprintOwner | null; teamId: string | null; createdAt: string | null; guardrails: string[];
  limits: { maxRuns: number | null; maxCostUsd: number | null; endsAt: string | null };
  usage: { runs: number; costUsd: number; costUnknownRuns: number };
  /** Die Auftragsleitung erstellt oder überarbeitet gerade den Plan. */
  planning: boolean;
  /** Null, solange die Workforce die Gegenprüfung des Plans nicht kennt. */
  planCheck: SprintPlanCheck | null;
  /** Null bei Sprints aus der Zeit vor der Wahl der Vorgehensweise. */
  approach: SprintApproach | null; approachReason: string; criteria: SprintCriterion[]; rounds: SprintRound[];
  /** Agil: Ergebnisse des Auftrags; `checking` = welche unabhängige Prüfung gerade aussteht. */
  results: SprintResult[]; checking: "compare" | "final" | null;
  packages: SprintPackage[]; pending: SprintPending | null; rules: SprintEntry[]; log: SprintLogEntry[];
};
export type SprintRow = {
  orderId: string; title: string; status: SprintStatus; owner: SprintOwner | null; teamId: string | null; testMode: boolean;
  planning: boolean; awaitingApproval: boolean; approach: SprintApproach;
  pending: { kind: PendingKind; packageId: string | null; text: string } | null;
  usage: { runs: number; costUsd: number; costUnknownRuns: number };
  limits: { maxRuns: number | null; maxCostUsd: number | null; endsAt: string | null };
  progress: { done: number; total: number };
  updatedAt: string;
};

export const SPRINT_LIMITS = { maxRunsMax: 200, maxCostUsdMax: 200, endsAtMaxDays: 90,
  titleMax: 200, briefingMax: 40000, textMax: 8000, hintMax: 2000 } as const;
export const ORDER_ID = /^O[a-z0-9]{6,32}$/;
/** Sprint eines Auftragslaufs: Die Workforce leitet die Kennung aus der Lauf-ID ab. */
export const taskSprintId = (runId: string) => "O" + runId.replace(/-/g, "").toLowerCase();
const PACKAGE_ID = /^P[0-9]{1,2}$/;
const RESULT_ID = /^E[1-8]$/;
const TEAM_ID = /^(default|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/;
const PERSON_ID = /^[A-Za-z0-9@._:-]{1,100}$/;
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Portalrolle → Rolle gegenüber der Order-API. Nur admin und operator handeln ohne Eigentümerschaft. */
export function sprintRole(role: string | null | undefined): SprintRole {
  const roles = String(role ?? "user").split(",").map(r => r.trim());
  return roles.includes("admin") ? "admin" : roles.includes("operator") ? "operator" : "member";
}
export const privilegedSprintRole = (role: SprintRole) => role === "admin" || role === "operator";

/** Betrachter und Handelnder entstehen nur serverseitig aus Sitzung und Teamfreigaben. */
export function sprintViewer(personId: string, role: string | null | undefined, teamIds: readonly string[]): SprintViewer {
  if (!PERSON_ID.test(personId)) throw Error("Ungültige Person.");
  return { personId, role: sprintRole(role), teamIds: [...new Set(teamIds.filter(id => TEAM_ID.test(id)))].slice(0, 200) };
}
export const sprintActor = (viewer: SprintViewer): SprintActor => ({ personId: viewer.personId, role: viewer.role });

export function canReadSprint(viewer: SprintViewer, order: { owner: SprintOwner | null; teamId: string | null }): boolean {
  return privilegedSprintRole(viewer.role) || order.owner?.personId === viewer.personId || (!!order.teamId && viewer.teamIds.includes(order.teamId));
}
/** Steuern dürfen nur Verantwortlicher (Ersteller), Administrator und Systembetreuer; Team liest. */
export function canControlSprint(viewer: Pick<SprintViewer, "personId" | "role">, order: { owner: SprintOwner | null; status: SprintStatus }): boolean {
  return (privilegedSprintRole(viewer.role) || order.owner?.personId === viewer.personId) && !isFinalSprint(order.status);
}
export const isFinalSprint = (status: SprintStatus) => status === "done" || status === "cancelled";

// ---------- Eingaben aus dem Browser ----------
export type SprintRequest =
  | { action: "start"; title: string; briefing: string; teamId: string; limits: { maxRuns: number | null; maxCostUsd: number | null; endsAt: string | null } }
  | { action: "stop" | "resume" | "cancel"; orderId: string; text: string }
  | { action: "budget"; orderId: string; addRuns: number; addCostUsd: number }
  | { action: "package"; orderId: string; packageId: string; op: "hint" | "restart" | "reassign" | "drop"; text: string; assignee?: string }
  | { action: "reply"; orderId: string; decision: "approve" | "revise" | "answer" | "accept"; text: string; approach?: SprintApproach; planCheck?: true };

const text = (v: unknown, max: number, required: boolean): string | null => {
  if (v === undefined || v === null) return required ? null : "";
  if (typeof v !== "string" || v.length > max || CONTROL.test(v)) return null;
  const t = v.trim();
  return required && !t ? null : t;
};
const futureIso = (v: unknown, now: number, maxDays?: number): string | null => {
  if (typeof v !== "string" || v.length > 40) return null;
  const t = Date.parse(v);
  if (Number.isNaN(t) || t <= now || (maxDays !== undefined && t > now + maxDays * 864e5)) return null;
  return new Date(t).toISOString();
};
const centAmount = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.round(v * 100) === v * 100;

/** Strenge Prüfung; der Browser liefert nie Identität, Rolle, Owner oder Testmodus. */
export function parseSprintRequest(input: unknown, now = Date.now()): SprintRequest | string {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Ungültige Anfrage.";
  const b = input as Record<string, unknown>;
  const allowed = ["action", "orderId", "title", "briefing", "teamId", "limits", "text", "addRuns", "addCostUsd", "packageId", "op", "assignee", "decision", "approach", "planCheck"];
  if (Object.keys(b).some(k => !allowed.includes(k))) return "Unbekanntes Feld in der Anfrage.";
  const L = SPRINT_LIMITS;
  if (b.action === "start") {
    const title = text(b.title, L.titleMax, true), briefing = text(b.briefing, L.briefingMax, true);
    if (!title || !briefing) return "Titel und Briefing sind Pflicht (Titel bis " + L.titleMax + " Zeichen).";
    if (typeof b.teamId !== "string" || !TEAM_ID.test(b.teamId)) return "Bitte ein Team wählen.";
    const l = b.limits;
    if (!l || typeof l !== "object" || Array.isArray(l)) return "Grenzen fehlen.";
    const { maxRuns, maxCostUsd, endsAt } = l as Record<string, unknown>;
    // Ohne Vorgabe leitet die Workforce Lauf- und Kostenbudget aus der Planung ab; beide stehen vor der Freigabe fest.
    const runs = maxRuns ?? null;
    if (runs !== null && (!Number.isInteger(runs) || (runs as number) < 1 || (runs as number) > L.maxRunsMax)) return "Agentenläufe: ganze Zahl von 1 bis " + L.maxRunsMax + ".";
    const usd = maxCostUsd ?? null;
    if (usd !== null && (!centAmount(usd) || (usd as number) <= 0 || (usd as number) > L.maxCostUsdMax)) return "Budget: mehr als 0 und höchstens " + L.maxCostUsdMax + " US$.";
    let end: string | null = null;
    if (endsAt !== null && endsAt !== undefined && endsAt !== "") { end = futureIso(endsAt, now, L.endsAtMaxDays); if (!end) return "Sprintende muss in der Zukunft und höchstens " + L.endsAtMaxDays + " Tage entfernt liegen."; }
    return { action: "start", title, briefing, teamId: b.teamId, limits: { maxRuns: runs as number | null, maxCostUsd: usd as number | null, endsAt: end } };
  }
  if (typeof b.orderId !== "string" || !ORDER_ID.test(b.orderId)) return "Ungültige Sprint-ID.";
  const orderId = b.orderId;
  const note = text(b.text, L.textMax, false);
  if (note === null) return "Text ist zu lang oder enthält Steuerzeichen.";
  switch (b.action) {
    case "stop": case "resume": case "cancel": return { action: b.action, orderId, text: note };
    case "budget": {
      const r = b.addRuns ?? 0, c = b.addCostUsd ?? 0;
      if (!Number.isInteger(r) || (r as number) < 0 || (r as number) > L.maxRunsMax || !centAmount(c) || (c as number) < 0 || (c as number) > L.maxCostUsdMax || (!r && !c))
        return "Bitte zusätzliche Läufe (bis " + L.maxRunsMax + ") und/oder Budget (bis " + L.maxCostUsdMax + " US$) angeben.";
      return { action: "budget", orderId, addRuns: r as number, addCostUsd: c as number };
    }
    case "package": {
      if (typeof b.packageId !== "string" || !PACKAGE_ID.test(b.packageId)) return "Ungültiges Arbeitspaket.";
      const op = b.op;
      if (op !== "hint" && op !== "restart" && op !== "reassign" && op !== "drop") return "Ungültige Paketaktion.";
      if (op === "hint" && (!note || note.length > L.hintMax)) return "Hinweis fehlt oder ist zu lang (max. " + L.hintMax + " Zeichen).";
      if (op === "reassign") {
        const assignee = text(b.assignee, 120, true);
        if (!assignee) return "Bitte einen zuständigen KI-Mitarbeiter wählen.";
        return { action: "package", orderId, packageId: b.packageId, op, text: note, assignee };
      }
      return { action: "package", orderId, packageId: b.packageId, op, text: note };
    }
    case "reply": {
      const d = b.decision;
      if (d !== "approve" && d !== "revise" && d !== "answer" && d !== "accept") return "Ungültige Entscheidung.";
      const approach = b.approach;
      if (approach !== undefined && (d !== "revise" || !SPRINT_APPROACHES.includes(approach as SprintApproach))) return "Ungültige Vorgehensweise.";
      if (b.planCheck !== undefined && (b.planCheck !== true || d !== "revise" || approach || note)) return "Ungültige Gegenprüfung.";
      if (b.planCheck) return { action: "reply", orderId, decision: d, text: "", planCheck: true };
      if (((d === "revise" && !approach) || d === "answer") && !note) return d === "revise" ? "Bitte beschreiben, was geändert werden soll." : "Bitte eine Antwort eingeben.";
      return { action: "reply", orderId, decision: d, text: note, ...(approach ? { approach: approach as SprintApproach } : {}) };
    }
    default: return "Ungültige Aktion.";
  }
}

/** Eine Zeile zum Stand, wenn keine Entscheidung offen ist (Übersicht und Teaser). */
export const progressText = (r: Pick<SprintRow, "planning" | "awaitingApproval">) =>
  r.planning ? "Die Auftragsleitung bereitet das Vorgehen vor." : r.awaitingApproval ? "Eine Aktion wartet auf Freigabe in der Nachrichtenzentrale." : "Das Team arbeitet am nächsten Schritt.";

/** Welche Entscheidung zur offenen Frage passt; verhindert Antworten auf eine nicht offene Entscheidung. */
export function decisionFits(kind: PendingKind, decision: string, best = false): boolean {
  if (decision === "accept") return best && (kind === "question" || kind === "stalled" || kind === "limit");
  if (kind === "plan" || kind === "approval") return decision === "approve" || decision === "revise";
  if (kind === "question" || kind === "stuck" || kind === "stalled") return decision === "answer";
  return false; // limit: über budget/cancel
}
/** Agil lässt sich an einer offenen Entscheidung der erreichte Stand übernehmen. */
export const bestAvailable = (o: Pick<SprintOrder, "approach" | "results" | "pending">) =>
  o.approach === "agile" && !!o.pending && !o.pending.packageId && o.results.some(r => !!r.step);

/** Geprüfte Identität, unter der die KI-Mitarbeiter alle Pakete bearbeiten; entsteht nur serverseitig aus der Sitzung. */
export type SprintAuthorization = { personId: string; displayName: string; role: "admin" | "user"; teamIds: string[]; email?: string; personalContext?: object };
/** Nutzlast an n8n; viewer/actor/authorization kommen ausschließlich vom Server. */
export function orderPayload(req: SprintRequest, viewer: SprintViewer, authorization?: SprintAuthorization): Record<string, unknown> {
  const actor = sprintActor(viewer);
  if (req.action === "start") return { action: "start", title: req.title, briefing: req.briefing, authorization, teamId: req.teamId, limits: req.limits };
  if (req.action === "budget") return { action: "budget", orderId: req.orderId, actor, addRuns: req.addRuns, addCostUsd: req.addCostUsd };
  if (req.action === "package") return { action: "package", orderId: req.orderId, actor, packageId: req.packageId, op: req.op, ...(req.text ? { text: req.text } : {}), ...(req.assignee ? { assignee: req.assignee } : {}) };
  if (req.action === "reply") return { action: "reply", orderId: req.orderId, actor, decision: req.decision, ...(req.text ? { text: req.text } : {}), ...(req.approach ? { approach: req.approach } : {}), ...(req.planCheck ? { planCheck: true } : {}) };
  return { action: req.action, orderId: req.orderId, actor, ...(req.text ? { text: req.text } : {}) };
}

// ---------- Antworten aus n8n ----------
const obj = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const str = (v: unknown, max = 2000) => typeof v === "string" ? v.slice(0, max) : "";
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0;
const numOrNull = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const iso = (v: unknown) => typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v)) ? v : null;
const status = (v: unknown): SprintStatus => {
  const s = v === "active" || v === "waiting" ? "running" : v;
  if (s === "running" || s === "stopped" || s === "cancelled" || s === "done") return s;
  throw Error("Ungültiger Sprintstatus.");
};
const owner = (v: unknown): SprintOwner | null => {
  const o = obj(v);
  return typeof o.personId === "string" && PERSON_ID.test(o.personId) ? { personId: o.personId, displayName: str(o.displayName, 120) || "Unbekannt" } : null;
};
export function pendingKind(p: Record<string, unknown>): PendingKind {
  const t = p.type;
  if (t === "plan" || t === "approval" || t === "limit") return t;
  return p.kind === "stuck" || p.kind === "stalled" ? p.kind : "question";
}
const limits = (v: unknown) => { const l = obj(v); return { maxRuns: numOrNull(l.maxRuns ?? l.maxSteps), maxCostUsd: numOrNull(l.maxCostUsd), endsAt: iso(l.endsAt) }; };
const usage = (v: unknown) => { const u = obj(v); return { runs: num(u.runs), costUsd: num(u.costUsd), costUnknownRuns: num(u.costUnknownRuns) }; };

/** Name für Protokoll und Hinweise: keine fremden Personen-IDs im Browser. */
function who(id: unknown, viewer: SprintViewer, o: SprintOwner | null): string {
  if (id === "system") return "System";
  if (id === viewer.personId) return "Du";
  if (o && id === o.personId) return o.displayName;
  return typeof id === "string" && id && !id.startsWith("portal:") && !PERSON_ID.test(id) ? id.slice(0, 120) : "Teammitglied";
}

export function parseSprintRows(value: unknown): SprintRow[] {
  const v = obj(value);
  if (v.ok !== true || !Array.isArray(v.rows) || v.rows.length > 2000) throw Error("Ungültige Sprintliste.");
  return v.rows.flatMap((raw): SprintRow[] => {
    const r = obj(raw);
    if (typeof r.orderId !== "string" || !ORDER_ID.test(r.orderId) || !["running", "active", "waiting", "stopped", "cancelled", "done"].includes(r.status as string)) return [];
    const p = r.pending ? obj(r.pending) : null, pr = obj(r.progress);
    return [{
      orderId: r.orderId, title: str(r.title, 200) || r.orderId, status: status(r.status), owner: owner(r.owner),
      teamId: typeof r.teamId === "string" && TEAM_ID.test(r.teamId) ? r.teamId : null, testMode: r.testMode === true,
      planning: r.planning === true, awaitingApproval: r.awaitingApproval === true, approach: r.approach === "agile" ? "agile" : "plan",
      pending: p ? { kind: pendingKind(p), packageId: typeof p.packageId === "string" && PACKAGE_ID.test(p.packageId) ? p.packageId : null, text: str(p.text, 200) } : null,
      usage: usage(r.usage), limits: limits(r.limits), progress: { done: num(pr.done), total: num(pr.total) },
      updatedAt: str(r.updatedAt, 40),
    }];
  });
}

/** Projektion der Akte: Ausführungsrohdaten, Execution-IDs und fremde Personen-IDs bleiben in n8n. */
export function projectSprintOrder(value: unknown, viewer: SprintViewer): SprintOrder {
  const v = obj(value);
  if (v.ok !== true) throw Error("Ungültige Sprintantwort.");
  const o = obj(v.order), f = obj(o.file);
  if (typeof o.orderId !== "string" || !ORDER_ID.test(o.orderId) || f.orderId !== o.orderId || !Array.isArray(f.packages) || f.packages.length > 100) throw Error("Ungültige Sprintakte.");
  const own = owner(f.owner);
  const entries = (list: unknown, byOwnerName = false): SprintEntry[] => (Array.isArray(list) ? list : []).slice(-50).map(e => {
    const x = obj(e);
    return { at: str(x.at, 40), by: byOwnerName && typeof x.by === "string" && !x.by.startsWith("portal:") ? x.by.slice(0, 120) : who(x.by, viewer, own), text: str(x.text, 4000) };
  });
  const packages = (f.packages as unknown[]).map((raw): SprintPackage => {
    const p = obj(raw);
    if (typeof p.id !== "string" || !PACKAGE_ID.test(p.id) || !["work", "approval", "action"].includes(p.type as string) || !["open", "passed", "dropped"].includes(p.status as string)) throw Error("Ungültiges Arbeitspaket.");
    const result = p.result ? obj(p.result) : null, ex = p.execution ? obj(p.execution) : null;
    return {
      id: p.id, title: str(p.title, 200), description: str(p.description, 3000), acceptance: str(p.acceptance, 1500), type: p.type as SprintPackage["type"],
      assignee: str(p.assignee, 120), dependsOn: (Array.isArray(p.dependsOn) ? p.dependsOn : []).filter((d): d is string => typeof d === "string" && PACKAGE_ID.test(d)),
      status: p.status as SprintPackage["status"], attempts: num(p.attempts), hints: entries(p.hints), feedback: entries(p.feedback, true),
      history: (Array.isArray(p.history) ? p.history : []).slice(-20).flatMap((h): SprintAttempt[] => {
        const x = obj(h);
        if (x.event === "restart") return [{ at: str(x.at, 40), attempt: 0, agent: who(x.by, viewer, own), verdict: "restart", reason: str(x.text, 2000), output: "", error: null, costUsd: null }];
        return [{ at: str(x.at, 40), attempt: num(x.attempt), agent: str(x.agent, 120), verdict: str(x.verdict, 20), reason: str(x.reason, 2000), output: str(x.output, 4000), error: typeof x.error === "string" ? x.error.slice(0, 500) : null, costUsd: numOrNull(x.costUsd) }];
      }),
      result: result ? { summary: str(result.summary, 600), content: str(result.content, 30000) } : null,
      ...(p.type === "action" ? { tool: str(p.tool, 40), notBefore: iso(p.notBefore),
        execution: ex ? { at: str(ex.at, 40), ok: ex.ok === true, detail: str(ex.detail, 500) } : null } : {}),
      ...(Array.isArray(p.corrections) && p.corrections.length ? { corrections: p.corrections.filter((c): c is string => typeof c === "string").slice(0, 10).map(c => c.slice(0, 400)) } : {}),
      ...(p.kind === "result" || p.kind === "insight" || p.kind === "challenge" ? { kind: p.kind } : {}),
      ...(typeof p.target === "string" && RESULT_ID.test(p.target) ? { target: p.target } : {}),
      ...(typeof p.hat === "string" ? { hat: p.hat.slice(0, 80) } : {}),
      ...(p.awaiting ? { awaiting: (Array.isArray(obj(p.awaiting).actions) ? obj(p.awaiting).actions as unknown[] : []).filter((a): a is string => typeof a === "string").slice(0, 10).map(a => a.slice(0, 200)) } : {}),
    };
  });
  const packageId = (v: unknown) => typeof v === "string" && PACKAGE_ID.test(v) ? v : null;
  const criteria = (Array.isArray(f.criteria) ? f.criteria : []).slice(0, 10).map((raw): SprintCriterion => {
    const k = obj(raw);
    return { id: str(k.id, 4), text: str(k.text, 500), state: k.state === "met" || k.state === "partial" || k.state === "waived" ? k.state : "open", evidence: str(k.evidence, 600) };
  });
  // Ältere agile Akten kennen nur eine beste Fassung.
  const results = (Array.isArray(f.results) ? f.results : packageId(f.best) ? [{ id: "E1", title: f.title, step: f.best }] : []).slice(0, 8).flatMap((raw): SprintResult[] => {
    const r = obj(raw);
    return typeof r.id === "string" && RESULT_ID.test(r.id) ? [{ id: r.id, title: str(r.title, 200), step: packages.some(p => p.id === r.step && p.result) ? packageId(r.step) : null, waived: r.waived === true }] : [];
  });
  const rounds = (Array.isArray(f.rounds) ? f.rounds : []).slice(-60).map((raw): SprintRound => {
    const r = obj(raw);
    return { at: str(r.at, 40), round: num(r.round), met: num(r.met), total: num(r.total), learned: str(r.learned, 600), why: str(r.why, 600), next: packageId(r.next) };
  });
  const pc = f.planCheck ? obj(f.planCheck) : null, points = (v: unknown) => (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === "string").slice(0, 3).map(x => x.slice(0, 600));
  const planCheck: SprintPlanCheck | null = pc ? { mode: pc.mode === "on" || pc.mode === "off" ? pc.mode : "auto", running: obj(f.planning).open === true && obj(f.planning).check === true, done: pc.done === true, failed: pc.failed === true, model: str(pc.model, 128), reason: str(pc.reason, 400), fixed: points(pc.fixed), open: points(pc.open) } : null;
  const pd = f.pending ? obj(f.pending) : null;
  const pending: SprintPending | null = pd ? {
    kind: pendingKind(pd), packageId: typeof pd.packageId === "string" && PACKAGE_ID.test(pd.packageId) ? pd.packageId : null, text: str(pd.text, 4000), at: iso(pd.at),
    ...(typeof pd.reason === "string" ? { reason: pd.reason.slice(0, 300) } : {}),
  } : null;
  return {
    orderId: o.orderId, title: str(f.title, 200) || o.orderId, goal: str(f.goal, 2000), briefing: str(f.briefing, 40000), status: status(o.status ?? f.status),
    testMode: f.testMode === true, owner: own, teamId: typeof f.teamId === "string" && TEAM_ID.test(f.teamId) ? f.teamId : null, createdAt: iso(f.createdAt),
    guardrails: (Array.isArray(f.guardrails) ? f.guardrails : []).filter((g): g is string => typeof g === "string").slice(0, 10).map(g => g.slice(0, 500)),
    limits: limits(f.limits), usage: usage(f.usage), planning: obj(f.planning).open === true, planCheck,
    approach: SPRINT_APPROACHES.includes(f.approach as SprintApproach) ? f.approach as SprintApproach : null, approachReason: str(f.approachReason, 400), criteria, rounds, results, checking: f.phase === "compare" || f.phase === "final" ? f.phase : null, packages, pending, rules: entries(f.rules),
    log: (Array.isArray(f.log) ? f.log : []).slice(-200).map(e => { const x = obj(e); return { at: str(x.at, 40), actor: who(x.actor, viewer, own), action: str(x.action, 40), detail: str(x.detail, 300) }; }),
  };
}
// ---------- Darstellung ----------
export const approachLabel: Record<SprintApproach, string> = { agile: "Agil", plan: "Fester Plan", single: "Allein" };
export const approachText: Record<SprintApproach, string> = {
  agile: "Nach jedem Schritt entscheidet die Auftragsleitung neu, was dem Ziel am meisten hilft. Ein zweites Teammitglied prüft den Ansatz.",
  plan: "Das Team arbeitet die freigegebenen Pakete der Reihe nach ab.",
  single: "Ein KI-Mitarbeiter erledigt den Auftrag allein, danach folgt eine unabhängige Prüfung. Schneller und günstiger.",
};
/** Stand der Gegenprüfung in der Planfreigabe, in einem Satz. */
export const planCheckText = (c: SprintPlanCheck): string =>
  c.failed ? "Die Gegenprüfung" + (c.model ? " mit " + c.model : "") + " ließ sich nicht auswerten. Der Plan ist ungeprüft."
    : c.done ? "Der Plan wurde" + (c.model ? " von " + c.model : "") + " gegengeprüft" + (c.fixed.length || c.open.length ? "." : ", ohne wesentliche Mängel.")
    : c.mode === "off" ? "An der Aufgabe ausgeschaltet." : "Nicht durchgeführt." + (c.reason ? " Begründung: " + c.reason : "");
export const stepKindLabel: Record<StepKind, string> = { result: "Ergebnis", insight: "Erkenntnis", challenge: "Gegenprüfung" };
export const criterionLabel: Record<CriterionState, string> = { open: "Offen", partial: "Teilweise", met: "Erfüllt", waived: "Entfällt" };
export const criterionDone = (k: Pick<SprintCriterion, "state">) => k.state === "met" || k.state === "waived";
/** Was die Auftragsleitung gerade tut, wenn agil kein Schritt offen ist. */
export const evaluationText = (o: Pick<SprintOrder, "approach" | "status" | "pending" | "planning" | "checking" | "packages">) =>
  o.approach !== "agile" || o.status !== "running" || o.pending || o.planning || o.packages.some(p => p.status === "open") ? null
    : o.checking === "compare" ? "Alle Erfolgskriterien gelten als erfüllt. Eine unabhängige Stelle vergleicht das Ergebnis blind mit der ersten Fassung."
    : o.checking === "final" ? "Alle Erfolgskriterien gelten als erfüllt. Jetzt prüft eine unabhängige Stelle das Endergebnis." : "Die Auftragsleitung misst den Stand und entscheidet den nächsten Schritt.";
export type BoardColumn = "open" | "working" | "waiting" | "done";
export const BOARD_COLUMNS: { id: BoardColumn; title: string }[] = [
  { id: "open", title: "Offen" }, { id: "working", title: "In Arbeit" }, { id: "waiting", title: "Wartet auf dich" },
  { id: "done", title: "Erledigt" },
];
/** Spaltenzuordnung aus der Akte; „Wartet auf dich“ umfasst alles, was eine Entscheidung des Verantwortlichen braucht. */
export function packageColumn(p: SprintPackage, order: Pick<SprintOrder, "packages" | "pending"> & { planning?: boolean }): BoardColumn {
  if (p.status !== "open") return "done";
  // Vor der Planfreigabe arbeitet noch niemand.
  if (order.pending?.kind === "plan" || order.planning) return "open";
  if (p.awaiting) return "waiting";
  if (order.pending?.packageId === p.id) return "waiting";
  const passed = new Set(order.packages.filter(x => x.status === "passed").map(x => x.id));
  const ready = p.dependsOn.every(d => passed.has(d));
  if (p.type === "approval") return ready ? "waiting" : "open";
  return ready ? "working" : "open";
}
export function boardColumns(order: Pick<SprintOrder, "packages" | "pending"> & { planning?: boolean }): Record<BoardColumn, SprintPackage[]> {
  const cols: Record<BoardColumn, SprintPackage[]> = { open: [], working: [], waiting: [], done: [] };
  for (const p of order.packages) cols[packageColumn(p, order)].push(p);
  cols.done.sort((a, b) => Number(a.status === "dropped") - Number(b.status === "dropped"));
  return cols;
}
/** Pakete, die nach dem Streichen von `id` nicht mehr starten können (transitiv, offene). */
export function dependentPackages(packages: readonly Pick<SprintPackage, "id" | "dependsOn" | "status">[], id: string): string[] {
  const set = new Set([id]);
  for (let grew = true; grew;) { grew = false; for (const p of packages) if (!set.has(p.id) && p.dependsOn.some(d => set.has(d))) { set.add(p.id); grew = true; } }
  set.delete(id);
  return packages.filter(p => set.has(p.id) && p.status === "open").map(p => p.id);
}

/** Für den Browser: fremde Personen-IDs des Verantwortlichen ausblenden, nur die eigene bleibt erkennbar. */
export function maskSprintOwner<T extends { owner: SprintOwner | null }>(o: T, viewer: Pick<SprintViewer, "personId">): T {
  return o.owner && o.owner.personId !== viewer.personId ? { ...o, owner: { personId: "", displayName: o.owner.displayName } } : o;
}
/** Wartet ein Sprint auf eine Entscheidung genau dieses Benutzers? Teamleser zählen nicht. */
export const waitsOnViewer = (row: Pick<SprintRow, "pending" | "owner" | "status">, viewer: Pick<SprintViewer, "personId" | "role">) =>
  !!row.pending && canControlSprint(viewer, row);

/** Teaser: genau ein Sprint – offene Entscheidung zuerst, dann laufend; sonst keiner. */
export function pickTeaserSprint<T extends SprintRow>(rows: readonly T[], viewer: Pick<SprintViewer, "personId" | "role">): { top: T | null; moreWaiting: number } {
  const waiting = rows.filter(r => waitsOnViewer(r, viewer));
  const top = waiting[0] ?? rows.find(r => r.status === "running") ?? null;
  return { top, moreWaiting: waiting.filter(r => r !== top).length };
}
export function sprintCounts(rows: readonly SprintRow[], viewer: Pick<SprintViewer, "personId" | "role">) {
  return {
    running: rows.filter(r => r.status === "running").length, waiting: rows.filter(r => waitsOnViewer(r, viewer)).length,
    stopped: rows.filter(r => r.status === "stopped").length, done: rows.filter(r => r.status === "done").length,
    active: rows.filter(r => !isFinalSprint(r.status)).length, archive: rows.filter(r => isFinalSprint(r.status)).length,
  };
}
export type SprintChip = "all" | "waiting" | "running" | "stopped";
export function filterSprintRows<T extends SprintRow>(rows: readonly T[], viewer: Pick<SprintViewer, "personId" | "role">, archive: boolean, chip: SprintChip, search: string): T[] {
  const q = search.trim().toLocaleLowerCase("de");
  return rows.filter(r => isFinalSprint(r.status) === archive &&
    (archive || chip === "all" || (chip === "waiting" ? waitsOnViewer(r, viewer) : r.status === chip)) &&
    (!q || r.title.toLocaleLowerCase("de").includes(q) || (r.owner?.displayName ?? "").toLocaleLowerCase("de").includes(q)));
}
/** Kosten sind nie stillschweigend vollständig: unbekannte Läufe werden mit „≥“ gekennzeichnet. */
export function costLabel(u: { costUsd: number; costUnknownRuns: number }, max: number | null): string {
  const usd = (n: number) => n.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " US$";
  return (u.costUnknownRuns > 0 ? "≥ " : "") + usd(u.costUsd) + (max === null ? "" : " / " + usd(max));
}
export const statusLabel: Record<SprintStatus, string> = { running: "Läuft", stopped: "Gestoppt", cancelled: "Abgebrochen", done: "Abgeschlossen" };
export const pendingTitle: Record<PendingKind, string> = {
  plan: "Planfreigabe", approval: "Freigabe", question: "Rückfrage", stalled: "Kein Fortschritt mehr",
  stuck: "Sprint kommt nicht weiter", limit: "Grenze erreicht",
};

// ---------- Sprint eines Auftrags (Auftragskarte) ----------
export type TaskSprint = { orderId: string; status: SprintStatus; planning: boolean; pending: boolean; plan: boolean; done: number; total: number; approach: SprintApproach };
/** Kurzstand aus der Tasks API; nach einer Serie zeigt der Auftrag schon den nächsten Lauf, dann ohne Sprint. */
export function parseTaskSprint(value: unknown): TaskSprint | null {
  if (value === null || value === undefined) return null;
  const s = obj(value);
  if (typeof s.orderId !== "string" || !ORDER_ID.test(s.orderId)) throw Error("Ungültiger Sprintstand.");
  return { orderId: s.orderId, status: status(s.status), planning: s.planning === true, pending: typeof s.pending === "string", plan: s.pending === "plan", done: num(s.done), total: num(s.total), approach: s.approach === "agile" ? "agile" : "plan" };
}
/** Statuszeile der Auftragskarte für einen laufenden Teamauftrag. */
export const taskSprintLabel = (s: TaskSprint) =>
  s.status === "stopped" ? "Sprint gestoppt" : s.plan ? "Plan wartet auf Freigabe" : s.pending ? "Wartet auf Entscheidung" : s.planning ? "Plan wird erstellt" : s.approach === "agile" ? s.done + " von " + s.total + " Kriterien erfüllt" : s.done + " von " + s.total + (s.total === 1 ? " Paket erledigt" : " Paketen erledigt");
