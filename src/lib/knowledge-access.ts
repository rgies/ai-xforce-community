import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { directoryScope, getUserAgentAccess } from "@/lib/agent-access";
import { isAdministrator } from "@/lib/agent-access-policy";
import { canAccessKnowledge, type KnowledgeAccess } from "@/lib/knowledge-access-policy";

export async function getKnowledgeAccess(userId: string, role: string | null | undefined, directoryUrl?: string): Promise<KnowledgeAccess> {
  if (isAdministrator(role)) return "manager";
  if (!directoryUrl) return "none";
  const user = await getUserAgentAccess(userId, directoryScope(directoryUrl));
  return user?.knowledgeAccess ?? "none";
}

/** Page/navigation fail closed without preventing access to other portal modules. */
export async function dashboardKnowledgeAccess(userId: string, role: string | null | undefined): Promise<KnowledgeAccess> {
  try {
    if (isAdministrator(role)) return "manager";
    return await getKnowledgeAccess(userId, role, readWorkforceConfig()?.directoryUrl);
  } catch { return "none"; }
}

const deny = (error: string, status: number) => NextResponse.json({error}, {status, headers:{"Cache-Control":"no-store"}});
/** Authorization is evaluated for the authenticated human and the exact configured facade. */
export async function authorizeKnowledge(request: NextRequest, action: string, write = false) {
  const blocked = await guardWorkforceRequest(request, {write});
  if (blocked) return blocked;
  try {
    const session = await getAuth().api.getSession({headers:request.headers});
    if (!session) return deny("Anmeldung erforderlich.",401);
    const config = readWorkforceConfig();
    const level = await getKnowledgeAccess(session.user.id, session.user.role, config?.directoryUrl);
    if (!canAccessKnowledge(level, action)) return deny("Keine Berechtigung für diese Wissensaktion.",403);
    if (!config) return deny("Bitte zuerst AI-Workforce verbinden.",409);
    return {session, config, level};
  } catch { return deny("Wissensberechtigungen konnten nicht geprüft werden.",503); }
}
