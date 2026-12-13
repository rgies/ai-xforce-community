import { portalDataPool } from "@/lib/chat-store";
import { directoryScope, listTeamPeople, ensureAgentAccessSchema } from "@/lib/agent-access";
import { ensureDirectSchema } from "@/lib/direct-store";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { portalPersonRole, visibleTeamPeople, type PortalPersonRole, type TeamPerson } from "@/lib/team-people-policy";

/** Menschen in den sichtbaren Teams; null, wenn die Daten nicht verfügbar sind (Ansicht zeigt dann nur KI-Mitarbeiter). */
export async function readVisibleTeamPeople(viewer: { id: string; admin: boolean }, visibleTeamIds: readonly string[]): Promise<TeamPerson[] | null> {
  const config = readWorkforceConfig();
  if (!config) return null;
  try { return visibleTeamPeople(await listTeamPeople(directoryScope(config.directoryUrl)), visibleTeamIds, viewer); }
  catch { return null; }
}

export async function readPortalPerson(userId: string): Promise<{ id: string; name: string; email: string; image: string | null; role: PortalPersonRole } | null> {
  const result = await portalDataPool().query('SELECT id, name, email, image, role FROM ai_portal."user" WHERE id = $1 AND banned IS NOT TRUE', [userId]);
  const r = result.rows[0];
  return r ? { id: String(r.id), name: String(r.name ?? ""), email: String(r.email ?? ""), image: typeof r.image === "string" ? r.image : null, role: portalPersonRole(r.role) } : null;
}

/**
 * Arbeiten zwei Menschen zusammen? Gemeinsame Teamfreigabe im aktuellen Verzeichnis oder ein Direktnachrichten-Gespräch.
 * Für Profilbilder: Teammitglieder und Gesprächspartner sehen sich gegenseitig, sonst nur Initialen.
 */
export async function peopleRelated(a: string, b: string): Promise<boolean> {
  const config = readWorkforceConfig();
  await Promise.all([ensureAgentAccessSchema(), ensureDirectSchema()]);
  const result = await portalDataPool().query(`
    SELECT EXISTS (SELECT 1 FROM ai_portal.agent_access x JOIN ai_portal.agent_access y ON y.directory_scope = x.directory_scope AND x.team_ids && y.team_ids
                   WHERE x.user_id = $1 AND y.user_id = $2 AND x.directory_scope = $3)
        OR EXISTS (SELECT 1 FROM ai_portal.direct_threads WHERE user_a = LEAST($1, $2) AND user_b = GREATEST($1, $2)) AS related`, [a, b, config ? directoryScope(config.directoryUrl) : ""]);
  return result.rows[0]?.related === true;
}
