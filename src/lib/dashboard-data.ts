import { cache } from "react";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway, type WorkforceAgent } from "@/lib/workforce-gateway";
import { getDirectoryAccess } from "@/lib/agent-access";
import { filterAgents, isSystemAdministrator } from "@/lib/agent-access-policy";
import type { TaskLevel } from "@/lib/task-access-policy";
import type { PortalTeam } from "@/lib/team-access-policy";
import { createPromptGateway } from "@/lib/prompt-gateway";
import { ensureChatSchema, portalDataPool } from "@/lib/chat-store";

export type DashboardDirectory = { status: "ready" | "not-configured" | "unavailable" | "access-unavailable"; agents: WorkforceAgent[]; teams?: PortalTeam[]; /** Nur gesetzt, wenn die Workforce Aufgabenrechte kennt und dieser Benutzer Aufgaben nutzen darf. */ taskAccessVersion?: 1; taskLevel?: TaskLevel; teamChatEnabled?: boolean };
export type DashboardDay = { day: string; requests: number; replies: number };
export type DashboardActivity = { days: DashboardDay[]; conversations: number; recent: { id: string; title: string; updatedAt: string }[] };

// React cache is request-local. Never share a filtered directory between users or requests.
export const dashboardDirectory = cache(async (userId: string, role: string | null | undefined): Promise<DashboardDirectory> => {
  try {
    const config = readWorkforceConfig();
    if (!config) return { status: "not-configured", agents: [] };
    const directory = await createWorkforceGateway(config).getDirectory();
    try {
      const {grants,teams,teamChatEnabled,taskLevel}=await getDirectoryAccess(userId,role,config.directoryUrl,directory.agents.map(a=>a.id));
      const agents = filterAgents(directory.agents, grants);
      return { status: "ready", agents, teams, teamChatEnabled, taskLevel, ...(directory.taskAccessVersion===1&&taskLevel!=="none"?{taskAccessVersion:1 as const}:{}) };
    } catch { return { status: "access-unavailable", agents: [] }; }
  } catch { return { status: "unavailable", agents: [] }; }
});

export const dashboardPrompt = cache(async (role: string | null | undefined): Promise<{ status: "ready"; version: string } | { status: "not-configured" | "unavailable" | "forbidden" }> => {
  if (!isSystemAdministrator(role)) return { status: "forbidden" };
  try {
    const config = readWorkforceConfig();
    if (!config) return { status: "not-configured" };
    const prompt = await createPromptGateway(config).read();
    return { status: "ready", version: prompt.version };
  } catch { return { status: "unavailable" }; }
});

// These are personal portal messages, not n8n execution or billing records.
// No message content is queried, and even administrators only see their own history.
export const dashboardActivity = cache(async (userId: string): Promise<DashboardActivity | null> => {
  try {
    await ensureChatSchema();
    const db = portalDataPool();
    const [daily, total, recent] = await Promise.all([
      db.query(`
        WITH bounds AS (SELECT (NOW() AT TIME ZONE 'UTC')::date AS today),
        counts AS (
          SELECT (m.created_at AT TIME ZONE 'UTC')::date AS day,
            count(*) FILTER (WHERE m.role = 'user' AND m.agent_id <> '' AND COALESCE(m.sender_id, c.user_id) = $1)::int AS requests,
            count(*) FILTER (WHERE m.role = 'agent' AND m.status = 'completed')::int AS replies
          FROM ai_portal.messages m
          JOIN ai_portal.conversations c ON c.id = m.conversation_id
          WHERE c.user_id = $1 AND m.created_at >=
            (((SELECT today FROM bounds) - 29)::timestamp AT TIME ZONE 'UTC')
          GROUP BY 1
        )
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
          COALESCE(counts.requests, 0)::int AS requests, COALESCE(counts.replies, 0)::int AS replies
        FROM bounds CROSS JOIN LATERAL generate_series(today - 29, today, interval '1 day') d(day)
        LEFT JOIN counts ON counts.day = d.day::date ORDER BY d.day`, [userId]),
      db.query(`SELECT count(*)::int AS total FROM ai_portal.conversations c WHERE (c.user_id = $1 OR EXISTS (SELECT 1 FROM ai_portal.conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = $1))`, [userId]),
      db.query(`SELECT c.id, c.title, c.updated_at AS "updatedAt" FROM ai_portal.conversations c
        WHERE (c.user_id = $1 OR EXISTS (SELECT 1 FROM ai_portal.conversation_members cm WHERE cm.conversation_id = c.id AND cm.user_id = $1)) ORDER BY c.updated_at DESC, c.id DESC LIMIT 5`, [userId]),
    ]);
    return { days: daily.rows as DashboardDay[], conversations: Number(total.rows[0].total),
      recent: recent.rows.map(r => ({ id: String(r.id), title: String(r.title), updatedAt: new Date(r.updatedAt).toISOString() })) };
  } catch { return null; }
});
