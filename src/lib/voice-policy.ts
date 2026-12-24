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

/** Lautstärke 0–1 aus 8-Bit-Samples (128 = Stille). Normales Sprechen liegt etwa in der Mitte, Grundrauschen bleibt bei 0. */
export function speechLevel(samples: Uint8Array): number {
  let sum = 0;
  for (const v of samples) sum += ((v - 128) / 128) ** 2;
  const rms = samples.length ? Math.sqrt(sum / samples.length) : 0;
  return Math.max(0, Math.min(1, Math.sqrt(Math.max(0, rms - .01)) * 2.2));
}
