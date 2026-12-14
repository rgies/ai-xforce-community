/**
 * Gemeinsame Gespräche (Menschen und KI im selben Chat). Reine Regeln ohne Imports.
 * Ein KI-Mitarbeiter sieht in seinem Sitzungsgedächtnis nur Nachrichten an KI-Mitarbeiter; was Menschen sich seit seiner
 * letzten Antwort geschrieben haben, bekommt er deshalb als Kontext vor die eigentliche Nachricht.
 */
export const SHARED_CONTEXT_MAX_CHARS = 6000;

export function sharedConversationMessage(sender: string, message: string, context: readonly { name: string; text: string }[]): string {
  const lines: string[] = [];
  let used = 0;
  for (const c of [...context].reverse()) {
    const line = (c.name || "Benutzer").replace(/\s+/g, " ").slice(0, 80) + ": " + c.text.replace(/\s+/g, " ").trim();
    if (used + line.length > SHARED_CONTEXT_MAX_CHARS) break;
    lines.unshift(line); used += line.length;
  }
  const head = "[Gemeinsames Gespräch mit mehreren Menschen. Antworte so, dass alle Beteiligten mitlesen.]";
  return lines.length
    ? head + "\nVerlauf seit deiner letzten Antwort:\n" + lines.join("\n") + "\n\nNachricht von " + sender + ":\n" + message
    : head + "\nNachricht von " + sender + ":\n" + message;
}

/**
 * sharedContextVersion 1: bisheriger Verlauf als getrennter Kontext, nie Teil der eigenen Nachricht (Logs, Gedächtnis).
 * `sinceReply=false` (Team als Empfänger): der gewählte Mitarbeiter steht vorher nicht fest, es sind die letzten Nachrichten.
 */
export function sharedConversationContext(context: readonly { name: string; text: string }[], shared = true, sinceReply = true): string {
  const lines: string[] = [];
  let used = 0;
  for (const c of [...context].reverse()) {
    const line = (c.name || "Benutzer").replace(/\s+/g, " ").slice(0, 120) + ": " + c.text.replace(/\s+/g, " ").trim().slice(0, 2000);
    if (used + line.length > SHARED_CONTEXT_MAX_CHARS) break;
    lines.unshift(line); used += line.length;
  }
  return (shared ? "Gemeinsames Gespräch mit mehreren Menschen. Antworte so, dass alle Beteiligten mitlesen." : "Bisheriger Verlauf dieses Gesprächs, auch mit anderen KI-Mitarbeitern. Knüpfe daran an.") +
    (lines.length ? (sinceReply ? "\nVerlauf seit deiner letzten Antwort:\n" : "\nLetzte Nachrichten im Gespräch:\n") + lines.join("\n") : "");
}

/** Empfänger im Chat: „person:<id>“ holt einen Menschen ins Gespräch, „people“ schreibt allen Menschen des Gesprächs. */
export const PERSON_PREFIX = "person:";
export const PEOPLE_RECIPIENT_ID = "people";
export const personRecipient = (personId: string) => PERSON_PREFIX + personId;
export const recipientPersonId = (recipient: string): string | null => recipient.startsWith(PERSON_PREFIX) ? recipient.slice(PERSON_PREFIX.length) || null : null;

/** Führende @Erwähnung eines Menschen (längster eindeutiger Name), sonst null. */
export function leadingPersonMention<T extends { id: string; name: string }>(text: string, people: readonly T[]): T | null {
  const clean = text.trim().toLocaleLowerCase("de");
  const hits = people.filter(p => clean.startsWith("@" + p.name.toLocaleLowerCase("de")) && (clean.length === p.name.length + 1 || /\s/.test(clean[p.name.length + 1]))).sort((a, b) => b.name.length - a.name.length);
  return hits.length && !(hits.length > 1 && hits[0].name.length === hits[1].name.length) ? hits[0] : null;
}
