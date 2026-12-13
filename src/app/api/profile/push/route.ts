import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { deleteSubscription, markInboxSeen, saveSubscription, sendPushToUser, subscriptionState, vapidKeys } from "@/lib/push-server";
import { TEST_PUSH, validSubscription } from "@/lib/push-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
const lastTest = new Map<string, number>();

/** Profil › Benachrichtigungen › Push: öffentlicher Schlüssel und Stand dieses Geräts (Endpunkt als Query). */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  try {
    const endpoint = request.nextUrl.searchParams.get("endpoint");
    const state = await subscriptionState(session.user.id, endpoint);
    return reply({ version: 1, publicKey: vapidKeys().publicKey, ...state });
  } catch { return reply({ error: "Push-Einstellungen nicht erreichbar." }, 503); }
}

/** Aktionen: `subscribe` (Gerät anmelden), `unsubscribe` (Gerät abmelden), `test` (höchstens einmal je Minute, nur an eigene Geräte). */
export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  const body = await request.json().catch(() => null) as { action?: unknown; subscription?: unknown; endpoint?: unknown } | null;
  try {
    if (body?.action === "subscribe") {
      const sub = validSubscription(body.subscription);
      if (!sub) return reply({ error: "Ungültige Geräteanmeldung." }, 400);
      await saveSubscription(session.user.id, sub, request.headers.get("user-agent") ?? "");
      await markInboxSeen(session.user).catch(() => { /* ohne Workforce: nichts zu merken */ });
      return reply({ version: 1, ...(await subscriptionState(session.user.id, sub.endpoint)) });
    }
    if (body?.action === "unsubscribe") {
      if (typeof body.endpoint !== "string" || body.endpoint.length > 1000) return reply({ error: "Ungültiges Gerät." }, 400);
      await deleteSubscription(session.user.id, body.endpoint);
      return reply({ version: 1, ...(await subscriptionState(session.user.id, null)) });
    }
    if (body?.action === "test") {
      const now = Date.now();
      if (now - (lastTest.get(session.user.id) ?? 0) < 60_000) return reply({ error: "Bitte eine Minute bis zur nächsten Testnachricht warten." }, 429);
      lastTest.set(session.user.id, now);
      const delivered = await sendPushToUser(session.user.id, TEST_PUSH);
      if (!delivered) return reply({ error: "Kein Gerät hat die Testnachricht angenommen. Push auf diesem Gerät aus- und wieder einschalten." }, 502);
      return reply({ version: 1, delivered });
    }
    return reply({ error: "Unbekannte Aktion." }, 400);
  } catch { return reply({ error: "Push-Einstellungen nicht erreichbar." }, 503); }
}
