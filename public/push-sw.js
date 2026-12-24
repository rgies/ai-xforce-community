/* AI-XForce Portal – Service Worker nur für Web Push (kein Offline-Cache). Inhalt: Art, Titel, Link wie die Sprechblase. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));

const samePath = url => typeof url === "string" && /^\/(?!\/)/.test(url) ? url : "/dashboard/inbox";

self.addEventListener("push", event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = typeof data.title === "string" && data.title ? data.title : "AI-XForce";
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "Neue Nachricht im Portal.",
    icon: "/icons/home-galaxy-192.png",
    tag: typeof data.tag === "string" ? data.tag : undefined,
    // Gleiches Gespräch ersetzt die ältere Mitteilung, meldet sich aber erneut.
    renotify: typeof data.tag === "string",
    data: { url: samePath(data.url) },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = new URL(samePath(event.notification.data && event.notification.data.url), self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const open = windows.find(w => new URL(w.url).origin === self.location.origin);
    if (open) { await open.focus(); return open.navigate(target).catch(() => self.clients.openWindow(target)); }
    return self.clients.openWindow(target);
  })());
});

// Der Browser kann die Anmeldung erneuern; dann das neue Gerät beim Portal melden (Sitzung per Cookie).
self.addEventListener("pushsubscriptionchange", event => {
  event.waitUntil((async () => {
    const key = event.oldSubscription && event.oldSubscription.options && event.oldSubscription.options.applicationServerKey;
    if (!key) return;
    const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await fetch("/api/profile/push", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "subscribe", subscription: sub.toJSON() }) });
  })().catch(() => {}));
});
