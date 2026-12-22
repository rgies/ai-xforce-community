/** Sprachaufnahmen aus dem Portal-Chat (Mikrofon), Regeln für Browser und Server: Formate, die der Browser aufnimmt und Model Transcribe annimmt. */
export const VOICE_MIMES = ["audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav"] as const;
export const VOICE_MAX_BYTES = 25 * 1024 * 1024;
export const VOICE_MAX_SECONDS = 300;
/** Markierung im Chatverlauf: Der Text stammt aus einer Sprachaufnahme. */
export const VOICE_PREFIX = "🎙️ ";

/** Grundtyp ohne Parameter (z. B. „audio/webm;codecs=opus“ → „audio/webm“), nur bekannte Formate. */
export function voiceMime(type: string): (typeof VOICE_MIMES)[number] | null {
  const base = type.split(";")[0].trim().toLowerCase();
  return (VOICE_MIMES as readonly string[]).includes(base) ? base as (typeof VOICE_MIMES)[number] : null;
}
