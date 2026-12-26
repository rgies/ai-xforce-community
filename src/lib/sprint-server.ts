import { createHash } from "node:crypto";
import { directoryScope, getDirectoryAccess, getUserAgentAccess } from "@/lib/agent-access";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { sprintCapability } from "@/lib/sprint-gateway";
import { sprintViewer, type SprintAuthorization, type SprintViewer } from "@/lib/sprint-policy";
import { isAdministrator } from "@/lib/agent-access-policy";
import { contextEmail } from "@/lib/agent-mail";
import { toPersonalContext } from "@/lib/personal-context";
import { readPersonalProfile } from "@/lib/profile-store";

export type SprintTeam = { id: string; name: string; members: { id: string; name: string }[] };
export type SprintContext = { config: WorkforceConfig; viewer: SprintViewer; teams: SprintTeam[] };

/** Gleiche Personenkennung wie Chat und Aufträge: aus der Portal-Benutzer-ID abgeleitet, nie vom Browser. */
export const portalPersonId = (userId: string) => "portal:" + createHash("sha256").update(userId).digest("hex").slice(0, 40);

/**
 * Betrachter und Handelnder aus der verifizierten Sitzung; Teams aus derselben Teamfreigabe wie Aufträge
 * (`getDirectoryAccess`). Null, wenn die Installation keine Team-Sprints anbietet oder der Benutzer keine Teamaufgaben nutzen darf.
 */
export async function sprintContext(user: { id: string; name: string; role?: string | null }): Promise<SprintContext | null> {
  const config = readWorkforceConfig();
  if (!config || !(await sprintCapability(config))) return null;
  const directory = await createWorkforceGateway(config).getDirectory();
  const access = await getDirectoryAccess(user.id, user.role, config.directoryUrl, directory.agents.map(a => a.id));
  if (access.taskLevel !== "team") return null;
  const names = new Map(directory.agents.map(a => [a.id, a.name]));
  const teams = access.teams.map(t => ({ id: t.id, name: t.name, members: t.agentIds.flatMap(id => names.has(id) ? [{ id, name: names.get(id) as string }] : []) }));
  const personId = portalPersonId(user.id);
  return {
    config, teams, viewer: sprintViewer(personId, user.role, teams.map(t => t.id)),
  };
}

/** Identität des Auftraggebers für einen neuen Sprint, wie bei Aufträgen: Rolle, Teamfreigaben, Anmeldeadresse und persönlicher Kontext. */
export async function sprintAuthorization(ctx: SprintContext, user: { id: string; name: string; email: string; role?: string | null }): Promise<SprintAuthorization> {
  return {
    personId: ctx.viewer.personId, displayName: user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer",
    role: isAdministrator(user.role) ? "admin" : "user", teamIds: ctx.viewer.teamIds, ...contextEmail(user.email),
    personalContext: toPersonalContext(await readPersonalProfile(user.id, user.name)),
  };
}

/** Ohne Fehler: für Seiten, die Team-Sprints nur bei bestätigter Fähigkeit und mit Recht auf Teamaufgaben zeigen. */
export async function sprintsAvailable(user: { id: string; role?: string | null }): Promise<boolean> {
  try {
    const config = readWorkforceConfig();
    if (!config || !(await sprintCapability(config))) return false;
    return isAdministrator(user.role) || (await getUserAgentAccess(user.id, directoryScope(config.directoryUrl)))?.taskAccess === "team";
  } catch { return false; }
}
