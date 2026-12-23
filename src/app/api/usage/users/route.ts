import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { isSystemAdministrator } from "@/lib/agent-access-policy";
import { portalPersonId } from "@/lib/sprint-server";
import { callUsage, readPortalUserRole, usageActor, UsageError } from "@/lib/usage-server";
import { isPreset, parseUsageUsers, usageCard, type UsageUsers } from "@/lib/usage-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const USER_ID = /^[A-Za-z0-9_-]{1,128}$/;
const failed = (error: unknown) => error instanceof UsageError ? json({ error: error.message, unavailable: error.unavailable }, error.status) : json({ error: "Verbrauchsdaten nicht verfügbar." }, 502);
const project = (data: UsageUsers, ids: string[]) => {
  const byPerson = new Map(data.persons.map(p => [p.personId, p]));
  return Object.fromEntries(ids.flatMap(id => {
    const p = byPerson.get(portalPersonId(id));
    return p ? [[id, { ...usageCard(p.preset ?? data.defaultPreset, data.presets, p.windows), assigned: p.preset, credits: { h4: p.windows.h4?.credits ?? 0, d7: p.windows.d7?.credits ?? 0 } }]] : [];
  }));
};

/** Verbrauch der Benutzer einer Seite der Benutzerverwaltung (Administratoren und Systembetreuer). */
export async function GET(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { admin: true }); if (denied) return denied;
  const ids = [...new Set((request.nextUrl.searchParams.get("ids") ?? "").split(",").filter(Boolean))];
  if (!ids.length || ids.length > 50 || !ids.every(id => USER_ID.test(id))) return json({ error: "Ungültige Benutzer." }, 400);
  try {
    const data = parseUsageUsers(await callUsage({ action: "users", personIds: ids.map(portalPersonId) }));
    return json({ mode: data.mode, presets: data.presets, users: project(data, ids) });
  } catch (error) { return failed(error); }
}

/** Preset zuweisen. Systembetreuer dürfen das eigene Limit und das von Administratoren nicht ändern. */
export async function PUT(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { admin: true, write: true }); if (denied) return denied;
  try {
    const raw = await request.text();
    if (raw.length > 2000) return json({ error: "Anfrage zu groß." }, 413);
    let body: { userId?: unknown; preset?: unknown; expectedPreset?: unknown };
    try { body = JSON.parse(raw); } catch { return json({ error: "Ungültige Anfrage." }, 400); }
    if (!body || typeof body.userId !== "string" || !USER_ID.test(body.userId) || !isPreset(body.preset) || !(body.expectedPreset === null || isPreset(body.expectedPreset))) return json({ error: "Ungültige Zuweisung." }, 400);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const target = await readPortalUserRole(body.userId);
    if (!target) return json({ error: "Benutzer nicht gefunden." }, 404);
    if (!isSystemAdministrator(session.user.role) && (body.userId === session.user.id || isSystemAdministrator(target.role)))
      return json({ error: "Dieses Limit kann nur ein Administrator ändern." }, 403);
    const data = parseUsageUsers(await callUsage({ action: "assign", personId: portalPersonId(body.userId), preset: body.preset, expectedPreset: body.expectedPreset, actor: usageActor(session.user) }));
    return json({ mode: data.mode, presets: data.presets, users: project(data, [body.userId]) });
  } catch (error) { return failed(error); }
}
