import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { boundedBody, ChatUploadError } from "@/lib/chat-attachment-input";
import { TranscribeError, transcribeVoice } from "@/lib/transcribe-gateway";
import { voiceMime, VOICE_MAX_BYTES } from "@/lib/voice-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
// Höchstens eine Umwandlung je Benutzer gleichzeitig und insgesamt wenige parallel (Kosten, Speicher); unabhängig von Chat-Uploads.
const active = new Set<string>();
const MAX_PARALLEL = 4;

/**
 * Sprachaufnahme aus dem Chat (Mikrofon) in Text umwandeln. Nur angemeldete Benutzer; das Audio wird nicht gespeichert.
 * Den Text schickt der Browser danach als normale Chat-Nachricht mit allen Prüfungen des Chats.
 */
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let user: string | undefined;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data")) return json({ error: "Aufnahme ungültig." }, 400);
    if (active.has(session.user.id)) return json({ error: "Eine Sprachnachricht wird gerade umgewandelt." }, 429);
    if (active.size >= MAX_PARALLEL) return json({ error: "Gerade viele Sprachnachrichten. Bitte gleich erneut versuchen." }, 429);
    user = session.user.id; active.add(user);
    // Größe auch ohne content-length begrenzen (chunked Upload), bevor der Body geparst wird.
    const bytes = await boundedBody(request, VOICE_MAX_BYTES + 64 * 1024);
    const form = await new Request(request.url, { method: "POST", headers: { "content-type": request.headers.get("content-type") ?? "" }, body: bytes }).formData();
    const audio = form.get("audio");
    if ([...form.keys()].length !== 1 || !(audio instanceof Blob) || !voiceMime(audio.type) || audio.size < 1 || audio.size > VOICE_MAX_BYTES)
      return json({ error: "Aufnahme leer, zu groß oder in einem unbekannten Format." }, 400);
    const config = readWorkforceConfig();
    if (!config) return json({ error: "Workforce nicht verbunden." }, 503);
    const text = await transcribeVoice(config, Buffer.from(await audio.arrayBuffer()), audio.type);
    if (!text) return json({ error: "In der Aufnahme wurde nichts verstanden." }, 422);
    return json({ text });
  } catch (error) {
    if (error instanceof ChatUploadError) return json({ error: error.message }, error.status);
    if (error instanceof TranscribeError) return json({ error: error.message }, error.status);
    return json({ error: "Transkription derzeit nicht verfügbar." }, 503);
  } finally { if (user) active.delete(user); }
}
