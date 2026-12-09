import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { getPortalBaseUrl } from "@/lib/portal-url";
import { isAdministrator, isSystemAdministrator } from "@/lib/agent-access-policy";

const json = (error: string, status: number) => NextResponse.json({ error }, {
  status, headers: { "Cache-Control": "no-store" },
});

export async function guardWorkforceRequest(
  request: NextRequest, options: { admin?: boolean; system?: boolean; write?: boolean } = {}
): Promise<NextResponse | null> {
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json("Anmeldung erforderlich.", 401);
    if (options.system && !isSystemAdministrator(session.user.role)) {
      return json("Administratorrechte erforderlich.", 403);
    }
    if (options.admin && !isAdministrator(session.user.role)) {
      return json("Administratorrechte erforderlich.", 403);
    }
    if (options.write && request.headers.get("origin") !== getPortalBaseUrl()) {
      return json("Ungültiger Ursprung.", 403);
    }
    return null;
  } catch {
    return json("Sitzung konnte nicht geprüft werden.", 503);
  }
}

export const workforceError = (error: unknown) => {
  const msg = error instanceof Error ? error.message : "Unbekannter Fehler.";
  const allowed = [
    "Die AI-Workforce-Fassade", "Ungültiges Verzeichnisformat",
    "Webhook-Adresse", "Ungültiger ", "Konfigurationsdaten fehlen",
    "Bitte ", "HTTP ist nur", "Der n8n-Webhook",
    "Die Chat-Anfrage", "Die Chat-Fassade", "Ungültige Chat-Antwort",
    "Ungültige Chat-Eingabe", "Die Verzeichnis-URL",
  ].some(prefix => msg.startsWith(prefix));
  return NextResponse.json({ error: allowed ? msg : "Workforce-Schnittstelle nicht verfügbar." }, {
    status: 502, headers: { "Cache-Control": "no-store" },
  });
};
