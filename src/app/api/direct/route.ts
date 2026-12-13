import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { isAdministrator } from "@/lib/agent-access-policy";
import { canSendDirect, parseDirectRequest, validDirectUserId } from "@/lib/direct-policy";
import { listDirectThreads, markDirect, readDirectThread, sendDirect } from "@/lib/direct-store";
import { directDirectory, type DirectPerson } from "@/lib/direct-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
/** Fremde Profilbilder nur für Administratoren (Regel des Avatar-Endpunkts), sonst Initialen. */
const publicPerson = (p: DirectPerson, admin: boolean) => ({ id: p.id, name: p.name, image: admin ? p.image : null, role: p.role, teams: p.teams });

/**
 * Direktnachrichten zwischen Menschen. Nur Portaldaten; KI-Mitarbeiter, Company Brain und Gedächtnis lesen sie nie.
 * GET ?view=threads | ?view=people | ?with=<userId>[&after=<ISO>]
 */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const params = request.nextUrl.searchParams, view = params.get("view"), withId = params.get("with");
    if (view === "threads") {
      const admin = isAdministrator(session.user.role);
      return json({ version: 1, threads: (await listDirectThreads(session.user.id)).map(t => ({ ...t, otherImage: admin ? t.otherImage : null })) });
    }
    const { self, people } = await directDirectory(session.user);
    const viewer = { id: session.user.id, admin: self?.admin ?? false, teamIds: self?.teamIds ?? [] };
    if (view === "people") {
      const reachable = [...people.values()].filter(p => canSendDirect(viewer, p, false));
      return json({ version: 1, people: reachable.map(p => publicPerson(p, viewer.admin)) });
    }
    if (!validDirectUserId(withId)) return json({ error: "Ungültige Anfrage." }, 400);
    const after = params.get("after");
    if (after !== null && (after.length > 40 || !Number.isFinite(Date.parse(after)))) return json({ error: "Ungültige Anfrage." }, 400);
    const other = people.get(withId) ?? null;
    const thread = other ? await readDirectThread(session.user.id, withId, after ?? undefined) : null;
    const canSend = canSendDirect(viewer, other, !!thread?.exists);
    // Unbekannt, gesperrt oder nicht erreichbar ohne bestehendes Gespräch: nicht unterscheidbar.
    if (!other || !thread || (!thread.exists && !canSend)) return json({ error: "Gespräch nicht verfügbar." }, 404);
    return json({ version: 1, person: publicPerson(other, viewer.admin), exists: thread.exists, messages: thread.messages, otherReadAt: thread.otherReadAt, canSend });
  } catch {
    return json({ error: "Direktnachrichten momentan nicht verfügbar." }, 503);
  }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let sending = false;
  try {
    if (Number(request.headers.get("content-length") || 0) > 20000) return json({ error: "Nachricht zu groß." }, 413);
    const raw = await request.text();
    if (raw.length > 20000) return json({ error: "Nachricht zu groß." }, 413);
    const req = parseDirectRequest(JSON.parse(raw));
    if (!req) return json({ error: "Ungültige Nachricht (1–4.000 Zeichen)." }, 400);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    if (req.action !== "send") { await markDirect(session.user.id, req.to, req.action === "read" ? "read" : "hidden"); return json({ ok: true }); }
    sending = true;
    const { self, people } = await directDirectory(session.user);
    const other = people.get(req.to) ?? null;
    const exists = other ? (await readDirectThread(session.user.id, req.to, new Date().toISOString())).exists : false;
    if (!canSendDirect({ id: session.user.id, admin: self?.admin ?? false, teamIds: self?.teamIds ?? [] }, other, exists)) return json({ error: "Du kannst diesem Menschen keine Nachricht senden." }, 403);
    const message = await sendDirect(session.user.id, req.to, req.id, req.content);
    return message ? json({ version: 1, message }, 201) : json({ error: "Nachricht nicht gespeichert. Bitte neu laden." }, 409);
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Ungültige Anfrage." }, 400);
    return json({ error: sending ? "Senden nicht bestätigt. Bitte Gespräch neu laden; nicht blind erneut senden." : "Direktnachrichten momentan nicht verfügbar." }, 503);
  }
}
