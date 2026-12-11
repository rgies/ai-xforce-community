import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { ApprovalGatewayError, postApprovalRequest } from "@/lib/approval-gateway";
import { createHash } from "node:crypto";
import { approvalMessages, approvalOutcomeText, approvalViewer, parseApprovalList, sortInbox, sprintMessages, type Approval, type ApprovalRole, type InboxMessage } from "@/lib/approval-policy";
import { addApprovalOutcome, attachSmartImageResult, conversationsBySession } from "@/lib/chat-store";
import { smartFileScope, smartImageCandidates, verifySmartImageResult } from "@/lib/smart-file-gateway";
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

const FINAL = new Set(["executed", "failed", "rejected", "expired"]);
/** Stabile Nachrichten-ID je Freigabe: dieselbe Freigabe erscheint höchstens einmal im Gespräch. */
export function outcomeMessageId(approvalId: number): string {
  const h = createHash("sha256").update("approval-outcome\0" + approvalId).digest("hex");
  return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-8" + h.slice(17, 20) + "-" + h.slice(20, 32);
}
/**
 * Ergebnis abgeschlossener Freigaben ins Ursprungsgespräch schreiben, ohne Modellaufruf: nur für Freigaben, die dieser Benutzer
 * im Portal-Chat ausgelöst hat, und nur in eines seiner eigenen Gespräche. Dateien aus Smart Files hängen nach derselben Prüfung
 * an wie bei Chat-Antworten (#94). Läuft bei jedem Abruf der Nachrichtenzentrale; schon zugestellte Freigaben werden übersprungen.
 */
export async function deliverApprovalOutcomes(user: User, config: WorkforceConfig, approvals: Approval[]): Promise<number> {
  const candidates = approvals.filter(a => a.requestedByMe && a.origin?.session && FINAL.has(a.status));
  if (!candidates.length) return 0;
  const sessions = await conversationsBySession(user.id);
  const signal = AbortSignal.timeout(10000);
  let delivered = 0;
  for (const a of candidates) {
    const conversationId = sessions.get(a.origin!.session!), text = approvalOutcomeText(a);
    if (!conversationId || !text || signal.aborted) continue;
    const { agentId, teamId } = a.origin!;
    const id = await addApprovalOutcome({ userId: user.id, conversationId, id: outcomeMessageId(a.id), agentId, agentName: a.agentName, teamId, content: text });
    if (!id) continue;
    delivered++;
    if (a.status !== "executed") continue;
    let remaining = 20 * 1024 * 1024;
    for (const assetId of smartImageCandidates(JSON.stringify(a.result ?? ""))) {
      if (signal.aborted || remaining <= 0) break;
      try {
        const file = await verifySmartImageResult(config, smartFileScope(user.id, conversationId, teamId, agentId), assetId, signal, remaining);
        remaining -= file.size;
        await attachSmartImageResult(user.id, conversationId, id, file);
      } catch { /* Nicht bestätigte Referenzen werden nie als Download angeboten. */ }
    }
  }
  return delivered;
}
