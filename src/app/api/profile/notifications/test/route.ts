import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { inboxFor } from "@/lib/inbox-server";
import { notificationMail } from "@/lib/notification-policy";
import { resolvePortalMailConfig } from "@/lib/portal-mail-config";
import { getPortalBaseUrl } from "@/lib/portal-url";
import { sendNotificationMail } from "@/lib/reset-mail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
/** Eine Testmail je Benutzer und Minute; nur an die eigene Kontoadresse. */
const lastTest = new Map<string, number>();

export async function POST(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return reply({ error: "Anmeldung erforderlich." }, 401);
  const now = Date.now();
  if (now - (lastTest.get(session.user.id) ?? 0) < 60_000) return reply({ error: "Bitte eine Minute bis zur nächsten Testmail warten." }, 429);
  const mail = resolvePortalMailConfig().config;
  if (!mail) return reply({ error: "Für E-Mails fehlt das Systemkonto des Portals." }, 409);
  lastTest.set(session.user.id, now);
  try {
    const { messages } = await inboxFor(session.user);
    await sendNotificationMail(mail, session.user.email, notificationMail("test", messages, messages.length, getPortalBaseUrl()));
    return reply({ version: 1, sent: true });
  } catch { return reply({ error: "Testmail konnte nicht gesendet werden. Bitte das Systemkonto prüfen lassen." }, 502); }
}
