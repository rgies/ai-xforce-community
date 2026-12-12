import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { portalMailStatus, resolvePortalMailConfig, savePortalMailConfig } from "@/lib/portal-mail-config";
import { AgentMailError, callAgentMail } from "@/lib/agent-mail-server";
import { mergePassword, sendPortalTestMail, smtpErrorMessage, validMailConfig, verifyMailConfig, type PortalMailConfig } from "@/lib/reset-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Systemkonto des Portals: Status lesen (ohne Passwort), prüfen und speichern, Testmail an die eigene Adresse. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  return reply(portalMailStatus());
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true, write: true });
  if (blocked) return blocked;
  const raw = await request.text();
  if (raw.length > 4000) return reply({ error: "Anfrage zu groß." }, 413);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return reply({ error: "Ungültige Anfrage." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ error: "Ungültige Anfrage." }, 400);

  if (body.action === "test") {
    const { config } = resolvePortalMailConfig();
    if (!config) return reply({ error: "Kein Systemkonto eingerichtet." }, 409);
    const session = await getAuth().api.getSession({ headers: request.headers });
    const to = session?.user.email;
    if (!to) return reply({ error: "Keine eigene E-Mail-Adresse im Portal-Konto." }, 409);
    try { await sendPortalTestMail(config, to); }
    catch (e) { return reply({ error: smtpErrorMessage(e) }, 422); }
    return reply({ ...portalMailStatus(), message: "Testmail an " + to + " vom Server angenommen." });
  }

  if (body.action === "save") {
    const input = { host: body.host, port: body.port, user: body.user, pass: body.password, from: body.from, fromName: body.fromName } as Partial<PortalMailConfig>;
    const config = validMailConfig(mergePassword(input, resolvePortalMailConfig().config));
    if (!config) return reply({ error: "Angaben unvollständig oder ungültig. Bei neuem Server oder Benutzer ist das Passwort Pflicht." }, 400);
    try { await verifyMailConfig(config); }
    catch (e) { return reply({ error: smtpErrorMessage(e) + " Nichts gespeichert; der bisherige Zugang bleibt aktiv." }, 422); }
    // Variante B: ein Formular, zwei Speicher. n8n zuerst, damit ein Fehler dort sichtbar wird; der Portal-Teil
    // wird trotzdem gespeichert (er ist geprüft) und die Karte zeigt den Teilstand.
    let agents: { ok: boolean; error?: string } | null = null;
    if (body.agents === true) {
      try {
        await callAgentMail({ action: "set", senderEmail: config.from, smtp: { host: config.host, port: config.port, user: config.user, password: config.pass } });
        agents = { ok: true };
      } catch (e) { agents = { ok: false, error: e instanceof AgentMailError ? e.message : "Speichern in n8n nicht bestätigt." }; }
    }
    savePortalMailConfig(config, new Date().toISOString());
    return reply({ ...portalMailStatus(), agents, message: agents?.ok === false
      ? "Systemkonto im Portal gespeichert. KI-Mitarbeiter: " + agents.error
      : agents?.ok ? "Verbindung und Anmeldung geprüft, Systemkonto im Portal und für die KI-Mitarbeiter gespeichert."
      : "Verbindung und Anmeldung geprüft, Systemkonto gespeichert." });
  }
  return reply({ error: "Ungültige Aktion." }, 400);
}
