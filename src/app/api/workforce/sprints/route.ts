import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { forgetSprintCapability, postOrderRequest, SprintGatewayError } from "@/lib/sprint-gateway";
import { sprintAuthorization, sprintContext, type SprintContext } from "@/lib/sprint-server";
import {
  bestAvailable, canControlSprint, canReadSprint, maskSprintOwner, decisionFits, ORDER_ID, orderPayload, parseSprintRequest, parseSprintRows, projectSprintOrder,
  type SprintOrder,
} from "@/lib/sprint-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const unavailable = () => reply({ available: false, error: "Team-Sprints sind hier nicht verfügbar oder für dich nicht freigegeben." }, 404);

type SessionUser = NonNullable<Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>>["user"];
async function context(request: NextRequest): Promise<(SprintContext & { user: SessionUser }) | NextResponse> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  try { const ctx = await sprintContext(session.user); return ctx ? { ...ctx, user: session.user } : unavailable(); }
  catch { return reply({ error: "AI-Workforce oder Teamfreigaben nicht erreichbar." }, 503); }
}
function failure(error: unknown, write: boolean) {
  if (error instanceof SprintGatewayError) {
    if (error.unavailable) { forgetSprintCapability(); return unavailable(); }
    return reply({ error: error.message }, error.status);
  }
  return reply({ error: write ? "Sprint-Aktion nicht bestätigt. Bitte den Stand neu laden und prüfen; nicht blind wiederholen." : "Ungültige Antwort der Team-Sprints." }, 502);
}
const detail = (ctx: SprintContext, order: SprintOrder) => {
  const team = ctx.teams.find(t => t.id === order.teamId);
  return { order: maskSprintOwner(order, ctx.viewer), canAct: canControlSprint(ctx.viewer, order), teamName: team?.name ?? null, members: team?.members ?? [] };
};
async function readOrder(ctx: SprintContext, orderId: string): Promise<SprintOrder> {
  const order = projectSprintOrder(await postOrderRequest(ctx.config, { action: "get", orderId, viewer: ctx.viewer }), ctx.viewer);
  // n8n prüft den Betrachter; das Portal prüft die Projektion zusätzlich.
  if (order.orderId !== orderId || !canReadSprint(ctx.viewer, order)) throw new SprintGatewayError(403, "Kein Zugriff auf diesen Sprint.");
  return order;
}

export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const ctx = await context(request);
  if (ctx instanceof NextResponse) return ctx;
  const orderId = request.nextUrl.searchParams.get("orderId");
  try {
    if (orderId !== null) {
      if (!ORDER_ID.test(orderId)) return reply({ error: "Ungültige Sprint-ID." }, 400);
      return reply({ version: 1, ...detail(ctx, await readOrder(ctx, orderId)) });
    }
    const rows = parseSprintRows(await postOrderRequest(ctx.config, { action: "list", viewer: ctx.viewer }))
      .filter(r => canReadSprint(ctx.viewer, r))
      .map(r => ({ ...maskSprintOwner(r, ctx.viewer), teamName: ctx.teams.find(t => t.id === r.teamId)?.name ?? null, members: (ctx.teams.find(t => t.id === r.teamId)?.members ?? []).map(m => m.name) }));
    return reply({
      version: 1, available: true, rows, viewer: { personId: ctx.viewer.personId, role: ctx.viewer.role },
      teams: ctx.teams.filter(t => t.members.length).map(t => ({ id: t.id, name: t.name, members: t.members.length })),
    });
  } catch (error) { return failure(error, false); }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let input: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 50000) return reply({ error: "Anfrage zu groß." }, 413);
    input = JSON.parse(raw);
  } catch { return reply({ error: "Ungültige Anfrage." }, 400); }
  const req = parseSprintRequest(input);
  if (typeof req === "string") return reply({ error: req }, 400);
  const ctx = await context(request);
  if (ctx instanceof NextResponse) return ctx;
  try {
    if (req.action === "start") {
      const team = ctx.teams.find(t => t.id === req.teamId);
      if (!team) return reply({ error: "Dieses Team ist für dich nicht freigegeben." }, 403);
      if (!team.members.length) return reply({ error: "Im Team gibt es keine KI-Mitarbeiter." }, 409);
      const value = await postOrderRequest(ctx.config, orderPayload(req, ctx.viewer, await sprintAuthorization(ctx, ctx.user)));
      return reply({ version: 1, ...detail(ctx, projectSprintOrder(value, ctx.viewer)) }, 201);
    }
    const current = await readOrder(ctx, req.orderId);
    if (!canControlSprint(ctx.viewer, current)) return reply({ error: "Steuern dürfen nur Verantwortliche, Administratoren und Systembetreuer." }, 403);
    if (req.action === "reply" && (!current.pending || !decisionFits(current.pending.kind, req.decision, bestAvailable(current))))
      return reply({ error: "Diese Entscheidung ist nicht mehr offen. Bitte neu laden." }, 409);
    if (req.action === "package") {
      const pkg = current.packages.find(p => p.id === req.packageId);
      if (!pkg) return reply({ error: "Arbeitspaket nicht gefunden." }, 404);
      if (req.op === "reassign") {
        const team = ctx.teams.find(t => t.id === current.teamId);
        if (!team?.members.some(m => m.name === req.assignee)) return reply({ error: req.assignee + " ist kein KI-Mitglied dieses Teams." }, 400);
      }
    }
    const value = await postOrderRequest(ctx.config, orderPayload(req, ctx.viewer)) as { blocked?: unknown; resumed?: unknown };
    const ids = (v: unknown) => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^P[0-9]{1,2}$/.test(x)) : undefined;
    return reply({ version: 1, ...detail(ctx, projectSprintOrder(value, ctx.viewer)),
      ...(ids(value.blocked) ? { blocked: ids(value.blocked) } : {}), ...(value.resumed === true ? { resumed: true } : {}) });
  } catch (error) { return failure(error, true); }
}
