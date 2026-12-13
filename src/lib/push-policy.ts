import { mailLine, type NotifiableMessage } from "@/lib/notification-policy";

/** Web Push: reine Regeln (testbar), ohne Server- oder Browserabhängigkeiten. */
export type PushSubscriptionInput = { endpoint: string; p256dh: string; auth: string };
export type PushPayload = { title: string; body: string; url: string; tag: string };

/** Push-Dienste der Browser laufen über https; Schlüssel als base64url wie von PushSubscription.toJSON(). */
const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;
export function validSubscription(value: unknown): PushSubscriptionInput | null {
  const v = value && typeof value === "object" ? value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } : null;
  if (!v || typeof v.endpoint !== "string" || v.endpoint.length > 1000) return null;
  let url: URL;
  try { url = new URL(v.endpoint); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const p256dh = v.keys?.p256dh, auth = v.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !B64URL.test(p256dh) || !B64URL.test(auth)) return null;
  if (p256dh.length < 80 || p256dh.length > 100 || auth.length < 16 || auth.length > 32) return null;
  return { endpoint: url.href, p256dh, auth };
}

const PATH = /^\/(?!\/)[^\s]*$/;
const safePath = (href: string) => PATH.test(href) ? href : "/dashboard/inbox";

/**
 * Inhalt wie die E-Mail-Benachrichtigung (`mailLine`): Art, Titel, Link; bei Freigaben und Team-Sprints ohne Untertitel.
 * Mehrere neue Nachrichten werden zu einer Mitteilung gebündelt.
 */
export function pushPayload(fresh: readonly NotifiableMessage[]): PushPayload | null {
  if (!fresh.length) return null;
  if (fresh.length > 1) return { title: "AI-XForce", body: fresh.length + " neue Nachrichten warten auf dich.", url: "/dashboard/inbox", tag: "inbox" };
  const line = mailLine(fresh[0]);
  return { title: line.label || "AI-XForce", body: (line.title + (line.context ? " · " + line.context : "")).slice(0, 180), url: safePath(line.href), tag: fresh[0].id.slice(0, 120) };
}

/**
 * Merkschlüssel je Mitteilung. Chat: je Stand der ungelesenen Nachrichten, damit jede neue Nachricht meldet;
 * das gleiche `tag` ersetzt auf dem Gerät die ältere Mitteilung desselben Gesprächs statt sie zu stapeln.
 */
export const pushKey = (m: NotifiableMessage) => m.kind === "direct" ? (m.id + "#" + m.context).slice(0, 300) : m.id;

export const TEST_PUSH: PushPayload = { title: "AI-XForce", body: "Push-Benachrichtigungen sind auf diesem Gerät eingeschaltet.", url: "/dashboard/profile?tab=notifications", tag: "test" };
/** Push-Dienst meldet: Anmeldung existiert nicht mehr. */
export const isGone = (status: number) => status === 404 || status === 410;
/** Mitteilungen, die bis dahin nicht zugestellt werden konnten (Gerät aus), verfallen. */
export const PUSH_TTL_SECONDS = 24 * 3600;
