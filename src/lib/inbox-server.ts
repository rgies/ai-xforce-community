import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { ApprovalGatewayError, postApprovalRequest } from "@/lib/approval-gateway";
import { approvalMessages, approvalViewer, parseApprovalList, sortInbox, sprintMessages, type ApprovalRole, type InboxMessage } from "@/lib/approval-policy";
import { portalPersonId, sprintContext } from "@/lib/sprint-server";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { getDirectoryAccess } from "@/lib/agent-access";
import { postOrderRequest } from "@/lib/sprint-gateway";
import { canReadSprint, parseSprintRows, pendingTitle, waitsOnViewer } from "@/lib/sprint-policy";

type User = { id: string; name: string; role?: string | null };
export type ApprovalContext = { config: WorkforceConfig; viewer: { personId: string; role: ApprovalRole }; actor: { personId: string; displayName: string; role: ApprovalRole } };

/** Betrachter und Handelnder nur aus der verifizierten Sitzung; dieselbe Personenkennung wie Chat, Aufgaben und Team-Sprints. */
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
export async function inboxFor(user: User): Promise<{ messages: InboxMessage[]; partial: boolean }> {
  const ctx = approvalContext(user);
  if (!ctx) return { messages: [], partial: false };
  const [approvals, sprints] = await Promise.allSettled([
    postApprovalRequest(ctx.config, { action: "list", viewer: ctx.viewer }, 8000).then(v => approvalMessages(parseApprovalList(v)))
      .catch(error => { if (error instanceof ApprovalGatewayError && error.unavailable) return [] as InboxMessage[]; throw error; }),
    sprintContext(user).then(async s => {
      if (!s) return [] as InboxMessage[];
      const rows = parseSprintRows(await postOrderRequest(s.config, { action: "list", viewer: s.viewer }, 8000))
        .filter(r => canReadSprint(s.viewer, r) && waitsOnViewer(r, s.viewer));
      return sprintMessages(rows.map(r => ({ orderId: r.orderId, title: r.title, updatedAt: r.updatedAt,
        context: r.pending ? (r.pending.packageId ? r.pending.packageId + " · " : "") + (r.pending.text || pendingTitle[r.pending.kind]) : "" })));
    }),
  ]);
  return {
    messages: sortInbox([...(approvals.status === "fulfilled" ? approvals.value : []), ...(sprints.status === "fulfilled" ? sprints.value : [])]),
    partial: approvals.status === "rejected" || sprints.status === "rejected",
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
