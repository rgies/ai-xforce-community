/**
 * Target policy for human task access. Call only with authenticated, server-resolved
 * identity and current directory grants. Not an agent tool policy.
 * Do not enable the route until the Tasks facade supports the same contract.
 */
export type TaskAccessActor = Readonly<{
  personId: string;
  role: "admin" | "user";
  teamIds: readonly string[];
}>;
/**
 * Zugriff eines normalen Benutzers auf den Bereich Aufgaben (Benutzerverwaltung, Berechtigungen). `personal`: nur Aufgaben für Menschen;
 * `team`: zusätzlich Aufgaben der freigegebenen Teams und Aufträge an KI. Administratoren und Systembetreuer haben immer `team`.
 */
export const taskLevels = ["none", "personal", "team"] as const;
export type TaskLevel = typeof taskLevels[number];
export function parseTaskLevel(value: unknown): TaskLevel | null {
  return taskLevels.find(level => level === value) ?? null;
}
export const taskLevelLabels: Record<TaskLevel, string> = { none: "Kein Zugriff", personal: "Personenaufgaben", team: "Teamaufgaben" };
/** Teamfreigaben, die für Aufgaben zählen: Ohne sie zeigt und startet auch n8n nichts von Teams und KI-Mitarbeitern. */
export function taskTeamGrants(level: TaskLevel, teamIds: readonly string[]): string[] {
  return level === "team" ? [...teamIds] : [];
}
/**
 * Teamfreigaben für die Aufgabenwerkzeuge eines KI-Mitarbeiters im Chat. `undefined` sperrt sie in n8n. Im Teamkontext verlangt n8n
 * die Freigabe dieses Teams; damit könnte der KI-Mitarbeiter auch Teamaufgaben anlegen, deshalb bleiben sie dort ebenfalls gesperrt.
 */
export function chatTaskTeams(level: TaskLevel, teamIds: readonly string[], teamId: string): string[] | undefined {
  return level === "team" || level === "personal" && teamId === "global" ? taskTeamGrants(level, teamIds) : undefined;
}
export type TaskAccessRow = Readonly<{
  createdBy: string;
  assigneeType: "human" | "agent" | "team" | "workflow";
  assigneeId: string;
  teamContextId: string;
  status: string;
  /** Benannter Prüfer und, solange die Blockade besteht, die Person, die sie lösen soll. */
  personReviewerId?: string;
  resolverId?: string;
}>;
export type TaskAccessTeam = Readonly<{id: string; agentIds: readonly string[]}>;
export type TaskAssignment = Pick<TaskAccessRow, "assigneeType" | "assigneeId" | "teamContextId"> & {
  completionMode?: "review" | "auto" | "agent" | "human";
  reviewerId?: string;
};
export type TaskAction = "detail" | "edit" | "start" | "approve" | "complete" | "cancel" | "reopen" | "delete" | "teamStatus";
const archived = (status: string) => status === "done" || status === "cancelled";
const editable = (status: string) => status === "open" || status === "waiting";
export function taskTeamId(task: Pick<TaskAccessRow, "assigneeType" | "assigneeId" | "teamContextId">): string {
  return task.assigneeType === "team" ? task.assigneeId : task.teamContextId;
}
/** `mine` = von mir beauftragt (bestehender Vertrag), `assigned` = an mich selbst; `decisions` und `blocked` warten auf genau diesen Menschen. */
export type TaskScope = "all" | "assigned" | "mine" | "team" | "workflow" | "decisions" | "blocked";
/** Presentation filter over already authorized task rows; never grants access. */
export function matchesTaskScope(task: Pick<TaskAccessRow, "assigneeType" | "assigneeId" | "teamContextId"> & {mine:boolean;assigned?:boolean;status?:string;canReview?:boolean;reviewing?:boolean;completionMode?:string;work?:{block:{mine:boolean}|null}|null}, scope: TaskScope, sprintPending = false): boolean {
  switch(scope){
    case "all": return true;
    case "assigned": return task.assigned === true;
    case "mine": return task.mine;
    case "team": return !!taskTeamId(task);
    case "workflow": return task.assigneeType === "workflow";
    case "decisions": return waitsOnMe(task, sprintPending);
    case "blocked": return task.status === "blocked" && (task.assigned === true || task.work?.block?.mine === true || task.mine && task.assigneeType !== "human");
  }
}
/**
 * Entscheidung genau dieses Menschen: Abnahme als benannter Prüfer, sonst als Auftraggeber, Planfreigabe oder offene Sprint-Entscheidung im eigenen Auftrag.
 * Verwaltungsrechte allein zählen nicht; KI-Prüfungen sind keine menschliche Entscheidung.
 */
export function waitsOnMe(task: {mine:boolean;status?:string;canReview?:boolean;reviewing?:boolean;completionMode?:string}, sprintPending = false): boolean {
  if (task.status === "review") return task.canReview === true && (task.completionMode === "human" ? task.reviewing === true : task.mine);
  return task.mine && (task.status === "approval" || task.status === "running" && sprintPending);
}
const named = (actor: TaskAccessActor, row: TaskAccessRow) => row.personReviewerId === actor.personId || row.status === "blocked" && row.resolverId === actor.personId;
export function canReadTask(actor: TaskAccessActor, row: TaskAccessRow): boolean {
  if (named(actor, row) && row.assigneeType !== "workflow") return true;
  // Aufgaben für Menschen sind persönlich: Auch Administratoren sehen fremde nur im Teamkontext.
  if(row.assigneeType==="human")return row.createdBy===actor.personId||row.assigneeId===actor.personId||(!!row.teamContextId&&(actor.role==="admin"||actor.teamIds.includes(row.teamContextId)));
  if(row.assigneeType==="workflow")return actor.role==="admin";
  const teamId = taskTeamId(row);
  return actor.role === "admin" || row.createdBy === actor.personId ||
    (!!teamId && actor.teamIds.includes(teamId));
}
/** Access decision only; assignment validity and revision CAS are separate invariants. */
export function canActOnTask(actor: TaskAccessActor, row: TaskAccessRow, action: string): boolean {
  if (action === "detail") return canReadTask(actor, row);
  if(row.assigneeType==="human"){
    if(!canReadTask(actor,row))return false;
    const manage=actor.role==="admin"||row.createdBy===actor.personId;
    if(action==="work")return manage||row.assigneeId===actor.personId||named(actor,row);
    if(!manage)return false;
    return ["edit","cancel"].includes(action)?["backlog","open","inProgress","blocked",...(action==="cancel"?["review"]:[])].includes(row.status):action==="reopen"?archived(row.status):action==="delete"&&actor.role==="admin"&&archived(row.status);
  }
  if(row.assigneeType==="workflow"&&actor.role!=="admin")return false;
  if(row.personReviewerId===actor.personId&&row.status==="review"&&(action==="complete"||action==="work"))return true;
  if(action==="work"&&row.status==="blocked"&&row.resolverId===actor.personId)return true;
  if (actor.role !== "admin" && row.createdBy !== actor.personId) return false;
  switch (action) {
    case "edit":
    case "start": return editable(row.status);
    case "approve": return row.status === "approval";
    case "work": return ["open", "waiting", "blocked", "review"].includes(row.status);
    case "complete": return ["open", "waiting", "review"].includes(row.status);
    case "cancel": return ["open", "waiting", "review", "blocked"].includes(row.status);
    case "reopen": return archived(row.status);
    case "delete": return actor.role === "admin" && archived(row.status);
    case "teamStatus": return row.assigneeType === "team" &&
      ["running", "approval", "uncertain", "review", "waiting", "agentReview", "reviewing", "done"].includes(row.status);
    default: return false;
  }
}
/** Directory must already be live and validated. No global-team fallback or user-supplied grants. */
export function mayAssignTask(actor: TaskAccessActor, task: TaskAssignment,
  liveAgentIds: readonly string[], directoryTeams: readonly TaskAccessTeam[]): boolean {
  const live = new Set(liveAgentIds);
  const teams = directoryTeams.filter(t => actor.role === "admin" || actor.teamIds.includes(t.id));
  const allowedAgents = actor.role === "admin" ? live :
    new Set(teams.flatMap(t => t.agentIds).filter(id => live.has(id)));
  const team = teams.find(t => t.id === taskTeamId(task));
  // Die Person selbst prüft die Route gegen das Portal-Benutzerverzeichnis.
  if (task.assigneeType === "human") return !task.teamContextId || !!team;
  if (task.assigneeType === "workflow") {
    // The Tasks facade revalidates the live tag and published graph at every start.
    if(actor.role!=="admin"||task.teamContextId)return false;
  } else if (task.assigneeType === "team") {
    if (task.teamContextId || !team || new Set(team.agentIds.filter(id => live.has(id))).size < 2) return false;
  } else {
    if (!allowedAgents.has(task.assigneeId)) return false;
    if (task.teamContextId && (!team || !team.agentIds.includes(task.assigneeId))) return false;
  }
  // "system" (SYSTEM_REVIEWER) ist die interne KI-Prüfung und gehört zu keinem Team.
  if (task.completionMode === "agent" && task.reviewerId !== "system") {
    if (!task.reviewerId || !allowedAgents.has(task.reviewerId)) return false;
    if (task.assigneeType !== "team" ? task.reviewerId === task.assigneeId : team?.agentIds.includes(task.reviewerId)) return false;
  }
  return true;
}

/** The facade projects permissions without exposing stored owner IDs or delegation secrets. */
export function validTaskProjection(actor: TaskAccessActor, row: Pick<TaskAccessRow,"assigneeType"|"assigneeId"|"teamContextId"|"status"> & {mine:boolean;canManage:boolean;canDelete:boolean;assigned?:boolean;canWork?:boolean;reviewing?:boolean;canReview?:boolean;completionMode?:string;reviewerId?:string;work?:{block:{mine:boolean}|null}|null}): boolean {
  const team=taskTeamId(row),byName=row.reviewing===true||row.work?.block?.mine===true;
  if(row.reviewing===true&&(row.completionMode!=="human"||row.reviewerId!==actor.personId))return false;
  if(row.canReview===true&&(row.status!=="review"||row.assigned===true||!row.canManage&&!row.reviewing))return false;
  if(row.assigneeType==="human"){
    const admin=actor.role==="admin",visible=row.mine||row.assigned===true||byName||!!team&&(admin||actor.teamIds.includes(team));
    return visible&&row.canManage===(row.mine||admin)&&row.canWork===(row.canManage||row.assigned===true)&&row.canDelete===(admin&&archived(row.status))&&(row.assigned===true)===(row.assigneeId===actor.personId);
  }
  if(row.assigneeType==="workflow"&&actor.role!=="admin")return false;
  if(actor.role==="admin")return row.canManage && row.canDelete===archived(row.status);
  return (row.mine||byName||!!team&&actor.teamIds.includes(team)) && row.canManage===row.mine && !row.canDelete;
}
