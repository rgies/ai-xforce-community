import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { isAdministrator } from "@/lib/agent-access-policy";
import { createHash } from "node:crypto";
import { parseSystemHaltPreview, parseSystemHaltRequest, parseSystemHaltStatus } from "@/lib/system-halt";
import { callSystemHalt, readSystemHalt, rememberSystemHalt } from "@/lib/system-halt-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Notaus-Zustand für alle angemeldeten Benutzer (Banner, Chat); Schalten dürfen nur Administratoren und Systembetreuer. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request); if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  const status = await readSystemHalt(request.nextUrl.searchParams.get("fresh") === "1");
  return reply({ version: 1, available: status !== null, canControl: isAdministrator(session?.user.role), status });
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, write: true }); if (blocked) return blocked;
  let change = false;
  try {
    const raw = await request.text(); if (raw.length > 2000) return reply({ error: "Anfrage zu groß." }, 413);
    const req = parseSystemHaltRequest(JSON.parse(raw));
    if (!req) return reply({ error: "Ungültige Anfrage." }, 400);
    change = req.action !== "preview";
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
    const actor = { name: String(session.user.name || session.user.email).slice(0, 120), personId: "portal:" + createHash("sha256").update(session.user.id).digest("hex").slice(0, 40) };
    const { status, value } = await callSystemHalt(change ? { action: req.action, actor, reason: req.reason } : { action: "preview" }, change ? 150_000 : 60_000);
    const facadeError = value && typeof value === "object" && typeof (value as { error?: unknown }).error === "string" ? String((value as { error: string }).error).slice(0, 200) : null;
    if (status !== 200) {
      if (change) rememberSystemHalt(null);
      if (facadeError && [400, 409].includes(status)) return reply({ error: facadeError }, status);
      return reply({ error: status === 404 ? "Der Notaus ist in dieser Workforce noch nicht eingerichtet." : change ? "Schaltung nicht bestätigt. Bitte Zustand prüfen; nicht blind wiederholen." : "Vorschau nicht verfügbar." }, 502);
    }
    if (!change) { const preview = parseSystemHaltPreview(value); if (!preview) throw Error("Ungültige Antwort."); return reply({ version: 1, preview }); }
    const next = parseSystemHaltStatus(value); if (!next) throw Error("Ungültige Antwort.");
    rememberSystemHalt(next);
    return reply({ version: 1, status: next });
  } catch (error) {
    if (error instanceof SyntaxError) return reply({ error: "Ungültige Anfrage." }, 400);
    if (change) rememberSystemHalt(null);
    return reply({ error: change ? "Schaltung nicht bestätigt. Bitte Zustand prüfen; nicht blind wiederholen." : "Vorschau nicht verfügbar." }, 502);
  }
}
