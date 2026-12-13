/** Läuft einmal beim Start des Portal-Servers. Nur im Node-Server und nie beim Build. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NEXT_PHASE === "phase-production-build") return;
  const { startNotificationWorker } = await import("@/lib/notification-worker");
  startNotificationWorker();
}
