import { NextRequest, NextResponse } from "next/server";
import { chatError, chatUser, validChatUuid } from "@/lib/chat-auth";
import { CONVERSATION_TITLE_MAX, deleteConversation, readConversation, renameConversation, validConversationTitle } from "@/lib/chat-store";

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
    return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}

export async function DELETE(request: NextRequest, context: Context) {
  const userId = await chatUser(request, true);
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;
  if (!validChatUuid(id)) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  try {
    if (!await deleteConversation(userId, id)) {
      return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
    }
    return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}

export async function PATCH(request: NextRequest, context: Context) {
  const userId = await chatUser(request, true);
  if (userId instanceof NextResponse) return userId;
  const { id } = await context.params;
  if (!validChatUuid(id)) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
  const body = await request.json().catch(() => null) as { title?: unknown } | null;
  const title = validConversationTitle(body?.title);
  if (!title) return NextResponse.json({ error: `Bitte einen Namen mit 1 bis ${CONVERSATION_TITLE_MAX} Zeichen eingeben.` }, { status: 400 });
  try {
    const conversation = await renameConversation(userId, id, title);
    if (!conversation) return NextResponse.json({ error: "Chat nicht gefunden." }, { status: 404 });
    return NextResponse.json({ conversation }, { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}
