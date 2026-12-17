import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { getAuth } from "@/lib/auth";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";
import { MANAGE_ACTIONS, parseIngress, parseTriggerRequest, parseTriggers, parseTriggerTypes, summarizeTriggers } from "@/lib/agent-triggers";
import { FacadeError, callFacade, canSeeMember } from "@/lib/agent-triggers-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (e: unknown) => e instanceof FacadeError ? reply({ error: e.message }, e.status) : reply({ error: "Auslöser nicht verfügbar." }, 502);

async function list(memberId: number) {
  const triggers = parseTriggers(await callFacade("triggers", { action: "list", memberId }, false));
  if (!triggers) throw new FacadeError(502, "Ungültige Antwort der Workforce.");
  return triggers.filter(t => t.memberId === memberId);
}

/** Auslöser eines KI-Mitarbeiters. Administratoren und Systembetreuer sehen alles, andere Berechtigte nur Art, Name und Status. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const param = request.nextUrl.searchParams.get("memberId");
  const memberId = Number(param);
  if (param !== null && (!Number.isSafeInteger(memberId) || memberId < 1)) return reply({ error: "Ungültige Mitarbeiter-ID." }, 400);
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
    const operate = isAdministrator(session.user.role), manage = isSystemAdministrator(session.user.role);
    // Ohne memberId: Übersicht aller Auslöser für System Setup › E-Mail (Status je Postfach), nur Administratoren und Systembetreuer.
    if (param === null) {
      if (!operate) return reply({ error: "Keine Berechtigung." }, 403);
      const all = parseTriggers(await callFacade("triggers", { action: "list" }, false));
      return all ? reply({ version: 1, triggers: all }) : reply({ error: "Ungültige Antwort der Workforce." }, 502);
    }
    if (!operate) {
      if (!await canSeeMember(request.headers, memberId)) return reply({ error: "Personalakte nicht gefunden." }, 404);
      return reply({ version: 1, triggers: summarizeTriggers(await list(memberId)), canManage: false, canOperate: false });
    }
    const [triggers, types] = await Promise.all([list(memberId), manage ? callFacade("triggers", { action: "types" }, false).then(parseTriggerTypes) : Promise.resolve([])]);
    return reply({ version: 1, triggers, types: types ?? [], canManage: manage, canOperate: true });
  } catch (e) { return fail(e); }
}

/** Anlegen, Ändern, Entfernen nur Administratoren; Pausieren, Fortsetzen und Eingänge auch Systembetreuer. Änderungen gelten sofort. */
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, write: true });
  if (blocked) return blocked;
  const raw = await request.text();
  if (raw.length > 4000) return reply({ error: "Anfrage zu groß." }, 413);
  let req: ReturnType<typeof parseTriggerRequest> = null;
  try { req = parseTriggerRequest(JSON.parse(raw)); } catch { req = null; }
  if (!req) return reply({ error: "Angaben unvollständig oder ungültig." }, 400);
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if ((MANAGE_ACTIONS as readonly string[]).includes(req.action) && !isSystemAdministrator(session?.user.role)) return reply({ error: "Nur Administratoren legen Auslöser an, ändern oder entfernen sie." }, 403);
    const out = await callFacade("triggers", req, req.action !== "log");
    if (req.action === "log") {
      const entries = parseIngress(out);
      if (!entries) return reply({ error: "Ungültige Antwort der Workforce." }, 502);
      return reply({ version: 1, triggerId: req.id, entries });
    }
    const triggers = parseTriggers(out);
    if (!triggers) return reply({ error: "Ungültige Antwort der Workforce." }, 502);
    const message = typeof (out as { message?: unknown }).message === "string" ? ((out as { message: string }).message).slice(0, 300) : undefined;
    return reply({ version: 1, triggers, ...(message ? { message } : {}) });
  } catch (e) { return fail(e); }
}
