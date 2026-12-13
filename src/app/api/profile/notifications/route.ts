import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { parseNotificationSettings } from "@/lib/notification-policy";
import { readNotificationSettings, saveNotificationSettings } from "@/lib/notification-store";
import { resolvePortalMailConfig } from "@/lib/portal-mail-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

// Benachrichtigungen des angemeldeten Benutzers. Nur eigene Einstellungen; die Identität kommt aus der Sitzung.
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  try {
    return reply({ version: 1, settings: await readNotificationSettings(session.user.id), mailAvailable: !!resolvePortalMailConfig().config });
  } catch { return reply({ error: "Einstellungen nicht erreichbar." }, 503); }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  try {
    if (Number(request.headers.get("content-length") || 0) > 2000) return reply({ error: "Anfrage zu groß." }, 413);
    const raw = await request.text();
    if (raw.length > 2000) return reply({ error: "Anfrage zu groß." }, 413);
    const settings = parseNotificationSettings(JSON.parse(raw));
    if (typeof settings === "string") return reply({ error: settings }, 400);
    if (settings.mode !== "off" && !resolvePortalMailConfig().config) return reply({ error: "Für E-Mails fehlt das Systemkonto des Portals." }, 409);
    await saveNotificationSettings(session.user.id, settings);
    return reply({ version: 1, settings: await readNotificationSettings(session.user.id) });
  } catch (error) { return reply({ error: error instanceof SyntaxError ? "Ungültige Anfrage." : "Einstellungen konnten nicht gespeichert werden." }, error instanceof SyntaxError ? 400 : 503); }
}
