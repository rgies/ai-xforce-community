import { portalDataPool } from "@/lib/chat-store";
import { directoryScope, listTeamPeople } from "@/lib/agent-access";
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

