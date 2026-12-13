import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { mailboxRows, parseAccountRequest } from "@/lib/agent-mail";
import { AgentMailError, callMailAccounts } from "@/lib/agent-mail-server";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { readPersonnelRows } from "@/lib/personnel-metadata";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (e: unknown) => e instanceof AgentMailError ? reply({ error: e.message }, e.status) : reply({ error: "Postfächer nicht verfügbar." }, 502);

async function rows(accounts: Parameters<typeof mailboxRows>[1]) {
  const config = readWorkforceConfig();
  return mailboxRows(config ? await readPersonnelRows(config) : [], accounts);
}

/** E-Mail-Modus 4: Postfächer aller KI-Mitarbeiter lesen, einrichten, ändern, entfernen. Passwörter nur Richtung n8n. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true });
  if (blocked) return blocked;
  try { return reply({ version: 1, rows: await rows((await callMailAccounts({ action: "list" })).accounts) }); } catch (e) { return fail(e); }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true, write: true });
  if (blocked) return blocked;
  const raw = await request.text();
  if (raw.length > 4000) return reply({ error: "Anfrage zu groß." }, 413);
  let req: ReturnType<typeof parseAccountRequest> = null;
  try { req = parseAccountRequest(JSON.parse(raw)); } catch { req = null; }
  if (!req) return reply({ error: "Angaben unvollständig oder ungültig." }, 400);
  try {
    const out = await callMailAccounts(req);
    return reply({ version: 1, rows: await rows(out.accounts), message: out.message ?? (req.action === "remove" ? "Postfach entfernt." : "Gespeichert und Anmeldung geprüft.") });
  } catch (e) { return fail(e); }
}
