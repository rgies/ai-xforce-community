import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest, workforceError } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  try {
    const config = readWorkforceConfig();
    if (!config) return NextResponse.json({ error: "Bitte zuerst die Fassade verbinden." }, { status: 409 });
    const gateway = createWorkforceGateway(config);
    const [directory, n8nVersion] = await Promise.all([gateway.getDirectory(), gateway.getN8nVersion()]);
    return NextResponse.json({
      ok: true, message: "AI-Workforce-Fassade verbunden.",
      agentCount: directory.agents.length, expertCount: directory.experts.length, n8nVersion,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return workforceError(error); }
}
