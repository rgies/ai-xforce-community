import { createHash } from "node:crypto";
import { getDirectoryAccess } from "@/lib/agent-access";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { sprintCapability } from "@/lib/sprint-gateway";
import { sprintViewer, type SprintOwner, type SprintViewer } from "@/lib/sprint-policy";

export type SprintTeam = { id: string; name: string; members: { id: string; name: string }[] };
export type SprintContext = { config: WorkforceConfig; viewer: SprintViewer; owner: SprintOwner; teams: SprintTeam[] };

/** Gleiche Personenkennung wie Chat und Aufgaben: aus der Portal-Benutzer-ID abgeleitet, nie vom Browser. */
export const portalPersonId = (userId: string) => "portal:" + createHash("sha256").update(userId).digest("hex").slice(0, 40);

/**
 * Betrachter und Handelnder aus der verifizierten Sitzung; Teams aus derselben Teamfreigabe wie Aufgaben
 * (`getDirectoryAccess`). Null, wenn die Installation keine Team-Sprints anbietet.
 */
export async function sprintContext(user: { id: string; name: string; role?: string | null }): Promise<SprintContext | null> {
  const config = readWorkforceConfig();
  if (!config || !(await sprintCapability(config))) return null;
  const directory = await createWorkforceGateway(config).getDirectory();
  const access = await getDirectoryAccess(user.id, user.role, config.directoryUrl, directory.agents.map(a => a.id));
  const names = new Map(directory.agents.map(a => [a.id, a.name]));
  const teams = access.teams.map(t => ({ id: t.id, name: t.name, members: t.agentIds.flatMap(id => names.has(id) ? [{ id, name: names.get(id) as string }] : []) }));
  const personId = portalPersonId(user.id);
  return {
    config, teams, viewer: sprintViewer(personId, user.role, teams.map(t => t.id)),
    owner: { personId, displayName: user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer" },
  };
}

/** Ohne Fehler: für Seiten, die Team-Sprints nur bei bestätigter Fähigkeit zeigen. */
export async function sprintsAvailable(): Promise<boolean> {
  try { return await sprintCapability(readWorkforceConfig()); } catch { return false; }
}
