/** Pure policy shared by the directory and chat authorization. Null grants mean administrator. */
const roles = (role: string | null | undefined) => String(role ?? "user").split(",").map(value => value.trim());

/** Administrator oder Systembetreuer: verwaltet den laufenden Portalbetrieb. */
export function isAdministrator(role: string | null | undefined): boolean {
  return roles(role).some(value => value === "admin" || value === "operator");
}

/** Nur Administrator: System Setup (inklusive Prozesse), System Prompt und Administratorkonten. */
export function isSystemAdministrator(role: string | null | undefined): boolean {
  return roles(role).includes("admin");
}

export function roleLabel(role: string | null | undefined): string {
  return isSystemAdministrator(role) ? "Administrator" : isAdministrator(role) ? "Systembetreuer" : "Benutzer";
}

/**
 * Systembetreuer dürfen keine Administratorkonten verändern und niemanden zum Administrator machen.
 * Gibt eine Fehlermeldung zurück oder null, wenn die Verwaltungsaktion zulässig ist.
 */
export function operatorUserAdminViolation(input: {
  actorRole: string | null | undefined; path: string; targetRole?: string | null; requestedRoles?: unknown[];
}): string | null {
  if (isSystemAdministrator(input.actorRole) || !isAdministrator(input.actorRole)) return null;
  if (["/admin/impersonate-user", "/admin/revoke-user-session"].includes(input.path)) return "Für Systembetreuer nicht verfügbar.";
  const requested = (input.requestedRoles ?? []).flatMap(value =>
    Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]).map(String);
  if (requested.some(value => isSystemAdministrator(value))) return "Nur Administratoren können Administratoren ernennen.";
  if (input.targetRole !== undefined && isSystemAdministrator(input.targetRole)) return "Administratorkonten können nur von Administratoren geändert werden.";
  return null;
}

export function canUseAgent(grants: readonly string[] | null, agentId: string): boolean {
  return grants === null || grants.includes(agentId);
}

export function filterAgents<T extends { id: string }>(agents: T[], grants: readonly string[] | null): T[] {
  return agents.filter(agent => canUseAgent(grants, agent.id));
}

export function parseAgentIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > 200 ||
      !input.every(id => typeof id === "string" && /^[A-Za-z0-9_-]{3,80}$/.test(id))) return null;
  return [...new Set(input)] as string[];
}
