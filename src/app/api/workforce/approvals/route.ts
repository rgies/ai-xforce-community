import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { ApprovalGatewayError, postApprovalRequest } from "@/lib/approval-gateway";
import { approvalContext, conversationApprovals, memberNames, type ApprovalContext } from "@/lib/inbox-server";
import { conversationAccess } from "@/lib/chat-store";
import { validChatUuid } from "@/lib/chat-auth";
import { APPROVAL_ID, displayMemberIds, parseApprovalDecision, parseApprovalDetail, parseDecisionResult } from "@/lib/approval-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function context(request: NextRequest): Promise<(ApprovalContext & { user: { id: string; name: string; role?: string | null } }) | NextResponse> {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  const ctx = approvalContext(session.user);
  return ctx ? { ...ctx, user: session.user } : reply({ error: "Freigaben sind in dieser Installation nicht verfügbar." }, 404);
}
function failure(error: unknown, write: boolean) {
  if (error instanceof ApprovalGatewayError) return reply({ error: error.message }, error.status);
  return reply({ error: write ? "Entscheidung nicht bestätigt. Bitte den Stand der Freigabe prüfen; nicht blind wiederholen." : "Ungültige Antwort der Freigaben." }, 502);
}

// Eine Freigabe lesen. Sichtbarkeit (Freigeber, auslösende Person, Administrator, Systembetreuer) prüft die Fassade.
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const conversation = request.nextUrl.searchParams.get("conversation");
  if (conversation !== null) return forConversation(request, conversation);
  const raw = request.nextUrl.searchParams.get("id") ?? "";
  if (!APPROVAL_ID.test(raw)) return reply({ error: "Ungültige Freigabe." }, 400);
  const ctx = await context(request);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const id = Number(raw);
    const approval = parseApprovalDetail(await postApprovalRequest(ctx.config, { action: "get", id, viewer: ctx.viewer }), id);
    // IDs in der Beschreibung als Namen zeigen (KI-Mitarbeiter, sichtbare Teams); nur Anzeige.
    // Die Herkunft (Sitzung des Ursprungsgesprächs) braucht nur der Server für die Zustellung des Ergebnisses.
    return reply({ version: 1, approval: { ...approval, origin: null }, names: await memberNames(ctx.user, ctx.config, displayMemberIds(approval)) });
  } catch (error) { return failure(error, false); }
}

// Freigaben eines Chat-Gesprächs (Karte im Verlauf): nur eigene aus diesem Gespräch, Zugriff auf das Gespräch geprüft.
// Entschieden wird über denselben POST wie in der Nachrichtenzentrale.
async function forConversation(request: NextRequest, conversationId: string) {
  if (!validChatUuid(conversationId)) return reply({ error: "Ungültiges Gespräch." }, 400);
  const ctx = await context(request);
  if (ctx instanceof NextResponse) return ctx;
  let access: { ownerId: string } | null;
  try { access = await conversationAccess(ctx.user.id, conversationId); }
  catch { return reply({ error: "Gespräch konnte nicht geprüft werden." }, 503); }
  if (!access) return reply({ error: "Gespräch nicht gefunden." }, 404);
  try { return reply({ version: 1, ...await conversationApprovals(ctx.user, ctx, conversationId, access.ownerId) }); }
  catch (error) {
    // Ohne Approvals API gibt es in dieser Installation keine Freigaben: leere Liste statt Fehler im Chat.
    if (error instanceof ApprovalGatewayError && error.unavailable) return reply({ version: 1, approvals: [], continuing: [], names: {}, delivered: 0 });
    return failure(error, false);
  }
}

// Entscheiden: Freigeben führt die gespeicherte Aktion genau einmal aus. Kein automatischer zweiter Versuch.
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let input: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 10000) return reply({ error: "Anfrage zu groß." }, 413);
    input = JSON.parse(raw);
  } catch { return reply({ error: "Ungültige Anfrage." }, 400); }
  const req = parseApprovalDecision(input);
  if (typeof req === "string") return reply({ error: req }, 400);
  const ctx = await context(request);
  if (ctx instanceof NextResponse) return ctx;
  try {
    // Die Ausführung läuft synchron im Werkzeug; das kann dauern. Zeitüberschreitung = unklar, kein Neustart.
    const value = await postApprovalRequest(ctx.config, { action: "decide", id: req.id, decision: req.decision, note: req.note, actor: ctx.actor }, 180000);
    return reply({ version: 1, ...parseDecisionResult(value, req.id) });
  } catch (error) { return failure(error, true); }
}
