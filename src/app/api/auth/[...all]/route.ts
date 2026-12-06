import { getAuth } from "@/lib/auth";
import { isPortalConfigured } from "@/lib/setup-config";
import { toNextJsHandler } from "better-auth/next-js";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  if (!isPortalConfigured()) return NextResponse.json({ error: "Setup erforderlich" }, { status: 503 });
  return toNextJsHandler(getAuth()).GET(request);
}

export function POST(request: NextRequest) {
  if (!isPortalConfigured()) return NextResponse.json({ error: "Setup erforderlich" }, { status: 503 });
  return toNextJsHandler(getAuth()).POST(request);
}
