import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { subscribeLive } from "@/lib/live-server";
import { LIVE_MAX_MS, LIVE_PING_MS, sseFrame } from "@/lib/live-policy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Live-Signale für die offene Seite (Server-Sent Events). Nur „es gibt Neues“ mit Kennungen der eigenen Gespräche;
 * Inhalte lädt der Browser über die bestehenden Endpunkte mit deren Rechteprüfung. Fällt der Stream aus,
 * fragt der Browser selbst nach (inbox.tsx, chat-panel.tsx).
 */
export async function GET(request: NextRequest) {
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (text: string) => { if (!closed) try { controller.enqueue(encoder.encode(text)); } catch { stop(); } };
      let unsubscribe: (() => void) | null = null;
      const ping = setInterval(() => send(": ping\n\n"), LIVE_PING_MS);
      // Höchstens 10 Minuten je Verbindung: der Browser verbindet neu, dabei wird die Sitzung erneut geprüft (Abmeldung, Sperre).
      const lifetime = setTimeout(() => stop(), LIVE_MAX_MS);
      const stop = () => {
        if (closed) return;
        closed = true;
        clearInterval(ping);
        clearTimeout(lifetime);
        unsubscribe?.();
        try { controller.close(); } catch { /* schon geschlossen */ }
      };
      cleanup = stop;
      request.signal.addEventListener("abort", stop);
      try {
        unsubscribe = await subscribeLive(session.user, event => send(sseFrame(event)));
        if (closed) unsubscribe();
        // Wiederverbinden nach 10 s; „ready“ meldet, dass zugehört wird.
        send("retry: 10000\nevent: ready\ndata: {}\n\n");
      } catch {
        // Datenbank nicht erreichbar: Stream beenden, der Browser fragt dann selbst nach.
        stop();
      }
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
