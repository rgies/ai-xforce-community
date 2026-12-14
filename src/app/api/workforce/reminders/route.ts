import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { approvalContext } from "@/lib/inbox-server";
import { parseReminderDone } from "@/lib/reminder-policy";
import { postReminderRequest, ReminderGatewayError } from "@/lib/reminder-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Erinnerung als erledigt markieren. Nur eigene: die Person stammt aus der Sitzung, n8n prüft die Zuordnung.
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let input: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 1000) return reply({ error: "Anfrage zu groß." }, 413);
    input = JSON.parse(raw);
  } catch { return reply({ error: "Ungültige Anfrage." }, 400); }
  const req = parseReminderDone(input);
  if (typeof req === "string") return reply({ error: req }, 400);
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  const ctx = approvalContext(session.user);
  if (!ctx) return reply({ error: "Erinnerungen sind in dieser Installation nicht verfügbar." }, 404);
  try {
    const value = await postReminderRequest(ctx.config, { action: "done", id: req.id, viewer: ctx.viewer });
    const v = value as { id?: unknown; status?: unknown };
    if (v.id !== req.id || v.status !== "done") return reply({ error: "Ungültige Antwort der Erinnerungen." }, 502);
    return reply({ version: 1, id: req.id, status: "done" });
  } catch (error) {
    if (error instanceof ReminderGatewayError) return reply({ error: error.message }, error.status);
    return reply({ error: "Erinnerungen sind gerade nicht erreichbar." }, 502);
  }
}
