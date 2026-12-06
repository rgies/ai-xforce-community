import { NextRequest, NextResponse } from "next/server";
import { guardSetupRequest, readSetupRequest, setupError } from "@/lib/setup-request";
import { parseDatabaseInput } from "@/lib/setup-config";
import { testDatabase } from "@/lib/setup-install";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await readSetupRequest(request);
    const blocked = guardSetupRequest(request, body.token);
    if (blocked) return blocked;
    const result = await testDatabase(parseDatabaseInput(body.database));
    return NextResponse.json({ ok: true, database: result.databaseName, user: result.roleName },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return setupError(error); }
}
