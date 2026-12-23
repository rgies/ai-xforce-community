import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { callUsage, readPortalPersonIds, usageActor, UsageError, usagePrice } from "@/lib/usage-server";
import { parseUsageIntent, parseUsageSettings, proposeLimits } from "@/lib/usage-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** „Limits vorschlagen“ (nur Administratoren): ein kleiner Modellaufruf je Klick, gespeichert wird nichts. */
export async function POST(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { system: true, write: true }); if (denied) return denied;
  try {
    const raw = await request.text();
    if (raw.length > 8000) return json({ error: "Anfrage zu groß." }, 413);
    let text: unknown;
    try { text = (JSON.parse(raw) as { text?: unknown } | null)?.text; } catch { return json({ error: "Ungültige Anfrage." }, 400); }
    if (typeof text !== "string" || !text.trim() || text.length > 1500) return json({ error: "Bitte beschreibe in höchstens 1.500 Zeichen, wer wie viel arbeitet." }, 400);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const settings = parseUsageSettings(await callUsage({ action: "settings" }));
    const people = await readPortalPersonIds().then(p => p.length, () => 0);
    const [price, intent] = await Promise.all([usagePrice(settings), callUsage({ action: "suggest", text: text.trim(), people, actor: usageActor(session.user) }, 55_000).then(parseUsageIntent)]);
    return json({ proposal: proposeLimits(intent, price), price });
  } catch (error) {
    if (error instanceof UsageError && error.status !== 502) return json({ error: error.message }, error.status);
    return json({ error: "Die Vorgabe konnte nicht ausgewertet werden. Bitte erneut versuchen oder die Werte von Hand eintragen." }, 502);
  }
}
