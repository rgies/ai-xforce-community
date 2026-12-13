import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { canSendDirect } from "@/lib/direct-policy";
import { directDirectory } from "@/lib/direct-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Menschen, die der Benutzer im Chat erreichen kann: Administratoren alle, sonst Menschen mit gemeinsamem Team. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401 });
    const { self, people } = await directDirectory(session.user);
    const viewer = { id: session.user.id, admin: self?.admin ?? false, teamIds: self?.teamIds ?? [] };
    const reachable = [...people.values()].filter(p => canSendDirect(viewer, p, false))
      .map(p => ({ id: p.id, name: p.name, image: p.image, role: p.role, teams: p.teams }))
      .sort((a, b) => a.name.localeCompare(b.name, "de", { sensitivity: "base" }));
    return NextResponse.json({ version: 1, people: reachable }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Menschen momentan nicht verfügbar." }, { status: 503 });
  }
}
