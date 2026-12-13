import { portalDataPool } from "@/lib/chat-store";
import { initialDigestDate, storedSettings, type NotificationSettings } from "@/lib/notification-policy";

/**
 * Reine Portal-Daten (Standalone-Prinzip: n8n braucht sie nicht). `notification_settings` hält die Wahl je Benutzer,
 * `notifications_sent` merkt sich, zu welcher offenen Nachricht schon eine E-Mail ging. Beides fällt mit dem Konto weg.
 */
let ready: Promise<void> | null = null;
async function ensureNotificationSchema() {
  if (!ready) ready = portalDataPool().query(`CREATE TABLE IF NOT EXISTS ai_portal.notification_settings (
    user_id TEXT PRIMARY KEY REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    mode TEXT NOT NULL CHECK (mode IN ('off','instant','daily')),
    daily_time TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    last_digest_on TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS ai_portal.notifications_sent (
    user_id TEXT NOT NULL REFERENCES ai_portal."user"(id) ON DELETE CASCADE,
    message_id TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (user_id, message_id)
  )`).then(() => {}).catch(error => { ready = null; throw error; });
  await ready;
}

export async function readNotificationSettings(userId: string): Promise<NotificationSettings> {
  await ensureNotificationSchema();
  const result = await portalDataPool().query("SELECT mode, daily_time, time_zone FROM ai_portal.notification_settings WHERE user_id=$1", [userId]);
  return storedSettings(result.rows[0]);
}

/** Speichern setzt den Tag der letzten Zusammenfassung neu, damit eine Umstellung keine sofortige Zusammenfassung auslöst. */
export async function saveNotificationSettings(userId: string, settings: NotificationSettings, now = new Date()) {
  await ensureNotificationSchema();
  await portalDataPool().query(`INSERT INTO ai_portal.notification_settings(user_id, mode, daily_time, time_zone, last_digest_on, updated_at)
    VALUES ($1,$2,$3,$4,$5,NOW()) ON CONFLICT(user_id) DO UPDATE SET mode=EXCLUDED.mode, daily_time=EXCLUDED.daily_time,
    time_zone=EXCLUDED.time_zone, last_digest_on=EXCLUDED.last_digest_on, updated_at=NOW()`,
  [userId, settings.mode, settings.dailyTime, settings.timeZone, initialDigestDate(settings, now)]);
}

export type NotificationRecipient = { id: string; name: string; email: string; role: string | null; settings: NotificationSettings; lastDigestOn: string | null };
/** Alle aktiven Konten mit E-Mail-Benachrichtigung; gesperrte Konten bekommen nichts. */
export async function notificationRecipients(): Promise<NotificationRecipient[]> {
  await ensureNotificationSchema();
  const result = await portalDataPool().query(`SELECT u.id, u.name, u.email, u.role, s.mode, s.daily_time, s.time_zone, s.last_digest_on
    FROM ai_portal.notification_settings s JOIN ai_portal."user" u ON u.id = s.user_id
    WHERE s.mode <> 'off' AND u.banned IS NOT TRUE AND u.email IS NOT NULL`);
  return result.rows.map(r => ({ id: r.id, name: r.name, email: r.email, role: r.role ?? null, settings: storedSettings(r), lastDigestOn: r.last_digest_on ?? null }))
    .filter(r => r.settings.mode !== "off");
}

export async function sentMessageIds(userId: string): Promise<Set<string>> {
  await ensureNotificationSchema();
  const result = await portalDataPool().query("SELECT message_id FROM ai_portal.notifications_sent WHERE user_id=$1", [userId]);
  return new Set(result.rows.map(r => r.message_id as string));
}
export async function markMessagesSent(userId: string, ids: readonly string[]) {
  if (!ids.length) return;
  await ensureNotificationSchema();
  await portalDataPool().query(`INSERT INTO ai_portal.notifications_sent(user_id, message_id)
    SELECT $1, unnest($2::TEXT[]) ON CONFLICT DO NOTHING`, [userId, ids]);
}
/**
 * Erledigte Nachrichten vergessen, damit dieselbe ID später wieder meldet (z. B. ein wiederkehrender Auftrag erneut zur Abnahme).
 * Nur mit vollständiger Liste aufrufen, sonst gingen bei einer gestörten Quelle E-Mails doppelt.
 */
export async function forgetClosedMessages(userId: string, openIds: readonly string[]) {
  await ensureNotificationSchema();
  await portalDataPool().query("DELETE FROM ai_portal.notifications_sent WHERE user_id=$1 AND NOT (message_id = ANY($2::TEXT[]))", [userId, openIds]);
}
export async function markDigestSent(userId: string, date: string) {
  await ensureNotificationSchema();
  await portalDataPool().query("UPDATE ai_portal.notification_settings SET last_digest_on=$2 WHERE user_id=$1", [userId, date]);
}

/** Höchstens ein Versandlauf gleichzeitig, auch bei mehreren Portal-Prozessen (Session-Lock auf einer eigenen Verbindung). */
const LOCK_KEY = 74_201_312;
export async function withNotificationLock(run: () => Promise<void>, key = LOCK_KEY): Promise<boolean> {
  const client = await portalDataPool().connect();
  try {
    const got = await client.query("SELECT pg_try_advisory_lock($1) AS ok", [key]);
    if (!got.rows[0]?.ok) return false;
    try { await run(); return true; } finally { await client.query("SELECT pg_advisory_unlock($1)", [key]).catch(() => {}); }
  } finally { client.release(); }
}
