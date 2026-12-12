import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { parseAgentMailRequest } from "@/lib/agent-mail";
import { AgentMailError, callAgentMail } from "@/lib/agent-mail-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (e: unknown) => e instanceof AgentMailError ? reply({ error: e.message }, e.status) : reply({ error: "E-Mail-Einstellungen nicht verfügbar." }, 502);

/** E-Mail der KI-Mitarbeiter: Stand lesen, Modus 1/2 und Freigabeempfänger setzen, Testmail über n8n. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  try { return reply({ version: 1, ...(await callAgentMail({ action: "list" })).status }); } catch (e) { return fail(e); }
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
    const out = await callAgentMail(req);
    return req.action === "test" ? reply({ version: 1, message: out.message }) : reply({ version: 1, ...out.status, message: "Gespeichert." });
  } catch (e) { return fail(e); }
}
