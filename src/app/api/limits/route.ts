import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { portalDataPool } from "@/lib/chat-store";
import { readPortalLimits, savePortalLimits } from "@/lib/portal-limits";
import { DEFAULT_LIMITS, parsePortalLimits, type LimitKind } from "@/lib/portal-limits-policy";
import { readWorkforceTeams } from "@/lib/team-directory-gateway";
import { readPersonnelSnapshot } from "@/lib/personnel-metadata";
import { agentPersonnel } from "@/lib/personnel-read-access";
import { parsePersonnel } from "@/lib/personnel-preview";
import { readPersonaCount } from "@/lib/persona-management-route";
import { readInstalledPluginCount } from "@/lib/plugins-facade";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Aktuelle Anzahl je Art; null, wenn die Quelle nicht eindeutig lesbar ist (keine erfundenen Nullwerte). */
async function readUsage(): Promise<Record<LimitKind, number | null>> {
  const config = readWorkforceConfig();
  const safe = async (read: () => Promise<number>) => { try { return await read(); } catch { return null; } };
  const [teams, agents, stakeholders, experts, skills, users, plugins] = await Promise.all([
    safe(async () => { if (!config) throw Error(); return (await readWorkforceTeams(config)).length; }),
    safe(async () => {
      if (!config) throw Error();
      const { rows } = await readPersonnelSnapshot(config);
      if (!rows.length) throw Error(); // Snapshot liefert bei Fehlern eine leere Liste.
      return agentPersonnel(parsePersonnel(JSON.stringify(rows))).length;
    }),
    safe(async () => { if (!config) throw Error(); return readPersonaCount("stakeholders", config); }),
    safe(async () => { if (!config) throw Error(); return readPersonaCount("experts", config); }),
    safe(async () => { if (!config) throw Error(); return readPersonaCount("skills", config); }),
    safe(async () => (await portalDataPool().query('SELECT COUNT(*)::int AS count FROM ai_portal."user"')).rows[0].count),
    safe(async () => { if (!config) throw Error(); return readInstalledPluginCount(); }),
  ]);
  return { teams, agents, stakeholders, experts, skills, users, plugins };
}

export async function GET(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { system: true });
  if (denied) return denied;
  try {
    const [limits, usage] = await Promise.all([readPortalLimits(), readUsage()]);
    return json({ limits, defaults: DEFAULT_LIMITS, usage });
  } catch { return json({ error: "Limits konnten nicht gelesen werden." }, 503); }
}

export async function PUT(request: NextRequest) {
  const denied = await guardWorkforceRequest(request, { system: true, write: true });
  if (denied) return denied;
  try {
    const raw = await request.text();
    if (raw.length > 5000) return json({ error: "Anfrage zu groß." }, 413);
    let expected, changes;
    try {
      const body = JSON.parse(raw);
      if (!body || typeof body !== "object" || Object.keys(body).sort().join(",") !== "changes,expected") throw Error();
      expected = parsePortalLimits(body.expected); changes = parsePortalLimits(body.changes);
    } catch { return json({ error: "Ungültige Limits. Erlaubt sind ganze Zahlen von 0 bis 10.000." }, 400); }
    if (!await savePortalLimits(expected, changes)) return json({ error: "Die Limits wurden zwischenzeitlich geändert. Bitte Stand prüfen." }, 409);
    return json({ limits: await readPortalLimits() });
  } catch { return json({ error: "Speichern nicht eindeutig bestätigt. Bitte Stand prüfen." }, 502); }
}
