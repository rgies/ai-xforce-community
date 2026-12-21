import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig, type WorkforceConfig } from "@/lib/workforce-config";
import { parseSystemModelsView, readSystemModelsChange, type SystemModelsView } from "@/lib/system-models";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
class ModelsError extends Error { constructor(public status: number, message: string) { super(message); } }
const fail = (e: unknown) => e instanceof ModelsError ? json({ error: e.message }, e.status)
  : json({ error: "Systemmodelle nicht eindeutig verfügbar. Bitte den aktuellen Stand prüfen." }, 502);

/** Liest bzw. schreibt über die bestehende Personnel-Fassade; n8n bleibt fachlich führend (Tabelle „System Model Classes“). */
async function request(config: WorkforceConfig, body?: object): Promise<SystemModelsView> {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new ModelsError(409, "Ungültige Verzeichnis-URL.");
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/personnel";
  if (!body) url.searchParams.set("view", "system-models");
  const res = await fetch(url, { method: body ? "POST" : "GET", headers: { "X-Internal-Token": config.headerToken, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(30000) });
  if (!res.ok) {
    // Ältere Fassaden kennen die Ansicht nicht und antworten mit 400/404/405.
    if (!body && [400, 404, 405].includes(res.status)) throw new ModelsError(404, "Die verbundene n8n-Fassade unterstützt Systemmodelle noch nicht.");
    if (res.status === 409) throw new ModelsError(409, "Das Systemmodell wurde geändert oder ist gesperrt. Bitte Stand prüfen.");
    if (body && res.status === 400) throw new ModelsError(400, "Ungültiges Systemmodell.");
    throw new ModelsError(502, "Systemmodelle nicht eindeutig verfügbar. Bitte Stand prüfen.");
  }
  const raw = await res.text(); if (raw.length > 1000000) throw Error("Oversized response");
  return parseSystemModelsView(JSON.parse(raw), config.updatedAt);
}

export async function GET(req: NextRequest) {
  const denied = await guardWorkforceRequest(req, { system: true }); if (denied) return denied;
  try { const config = readWorkforceConfig(); if (!config) return json({ error: "Bitte zuerst die AI-Workforce verbinden." }, 409); return json(await request(config)); }
  catch (e) { return fail(e); }
}

export async function PUT(req: NextRequest) {
  const denied = await guardWorkforceRequest(req, { system: true, write: true }); if (denied) return denied;
  try {
    const raw = await req.text(); if (raw.length > 2000) return json({ error: "Anfrage zu groß." }, 413);
    let input; try { input = readSystemModelsChange(JSON.parse(raw)); } catch { return json({ error: "Ungültiges Systemmodell." }, 400); }
    const config = readWorkforceConfig();
    if (!config || config.updatedAt !== input.connectionRevision) return json({ error: "Die Verbindung wurde geändert. Bitte Stand prüfen." }, 409);
    const result = await request(config, { action: "publishSystemModels", expected: input.expected, changes: input.changes });
    if (result.classes.find(c => c.classKey === input.changes.classKey)?.modelId !== input.changes.modelId) throw Error("Unconfirmed system model");
    return json(result);
  } catch (e) { return fail(e); }
}
