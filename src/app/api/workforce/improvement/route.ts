import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { callImprovement, improvementActor, ImprovementError } from "@/lib/improvement-server";
import { parseImproveState, parseMemberImprovement, readImproveRequest, type ImproveRequest } from "@/lib/improvement-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const failed = (error: unknown) => error instanceof ImprovementError ? json({ error: error.message, unavailable: error.unavailable }, error.status) : json({ error: "Selbstverbesserung nicht eindeutig verfügbar. Bitte Stand prüfen." }, 502);

/** Ohne `memberId` der ganze Stand (nur Administratoren), mit `memberId` die Hinweise eines KI-Mitarbeiters (auch Systembetreuer). */
export async function GET(request: NextRequest) {
  const param = request.nextUrl.searchParams.get("memberId"), memberId = Number(param);
  const denied = await guardWorkforceRequest(request, param === null ? { system: true } : { admin: true }); if (denied) return denied;
  if (param !== null && !(Number.isSafeInteger(memberId) && memberId > 0)) return json({ error: "Ungültiger KI-Mitarbeiter." }, 400);
  try { return json(param === null ? parseImproveState(await callImprovement({ action: "read" })) : parseMemberImprovement(await callImprovement({ action: "member", memberId }))); }
  catch (error) { return failed(error); }
}

/** Einstellen und Prüfen nur für Administratoren; über Hinweise entscheiden und Beobachtungen eintragen dürfen auch Systembetreuer, aber nur je KI-Mitarbeiter. */
export async function POST(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { admin: true, write: true }); if (denied) return denied;
  try {
    const raw = await request.text(); if (raw.length > 2000) return json({ error: "Anfrage zu groß." }, 413);
    let input: ImproveRequest; try { input = readImproveRequest(JSON.parse(raw)); } catch { return json({ error: "Ungültige Anfrage." }, 400); }
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const member = input.action === "note" || input.action === "removeNote" || input.action === "decide" && input.memberId !== undefined;
    if (!member && !isSystemAdministrator(session.user.role)) return json({ error: "Administratorrechte erforderlich." }, 403);
    const value = await callImprovement({ ...input, actor: improvementActor(session.user) }, 20_000);
    return json(member ? parseMemberImprovement(value) : parseImproveState(value));
  } catch (error) { return failed(error); }
}
