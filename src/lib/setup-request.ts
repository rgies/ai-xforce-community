import { NextRequest, NextResponse } from "next/server";
import { isPortalConfigured, validateSetupToken } from "@/lib/setup-config";
import { getPortalBaseUrl } from "@/lib/portal-url";

export function guardSetupRequest(request: NextRequest, token: unknown): NextResponse | null {
  if (isPortalConfigured()) return NextResponse.json({ error: "Einrichtung bereits abgeschlossen." }, { status: 409 });
  const expectedOrigin = getPortalBaseUrl();
  if (request.headers.get("origin") !== expectedOrigin) {
    return NextResponse.json({ error: "Ungültiger Request-Ursprung." }, { status: 403 });
  }
  if (!validateSetupToken(token)) {
    return NextResponse.json({ error: "Setup-Token ungültig." }, { status: 403 });
  }
  return null;
}

export async function readSetupRequest(request: NextRequest) {
  if (Number(request.headers.get("content-length") || 0) > 16_384) {
    throw new Error("Anfrage zu groß.");
  }
  return request.json() as Promise<Record<string, unknown>>;
}

export function setupError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  const recognized = [
    "Datenbankparameter fehlen", "Ungültige Datenbankparameter",
    "Administratorparameter fehlen", "Name, gültige E-Mail",
    "Datenbankverbindung erfolgreich, aber Berechtigung",
    "Einrichtung läuft bereits", "Einrichtung bereits begonnen",
    "Schema ai_portal enthält bereits Benutzer", "Administrator konnte nicht eindeutig bestätigt",
    "Einrichtung bereits abgeschlossen", "Anfrage zu groß",
  ].some(prefix => message.startsWith(prefix));
  if (!recognized) console.error("AI-XForce Setup: Technischer Fehler bei Verbindung oder Einrichtung.");
  return NextResponse.json({ error: recognized ? message : "Datenbankverbindung oder Einrichtung fehlgeschlagen. Bitte Eingaben und Server-Logs prüfen." },
    { status: recognized ? 400 : 500, headers: { "Cache-Control": "no-store" } });
}
