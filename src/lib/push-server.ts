import { existsSync, linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as webpush from "web-push";
import { portalDataPool } from "@/lib/chat-store";
import { inboxFor } from "@/lib/inbox-server";
import { withNotificationLock } from "@/lib/notification-store";
import { getPortalBaseUrl } from "@/lib/portal-url";
import { isGone, pushKey, pushPayload, PUSH_TTL_SECONDS, type PushPayload, type PushSubscriptionInput } from "@/lib/push-policy";
import { isPortalConfigured } from "@/lib/setup-config";

/**
 * Web Push (Roadmap 1b): Mitteilungen aufs Gerät für alles, was in der Sprechblase erscheint. Reine Portal-Daten
 * (n8n braucht sie nicht): `push_subscriptions` je Gerät, `push_sent` je gemeldeter Nachricht. Der VAPID-Schlüssel
 * entsteht beim ersten Gebrauch je Installation im Portal-Datenverzeichnis (Rechte 600), nie im Code.
 */
type User = { id: string; name: string; role?: string | null };

let ready: Promise<void> | null = null;
async function ensurePushSchema() {
  if (!ready) ready = portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL, user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), last_success_at TIMESTAMPTZ
  );
  CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON ai_portal.push_subscriptions (user_id);
  CREATE TABLE IF NOT EXISTS ai_portal.push_sent (
    user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL, sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, message_id)
  )`).then(() => {}).catch(error => { ready = null; throw error; });
  await ready;
}

type Vapid = { publicKey: string; privateKey: string };
let vapid: Vapid | null = null;
const vapidPath = () => join(process.env.PORTAL_DATA_DIR || "/app/data", "push-vapid.json");
/** Schlüsselpaar der Installation: einmal erzeugen, danach nur lesen (bei parallelem Start gewinnt die zuerst geschriebene Datei). */
export function vapidKeys(): Vapid {
  if (vapid) return vapid;
  const path = vapidPath();
  if (!existsSync(path)) {
    const keys = webpush.generateVAPIDKeys(), tmp = path + "." + process.pid + "." + Date.now() + ".tmp";
    writeFileSync(tmp, JSON.stringify(keys) + "\n", { mode: 0o600, flag: "wx" });
    // link schlägt fehl, wenn ein anderer Prozess schneller war; dann gilt dessen Schlüssel.
    try { linkSync(tmp, path); } catch { /* vorhanden */ } finally { unlinkSync(tmp); }
  }
  const keys = JSON.parse(readFileSync(path, "utf8")) as Vapid;
  if (typeof keys.publicKey !== "string" || typeof keys.privateKey !== "string") throw Error("Push-Schlüssel der Installation unlesbar.");
  vapid = keys;
  return keys;
}

export async function saveSubscription(userId: string, sub: PushSubscriptionInput, userAgent: string) {
  await ensurePushSchema();
  // Dasselbe Gerät gehört immer dem zuletzt angemeldeten Benutzer (Abmelden/Wechsel auf einem geteilten Gerät).
  await portalDataPool().query(`INSERT INTO ai_portal.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (endpoint) DO UPDATE SET user_id=EXCLUDED.user_id, p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth,
    user_agent=EXCLUDED.user_agent, created_at=NOW()`, [sub.endpoint, userId, sub.p256dh, sub.auth, userAgent.slice(0, 300)]);
}
export async function deleteSubscription(userId: string, endpoint: string) {
  await ensurePushSchema();
  await portalDataPool().query("DELETE FROM ai_portal.push_subscriptions WHERE endpoint=$1 AND user_id=$2", [endpoint, userId]);
}
export async function subscriptionState(userId: string, endpoint: string | null): Promise<{ devices: number; thisDevice: boolean }> {
  await ensurePushSchema();
  const r = await portalDataPool().query(`SELECT count(*)::int AS devices, bool_or(endpoint = $2) AS this_device
    FROM ai_portal.push_subscriptions WHERE user_id=$1`, [userId, endpoint ?? ""]);
  return { devices: r.rows[0]?.devices ?? 0, thisDevice: r.rows[0]?.this_device === true };
}

/** An alle Geräte des Benutzers; abgemeldete Geräte (404/410) werden entfernt. Rückgabe: zugestellt an so viele Geräte. */
export async function sendPushToUser(userId: string, payload: PushPayload): Promise<number> {
  await ensurePushSchema();
  const subs = (await portalDataPool().query("SELECT endpoint, p256dh, auth FROM ai_portal.push_subscriptions WHERE user_id=$1", [userId])).rows;
  if (!subs.length) return 0;
  const keys = vapidKeys(), base = getPortalBaseUrl();
  // VAPID verlangt https: oder mailto:; lokale Testinstallationen laufen über http://localhost.
  const subject = base.startsWith("https:") ? base : "mailto:push@localhost";
  let delivered = 0;
  await Promise.all(subs.map(async s => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload),
        { TTL: PUSH_TTL_SECONDS, urgency: "normal", vapidDetails: { subject, publicKey: keys.publicKey, privateKey: keys.privateKey }, timeout: 10_000 });
      delivered++;
      await portalDataPool().query("UPDATE ai_portal.push_subscriptions SET last_success_at=NOW() WHERE endpoint=$1", [s.endpoint]);
    } catch (error) {
      const status = (error as { statusCode?: number }).statusCode ?? 0;
      if (isGone(status)) await portalDataPool().query("DELETE FROM ai_portal.push_subscriptions WHERE endpoint=$1", [s.endpoint]).catch(() => {});
      else console.warn("[push] Zustellung fehlgeschlagen.", status || (error instanceof Error ? error.message : ""));
    }
  }));
  return delivered;
}

/**
 * Neue Nachrichten der Sprechblase pushen. Erst merken, dann senden: Push ist ein Hinweis, lieber einmal zu wenig als doppelt
 * (Chat und Versandlauf können gleichzeitig prüfen). Erledigte Nachrichten werden nur bei vollständiger Liste vergessen.
 */
export async function pushInboxFor(user: User): Promise<number> {
  await ensurePushSchema();
  const has = await portalDataPool().query("SELECT 1 FROM ai_portal.push_subscriptions WHERE user_id=$1 LIMIT 1", [user.id]);
  if (!has.rowCount) return 0;
  const { messages, partial } = await inboxFor(user);
  const ids = messages.map(pushKey);
  const claimed = ids.length ? new Set((await portalDataPool().query(`INSERT INTO ai_portal.push_sent (user_id, message_id)
    SELECT $1, unnest($2::TEXT[]) ON CONFLICT DO NOTHING RETURNING message_id`, [user.id, ids])).rows.map(r => r.message_id as string)) : new Set<string>();
  if (!partial) await portalDataPool().query("DELETE FROM ai_portal.push_sent WHERE user_id=$1 AND NOT (message_id = ANY($2::TEXT[]))", [user.id, ids]);
  const payload = pushPayload(messages.filter(m => claimed.has(pushKey(m))));
  return payload ? sendPushToUser(user.id, payload) : 0;
}

/** Beim Einschalten: was jetzt schon offen ist, gilt als gemeldet; gepusht wird nur Neues. */
export async function markInboxSeen(user: User) {
  await ensurePushSchema();
  const { messages } = await inboxFor(user);
  if (messages.length) await portalDataPool().query(`INSERT INTO ai_portal.push_sent (user_id, message_id)
    SELECT $1, unnest($2::TEXT[]) ON CONFLICT DO NOTHING`, [user.id, messages.map(pushKey)]);
}

/** Für Chat-Nachrichten sofort; Fehler bleiben beim Versandlauf, der alle 5 Minuten nachfasst. */
export function pushInboxSoon(userIds: readonly string[]) {
  if (!userIds.length) return;
  void (async () => {
    await ensurePushSchema();
    const users = (await portalDataPool().query(`SELECT u.id, u.name, u.role FROM ai_portal."user" u
      WHERE u.id = ANY($1::TEXT[]) AND u.banned IS NOT TRUE AND EXISTS (SELECT 1 FROM ai_portal.push_subscriptions s WHERE s.user_id = u.id)`, [userIds])).rows;
    for (const u of users) await pushInboxFor({ id: u.id, name: u.name, role: u.role ?? null }).catch(() => {});
  })().catch(error => console.warn("[push] Sofortversand fehlgeschlagen.", error instanceof Error ? error.message : ""));
}

const PUSH_LOCK_KEY = 74_201_313;
/** Versandlauf (alle 5 Minuten, mit dem E-Mail-Lauf): Freigaben, Team-Sprints und Aufträge aus n8n. */
export async function runPushCycle(): Promise<number> {
  if (!isPortalConfigured()) return 0;
  try { getPortalBaseUrl(); } catch { return 0; }
  await ensurePushSchema();
  let sent = 0;
  await withNotificationLock(async () => {
    const users = (await portalDataPool().query(`SELECT DISTINCT u.id, u.name, u.role FROM ai_portal.push_subscriptions s
      JOIN ai_portal."user" u ON u.id = s.user_id WHERE u.banned IS NOT TRUE`)).rows;
    for (const u of users) {
      try { sent += await pushInboxFor({ id: u.id, name: u.name, role: u.role ?? null }); }
      catch (error) { console.warn("[push] Lauf für ein Konto fehlgeschlagen.", error instanceof Error ? error.message : ""); }
    }
  }, PUSH_LOCK_KEY);
  return sent;
}
