import { directoryScope, listTeamPeople } from "@/lib/agent-access";
import { isAdministrator } from "@/lib/agent-access-policy";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { readWorkforceTeams } from "@/lib/team-directory-gateway";
import type { PortalPersonRole } from "@/lib/team-people-policy";

export type DirectPerson = { id: string; name: string; image: string | null; role: PortalPersonRole; admin: boolean; teamIds: string[]; teams: string[] };

/**
 * Wer ist für Direktnachrichten bekannt: alle aktiven Portal-Benutzer mit ihren Teams (nur bestehende Teams).
 * Ohne Teamverzeichnis gelten keine Teams; Administratoren erreichen dann weiterhin alle.
 */
export async function directDirectory(viewer: { id: string; role?: string | null }): Promise<{ self: DirectPerson | null; people: Map<string, DirectPerson> }> {
  const config = readWorkforceConfig();
  const rows = await listTeamPeople(config ? directoryScope(config.directoryUrl) : "", true);
  const teams = config ? await readWorkforceTeams(config).catch(() => []) : [];
  const names = new Map(teams.map(t => [t.id, t.name]));
  const people = new Map<string, DirectPerson>();
  for (const r of rows) {
    const teamIds = r.teamIds.filter(id => names.has(id));
    people.set(r.id, { id: r.id, name: r.name, image: r.image, role: r.role, admin: isAdministrator(r.role), teamIds, teams: teamIds.map(id => names.get(id) as string) });
  }
  const self = people.get(viewer.id) ?? null;
  return { self: self ? { ...self, admin: isAdministrator(viewer.role) } : null, people };
}
