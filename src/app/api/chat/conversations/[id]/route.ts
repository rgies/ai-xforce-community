import { NextRequest, NextResponse } from "next/server";
import { chatError, chatUser, validChatUuid } from "@/lib/chat-auth";
import { CONVERSATION_TITLE_MAX, deleteConversation, leaveConversation, markConversationRead, readConversation, renameConversation, setConversationPinned, setMemberPinned, validConversationTitle } from "@/lib/chat-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, context: Context) {
  const userId = await chatUser(request);
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;
  if (!validChatUuid(id)) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  try {
    const result = await readConversation(userId, id);
    if (!result) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
    // Wer den Verlauf liest, hat ihn gelesen (Zähler und Nachrichtenzentrale gemeinsamer Gespräche).
    await markConversationRead(userId, id).catch(() => undefined);
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}

export async function DELETE(request: NextRequest, context: Context) {
  const userId = await chatUser(request, true);
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;
  if (!validChatUuid(id)) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  try {
    // Besitzer löschen das Gespräch für alle; Mitglieder verlassen es nur.
    if (await deleteConversation(userId, id)) return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
    if (await leaveConversation(userId, id)) return NextResponse.json({ deleted: true, left: true }, { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  } catch { return chatError(); }
}

/** Portal-Metadaten: `{ title }` benennt um (nur Besitzer), `{ pinned }` heftet für sich an (Besitzer und Mitglieder). */
export async function PATCH(request: NextRequest, context: Context) {
  const userId = await chatUser(request, true);
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;
  if (!validChatUuid(id)) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  const body = await request.json().catch(() => null) as { title?: unknown; pinned?: unknown } | null;
  const hasTitle = body !== null && "title" in body, hasPinned = body !== null && "pinned" in body;
  if (hasTitle === hasPinned) return NextResponse.json({ error: "Ungültige Änderung." }, { status: 400 });
  if (hasPinned && typeof body?.pinned !== "boolean") return NextResponse.json({ error: "Ungültige Änderung." }, { status: 400 });
  const title = hasTitle ? validConversationTitle(body?.title) : null;
  if (hasTitle && !title) return NextResponse.json({ error: `Bitte einen Namen mit 1 bis ${CONVERSATION_TITLE_MAX} Zeichen eingeben.` }, { status: 400 });
  try {
    const conversation = title
      ? await renameConversation(userId, id, title)
      : await setConversationPinned(userId, id, body?.pinned === true) ?? await setMemberPinned(userId, id, body?.pinned === true);
    if (!conversation) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
    return NextResponse.json({ conversation }, { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}
