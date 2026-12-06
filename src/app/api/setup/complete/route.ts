import { NextRequest, NextResponse } from "next/server";
import { guardSetupRequest, readSetupRequest, setupError } from "@/lib/setup-request";
import { parseDatabaseInput, validateAdmin } from "@/lib/setup-config";
import { installPortal } from "@/lib/setup-install";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await readSetupRequest(request);
    const blocked = guardSetupRequest(request, body.token);
    if (blocked) return blocked;
    await installPortal(parseDatabaseInput(body.database), validateAdmin(body.administrator));
    return NextResponse.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return setupError(error); }
}
