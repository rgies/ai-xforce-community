/**
 * Menschen im Chat: wer wen erreichen darf und wie neue Nachrichten in der Nachrichtenzentrale erscheinen.
 * Reine Regeln ohne Imports.
 */
export const validDirectUserId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Darf der Betrachter diesen Menschen ins Gespräch holen? Administratoren alle; sonst nur bei einem gemeinsamen Team.
 * `threadExists`: in einem bestehenden Gespräch darf man einem Administrator antworten, der es begonnen hat.
 */
export function canSendDirect(viewer: { id: string; admin: boolean; teamIds: readonly string[] }, target: { id: string; admin: boolean; teamIds: readonly string[] } | null, threadExists: boolean): boolean {
  if (!target || !viewer.id || viewer.id === target.id) return false;
  if (viewer.admin) return true;
  if (target.teamIds.some(id => viewer.teamIds.includes(id))) return true;
  return threadExists && target.admin;
}

/**
 * Nachrichtenzentrale: je gemeinsamem Gespräch mit ungelesenen Nachrichten ein Eintrag, nie mit Text oder Gesprächstitel
 * (der Titel stammt aus der ersten Nachricht). Die ID hängt an der ersten ungelesenen Nachricht: eine E-Mail je neuer Folge.
 */
export function sharedInboxMessages(rows: readonly { conversationId: string; fromName: string; unread: number; firstUnreadAt: string; lastAt: string }[]) {
  return rows.filter(r => r.unread > 0).map(r => ({
    id: "chat:" + r.conversationId + ":" + Date.parse(r.firstUnreadAt), kind: "direct" as const, label: "Chat",
    title: "Neue Nachricht von " + (r.fromName || "jemandem"),
    context: r.unread === 1 ? "1 ungelesene Nachricht" : r.unread + " ungelesene Nachrichten",
    href: "/dashboard/chat?" + new URLSearchParams({ conversation: r.conversationId }), at: Number.isFinite(Date.parse(r.lastAt)) ? new Date(r.lastAt).toISOString() : null,
  }));
}
