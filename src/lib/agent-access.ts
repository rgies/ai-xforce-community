import { createHash, randomUUID } from "node:crypto";
import { portalDataPool } from "@/lib/chat-store";
import { parseKnowledgeAccess, type KnowledgeAccess } from "@/lib/knowledge-access-policy";
import { parsePluginAccess } from "@/lib/plugin-access-policy";
import type { PluginLevel } from "@/lib/plugins";
import { parseTaskLevel, type TaskLevel } from "@/lib/task-access-policy";
import { isAdministrator } from "@/lib/agent-access-policy";
import { DEFAULT_TEAM_ID, effectiveAgentIds, type PortalTeam } from "@/lib/team-access-policy";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { readWorkforceTeams, mutateWorkforceTeam } from "@/lib/team-directory-gateway";
import { portalPersonRole, type TeamPerson } from "@/lib/team-people-policy";

let ready: Promise<void> | null = null;

/** New source namespace: legacy portal grants never authorize a new n8n team, even "default". */
export function directoryScope(directoryUrl: string): string {
  return createHash("sha256").update("workforce-teams:v1\0"+directoryUrl).digest("hex");
}
function teamConfigForScope(scope:string) {
  const config=readWorkforceConfig();
  if(!config||directoryScope(config.directoryUrl)!==scope)throw Error("Die AI-Workforce-Fassade wurde geändert. Bitte neu laden.");
  return config;
}

/** Only user-to-team grants belong to the portal. Legacy team rows are never read. */
export async function ensureAgentAccessSchema() {
  if (!ready) {
    ready = portalDataPool().query(`
      CREATE TABLE IF NOT EXISTS ai_portal.agent_access (
        user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
        directory_scope TEXT NOT NULL,
        agent_ids TEXT[] NOT NULL DEFAULT '{}',
        PRIMARY KEY (user_id, directory_scope)
      );
      ALTER TABLE ai_portal.agent_access ADD COLUMN IF NOT EXISTS team_ids TEXT[] NOT NULL DEFAULT '{}';
      ALTER TABLE ai_portal.agent_access ADD COLUMN IF NOT EXISTS knowledge_access TEXT NOT NULL DEFAULT 'none' CHECK (knowledge_access IN ('none','reader','editor','manager'));
      ALTER TABLE ai_portal.agent_access ADD COLUMN IF NOT EXISTS team_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE ai_portal.agent_access ADD COLUMN IF NOT EXISTS plugin_access JSONB NOT NULL DEFAULT '{}'::JSONB;
      ALTER TABLE ai_portal.agent_access ADD COLUMN IF NOT EXISTS task_access TEXT NOT NULL DEFAULT 'team' CHECK (task_access IN ('none','personal','team'));
      UPDATE ai_portal.agent_access SET agent_ids = '{}' WHERE cardinality(agent_ids) > 0;
      `).then(() => undefined).catch(error => { ready = null; throw error; });
  }
  await ready;
}

/** Null is reserved for a verified administrator; all other users default to no grants. */
export async function getAgentAccess(userId: string, role: string | null | undefined, directoryUrl: string): Promise<string[] | null> {
  if (isAdministrator(role)) return null;
  const scope=directoryScope(directoryUrl);
  const config=teamConfigForScope(scope);
  const user=await getUserAgentAccess(userId,scope);
  if(!user?.teamIds.length)return [];
  return effectiveAgentIds(await readWorkforceTeams(config),user.teamIds);
}

export async function getUserAgentAccess(userId: string, scope: string): Promise<{ role: string | null; teamIds: string[]; knowledgeAccess: KnowledgeAccess; teamChatEnabled: boolean; pluginAccess: Record<string, PluginLevel>; taskAccess: TaskLevel } | null> {
  await ensureAgentAccessSchema();
  const result = await portalDataPool().query(`
    SELECT u.role, COALESCE(a.team_ids, ARRAY[]::TEXT[]) AS team_ids, COALESCE(a.knowledge_access, 'none') AS knowledge_access, COALESCE(a.team_chat_enabled, FALSE) AS team_chat_enabled, COALESCE(a.plugin_access, '{}'::JSONB) AS plugin_access, COALESCE(a.task_access, 'team') AS task_access
    FROM ai_portal."user" u
    LEFT JOIN ai_portal.agent_access a ON a.user_id = u.id AND a.directory_scope = $2
    WHERE u.id = $1`, [userId, scope]);
  const row = result.rows[0];
  return row ? { role: row.role, teamIds: row.team_ids, knowledgeAccess: parseKnowledgeAccess(row.knowledge_access) ?? 'none', teamChatEnabled: row.team_chat_enabled === true, pluginAccess: parsePluginAccess(row.plugin_access), taskAccess: parseTaskLevel(row.task_access) ?? 'none' } : null;
}

/** Check the authoritative directory before storing grants. Removed UUIDs are never reused. */
export async function setUserAgentAccess(userId: string, scope: string, teamIds: string[], knowledgeAccess?: KnowledgeAccess, teamChatEnabled?: boolean, pluginAccess?: Record<string, PluginLevel>, taskAccess?: TaskLevel): Promise<boolean> {
  const teams=await readWorkforceTeams(teamConfigForScope(scope));
  if(teamIds.some(id=>!teams.some(t=>t.id===id)))return false;
  await ensureAgentAccessSchema();
  const result = await portalDataPool().query(`
    INSERT INTO ai_portal.agent_access (user_id, directory_scope, team_ids, knowledge_access, team_chat_enabled, plugin_access, task_access)
    SELECT id, $2, $3::TEXT[], COALESCE($4::TEXT, 'none'), COALESCE($5::BOOLEAN, FALSE), COALESCE($6::JSONB, '{}'::JSONB), COALESCE($7::TEXT, 'team') FROM ai_portal."user"
    WHERE id = $1 AND NOT ('admin' = ANY(string_to_array(COALESCE(role, 'user'), ',')))
    ON CONFLICT (user_id, directory_scope)
    DO UPDATE SET team_ids = EXCLUDED.team_ids, agent_ids = '{}', knowledge_access = COALESCE($4::TEXT, ai_portal.agent_access.knowledge_access), team_chat_enabled = COALESCE($5::BOOLEAN, ai_portal.agent_access.team_chat_enabled), plugin_access = ai_portal.agent_access.plugin_access || COALESCE($6::JSONB, '{}'::JSONB), task_access = COALESCE($7::TEXT, ai_portal.agent_access.task_access)
    RETURNING user_id`, [userId, scope, teamIds, knowledgeAccess ?? null, teamChatEnabled ?? null, pluginAccess ? JSON.stringify(pluginAccess) : null, taskAccess ?? null]);
  return (result.rowCount ?? 0) > 0;
}

/** Plugin samt Daten entfernt: auch seine Benutzerrechte löschen, damit eine spätere Neuinstallation niemanden still berechtigt. */
export async function clearPluginAccess(scope: string, pluginId: string): Promise<void> {
  await ensureAgentAccessSchema();
  await portalDataPool().query(`UPDATE ai_portal.agent_access SET plugin_access = plugin_access - $2::TEXT WHERE directory_scope = $1 AND plugin_access ? $2::TEXT`, [scope, pluginId]);
}

export async function listPortalTeams(scope: string, userId: string, admin: boolean, liveIds: string[], grantedTeamIds?: string[]): Promise<PortalTeam[]> {
  const config=teamConfigForScope(scope);
  const granted=admin?null:grantedTeamIds??(await getUserAgentAccess(userId,scope))?.teamIds??[];
  if(granted!==null&&!granted.length)return [];
  const teams=await readWorkforceTeams(config);
  const live=new Set(liveIds);
  return teams.filter(t=>granted===null||granted.includes(t.id)).map(t=>({...t,agentIds:t.agentIds.filter(id=>live.has(id))}));
}

/** Menschen in Teams: aktive Portal-Benutzer mit Teamfreigabe in diesem Verzeichnis. Sichtbarkeit regelt visibleTeamPeople. */
export async function listTeamPeople(scope: string, includeUnassigned = false): Promise<TeamPerson[]> {
  await ensureAgentAccessSchema();
  const result = await portalDataPool().query(`
    SELECT u.id, u.name, u.image, u.role, COALESCE(a.team_ids, ARRAY[]::TEXT[]) AS team_ids
    FROM ai_portal."user" u
    LEFT JOIN ai_portal.agent_access a ON a.user_id = u.id AND a.directory_scope = $1
    WHERE u.banned IS NOT TRUE AND ($2::BOOLEAN OR cardinality(a.team_ids) > 0)
    ORDER BY u.name`, [scope, includeUnassigned]);
  return result.rows.map(r => ({ id: String(r.id), name: String(r.name ?? ""), image: typeof r.image === "string" ? r.image : null, role: portalPersonRole(r.role), teamIds: (r.team_ids as string[]) ?? [] }));
}

/** Benutzer ohne Zugriff auf Aufgaben: Ihnen lässt sich keine Aufgabe geben, sie könnten sie nicht sehen. */
export async function usersWithoutTasks(scope: string): Promise<Set<string>> {
  await ensureAgentAccessSchema();
  const result = await portalDataPool().query(`SELECT user_id FROM ai_portal.agent_access WHERE directory_scope = $1 AND task_access = 'none'`, [scope]);
  return new Set(result.rows.map(r => String(r.user_id)));
}

/** Team-Editor: Menschen in genau einem Team ergänzen oder entfernen, in einer Transaktion; übrige Freigaben bleiben. */
export async function setTeamPeople(scope: string, teamId: string, add: readonly string[], remove: readonly string[]): Promise<boolean> {
  await ensureAgentAccessSchema();
  const client = await portalDataPool().connect();
  try {
    await client.query("BEGIN");
    const known = await client.query(`SELECT count(*)::INT AS n FROM ai_portal."user" WHERE id = ANY($1::TEXT[]) AND banned IS NOT TRUE`, [[...add, ...remove]]);
    if (known.rows[0]?.n !== new Set([...add, ...remove]).size) { await client.query("ROLLBACK"); return false; }
    if (add.length) await client.query(`
      INSERT INTO ai_portal.agent_access (user_id, directory_scope, team_ids)
      SELECT u.id, $1, ARRAY[$2::TEXT] FROM ai_portal."user" u WHERE u.id = ANY($3::TEXT[])
      ON CONFLICT (user_id, directory_scope)
      DO UPDATE SET team_ids = CASE WHEN $2::TEXT = ANY(ai_portal.agent_access.team_ids) THEN ai_portal.agent_access.team_ids ELSE array_append(ai_portal.agent_access.team_ids, $2::TEXT) END`, [scope, teamId, add]);
    if (remove.length) await client.query(`UPDATE ai_portal.agent_access SET team_ids = array_remove(team_ids, $2::TEXT) WHERE directory_scope = $1 AND user_id = ANY($3::TEXT[])`, [scope, teamId, remove]);
    await client.query("COMMIT");
    return true;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; } finally { client.release(); }
}

/** Use one snapshot for the team filter and effective grants in each directory response. */
export async function getDirectoryAccess(userId:string,role:string|null|undefined,directoryUrl:string,liveIds:string[]) {
  const admin=isAdministrator(role);
  const scope=directoryScope(directoryUrl);
  const user=admin?null:await getUserAgentAccess(userId,scope);
  const teams=await listPortalTeams(scope,userId,admin,liveIds,user?.teamIds??[]);
  // Team als Empfänger im Chat: Teammitgliedschaft genügt (Entscheidung D2, 2026-12-13), kein eigener Schalter mehr.
  return {teams,grants:admin?null:effectiveAgentIds(teams,teams.map(t=>t.id)),teamChatEnabled:admin||teams.length>0,taskLevel:(admin?"team":user?.taskAccess??"none") as TaskLevel};
}
export async function createPortalTeam(scope: string, name: string, agentIds: string[], mission?: string): Promise<string|null> {
  const id=randomUUID();
  return await mutateWorkforceTeam(teamConfigForScope(scope),{action:"create",id,version:0,name,agentIds,mission})?id:null;
}
export async function updatePortalTeam(scope: string, id: string, version: number, name: string, agentIds: string[], mission?: string): Promise<boolean> {
  return mutateWorkforceTeam(teamConfigForScope(scope),{action:"update",id,version,name,agentIds,mission});
}
export async function deletePortalTeam(scope: string, id: string, version: number): Promise<boolean> {
  if (id === DEFAULT_TEAM_ID) return false;
  return mutateWorkforceTeam(teamConfigForScope(scope),{action:"delete",id,version});
}
