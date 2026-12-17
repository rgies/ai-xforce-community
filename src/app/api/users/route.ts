import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { listPortalUsers } from "@/lib/user-directory";
import { parseUserListQuery } from "@/lib/user-directory-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Benutzerliste der Benutzerverwaltung (nur lesend, nur Administratoren und Systembetreuer). */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true });
  if (blocked) return blocked;
  try {
    const result = await listPortalUsers(parseUserListQuery(request.nextUrl.searchParams));
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Benutzerliste konnte nicht geladen werden." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
