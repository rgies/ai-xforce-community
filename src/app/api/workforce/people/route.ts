import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { isAdministrator } from "@/lib/agent-access-policy";
import { directoryScope, getDirectoryAccess, getUserAgentAccess, listPortalTeams } from "@/lib/agent-access";
import { readPersonnelRows } from "@/lib/personnel-metadata";
import { readPersonalProfile } from "@/lib/profile-store";
import { portalPersonId } from "@/lib/sprint-server";
import { readPortalPerson } from "@/lib/team-people-server";
import { installedPlugins } from "@/lib/plugin-access";
import { canOpenPersonFile, contactAgentIds, type PersonFile } from "@/lib/team-people-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Personalakte eines Menschen: nur Portaldaten, nur für Admins, die Person selbst und Mitglieder eines gemeinsamen Teams. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const id = request.nextUrl.searchParams.get("id") ?? "";
    if (!id || id.length > 200) return json({ error: "Ungültige Anfrage." }, 400);
    const config = readWorkforceConfig();
    if (!config) return json({ error: "Bitte zuerst die AI-Workforce verbinden." }, 409);
    const admin = isAdministrator(session.user.role), self = session.user.id === id;
    const scope = directoryScope(config.directoryUrl);
    const live = (await createWorkforceGateway(config).getDirectory()).agents.map(a => a.id);
    const [person, access, access2] = await Promise.all([readPortalPerson(id), getUserAgentAccess(id, scope), admin ? null : getDirectoryAccess(session.user.id, session.user.role, config.directoryUrl, live)]);
    const visibleTeams = admin ? await listPortalTeams(scope, "", true, live) : access2?.teams ?? [];
    const teams = visibleTeams.filter(t => access?.teamIds.includes(t.id)).map(t => ({ id: t.id, name: t.name }));
    // Unbekannte und nicht freigegebene Personen sind nicht unterscheidbar.
    if (!person || !canOpenPersonFile({ id: session.user.id, admin }, id, teams.map(t => t.id))) return json({ error: "Personalakte nicht verfügbar." }, 404);
    const [profile, rows] = await Promise.all([readPersonalProfile(id, person.name).catch(() => null), readPersonnelRows(config).catch(() => [])]);
    const plugins = admin || self ? (await installedPlugins()).filter(p => p.menu) : [];
    const permitted = admin ? live : access2?.grants ?? [];
    const file: PersonFile = {
      id, name: person.name, firstName: profile?.firstName ?? "", lastName: profile?.lastName ?? "", image: person.image, role: person.role, profession: profile?.profession ?? "", mission: profile?.mission ?? "",
      self, teams, contactFor: contactAgentIds(rows, portalPersonId(id), permitted),
      ...(admin || self ? { private: { email: person.email, bio: profile?.bio ?? "", teamChatEnabled: access?.teamChatEnabled === true, // Wirksames Recht wie getKnowledgeAccess: Admins und Systembetreuer verwalten das Wissen immer.
      knowledgeAccess: isAdministrator(person.role) ? "manager" : access?.knowledgeAccess ?? "none",
      taskAccess: isAdministrator(person.role) ? "team" as const : access?.taskAccess ?? "none" as const,
      plugins: plugins.map(p => ({ id: p.pluginId, label: p.menu!.label, level: isAdministrator(person.role) ? "manager" : access?.pluginAccess[p.pluginId] ?? "none" })) } } : {}),
    };
    return json({ version: 1, person: file });
  } catch {
    return json({ error: "Personalakte momentan nicht verfügbar." }, 503);
  }
}
