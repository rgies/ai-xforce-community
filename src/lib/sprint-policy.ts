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
export type PendingKind = "approval" | "action" | "question" | "execution" | "stuck" | "limit" | "overdue";
export type SprintPending = { kind: PendingKind; packageId: string | null; text: string; at: string | null;
  tool?: string; notBefore?: string | null; payload?: Record<string, unknown> | null; reason?: string };
export type SprintEntry = { at: string; by: string; text: string };
export type SprintAttempt = { at: string; attempt: number; agent: string; verdict: string; reason: string; output: string; error: string | null; costUsd: number | null };
export type SprintPackage = {
  id: string; title: string; description: string; acceptance: string; type: "work" | "approval" | "action";
  assignee: string; dependsOn: string[]; status: "open" | "passed" | "dropped"; attempts: number;
  hints: SprintEntry[]; feedback: SprintEntry[]; history: SprintAttempt[];
  result: { summary: string; content: string } | null;
  tool?: string; notBefore?: string | null; prepared?: boolean; approved?: boolean;
  execution?: { at: string; ok: boolean; detail: string } | null; hat?: string;
};
export type SprintLogEntry = { at: string; actor: string; action: string; detail: string };
export type SprintOrder = {
  orderId: string; title: string; goal: string; briefing: string; status: SprintStatus; testMode: boolean;
  owner: SprintOwner | null; teamId: string | null; createdAt: string | null; guardrails: string[];
  limits: { maxRuns: number | null; maxCostUsd: number | null; endsAt: string | null };
  usage: { runs: number; costUsd: number; costUnknownRuns: number };
  packages: SprintPackage[]; pending: SprintPending | null; rules: SprintEntry[]; log: SprintLogEntry[];
};
export type SprintRow = {
  orderId: string; title: string; status: SprintStatus; owner: SprintOwner | null; teamId: string | null; testMode: boolean;
  pending: { kind: PendingKind; packageId: string | null; text: string } | null;
  usage: { runs: number; costUsd: number; costUnknownRuns: number };
  limits: { maxRuns: number | null; maxCostUsd: number | null; endsAt: string | null };
  progress: { done: number; total: number };
  nextAction: { packageId: string; title: string; notBefore: string; approved: boolean } | null;
  updatedAt: string;
};

export const SPRINT_LIMITS = { maxRunsDefault: 20, maxRunsMax: 200, maxCostUsdDefault: 10, maxCostUsdMax: 200, endsAtMaxDays: 90,
  titleMax: 200, briefingMax: 40000, textMax: 8000, hintMax: 2000 } as const;
export const ORDER_ID = /^O[a-z0-9]{6,24}$/;
const PACKAGE_ID = /^P[0-9]{1,2}$/;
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
  | { action: "start"; title: string; briefing: string; teamId: string; limits: { maxRuns: number; maxCostUsd: number; endsAt: string | null } }
  | { action: "stop" | "resume" | "cancel"; orderId: string; text: string }
  | { action: "budget"; orderId: string; addRuns: number; addCostUsd: number }
  | { action: "package"; orderId: string; packageId: string; op: "hint" | "restart" | "reassign" | "drop"; text: string; assignee?: string }
  | { action: "reply"; orderId: string; decision: "approve" | "revise" | "answer" | "publish-now" | "reschedule" | "drop"; text: string; notBefore?: string };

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
  const allowed = ["action", "orderId", "title", "briefing", "teamId", "limits", "text", "addRuns", "addCostUsd", "packageId", "op", "assignee", "decision", "notBefore"];
  if (Object.keys(b).some(k => !allowed.includes(k))) return "Unbekanntes Feld in der Anfrage.";
  const L = SPRINT_LIMITS;
  if (b.action === "start") {
    const title = text(b.title, L.titleMax, true), briefing = text(b.briefing, L.briefingMax, true);
    if (!title || !briefing) return "Titel und Briefing sind Pflicht (Titel bis " + L.titleMax + " Zeichen).";
    if (typeof b.teamId !== "string" || !TEAM_ID.test(b.teamId)) return "Bitte ein Team wählen.";
    const l = b.limits;
    if (!l || typeof l !== "object" || Array.isArray(l)) return "Grenzen fehlen.";
    const { maxRuns, maxCostUsd, endsAt } = l as Record<string, unknown>;
    if (!Number.isInteger(maxRuns) || (maxRuns as number) < 1 || (maxRuns as number) > L.maxRunsMax) return "Agentenläufe: ganze Zahl von 1 bis " + L.maxRunsMax + ".";
    if (!centAmount(maxCostUsd) || (maxCostUsd as number) <= 0 || (maxCostUsd as number) > L.maxCostUsdMax) return "Budget: mehr als 0 und höchstens " + L.maxCostUsdMax + " US$.";
    let end: string | null = null;
    if (endsAt !== null && endsAt !== undefined && endsAt !== "") { end = futureIso(endsAt, now, L.endsAtMaxDays); if (!end) return "Sprintende muss in der Zukunft und höchstens " + L.endsAtMaxDays + " Tage entfernt liegen."; }
    return { action: "start", title, briefing, teamId: b.teamId, limits: { maxRuns: maxRuns as number, maxCostUsd: maxCostUsd as number, endsAt: end } };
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
      if (d !== "approve" && d !== "revise" && d !== "answer" && d !== "publish-now" && d !== "reschedule" && d !== "drop") return "Ungültige Entscheidung.";
      if ((d === "revise" || d === "answer") && !note) return d === "revise" ? "Bitte beschreiben, was geändert werden soll." : "Bitte eine Antwort eingeben.";
      if (d === "reschedule") { const nb = futureIso(b.notBefore, now); if (!nb) return "Neuer Termin muss in der Zukunft liegen."; return { action: "reply", orderId, decision: d, text: note, notBefore: nb }; }
      return { action: "reply", orderId, decision: d, text: note };
    }
    default: return "Ungültige Aktion.";
  }
}

/** Welche Entscheidung zur offenen Frage passt; verhindert Antworten auf eine nicht offene Entscheidung. */
export function decisionFits(kind: PendingKind, decision: string): boolean {
  if (kind === "approval" || kind === "action") return decision === "approve" || decision === "revise";
  if (kind === "question" || kind === "execution" || kind === "stuck") return decision === "answer";
  if (kind === "overdue") return decision === "publish-now" || decision === "reschedule" || decision === "drop";
  return false; // limit: über budget/cancel
}

/** Nutzlast an n8n; viewer/actor/owner kommen ausschließlich vom Server. */
export function orderPayload(req: SprintRequest, viewer: SprintViewer, owner: SprintOwner): Record<string, unknown> {
  const actor = sprintActor(viewer);
  if (req.action === "start") return { action: "start", title: req.title, briefing: req.briefing, owner, teamId: req.teamId, limits: req.limits };
  if (req.action === "budget") return { action: "budget", orderId: req.orderId, actor, addRuns: req.addRuns, addCostUsd: req.addCostUsd };
  if (req.action === "package") return { action: "package", orderId: req.orderId, actor, packageId: req.packageId, op: req.op, ...(req.text ? { text: req.text } : {}), ...(req.assignee ? { assignee: req.assignee } : {}) };
  if (req.action === "reply") return { action: "reply", orderId: req.orderId, actor, decision: req.decision, ...(req.text ? { text: req.text } : {}), ...(req.notBefore ? { notBefore: req.notBefore } : {}) };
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
  if (t === "approval" || t === "action" || t === "limit" || t === "overdue") return t;
  if (p.kind === "stuck") return "stuck";
  if (p.kind === "execution") return "execution";
  return "question";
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
    const p = r.pending ? obj(r.pending) : null, n = r.nextAction ? obj(r.nextAction) : null, pr = obj(r.progress);
    return [{
      orderId: r.orderId, title: str(r.title, 200) || r.orderId, status: status(r.status), owner: owner(r.owner),
      teamId: typeof r.teamId === "string" && TEAM_ID.test(r.teamId) ? r.teamId : null, testMode: r.testMode === true,
      pending: p ? { kind: pendingKind(p), packageId: typeof p.packageId === "string" && PACKAGE_ID.test(p.packageId) ? p.packageId : null, text: str(p.text, 200) } : null,
      usage: usage(r.usage), limits: limits(r.limits), progress: { done: num(pr.done), total: num(pr.total) },
      nextAction: n && typeof n.packageId === "string" && iso(n.notBefore) ? { packageId: n.packageId, title: str(n.title, 200), notBefore: n.notBefore as string, approved: n.approved === true } : null,
      updatedAt: str(r.updatedAt, 40),
    }];
  });
}

/** Projektion der Akte: Ausführungsrohdaten, Execution-IDs und fremde Personen-IDs bleiben in n8n. */
export function projectSprintOrder(value: unknown, viewer: SprintViewer): SprintOrder {
  const v = obj(value);
  if (v.ok !== true) throw Error("Ungültige Sprintantwort.");
  const o = obj(v.order), f = obj(o.file);
  if (typeof o.orderId !== "string" || !ORDER_ID.test(o.orderId) || f.orderId !== o.orderId || !Array.isArray(f.packages) || f.packages.length > 30) throw Error("Ungültige Sprintakte.");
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
      ...(p.type === "action" ? { tool: str(p.tool, 40), notBefore: iso(p.notBefore), prepared: !!p.payload, approved: !!p.approved,
        execution: ex ? { at: str(ex.at, 40), ok: ex.ok === true, detail: str(ex.detail, 500) } : null } : {}),
      ...(typeof p.hat === "string" ? { hat: p.hat.slice(0, 80) } : {}),
    };
  });
  const pd = f.pending ? obj(f.pending) : null;
  const pending: SprintPending | null = pd ? {
    kind: pendingKind(pd), packageId: typeof pd.packageId === "string" && PACKAGE_ID.test(pd.packageId) ? pd.packageId : null, text: str(pd.text, 4000), at: iso(pd.at),
    ...(pd.type === "action" ? { tool: str(pd.tool, 40), notBefore: iso(pd.notBefore), payload: pd.payload ? actionPreview(obj(pd.payload)) : null } : {}),
    ...(typeof pd.reason === "string" ? { reason: pd.reason.slice(0, 300) } : {}),
  } : null;
  return {
    orderId: o.orderId, title: str(f.title, 200) || o.orderId, goal: str(f.goal, 2000), briefing: str(f.briefing, 40000), status: status(o.status ?? f.status),
    testMode: f.testMode === true, owner: own, teamId: typeof f.teamId === "string" && TEAM_ID.test(f.teamId) ? f.teamId : null, createdAt: iso(f.createdAt),
    guardrails: (Array.isArray(f.guardrails) ? f.guardrails : []).filter((g): g is string => typeof g === "string").slice(0, 10).map(g => g.slice(0, 500)),
    limits: limits(f.limits), usage: usage(f.usage), packages, pending, rules: entries(f.rules),
    log: (Array.isArray(f.log) ? f.log : []).slice(-200).map(e => { const x = obj(e); return { at: str(x.at, 40), actor: who(x.actor, viewer, own), action: str(x.action, 40), detail: str(x.detail, 300) }; }),
  };
}
/** Nur die freizugebenden Inhalte, keine Hashes oder Rohantworten. */
function actionPreview(p: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ["content", "imageLink", "slug", "title", "html"]) if (typeof p[k] === "string") out[k] = (p[k] as string).slice(0, 60000);
  const seo = obj(p.seo);
  if (typeof seo.title === "string" || typeof seo.description === "string") out.seo = { title: str(seo.title, 200), description: str(seo.description, 400) };
  return out;
}

// ---------- Darstellung ----------
export type BoardColumn = "open" | "working" | "waiting" | "scheduled" | "done";
export const BOARD_COLUMNS: { id: BoardColumn; title: string }[] = [
  { id: "open", title: "Offen" }, { id: "working", title: "In Arbeit" }, { id: "waiting", title: "Wartet auf dich" },
  { id: "scheduled", title: "Geplant" }, { id: "done", title: "Erledigt" },
];
/** Spaltenzuordnung aus der Akte; „Wartet auf dich“ umfasst alles, was eine Entscheidung des Verantwortlichen braucht. */
export function packageColumn(p: SprintPackage, order: Pick<SprintOrder, "packages" | "pending">): BoardColumn {
  if (p.status !== "open") return "done";
  if (order.pending?.packageId === p.id) return "waiting";
  const passed = new Set(order.packages.filter(x => x.status === "passed").map(x => x.id));
  const ready = p.dependsOn.every(d => passed.has(d));
  if (p.type === "action" && p.prepared && p.approved) return "scheduled";
  if (p.type === "action" && p.prepared) return "waiting";
  if (p.type === "approval") return ready ? "waiting" : "open";
  return ready ? "working" : "open";
}
export function boardColumns(order: Pick<SprintOrder, "packages" | "pending">): Record<BoardColumn, SprintPackage[]> {
  const cols: Record<BoardColumn, SprintPackage[]> = { open: [], working: [], waiting: [], scheduled: [], done: [] };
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
  approval: "Freigabe", action: "Freigabe & Ausführung", question: "Rückfrage", execution: "Ausführung fehlgeschlagen",
  stuck: "Sprint kommt nicht weiter", limit: "Grenze erreicht", overdue: "Verpasster Termin",
};
