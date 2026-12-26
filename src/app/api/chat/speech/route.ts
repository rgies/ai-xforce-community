import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { createSpeech, SpeechError, speechReady, SPEECH_TEXT_MAX } from "@/lib/speech-gateway";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status: number) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
// Eine Antwort kommt in höchstens zwei Teilen; der Rest ist Luft für Abbrechen und sofort neu Tippen (Kosten, Speicher).
const active = new Map<string, number>();
const PER_USER = 4, MAX_PARALLEL = 8;

/** Antworttext vorlesen lassen (nur auf Tipp). Nur angemeldete Benutzer; weder Text noch Ton werden gespeichert. */
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  if (!speechReady()) return json({ error: "Die KI-Stimme ist nicht eingerichtet." }, 503);
  let user = "";
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const raw = await request.text();
    if (raw.length > SPEECH_TEXT_MAX * 6 + 100) return json({ error: "Text zu lang." }, 413);
    let text: unknown;
    try { text = (JSON.parse(raw) as { text?: unknown } | null)?.text; } catch { text = null; }
    if (typeof text !== "string" || !text.trim() || text.length > SPEECH_TEXT_MAX) return json({ error: "Text fehlt oder ist zu lang." }, 400);
    const own = active.get(session.user.id) ?? 0;
    if (own >= PER_USER || [...active.values()].reduce((a, b) => a + b, 0) >= MAX_PARALLEL) return json({ error: "Gerade wird schon vorgelesen. Bitte gleich erneut versuchen." }, 429);
    user = session.user.id; active.set(user, own + 1);
    const audio = await createSpeech(text.trim(), request.signal);
    return new NextResponse(new Uint8Array(audio), { headers: { "Content-Type": "audio/wav", "Content-Length": String(audio.length), "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    if (!request.signal.aborted) console.error("Vorlesen fehlgeschlagen:", error instanceof SpeechError ? error.message : "unerwarteter Fehler");
    return json({ error: "Vorlesen ist gerade nicht möglich." }, 502);
  } finally {
    if (user) { const n = (active.get(user) ?? 1) - 1; if (n > 0) active.set(user, n); else active.delete(user); }
  }
}
