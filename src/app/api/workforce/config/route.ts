import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { parseWorkforceConfig, publicWorkforceConfig, readWorkforceConfig, saveWorkforceConfig } from "@/lib/workforce-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  try {
    return NextResponse.json(publicWorkforceConfig(readWorkforceConfig()), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) { return workforceError(error); }
}

export async function PUT(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true, write: true });
  if (blocked) return blocked;
  try {
    if (Number(request.headers.get("content-length") || 0) > 12000) {
      return NextResponse.json({ error: "Anfrage zu groß." }, { status: 413 });
    }
    const config = parseWorkforceConfig(await request.json(), readWorkforceConfig());
    saveWorkforceConfig(config);
    return NextResponse.json(publicWorkforceConfig(config), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) { return workforceError(error); }
}
