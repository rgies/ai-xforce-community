import { NextRequest, NextResponse } from "next/server";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { portalGuide } from "@/lib/portal-guide";
import { askManual, manualAvailable, validManualQuestion, maxManualQuestionLength, ManualGatewayError } from "@/lib/manual-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

// Fähigkeit kurz zwischenspeichern, damit nicht jeder Seitenaufruf n8n fragt.
const capabilityTtlMs = 60000;
let capability: { url: string; available: boolean; at: number } | null = null;

export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  let config;
  try { config = readWorkforceConfig(); } catch { return json({ available: false }); }
  if (!config) return json({ available: false });
  if (!capability || capability.url !== config.directoryUrl || Date.now() - capability.at > capabilityTtlMs)
    capability = { url: config.directoryUrl, available: await manualAvailable(config), at: Date.now() };
  return json({ available: capability.available });
}

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  try {
    const raw = await request.text();
    if (raw.length > 5000) return json({ error: "Anfrage zu groß." }, 413);
    const body: unknown = JSON.parse(raw);
    const question = body && typeof body === "object" && "question" in body ? body.question : null;
    if (!validManualQuestion(question)) return json({ error: `Bitte eine Frage mit maximal ${maxManualQuestionLength} Zeichen eingeben.` }, 400);
    const config = readWorkforceConfig();
    if (!config) return json({ error: "Bitte zuerst AI-Workforce verbinden." }, 409);
    return json(await askManual(config, question, portalGuide));
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Ungültige Anfrage." }, 400);
    return json({ error: error instanceof ManualGatewayError ? error.message : "Systemhandbuch nicht verfügbar." }, 502);
  }
}
