/** Pure policy shared by the directory and chat authorization. Null grants mean administrator. */
export function isAdministrator(role: string | null | undefined): boolean {
  return String(role ?? "user").split(",").includes("admin");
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
