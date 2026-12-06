import { NextRequest, NextResponse } from "next/server";
import { chatError, chatUser, validChatUuid } from "@/lib/chat-auth";
import { deleteConversation, readConversation } from "@/lib/chat-store";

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
