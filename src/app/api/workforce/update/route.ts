import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readSystemHalt } from "@/lib/system-halt-server";
import { canStartUpdate, parseUpdateRequest } from "@/lib/system-update";
import { readUpdatePending, readUpdateState, writeUpdateRequest } from "@/lib/system-update-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** System Setup › Update, nur Administratoren. Das Portal führt nichts aus: Es legt einen Auftrag für den Update-Dienst des Servers ab. */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true }); if (blocked) return blocked;
  return reply({ version: 1, state: readUpdateState(), pending: readUpdatePending() });
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { admin: true, system: true, write: true }); if (blocked) return blocked;
  try {
    const raw = await request.text(); if (raw.length > 1000) return reply({ error: "Anfrage zu groß." }, 413);
    let req: ReturnType<typeof parseUpdateRequest> = null;
    try { req = parseUpdateRequest(JSON.parse(raw)); } catch { /* unten abgelehnt */ }
    if (!req) return reply({ error: "Ungültige Anfrage." }, 400);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
    const halted = req.action === "update" && readUpdateState()?.mode === "full" && (await readSystemHalt(true))?.halted === true;
    // Ab hier ohne Unterbrechung prüfen und schreiben, damit zwei gleichzeitige Anfragen nicht beide durchkommen.
    const state = readUpdateState();
    if (!state) return reply({ error: "Der Update-Dienst ist auf dem Server nicht eingerichtet." }, 409);
    if (state.run?.state === "running" || readUpdatePending()) return reply({ error: "Es läuft bereits ein Auftrag. Bitte das Ergebnis abwarten." }, 409);
    if (req.action === "check") return reply({ version: 1, pending: writeUpdateRequest({ action: "check" }) }, 202);
    if (halted) return reply({ error: "Das System ist angehalten (Not-Aus). Bitte zuerst wieder starten: Das Update veröffentlicht Workflows neu." }, 409);
    if (!canStartUpdate(state) || state.available?.revision !== req.target) return reply({ error: "Diese Version steht nicht mehr zur Auswahl. Bitte den Stand prüfen." }, 409);
    return reply({ version: 1, pending: writeUpdateRequest({ action: "update", target: req.target, requestedBy: String(session.user.name || session.user.email).slice(0, 80) }) }, 202);
  } catch { return reply({ error: "Der Auftrag ließ sich nicht ablegen." }, 500); }
}
