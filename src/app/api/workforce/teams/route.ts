import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { directoryScope, listPortalTeams, createPortalTeam, updatePortalTeam, deletePortalTeam } from "@/lib/agent-access";
import { parseAgentIds } from "@/lib/agent-access-policy";
import { parseTeamName, parseTeamMission, validTeamId, teamMembership, DEFAULT_TEAM_ID } from "@/lib/team-access-policy";
import { readPersonnelSnapshot } from "@/lib/personnel-metadata";
import { projectPortraits, projectJobTitles, projectPublicSummaries } from "@/lib/dashboard-portrait-policy";
import { readWorkforceTeams } from "@/lib/team-directory-gateway";
import { checkPortalLimit, readPortalLimits } from "@/lib/portal-limits";
import { getAuth } from "@/lib/auth";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { listTeamPeople, setTeamPeople } from "@/lib/agent-access";
import { parsePersonIds } from "@/lib/team-people-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, {status, headers: {"Cache-Control":"no-store"}});
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, {admin:true});
  if (blocked) return blocked;
  try {
    const config = readWorkforceConfig();
    if (!config) return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);
    const scope = directoryScope(config.directoryUrl);
    // Personalakten und Menschen parallel zum Verzeichnis lesen (eine n8n-Runde weniger beim Seitenaufruf).
    const personnelRead = readPersonnelSnapshot(config);
    const peopleRead = listTeamPeople(scope, true).catch(()=>null);
    // Teamlimit nur zur Anzeige (Neues Team sperren); maßgeblich bleibt die Prüfung beim Anlegen.
    const limitsRead = readPortalLimits().catch(()=>null);
    const directory = await createWorkforceGateway(config).getDirectory();
    const [teams, personnel] = await Promise.all([listPortalTeams(scope, "", true, directory.agents.map(a=>a.id)), personnelRead]);
    const {rows,createEnabled}=personnel;
    const agents = projectPublicSummaries(projectJobTitles(projectPortraits(directory.agents, rows), rows), rows);
    // Alle aktiven Portal-Benutzer mit ihren Teamfreigaben (auch ohne Team, für den Team-Editor).
    // Fehlen die Portaldaten, bleibt die Ansicht bei den KI-Mitarbeitern.
    const known = new Set(teams.map(t=>t.id));
    const people = await peopleRead.then(rows=>rows?rows.map(p=>({...p,teamIds:p.teamIds.filter(id=>known.has(id))})):null);
    const limits = await limitsRead;
    return json({scope, agents, teams, createEnabled, ...(people?{people}:{}), ...(limits?{teamLimit:limits.teams}:{})});
  } catch (error) { return workforceError(error); }
}
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, {admin:true,write:true});
  if (blocked) return blocked;
  try {
    if (Number(request.headers.get("content-length")||0)>25000) return json({error:"Anfrage zu groß."},413);
    const raw = await request.text();
    if (raw.length>25000) return json({error:"Anfrage zu groß."},413);
    const body: unknown = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({error:"Ungültige Anfrage."},400);
    const input = body as Record<string,unknown>;
    const config = readWorkforceConfig();
    if (!config) return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);
    const scope = directoryScope(config.directoryUrl);
    if (input.action === "membership") {
      // Personalakte: genau einen Agenten in genau einem Team ergänzen oder entfernen; übrige Mitglieder, Name und Mission bleiben unberührt.
      const id = input.id, agentId = parseAgentIds([input.agentId])?.[0], member = input.member;
      if (!validTeamId(id) || !agentId || typeof member !== "boolean") return json({error:"Ungültige Teamzuordnung."},400);
      if (member && !(await createWorkforceGateway(config).getDirectory()).agents.some(a=>a.id===agentId)) return json({error:"Agentenverzeichnis wurde geändert. Bitte neu laden."},409);
      const team = (await readWorkforceTeams(config)).find(t=>t.id===id);
      if (!team) return json({error:"Team nicht gefunden. Bitte neu laden."},409);
      const agentIds = teamMembership(team.agentIds, agentId, member);
      if (agentIds && !await updatePortalTeam(scope,team.id,team.version,team.name,agentIds)) return json({error:"Teamänderung nicht bestätigt oder Versionskonflikt. Bitte neu laden."},409);
      return json({ok:true});
    }
    if (input.scope !== scope) return json({error:"AI-Workforce wurde geändert. Bitte neu laden."},409);
    if (input.action === "people") {
      // Team-Editor: Menschen = Teamfreigaben im Portal (ai_portal), keine Änderung an n8n.
      const id = input.id, add = parsePersonIds(input.add), remove = parsePersonIds(input.remove);
      if (!validTeamId(id) || !add || !remove || add.some(u=>remove.includes(u))) return json({error:"Ungültige Teamzuordnung."},400);
      if (!(await readWorkforceTeams(config)).some(t=>t.id===id)) return json({error:"Team nicht gefunden. Bitte neu laden."},409);
      const session = await getAuth().api.getSession({headers:request.headers});
      // Systembetreuer ändern keine Administratorkonten (gleiche Regel wie die Benutzerverwaltung).
      if (!isSystemAdministrator(session?.user.role) && (await listTeamPeople(scope,true)).some(p=>p.role==="admin"&&(add.includes(p.id)||remove.includes(p.id)))) return json({error:"Administratorkonten ändert nur ein Administrator."},403);
      if (!await setTeamPeople(scope,id,add,remove)) return json({error:"Benutzer nicht mehr verfügbar. Bitte neu laden."},409);
      return json({ok:true});
    }
    const action = input.action;
    if (action !== "create" && action !== "update" && action !== "delete") return json({error:"Ungültige Team-Aktion."},400);
    const id = input.id, version = input.version;
    if (action !== "create" && (!validTeamId(id) || typeof version !== "number" || !Number.isSafeInteger(version) || version < 1)) return json({error:"Gültige Team-Version erforderlich."},400);
    if (action === "delete") {
      if (id === DEFAULT_TEAM_ID) return json({error:"Das Standardteam kann nicht gelöscht werden."},409);
      if (!await deletePortalTeam(scope,id as string,version as number)) return json({error:"Teamänderung nicht bestätigt oder Versionskonflikt. Bitte neu laden."},409);
      return json({ok:true});
    }
    const name = parseTeamName(input.name), agentIds = parseAgentIds(input.agentIds);
    const mission = input.mission === undefined ? undefined : parseTeamMission(input.mission);
    if (mission === null) return json({error:"Ungültige Team-Mission (maximal 2.000 Zeichen)."},400);
    if (mission !== undefined && !(await readWorkforceTeams(config)).every(t=>t.mission!==undefined)) return json({error:"Die verbundene AI-Workforce unterstützt Team-Missionen noch nicht."},409);
    if (!name || !agentIds) return json({error:"Ungültiger Teamname oder Agentenauswahl."},400);
    const directory = await createWorkforceGateway(config).getDirectory();
    const liveIds = new Set(directory.agents.map(a=>a.id));
    if (agentIds.some(id=>!liveIds.has(id))) return json({error:"Agentenverzeichnis wurde geändert. Bitte neu laden."},409);
    if (action === "create") {
      const limit=await checkPortalLimit("teams",(await readWorkforceTeams(config)).length);
      if (limit) return json({error:limit,code:"limit"},409);
      const created=await createPortalTeam(scope,name,agentIds,mission);
      return created?json({id:created},201):json({error:"Team konnte nicht angelegt werden. Name oder Verzeichnisstand prüfen und neu laden."},409);
    }
    if (!await updatePortalTeam(scope,id as string,version as number,name,agentIds,mission)) return json({error:"Teamänderung nicht bestätigt oder Versionskonflikt. Bitte neu laden."},409);
    return json({ok:true});
  } catch (error) {
    if (error instanceof SyntaxError) return json({error:"Ungültige Anfrage."},400);
    return workforceError(error);
  }
}
