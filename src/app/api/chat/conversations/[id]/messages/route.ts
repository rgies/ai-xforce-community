import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { chatError, validChatUuid } from "@/lib/chat-auth";
import { ChatUploadError, acquireChatUpload, isMultipartChat, readChatRequest } from "@/lib/chat-attachment-input";
import { addConversationMembers, beginUserMessage, conversationAccess } from "@/lib/chat-store";
import { pushInboxSoon } from "@/lib/push-server";
import { canSendDirect, validDirectUserId } from "@/lib/direct-policy";
import { directDirectory } from "@/lib/direct-server";
import { logHumanMessageSoon } from "@/lib/human-log-server";
import { isAdministrator } from "@/lib/agent-access-policy";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ id: string }> };
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Nachricht an die Menschen eines Gesprächs (ohne KI-Aufruf). `add` holt weitere Menschen dazu:
 * Administratoren alle, sonst nur Menschen mit gemeinsamem Team. Die Nachrichten-ID kommt vom Browser (keine Dubletten).
 */
export async function POST(request: NextRequest, context: Context) {
  const blocked = await guardWorkforceRequest(request, { write: true });
  if (blocked) return blocked;
  let release: (() => void) | undefined;
  try {
    const { id } = await context.params;
    if (!validChatUuid(id)) return json({ error: "Chat nicht gefunden." }, 404);
    if (isMultipartChat(request)) release = acquireChatUpload();
    const { payload, attachments } = await readChatRequest(request);
    const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload as Record<string, unknown> : null;
    const text = typeof body?.message === "string" ? body.message.trim() : "";
    const add = Array.isArray(body?.add) ? body.add : [];
    if (!body || typeof body.requestId !== "string" || !validChatUuid(body.requestId) || !text || text.length > 8000
      || add.length > 20 || !add.every(validDirectUserId) || Object.keys(body).some(k => !["requestId", "message", "add"].includes(k)))
      return json({ error: "Ungültige Nachricht." }, 400);
    const session = await getAuth().api.getSession({ headers: request.headers });
    if (!session) return json({ error: "Anmeldung erforderlich." }, 401);
    const userId = session.user.id;
    const access = await conversationAccess(userId, id);
    if (!access) return json({ error: "Chat nicht gefunden." }, 404);
    const present = new Set([access.ownerId, ...access.memberIds]);
    const fresh = [...new Set(add as string[])].filter(u => !present.has(u));
    if (fresh.length) {
      const { self, people } = await directDirectory(session.user);
      const viewer = { id: userId, admin: self?.admin ?? false, teamIds: self?.teamIds ?? [] };
      if (!fresh.every(u => canSendDirect(viewer, people.get(u) ?? null, false))) return json({ error: "Mindestens einen dieser Menschen kannst du nicht ins Gespräch holen." }, 403);
      if (!await addConversationMembers(id, userId, fresh)) return json({ error: "Dieses Gespräch ist privat, weil es persönliche Inhalte enthält. Bitte starte für andere Menschen einen neuen Chat." }, 409);
    }
    if (present.size + fresh.length < 2) return json({ error: "Wähle einen Menschen als Empfänger oder einen KI-Mitarbeiter." }, 409);
    const senderName = session.user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) || "Benutzer";
    const started = await beginUserMessage({ userId, conversationId: id, requestId: body.requestId, agentId: "", agentName: "", text, attachments, senderName });
    if (started === "not-found") return json({ error: "Chat nicht gefunden." }, 404);
    if (started === "duplicate") return json({ ok: true, duplicate: true });
    // Web Push sofort an die übrigen Beteiligten (falls angemeldet); der Versandlauf fasst Fehlschläge nach.
    pushInboxSoon([...present, ...fresh].filter(u => u !== userId));
    // Company Brain (Roadmap 1c): Nachricht zwischen Menschen als Protokolleintrag an n8n, ohne Agent Memory.
    logHumanMessageSoon({ userId, role: isAdministrator(session.user.role) ? "admin" : "user", displayName: senderName, ownerId: access.ownerId, conversationId: id, text });
    return json({ ok: true }, 201);
  } catch (error) {
    if (error instanceof ChatUploadError) return json({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return json({ error: "Ungültige Anfrage." }, 400);
    return chatError();
  } finally { release?.(); }
}
