import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { acquireChatUpload, ChatUploadError } from "@/lib/chat-attachment-input";
import { TranscribeError, transcribeVoice } from "@/lib/transcribe-gateway";
import { voiceMime, VOICE_MAX_BYTES } from "@/lib/voice-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Sprachaufnahme aus dem Chat (Mikrofon) in Text umwandeln. Nur angemeldete Benutzer; das Audio wird nicht gespeichert.
 * Den Text schickt der Browser danach als normale Chat-Nachricht mit allen Prüfungen des Chats.
 */
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let release: (() => void) | undefined;
  try {
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const length = Number(request.headers.get("content-length") ?? "0");
    if (!request.headers.get("content-type")?.startsWith("multipart/form-data") || !Number.isFinite(length) || length > VOICE_MAX_BYTES + 64 * 1024)
      return json({ error: "Aufnahme zu groß oder ungültig." }, 413);
    release = acquireChatUpload();
    const form = await request.formData();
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
  } finally { release?.(); }
}
