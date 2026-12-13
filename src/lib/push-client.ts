"use client";
/** Web Push im Browser: Service Worker anmelden, Gerät an- und abmelden. Nur Hinweise, keine Inhalte. */
export type PushSupport = "supported" | "ios-home-screen" | "unsupported";

export function pushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  const ok = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  if (ok) return "supported";
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return ios ? "ios-home-screen" : "unsupported";
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - base64url.length % 4) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "supported") return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return reg ? reg.pushManager.getSubscription() : null;
}

async function post(body: object): Promise<{ devices?: number; thisDevice?: boolean; error?: string }> {
  const response = await fetch("/api/profile/push", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(typeof data?.error === "string" ? data.error : "Push-Einstellungen nicht erreichbar.");
  return data;
}

/** Einschalten: fragt den Browser um Erlaubnis (nur nach Klick aufrufen). */
export async function enablePush(publicKey: string): Promise<void> {
  const reg = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw Error(permission === "denied" ? "Der Browser hat Benachrichtigungen für das Portal blockiert. Bitte in den Website-Einstellungen erlauben." : "Benachrichtigungen wurden nicht erlaubt.");
  let sub = await reg.pushManager.getSubscription();
  const key = keyBytes(publicKey);
  const current = sub?.options.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
  if (sub && (!current || current.length !== key.length || current.some((b, i) => b !== key[i]))) { await sub.unsubscribe(); sub = null; }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post({ action: "subscribe", subscription: sub.toJSON() });
}

/** Ausschalten bzw. beim Abmelden: Gerät beim Portal und im Browser abmelden (beides versuchen). */
export async function disablePush(): Promise<void> {
  const sub = await currentSubscription().catch(() => null);
  if (!sub) return;
  try { await post({ action: "unsubscribe", endpoint: sub.endpoint }); } finally { await sub.unsubscribe().catch(() => false); }
}

export async function testPush(): Promise<number> {
  return (await post({ action: "test" }) as { delivered?: number }).delivered ?? 0;
}
