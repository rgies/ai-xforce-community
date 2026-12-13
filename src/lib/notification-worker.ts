import { inboxFor } from "@/lib/inbox-server";
import { dailyDue, notificationMail, unsentMessages, NOTIFICATION_INTERVAL_MS } from "@/lib/notification-policy";
import {
  forgetClosedMessages, markDigestSent, markMessagesSent, notificationRecipients, sentMessageIds, withNotificationLock, type NotificationRecipient,
} from "@/lib/notification-store";
import { resolvePortalMailConfig } from "@/lib/portal-mail-config";
import { getPortalBaseUrl } from "@/lib/portal-url";
import { sendNotificationMail, type PortalMailConfig } from "@/lib/reset-mail";
import { isPortalConfigured } from "@/lib/setup-config";
import { runPushCycle } from "@/lib/push-server";

/**
 * E-Mail-Benachrichtigungen: alle 5 Minuten im Portal-Prozess. Die Nachrichten kommen aus derselben Ableitung wie die Sprechblase
 * (`inboxFor`, Rechte und Quellen unverändert). Versand erst, dann merken: im Fehlerfall lieber einmal doppelt als gar nicht.
 */
export async function runNotificationCycle(now = new Date()): Promise<{ sent: number; skipped?: "setup" | "mail" | "url" | "locked" }> {
  if (!isPortalConfigured()) return { sent: 0, skipped: "setup" };
  const mail = resolvePortalMailConfig().config;
  if (!mail) return { sent: 0, skipped: "mail" };
  let base: string;
  try { base = getPortalBaseUrl(); } catch { return { sent: 0, skipped: "url" }; }
  let sent = 0;
  const ran = await withNotificationLock(async () => {
    for (const recipient of await notificationRecipients()) {
      try { sent += await notifyRecipient(recipient, mail, base, now); }
      catch (error) { console.warn("[notifications] Versand für ein Konto fehlgeschlagen; nächster Lauf versucht es erneut.", error instanceof Error ? error.message : ""); }
    }
  });
  return ran ? { sent } : { sent: 0, skipped: "locked" };
}

async function notifyRecipient(r: NotificationRecipient, mail: PortalMailConfig, base: string, now: Date): Promise<number> {
  const daily = r.settings.mode === "daily" ? dailyDue(r.settings, r.lastDigestOn, now) : null;
  if (daily && !daily.due) return 0;
  const { messages, partial } = await inboxFor({ id: r.id, name: r.name, role: r.role });
  if (r.settings.mode === "instant") {
    const fresh = unsentMessages(messages, await sentMessageIds(r.id));
    if (fresh.length) {
      await sendNotificationMail(mail, r.email, notificationMail("instant", fresh, messages.length, base));
      await markMessagesSent(r.id, fresh.map(m => m.id));
    }
    if (!partial) await forgetClosedMessages(r.id, messages.map(m => m.id));
    return fresh.length ? 1 : 0;
  }
  // Täglich: Ist eine Quelle gestört und nichts zu melden, im nächsten Lauf erneut versuchen.
  if (!daily || (partial && !messages.length)) return 0;
  if (messages.length) await sendNotificationMail(mail, r.email, notificationMail("daily", messages, messages.length, base));
  await markDigestSent(r.id, daily.date);
  return messages.length ? 1 : 0;
}

/** Startet den Versandlauf einmal je Prozess (aus `instrumentation.ts`); erster Lauf nach einer Minute. */
export function startNotificationWorker() {
  const flag = globalThis as { __xforceNotifications?: boolean };
  if (flag.__xforceNotifications) return;
  flag.__xforceNotifications = true;
  let running = false;
  const tick = () => {
    if (running) return;
    running = true;
    Promise.all([
      runNotificationCycle().catch(error => console.warn("[notifications] Versandlauf fehlgeschlagen.", error instanceof Error ? error.message : "")),
      // Web Push unabhängig vom E-Mail-Systemkonto.
      runPushCycle().catch(error => console.warn("[push] Versandlauf fehlgeschlagen.", error instanceof Error ? error.message : "")),
    ]).finally(() => { running = false; });
  };
  setTimeout(() => { tick(); setInterval(tick, NOTIFICATION_INTERVAL_MS).unref(); }, 60_000).unref();
}
