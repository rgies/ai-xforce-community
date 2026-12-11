import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { inboxFor } from "@/lib/inbox-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Nachrichtenzentrale: Zähler der Kopfzeile und Liste. Nur eigene offene Vorgänge; Rechte prüfen die Fassaden.
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const { messages, partial } = await inboxFor(session.user);
  return NextResponse.json({ version: 1, count: messages.length, messages, partial }, { headers: { "Cache-Control": "no-store" } });
}
