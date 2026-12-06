import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";

/** Reuse the portal's authenticated session and same-origin write protection. */
export async function chatUser(request: NextRequest, write = false): Promise<string | NextResponse> {
  const blocked = await guardWorkforceRequest(request, { write });
  if (blocked) return blocked;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401 });
    return session.user.id;
  } catch {
    return NextResponse.json({ error: "Sitzung konnte nicht geprüft werden." }, { status: 503 });
  }
}

export function chatError() {
  return NextResponse.json(
    { error: "Chat-Historie ist gerade nicht verfügbar. Bitte Datenbankverbindung prüfen." },
    { status: 503, headers: { "Cache-Control": "no-store" } },
  );
}

export const validChatUuid = (value: string) =>
  /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value);
