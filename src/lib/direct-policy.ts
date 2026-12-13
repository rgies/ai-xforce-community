/**
 * Direktnachrichten zwischen Menschen (Portal-Benutzern). Reine Regeln ohne Imports.
 * Privat: KI-Mitarbeiter, Company Brain und Gedächtnis lesen sie nie; n8n kennt sie nicht.
 */
export const DIRECT_MAX_LENGTH = 4000;
export const DIRECT_PAGE = 200;
/** Offenes Gespräch fragt in diesem Abstand nach, solange es sichtbar ist (keine Push-Infrastruktur). */
export const DIRECT_POLL_MS = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const validDirectUserId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
export const validMessageId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/** Beide Teilnehmer stehen sortiert im Gespräch; so gibt es je Paar genau ein Gespräch. */
export function threadPair(a: string, b: string): { userA: string; userB: string; side: (userId: string) => "a" | "b" } {
  const [userA, userB] = a < b ? [a, b] : [b, a];
  return { userA, userB, side: id => id === userA ? "a" : "b" };
}

/**
 * Darf der Betrachter diesem Menschen schreiben? Administratoren allen; sonst nur bei einem gemeinsamen Team.
 * Hat ein Administrator das Gespräch begonnen, darf man ihm antworten.
 */
export function canSendDirect(viewer: { id: string; admin: boolean; teamIds: readonly string[] }, target: { id: string; admin: boolean; teamIds: readonly string[] } | null, threadExists: boolean): boolean {
  if (!target || !viewer.id || viewer.id === target.id) return false;
  if (viewer.admin) return true;
  if (target.teamIds.some(id => viewer.teamIds.includes(id))) return true;
  return threadExists && target.admin;
}

/** Text einer Nachricht: getrimmt, 1–4000 Zeichen, nur Zeilenumbrüche und Tabulatoren als Steuerzeichen. */
export function parseDirectText(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const text = v.replace(/\r\n?/g, "\n").trim();
  return text && text.length <= DIRECT_MAX_LENGTH && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) ? text : null;
}

export type DirectRequest =
  | { action: "send"; to: string; id: string; content: string }
  | { action: "read"; to: string }
  | { action: "hide"; to: string };
export function parseDirectRequest(input: unknown): DirectRequest | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const v = input as Record<string, unknown>, keys = Object.keys(v);
  if (!validDirectUserId(v.to)) return null;
  if (v.action === "send") {
    const content = parseDirectText(v.content);
    return keys.every(k => ["action", "to", "id", "content"].includes(k)) && validMessageId(v.id) && content ? { action: "send", to: v.to, id: v.id, content } : null;
  }
  if ((v.action === "read" || v.action === "hide") && keys.every(k => ["action", "to"].includes(k))) return { action: v.action, to: v.to };
  return null;
}

/**
 * Nachrichtenzentrale: je Gespräch mit ungelesenen Nachrichten ein Eintrag, nie mit Nachrichtentext.
 * Die ID hängt an der ersten ungelesenen Nachricht: eine E-Mail je neuer ungelesener Folge, nicht je Nachricht.
 */
export function directInboxMessages(rows: readonly { otherId: string; otherName: string; unread: number; lastAt: string; firstUnreadAt: string | null }[]) {
  return rows.filter(r => r.unread > 0).map(r => ({
    id: "direct:" + r.otherId + ":" + (r.firstUnreadAt ? Date.parse(r.firstUnreadAt) : 0), kind: "direct" as const, label: "Direktnachricht",
    title: (r.otherName || "Jemand") + " hat dir geschrieben",
    context: r.unread === 1 ? "1 ungelesene Nachricht" : r.unread + " ungelesene Nachrichten",
    href: "/dashboard/chat?" + new URLSearchParams({ dm: r.otherId }), at: Number.isFinite(Date.parse(r.lastAt)) ? new Date(r.lastAt).toISOString() : null,
  }));
}
