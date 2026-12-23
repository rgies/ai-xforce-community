import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { callUsage, readPortalPersonIds, usageActor, UsageError, usagePrice } from "@/lib/usage-server";
import { isMode, isPreset, parseModelTiers, parsePresets, parseUsageSettings, validCredits, type UsagePreset } from "@/lib/usage-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const failed = (error: unknown) => error instanceof UsageError ? json({ error: error.message, unavailable: error.unavailable }, error.status) : json({ error: "Verbrauchsdaten nicht eindeutig verfügbar. Bitte Stand prüfen." }, 502);

/** Presets, Oberlimit, Modellstufen und Verbrauch der Installation (nur Administratoren). Die Rechnung ist optional: ohne sie gilt der Startwert. */
export async function GET(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { system: true }); if (denied) return denied;
  try {
    const settings = parseUsageSettings(await callUsage({ action: "settings" }));
    if (request.nextUrl.searchParams.get("view") === "tiers") return json({ revision: settings.revision, modelTiers: settings.modelTiers, tierWeights: settings.tierWeights });
    const [price, people] = await Promise.all([usagePrice(settings), readPortalPersonIds().catch(() => null)]);
    const byPerson = new Map(settings.assignments.map(a => [a.personId, a.preset]));
    const counts: Partial<Record<UsagePreset, number>> | null = people && {};
    if (people && counts) for (const id of people) { const preset = byPerson.get(id) ?? settings.defaultPreset; counts[preset] = (counts[preset] ?? 0) + 1; }
    const { mode, defaultPreset, presets, revision, installLimit, installation, measuringSince, quality } = settings;
    return json({ mode, defaultPreset, presets, revision, installLimit, installation, measuringSince, quality, counts, price });
  } catch (error) { return failed(error); }
}

export async function PUT(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { system: true, write: true }); if (denied) return denied;
  try {
    const raw = await request.text();
    if (raw.length > 30_000) return json({ error: "Anfrage zu groß." }, 413);
    let change: Record<string, unknown>;
    try {
      const body = JSON.parse(raw) as Record<string, unknown>, keys = Object.keys(body).sort().join();
      if (!Number.isSafeInteger(body.expectedRevision)) throw Error();
      if (keys === "expectedRevision,modelTiers") change = { action: "saveTiers", expectedRevision: body.expectedRevision, modelTiers: parseModelTiers(body.modelTiers) };
      else if (keys === "defaultPreset,expectedRevision,installLimit,mode,presets" && isMode(body.mode) && isPreset(body.defaultPreset) && (body.installLimit === null || validCredits(body.installLimit)))
        change = { action: "saveSettings", expectedRevision: body.expectedRevision, presets: parsePresets(body.presets), defaultPreset: body.defaultPreset, installLimit: body.installLimit, mode: body.mode };
      else throw Error();
    } catch { return json({ error: "Ungültige Werte. Erlaubt sind ganze Zahlen ab 1; 4 Stunden dürfen nicht über 7 Tagen liegen." }, 400); }
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const saved = await callUsage({ ...change, actor: usageActor(session.user) }) as { revision?: unknown };
    if (!Number.isSafeInteger(saved.revision)) throw Error("Unconfirmed");
    return json({ revision: saved.revision });
  } catch (error) { return failed(error); }
}
