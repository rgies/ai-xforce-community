import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { getDirectoryAccess } from "@/lib/agent-access";
import { filterAgents } from "@/lib/agent-access-policy";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";
import { readPersonnelRows } from "@/lib/personnel-metadata";
import { projectJobTitles, projectPortraits } from "@/lib/dashboard-portrait-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  try {
    const config = readWorkforceConfig();
    if (!config) return NextResponse.json({
      configured: false, agents: [], experts: [], teams: [],
    }, { headers: { "Cache-Control": "no-store" } });
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401 });
    const include = new Set(request.nextUrl.searchParams.get("include")?.split(",") ?? []);
    // Personalakten parallel zum Verzeichnis lesen; sie werden nur für berechtigte Agenten ausgewertet.
    const personnel = include.has("jobTitle") || include.has("portrait") ? readPersonnelRows(config) : Promise.resolve([]);
    const directory = await createWorkforceGateway(config).getDirectory();
    const {grants,teams}=await getDirectoryAccess(session.user.id,session.user.role,config.directoryUrl,directory.agents.map(a=>a.id));
    const permitted = filterAgents(directory.agents, grants);
    const rows = permitted.length ? await personnel : [];
    const titled = include.has("jobTitle") ? projectJobTitles(permitted, rows) : permitted;
    const agents = include.has("portrait") ? projectPortraits(titled, rows) : titled;
    return NextResponse.json({ configured: true, ...directory, agents, teams }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) { return workforceError(error); }
}
