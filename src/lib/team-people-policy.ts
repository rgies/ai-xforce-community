/**
 * Menschen in Teams: Die Teamfreigabe eines Portal-Benutzers (Benutzerverwaltung) ist seine Teammitgliedschaft.
 * Reine Portaldaten; n8n kennt sie nicht und braucht sie nicht.
 */
import type { TaskLevel } from "./task-access-policy";

export type PortalPersonRole = "admin" | "operator" | "user";
export type TeamPerson = { id: string; name: string; image: string | null; role: PortalPersonRole; teamIds: string[] };
export type TeamMember<A> = { kind: "agent"; id: string; name: string; agent: A } | { kind: "person"; id: string; name: string; person: TeamPerson };

/** Höchstens so viele Profilbilder je Teamkachel; der Rest öffnet die Personalakten-Liste mit Teamfilter. */
export const TEAM_CARD_MEMBER_LIMIT = 8;

export function portalPersonRole(role: unknown): PortalPersonRole {
  return role === "admin" || role === "operator" ? role : "user";
}
export function portalRoleLabel(role: PortalPersonRole): string {
  return role === "admin" ? "Admin" : role === "operator" ? "Systembetreuer" : "Benutzer";
}
export function knowledgeAccessLabel(access: string): string {
  return access === "manager" ? "verwalten" : access === "editor" ? "bearbeiten" : access === "reader" ? "lesen" : "kein Zugriff";
}

/**
 * Serverseitige Sicht: nur Teams, die der Betrachter sieht; ohne sichtbares Team kein Eintrag.
 * Profilbilder sind für alle angemeldeten Benutzer sichtbar (Avatar-Endpunkt); `viewer` bleibt für Aufrufer erhalten.
 */
export function visibleTeamPeople(rows: readonly TeamPerson[], visibleTeamIds: readonly string[], _viewer: { id: string; admin: boolean }): TeamPerson[] {
  const visible = new Set(visibleTeamIds);
  return rows.flatMap(p => {
    const teamIds = p.teamIds.filter(id => visible.has(id));
    if (!teamIds.length) return [];
    return [{ ...p, teamIds }];
  });
}

/** Menschen und KI-Mitarbeiter eines Teams in einer gemeinsamen, alphabetischen Reihe. */
export function teamMembers<A extends { id: string; name: string }>(agents: readonly A[], people: readonly TeamPerson[], teamId: string): TeamMember<A>[] {
  const members: TeamMember<A>[] = [
    ...agents.map(agent => ({ kind: "agent" as const, id: agent.id, name: agent.name, agent })),
    ...people.filter(p => p.teamIds.includes(teamId)).map(person => ({ kind: "person" as const, id: person.id, name: person.name, person })),
  ];
  return members.sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }) || a.kind.localeCompare(b.kind));
}

/** Darf der Betrachter die Personalakte dieses Menschen öffnen? Admin, er selbst oder ein gemeinsames sichtbares Team. */
export function canOpenPersonFile(viewer: { id: string; admin: boolean }, targetId: string, sharedTeamIds: readonly string[]): boolean {
  return !!viewer.id && !!targetId && (viewer.admin || viewer.id === targetId || sharedTeamIds.length > 0);
}

export type PersonFile = {
  id: string; name: string; firstName: string; lastName: string; image: string | null; role: PortalPersonRole; profession: string; mission: string;
  self: boolean; teams: { id: string; name: string }[]; contactFor: string[];
  /** Nur für die Person selbst und Administratoren. */
  private?: { email: string; bio: string; teamChatEnabled: boolean; knowledgeAccess: string; taskAccess: TaskLevel; plugins?: { id: string; label: string; level: string }[] };
};

/** KI-Mitarbeiter, deren Personalakte diese Person als Bezugsperson führt (nur sichtbare Agenten). */
export function contactAgentIds(rows: readonly unknown[], personId: string, permitted: readonly string[]): string[] {
  const allowed = new Set(permitted), found = new Set<string>();
  for (const raw of rows) {
    if (!raw || typeof raw !== "object") continue;
    try {
      const outer = raw as { profile?: unknown };
      const row = typeof outer.profile === "string" ? JSON.parse(outer.profile) : raw;
      if (row && typeof row === "object" && typeof row.workflowId === "string" && allowed.has(row.workflowId) && row.contactPersonId === personId) found.add(row.workflowId);
    } catch { continue; }
  }
  return [...found];
}

/** Benutzer-IDs für den Team-Editor: eindeutig, begrenzt, ohne Steuerzeichen. */
export function parsePersonIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > 200) return null;
  const ids = input.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f]/.test(v));
  return ids.length === input.length && new Set(ids).size === ids.length ? ids : null;
}

/** Mitglieder-Änderung der Menschen eines Teams gegenüber dem gespeicherten Stand. */
export function teamPeopleChanges(people: readonly TeamPerson[], teamId: string, personIds: readonly string[]): { add: string[]; remove: string[] } {
  const current = new Set(people.filter(p => p.teamIds.includes(teamId)).map(p => p.id)), next = new Set(personIds);
  return { add: [...next].filter(id => !current.has(id)), remove: [...current].filter(id => !next.has(id)) };
}
