import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { contextEmail, parseAgentMailRequest, senderRows } from "@/lib/agent-mail";
import { AgentMailError, callAgentMail } from "@/lib/agent-mail-server";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { readPersonnelRows } from "@/lib/personnel-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (e: unknown) => e instanceof AgentMailError ? reply({ error: e.message }, e.status) : reply({ error: "E-Mail-Einstellungen nicht verfügbar." }, 502);

/** E-Mail der KI-Mitarbeiter: Stand lesen, Modus setzen, Testmail über n8n an die
 *  angemeldete Person, in Modus 3 je KI-Mitarbeiter „Senden als“ prüfen (Absenderliste aus den Personalakten). */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  try {
    const status = (await callAgentMail({ action: "list" })).status!;
    const config = status.mode === 3 ? readWorkforceConfig() : null;
    const senders = config ? senderRows(await readPersonnelRows(config), status.senderChecks) : undefined;
    return reply({ version: 1, ...status, ...(senders ? { senders } : {}) });
  } catch (e) { return fail(e); }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true, write: true });
  if (blocked) return blocked;
  const raw = await request.text();
  if (raw.length > 2000) return reply({ error: "Anfrage zu groß." }, 413);
  let req: ReturnType<typeof parseAgentMailRequest> = null;
  try { req = parseAgentMailRequest(JSON.parse(raw)); } catch { req = null; }
  if (!req || req.action === "list") return reply({ error: "Ungültige Anfrage." }, 400);
  try {
    let out: Awaited<ReturnType<typeof callAgentMail>>;
    if (req.action === "test") {
      // Empfänger kommt nur aus der Sitzung, nie aus der Anfrage.
      const { email: to } = contextEmail((await getAuth().api.getSession({ headers: request.headers }))?.user.email);
      if (!to) return reply({ error: "Für dein Konto ist keine gültige E-Mail-Adresse hinterlegt." }, 409);
      out = await callAgentMail({ ...req, to });
    } else out = await callAgentMail(req);
    return req.action === "test" ? reply({ version: 1, ok: out.ok !== false, message: out.message }) : reply({ version: 1, ...out.status, message: "Gespeichert." });
  } catch (e) { return fail(e); }
}
