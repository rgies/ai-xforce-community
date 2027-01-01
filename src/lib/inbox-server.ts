import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { ApprovalGatewayError, postApprovalRequest } from "@/lib/approval-gateway";
import { createHash } from "node:crypto";
import { approvalFollowupText, approvalMessages, approvalOutcomeText, approvalViewer, chatApprovals, displayMemberIds, parseApprovalList, reviewMessages, sortInbox, sprintMessages, taskMessages, workMessages, type Approval, type ApprovalRole, type InboxMessage } from "@/lib/approval-policy";
import { addApprovalOutcome, attachSmartImageResult, conversationsBySession } from "@/lib/chat-store";
import { smartFileScope, smartImageCandidates, verifySmartImageResult } from "@/lib/smart-file-gateway";
import { portalPersonId, sprintContext } from "@/lib/sprint-server";
import { createWorkforceGateway, shareRead } from "@/lib/workforce-gateway";
import { getDirectoryAccess } from "@/lib/agent-access";
import { postOrderRequest } from "@/lib/sprint-gateway";
import { canReadSprint, parseSprintRows, pendingTitle, waitsOnViewer } from "@/lib/sprint-policy";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { callUsage, UsageError } from "@/lib/usage-server";
import { callImprovement, ImprovementError } from "@/lib/improvement-server";
import { improvementNotice, parseImproveState } from "@/lib/improvement-policy";
import { installationNotice, parseUsageMe } from "@/lib/usage-policy";
import { readCreditNotice } from "@/lib/openai-credit";
import { postTaskRequest, TaskGatewayError } from "@/lib/task-gateway";
import { parseTaskList, type Task } from "@/lib/task-contract";
import { unreadSharedConversations } from "@/lib/chat-store";
import { sharedInboxMessages } from "@/lib/direct-policy";
import { taskTeamGrants, validTaskProjection, type TaskAccessActor } from "@/lib/task-access-policy";
import { postReminderRequest, ReminderGatewayError } from "@/lib/reminder-gateway";
import { parseReminderList, reminderMessages } from "@/lib/reminder-policy";

type User = { id: string; name: string; role?: string | null };
export type ApprovalContext = { config: WorkforceConfig; viewer: { personId: string; role: ApprovalRole }; actor: { personId: string; displayName: string; role: ApprovalRole } };

/** Betrachter und Handelnder nur aus der verifizierten Sitzung; dieselbe Personenkennung wie Chat, Aufträge und Team-Sprints. */
export function approvalContext(user: User): ApprovalContext | null {
  const config = readWorkforceConfig();
  if (!config) return null;
  const viewer = approvalViewer(portalPersonId(user.id), user.role);
  return { config, viewer, actor: { ...viewer, displayName: user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer" } };
}

/**
 * Nachrichtenzentrale: alles, worauf genau dieser Benutzer reagieren muss. Jede Quelle ist optional:
 * fehlt sie in der Installation, liefert sie nichts; ist sie gestört, meldet `partial`, dass die Liste unvollständig sein kann.
 */
export function inboxFor(user: User): Promise<{ messages: InboxMessage[]; partial: boolean }> {
  // Seitenaufruf, Live-Signal „ready“ und Live-Prüfung desselben Benutzers teilen sich eine laufende Abfrage.
  return shareRead("inbox\n" + user.id + "\n" + (user.role ?? "") + "\n" + user.name, () => readInbox(user));
}

async function readInbox(user: User): Promise<{ messages: InboxMessage[]; partial: boolean }> {
  // Gemeinsame Gespräche mit Menschen sind Portaldaten und brauchen keine AI-Workforce.
  const direct = await unreadSharedConversations(user.id).then(sharedInboxMessages).catch(() => null);
  const ctx = approvalContext(user);
  if (!ctx) return { messages: sortInbox(direct ?? []), partial: direct === null };
  const [approvals, sprints, tasks, reminders, usage, improvement, credit] = await Promise.allSettled([
    postApprovalRequest(ctx.config, { action: "list", viewer: ctx.viewer }, 8000).then(async v => {
      const list = parseApprovalList(v);
      await deliverApprovalOutcomes(user, ctx.config, list).catch(() => { /* Zustellung ist optional; nächster Abruf versucht es erneut. */ });
      return approvalMessages(list);
    })
      .catch(error => { if (error instanceof ApprovalGatewayError && error.unavailable) return [] as InboxMessage[]; throw error; }),
    sprintContext(user).then(async s => {
      if (!s) return [] as InboxMessage[];
      const rows = parseSprintRows(await postOrderRequest(s.config, { action: "list", viewer: s.viewer }, 8000))
        .filter(r => canReadSprint(s.viewer, r) && waitsOnViewer(r, s.viewer));
      return sprintMessages(rows.map(r => ({ orderId: r.orderId, title: r.title, updatedAt: r.updatedAt,
        context: r.pending ? (r.pending.packageId ? r.pending.packageId + " · " : "") + (r.pending.text || pendingTitle[r.pending.kind]) : "" })));
    }),
    taskInbox(user, ctx.config),
    // Eigene fällige Erinnerungen (Werkzeug `Reminder_Manage`); fehlt die Reminders API, liefert die Quelle nichts.
    postReminderRequest(ctx.config, { action: "list", viewer: ctx.viewer }, 8000).then(v => reminderMessages(parseReminderList(v)) as InboxMessage[])
      .catch(error => { if (error instanceof ReminderGatewayError && error.unavailable) return [] as InboxMessage[]; throw error; }),
    // Oberlimit der Installation ab 80 %, nur für Administratoren; ohne Verbrauchsmessung liefert die Quelle nichts.
    isSystemAdministrator(user.role) ? callUsage({ action: "me", personId: ctx.viewer.personId }, 8000).then(v => installationNotice(parseUsageMe(v)) as InboxMessage[])
      .catch(error => { if (error instanceof UsageError && error.unavailable) return [] as InboxMessage[]; throw error; }) : Promise.resolve([] as InboxMessage[]),
    // Gesammelte Hinweise des Agenten-Coachs, höchstens einmal in sieben Tagen; nur Administratoren, denn der Link führt ins System Setup.
    isSystemAdministrator(user.role) ? callImprovement({ action: "read" }, 8000).then(v => improvementNotice(parseImproveState(v)) as InboxMessage[])
      .catch(error => { if (error instanceof ImprovementError && error.unavailable) return [] as InboxMessage[]; throw error; }) : Promise.resolve([] as InboxMessage[]),
    // OpenAI-Guthaben reicht geschätzt weniger als sieben Tage; ohne eingetragenes Guthaben liefert die Quelle nichts.
    isSystemAdministrator(user.role) ? readCreditNotice(ctx.config).then(v => v as InboxMessage[]) : Promise.resolve([] as InboxMessage[]),
  ]);
  const ok = <T,>(r: PromiseSettledResult<T[]>) => r.status === "fulfilled" ? r.value : [];
  return {
    messages: sortInbox([...(direct ?? []), ...ok(approvals), ...ok(sprints), ...(tasks.status === "fulfilled" ? tasks.value.messages : []), ...ok(reminders), ...ok(usage), ...ok(improvement), ...ok(credit)]),
    partial: direct === null || approvals.status === "rejected" || sprints.status === "rejected" || tasks.status === "rejected" || (tasks.status === "fulfilled" && !tasks.value.complete) || reminders.status === "rejected" || usage.status === "rejected" || improvement.status === "rejected" || credit.status === "rejected",
  };
}

/** Höchstens so viele Listenseiten (je bis zu 200 Aufträge, neueste zuerst) je Abruf; darüber meldet die Liste sich als unvollständig. */
const TASK_PAGES = 5;
const WAITING = new Set<Task["status"]>(["review", "approval"]);
/**
 * Eigene Aufträge, die auf Abnahme oder Planfreigabe warten, und Aufgaben, die diesem Menschen neu sind. Dieselben Regeln wie `/api/workforce/tasks` (Aktion `list`):
 * Identität aus der Sitzung, Teamfreigaben aus dem Verzeichnis, ohne Auftragsberechtigungen der Workforce nur für Administratoren.
 * Fehlt die Tasks API, liefert die Quelle nichts.
 */
async function taskInbox(user: User, config: WorkforceConfig): Promise<{ messages: InboxMessage[]; complete: boolean }> {
  const admin = isAdministrator(user.role);
  const directory = await createWorkforceGateway(config).getDirectory();
  const scoped = directory.taskAccessVersion === 1;
  if (!scoped && !admin) return { messages: [], complete: true };
  const access = await getDirectoryAccess(user.id, user.role, config.directoryUrl, directory.agents.map(a => a.id));
  if (access.taskLevel === "none") return { messages: [], complete: true };
  const personId = portalPersonId(user.id);
  const actor: TaskAccessActor = { personId, role: admin ? "admin" : "user", teamIds: admin ? [] : taskTeamGrants(access.taskLevel, access.teams.map(t => t.id)) };
  const userContext = { personId, displayName: user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer", role: actor.role, type: "human", channel: "PortalChat" };
  const names = new Map<string, string>([...directory.agents.map(a => [a.id, a.name] as [string, string]), ...access.teams.map(t => [t.id, t.name] as [string, string])]);
  const waiting: Task[] = [];
  let cursor: number | null = null;
  for (let page = 0; page < TASK_PAGES; page++) {
    let value: unknown;
    try {
      value = await postTaskRequest(config, { action: "list", userContext, ...(scoped ? { taskAccess: { version: 1, source: "portal", teamIds: actor.teamIds }, workspaceVersion: 2, workspaceMinor: 1, view: "active" } : {}), ...(cursor ? { cursor } : {}) }, 8000);
    } catch (error) {
      if (error instanceof TaskGatewayError && error.status === 503) return { messages: [], complete: true };
      throw error;
    }
    const list = parseTaskList(value, scoped);
    if (scoped && !list.tasks.every(t => validTaskProjection(actor, t))) throw Error("Aufgabenberechtigungen stimmen nicht überein.");
    waiting.push(...list.tasks.filter(t => WAITING.has(t.status) || !!t.work?.notice || t.work?.block?.mine));
    cursor = list.nextCursor;
    if (!cursor) break;
  }
  return {
    messages: [...workMessages(waiting), ...reviewMessages(waiting, id => { const t = waiting.find(x => x.id === id); return t && t.assigneeType !== "workflow" ? names.get(t.assigneeId) ?? "" : ""; }), ...taskMessages(waiting.map(t => ({ id: t.id, title: t.title, status: t.status, mine: t.mine, canManage: t.canManage, delegated: t.completionMode === "human", updatedAt: t.updatedAt,
      assignee: t.assigneeType === "workflow" ? "" : names.get(t.assigneeId) ?? "" })))],
    complete: !cursor,
  };
}

/**
 * Namen für IDs in einer Freigabe (KI-Mitarbeiter und für den Benutzer sichtbare Teams). Rein zur Anzeige:
 * fehlt das Verzeichnis, bleibt es bei den IDs.
 */
export async function memberNames(user: User, config: WorkforceConfig, ids: string[]): Promise<Record<string, string>> {
  if (!ids.length) return {};
  try {
    const directory = await createWorkforceGateway(config).getDirectory();
    const access = await getDirectoryAccess(user.id, user.role, config.directoryUrl, directory.agents.map(a => a.id));
    const all = new Map<string, string>([...directory.agents.map(a => [a.id, a.name] as [string, string]), ...access.teams.map(t => [t.id, t.name] as [string, string])]);
    return Object.fromEntries(ids.flatMap(id => all.has(id) ? [[id, all.get(id) as string]] : []));
  } catch { return {}; }
}

/**
 * Freigaben eines Chat-Gesprächs für die Karte im Verlauf (Freigabe im Chat, zusätzlich zur Nachrichtenzentrale).
 * Zugriff auf das Gespräch prüft der Aufrufer; die Sitzung entsteht wie im Chat aus Besitzer und Gespräch.
 * Stellt dabei abgeschlossene Ergebnisse zu wie die Nachrichtenzentrale (idempotent), damit sie sofort im Chat stehen.
 */
export async function conversationApprovals(user: User, ctx: ApprovalContext, conversationId: string, ownerId: string) {
  const session = createHash("sha256").update(ownerId + "\0" + conversationId).digest("hex").slice(0, 40);
  const list = parseApprovalList(await postApprovalRequest(ctx.config, { action: "list", viewer: ctx.viewer }, 8000));
  const delivered = await deliverApprovalOutcomes(user, ctx.config, list).catch(() => 0);
  const { approvals, continuing } = chatApprovals(list, session, Date.now());
  const names = await memberNames(user, ctx.config, [...new Set(approvals.flatMap(displayMemberIds))]);
  return { approvals, continuing, names, delivered };
}

const FINAL = new Set(["executed", "failed", "rejected", "expired"]);
/** Stabile Nachrichten-ID je Freigabe: dieselbe Freigabe erscheint höchstens einmal im Gespräch. */
export function outcomeMessageId(approvalId: number | string): string {
  const h = createHash("sha256").update("approval-outcome\0" + approvalId).digest("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-8" + h.slice(17, 20) + "-" + h.slice(20, 32);
}
/**
 * Ergebnis abgeschlossener Freigaben ins Ursprungsgespräch schreiben, ohne Modellaufruf: nur für Freigaben, die dieser Benutzer
 * im Portal-Chat ausgelöst hat, und nur in eines seiner eigenen Gespräche. Dateien aus Smart Files hängen nach derselben Prüfung
 * an wie bei Chat-Antworten (#94), am Ergebnis und an der Antwort danach. Läuft bei jedem Abruf der Nachrichtenzentrale; schon zugestellte Freigaben werden übersprungen.
 */
export async function deliverApprovalOutcomes(user: User, config: WorkforceConfig, approvals: Approval[]): Promise<number> {
  const candidates = approvals.filter(a => a.requestedByMe && a.origin?.session && FINAL.has(a.status));
  if (!candidates.length) return 0;
  const sessions = await conversationsBySession(user.id);
  const signal = AbortSignal.timeout(10000);
  let delivered = 0;
  // Dateien, die eine Nachricht nennt, an genau diese Nachricht hängen: je Nachricht höchstens drei, zusammen 20 MiB.
  const attachFiles = async (a: Approval, conversationId: string, messageId: string, content: string) => {
    const { agentId, teamId } = a.origin!;
    let remaining = 20 * 1024 * 1024;
    for (const assetId of smartImageCandidates(content)) {
      if (signal.aborted || remaining <= 0) break;
      try {
        const file = await verifySmartImageResult(config, smartFileScope(user.id, conversationId, teamId, agentId), assetId, signal, remaining);
        remaining -= file.size;
        await attachSmartImageResult(user.id, conversationId, messageId, file);
      } catch { /* Nicht bestätigte Referenzen werden nie als Download angeboten. */ }
    }
  };
  for (const a of candidates) {
    const conversationId = sessions.get(a.origin!.session!), text = approvalOutcomeText(a);
    if (!conversationId || !text || signal.aborted) continue;
    const { agentId, teamId } = a.origin!;
    const id = await addApprovalOutcome({ userId: user.id, conversationId, id: outcomeMessageId(a.id), agentId, agentName: a.agentName, teamId, content: text });
    // Danach die Antwort des KI-Mitarbeiters, der nach der Entscheidung weitergearbeitet hat; eigene stabile ID, ebenfalls höchstens einmal.
    const reply = approvalFollowupText(a);
    const replyId = reply && await addApprovalOutcome({ userId: user.id, conversationId, id: outcomeMessageId(a.id + ":followup"), agentId, agentName: a.agentName, teamId, content: reply });
    if (id) {
      delivered++;
      if (a.status === "executed") await attachFiles(a, conversationId, id, JSON.stringify(a.result ?? ""));
    }
    if (reply && replyId) {
      delivered++;
      await attachFiles(a, conversationId, replyId, reply);
    }
  }
  return delivered;
}
