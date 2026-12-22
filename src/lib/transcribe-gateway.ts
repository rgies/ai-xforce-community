import type { WorkforceConfig } from "@/lib/workforce-config";
import { voiceMime, VOICE_MAX_BYTES, VOICE_PREFIX } from "@/lib/voice-policy";

export class TranscribeError extends Error { constructor(message: string, readonly status: number) { super(message); } }

function endpoint(config: WorkforceConfig) {
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw new TranscribeError("Transkription nicht verfügbar.", 503);
  url.pathname = url.pathname.slice(0, -"/directory".length) + "/transcribe-v1";
  return url;
}

/** Audio an die Workforce (Portal Transcribe API → Model Transcribe); Rückgabe nur der Text. */
export async function transcribeVoice(config: WorkforceConfig, data: Buffer, mimeType: string, signal = AbortSignal.timeout(130000)): Promise<string> {
  const mime = voiceMime(mimeType);
  if (!mime || data.length < 1 || data.length > VOICE_MAX_BYTES) throw new TranscribeError("Aufnahme leer, zu groß oder in einem unbekannten Format.", 400);
  const form = new FormData();
  form.set("payload", JSON.stringify({ version: 1 }));
  form.set("data", new Blob([new Uint8Array(data)], { type: mime }), "voice." + (mime.split("/")[1] === "mpeg" ? "mp3" : mime.split("/")[1]));
  const response = await fetch(endpoint(config), { method: "POST", headers: { "X-Internal-Token": config.headerToken }, body: form, signal, redirect: "error", cache: "no-store" });
  let body: unknown = null;
  try { body = await response.json(); } catch { body = null; }
  const r = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : null;
  if (response.ok && r?.version === 1 && r.status === "ready" && typeof r.text === "string") return r.text.trim().slice(0, 8000 - VOICE_PREFIX.length);
  if (response.status === 422) throw new TranscribeError("Die Aufnahme konnte nicht gelesen werden.", 422);
  throw new TranscribeError("Transkription derzeit nicht verfügbar.", 503);
}
