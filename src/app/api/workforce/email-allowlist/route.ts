import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { parseAllowlist, parseAllowlistCheck, parseAllowlistRequest } from "@/lib/agent-triggers";
import { FacadeError, callFacade } from "@/lib/agent-triggers-server";
import { portalDataPool } from "@/lib/chat-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const fail = (e: unknown) => e instanceof FacadeError ? reply({ error: e.message }, e.status) : reply({ error: "Whitelist nicht verfügbar." }, 502);

/** E-Mail-Whitelist (global, n8n-Tabelle `Email Allowlist`): nur Administratoren. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { system: true });
  if (blocked) return blocked;
  try {
    const list = parseAllowlist(await callFacade("email-allowlist", { action: "list" }, false));
    return list ? reply({ version: 1, ...list }) : reply({ error: "Ungültige Antwort der Workforce." }, 502);
  } catch (e) { return fail(e); }
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { system: true, write: true });
  if (blocked) return blocked;
  const raw = await request.text();
  if (raw.length > 2000) return reply({ error: "Anfrage zu groß." }, 413);
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  // Portal-Benutzer als „intern“ übernehmen: einmalig per Knopf, kein automatischer Abgleich (n8n muss ohne Portal funktionieren).
  if (body && typeof body === "object" && (body as { action?: unknown }).action === "import-users") {
    try {
      const users = (await portalDataPool().query(`SELECT DISTINCT lower(email) AS email FROM ai_portal."user" WHERE banned IS NOT TRUE AND email IS NOT NULL ORDER BY 1 LIMIT 200`)).rows.map(r => String(r.email));
      const current = parseAllowlist(await callFacade("email-allowlist", { action: "list" }, false));
      if (!current) return reply({ error: "Ungültige Antwort der Workforce." }, 502);
      const known = new Set(current.entries.map(e => e.pattern));
      let added = 0;
      for (const email of users) {
        const r = parseAllowlistRequest({ action: "set", pattern: email, kind: "internal", use: "both", note: "Portal-Benutzer" });
        if (!r || known.has(email) || email === current.approvalRecipient) continue;
        await callFacade("email-allowlist", r, true); added++;
      }
      const list = parseAllowlist(await callFacade("email-allowlist", { action: "list" }, false));
      return list ? reply({ version: 1, ...list, message: added ? added + " Portal-Benutzer als intern übernommen." : "Alle Portal-Benutzer stehen schon in der Whitelist." }) : reply({ error: "Ungültige Antwort der Workforce." }, 502);
    } catch (e) { return fail(e); }
  }
  const req = parseAllowlistRequest(body);
  if (!req) return reply({ error: "Muster ungültig: name@domain.de oder *@domain.de." }, 400);
  try {
    const out = await callFacade("email-allowlist", req, req.action !== "check");
    if (req.action === "check") { const c = parseAllowlistCheck(out); return c ? reply({ version: 1, check: c }) : reply({ error: "Ungültige Antwort der Workforce." }, 502); }
    const list = parseAllowlist(out);
    return list ? reply({ version: 1, ...list, message: req.action === "remove" ? "Eintrag entfernt." : "Gespeichert." }) : reply({ error: "Ungültige Antwort der Workforce." }, 502);
  } catch (e) { return fail(e); }
}
