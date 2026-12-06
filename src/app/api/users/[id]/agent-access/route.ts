import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { directoryScope, getUserAgentAccess, setUserAgentAccess, listPortalTeams } from "@/lib/agent-access";
import { isAdministrator } from "@/lib/agent-access-policy";
import { parseKnowledgeAccess } from "@/lib/knowledge-access-policy";
import { parseTeamIds } from "@/lib/team-access-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const json = (data: object, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function GET(request: NextRequest, context: Context) {
  const blocked = await guardWorkforceRequest(request, { admin: true });
  if (blocked) return blocked;
  try {
    const { id } = await context.params;
    const config = readWorkforceConfig();
    if (!config) return json({ error: "Bitte zuerst die AI-Workforce verbinden." }, 409);
    const scope = directoryScope(config.directoryUrl);
    const user = await getUserAgentAccess(id, scope);
    if (!user) return json({ error: "Benutzer nicht gefunden." }, 404);
    if (isAdministrator(user.role)) return json({ error: "Administratoren haben Zugriff auf alle Agenten." }, 409);
    const directory = await createWorkforceGateway(config).getDirectory();
    const teams = await listPortalTeams(scope, id, true, directory.agents.map(a=>a.id));
    return json({ scope, teams, knowledgeAccess: user.knowledgeAccess, teamChatEnabled: user.teamChatEnabled, teamIds: user.teamIds.filter(id=>teams.some(t=>t.id===id)) });
  } catch (error) { return workforceError(error); }
}

export async function PUT(request: NextRequest, context: Context) {
  const blocked = await guardWorkforceRequest(request, { admin: true, write: true });
  if (blocked) return blocked;
  try {
    if (Number(request.headers.get("content-length") || 0) > 25000) return json({ error: "Anfrage zu groß." }, 413);
    const raw = await request.text();
    if (raw.length > 25000) return json({ error: "Anfrage zu groß." }, 413);
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object") return json({ error: "Ungültige Freigaben." }, 400);
    const input = body as Record<string, unknown>;
    const teamIds = parseTeamIds(input.teamIds);
    const knowledgeAccess = parseKnowledgeAccess(input.knowledgeAccess);
    const teamChatEnabled = typeof input.teamChatEnabled === "boolean" ? input.teamChatEnabled : undefined;
    if (!teamIds || ("teamChatEnabled" in input && teamChatEnabled === undefined) || ("knowledgeAccess" in input && !knowledgeAccess) || Object.keys(input).some(key => key !== "scope" && key !== "teamIds" && key !== "knowledgeAccess" && key !== "teamChatEnabled"))
      return json({error:"Ungültige Berechtigungen. Bitte neu laden."},400);
    const config = readWorkforceConfig();
    if (!config) return json({ error: "Bitte zuerst die AI-Workforce verbinden." }, 409);
    const scope = directoryScope(config.directoryUrl);
    if (input.scope !== scope) return json({ error: "AI-Workforce wurde geändert. Bitte neu laden." }, 409);
    const { id } = await context.params;
    if (!await setUserAgentAccess(id, scope, teamIds, knowledgeAccess ?? undefined, teamChatEnabled)) return json({ error: "Benutzer oder Team nicht mehr verfügbar. Bitte neu laden." }, 409);
    const saved = await getUserAgentAccess(id, scope);
    return json({ teamIds, knowledgeAccess: saved?.knowledgeAccess ?? 'none', teamChatEnabled: saved?.teamChatEnabled === true });
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Ungültige Anfrage." }, 400);
    return workforceError(error);
  }
}
