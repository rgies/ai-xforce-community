import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { portalPersonId } from "@/lib/sprint-server";
import { callUsage, UsageError } from "@/lib/usage-server";
import { parseUsageMe, usageCard } from "@/lib/usage-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Eigener Verbrauch: nur Prozent und Reset-Zeit, die Person kommt aus der Sitzung. */
export async function GET(request: NextRequest) {
  const denied = await guardWorkforceRequest(request); if (denied) return denied;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const me = parseUsageMe(await callUsage({ action: "me", personId: portalPersonId(session.user.id) }));
    return json({ available: true, mode: me.mode, block: me.person.block, usage: usageCard(me.person.preset ?? me.defaultPreset, me.presets, me.person.windows) });
  } catch (error) {
    if (error instanceof UsageError && error.unavailable) return json({ available: false });
    return json({ error: "Verbrauch gerade nicht verfügbar." }, 502);
  }
}
