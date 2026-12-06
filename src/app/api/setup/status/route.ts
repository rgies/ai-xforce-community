import { NextResponse } from "next/server";
import { readPortalConfig } from "@/lib/setup-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  try {
    const config = readPortalConfig();
    return NextResponse.json({ configured: config?.stage === "complete", pending: config?.stage === "pending" },
      { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Konfiguration beschädigt. Administrator kontaktieren." }, { status: 503 });
  }
}
