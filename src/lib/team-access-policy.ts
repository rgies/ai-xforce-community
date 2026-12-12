export type PortalTeam = { id: string; name: string; mission?: string; agentIds: string[]; version: number };
export const DEFAULT_TEAM_ID = "default";
export function validTeamId(id: unknown): id is string {
  return typeof id === "string" && (id === DEFAULT_TEAM_ID || /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id));
}
export function parseTeamIds(input: unknown): string[] | null {
  if (!Array.isArray(input) || input.length > 200 || !input.every(validTeamId)) return null;
  return [...new Set(input)];
}
export const TEAM_MISSION_MAX = 2000;
/** Empty is valid; undefined at the API boundary means an older Workforce. */
export function parseTeamMission(value: unknown): string | null {
  if (typeof value !== "string" || value.length > TEAM_MISSION_MAX || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) return null;
  return value.trim();
}
export function parseTeamName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const name = input.trim();
  return name.length >= 1 && name.length <= 80 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}
/** Filtering is presentation only; the effective grants are enforced on the server. */
export function agentsForTeam<T extends { id: string }>(agents: T[], teams: PortalTeam[], teamId: string): T[] {
  if (!teamId) return agents;
  const team = teams.find(t => t.id === teamId);
  return team ? agents.filter(a => team.agentIds.includes(a.id)) : [];
}

/** A single validated n8n snapshot is the only source of team membership. */
export function effectiveAgentIds(teams: readonly PortalTeam[], teamIds: readonly string[]): string[] {
  const allowed = new Set(teamIds);
  return [...new Set(teams.filter(t=>allowed.has(t.id)).flatMap(t=>t.agentIds))];
}
export function parseWorkforceTeams(input: unknown): PortalTeam[] {
  if (!input || typeof input !== "object") throw Error("Ungültiges Teamverzeichnis.");
  const data = input as {version?:unknown;teams?:unknown};
  if (data.version !== 1 || !Array.isArray(data.teams) || data.teams.length < 1 || data.teams.length > 200) throw Error("Ungültiges Teamverzeichnis.");
  const ids = new Set<string>(), names = new Set<string>();
  const result = data.teams.map(row=>{
    if (!row || typeof row !== "object") throw Error("Ungültiger Teamdatensatz.");
    const {id,name,version,agentIds,mission} = row as Record<string,unknown>;
    const label = parseTeamName(name);
    const parsedMission = mission === undefined ? undefined : parseTeamMission(mission);
    if (parsedMission === null || (parsedMission !== undefined && parsedMission !== mission)) throw Error("Ungültige Team-Mission.");
    if (!validTeamId(id) || !label || label !== name || ids.has(id) || names.has(label.toLowerCase()) ||
        typeof version !== "number" || !Number.isSafeInteger(version) || version < 1 ||
        !Array.isArray(agentIds) || agentIds.length > 200 || !agentIds.every(a=>typeof a==="string"&&/^[A-Za-z0-9_-]{3,80}$/.test(a)) ||
        new Set(agentIds).size !== agentIds.length) throw Error("Ungültiger Teamdatensatz.");
    ids.add(id);names.add(label.toLowerCase());
    return {id,name:label,version,agentIds:agentIds as string[],...(parsedMission === undefined ? {} : {mission:parsedMission})};
  });
  if (!ids.has(DEFAULT_TEAM_ID)) throw Error("Standardteam fehlt.");
  return result;
}

/** A deep link never widens scope, chooses an unrelated recipient or sends a request. */
export function teamChatEntry(agents:readonly {id:string}[],teams:readonly PortalTeam[],teamId:string,context:boolean,scopedCapability:boolean) {
  const team=teams.find(t=>t.id===teamId);
  if(!team)return "unknown";
  if(!context)return "context-unavailable";
  const members=new Set(team.agentIds);
  return scopedCapability&&new Set(agents.filter(a=>members.has(a.id)).map(a=>a.id)).size>=2?"ready":"dialog-only";
}

/** Resolve only a current, authorized team member; no implicit global fallback. */
export function scopedAgentChatEntry(agents:readonly {id:string}[],teams:readonly PortalTeam[],teamId:string,agentId:string,context:boolean) {
  return context&&teams.some(t=>t.id===teamId&&t.agentIds.includes(agentId))&&agents.some(a=>a.id===agentId)?agentId:"";
}

/** Neue Mitgliederliste, wenn ein Agent einem Team beitritt oder es verlässt; null, wenn sich nichts ändert. Andere Mitglieder bleiben unverändert erhalten. */
export function teamMembership(agentIds: readonly string[], agentId: string, member: boolean): string[] | null {
  const has = agentIds.includes(agentId);
  if (has === member) return null;
  return member ? [...agentIds, agentId] : agentIds.filter(id => id !== agentId);
}
