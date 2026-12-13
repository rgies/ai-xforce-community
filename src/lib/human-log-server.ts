import { createHash } from "node:crypto";
import { readWorkforceConfig } from "@/lib/workforce-config";
import { createWorkforceGateway } from "@/lib/workforce-gateway";

/**
 * Roadmap 1c(b): Nachrichten nur zwischen Menschen gehen als Protokolleintrag an n8n (Kanal PortalHumanChat),
 * damit Nightly Learn daraus Firmenwissen lernt. Agent Memory überspringt sie. Optional: ohne humanLogVersion
 * oder bei einem Fehler bleibt es bei der gespeicherten Nachricht; nie wiederholen, nie den Versand blockieren.
 */
let capability: { at: number; ok: boolean } | null = null;
const CAPABILITY_TTL_MS = 5 * 60 * 1000;

export function logHumanMessageSoon(input: { userId: string; role: "admin" | "user"; displayName: string; ownerId: string; conversationId: string; text: string }) {
  void (async () => {
    try {
      const config = readWorkforceConfig();
      if (!config) return;
      const gateway = createWorkforceGateway(config);
      if (!capability || Date.now() - capability.at > CAPABILITY_TTL_MS) {
        capability = { at: Date.now(), ok: (await gateway.getDirectory()).humanLogVersion === 1 };
      }
      if (!capability.ok) return;
      await gateway.logHumanMessage({
        // dieselbe Sitzung wie die Agenten im Gespräch: Besitzer + Gespräch
        sessionId: createHash("sha256").update(input.ownerId + "\0" + input.conversationId).digest("hex").slice(0, 40),
        message: input.text,
        userContext: { personId: "portal:" + createHash("sha256").update(input.userId).digest("hex").slice(0, 40), displayName: input.displayName, role: input.role, type: "human", channel: "PortalChat" },
      });
    } catch { /* optional: die Nachricht selbst ist gespeichert */ }
  })();
}
