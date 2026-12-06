import { NextRequest, NextResponse } from "next/server";
import { chatError, chatUser } from "@/lib/chat-auth";
import { createConversation, listConversations } from "@/lib/chat-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const userId = await chatUser(request);
  if (userId instanceof NextResponse) return userId;
  try {
    return NextResponse.json({ conversations: await listConversations(userId) },
      { headers: { "Cache-Control": "no-store" } });
  } catch { return chatError(); }
}

export async function POST(request: NextRequest) {
  const userId = await chatUser(request, true);
  if (userId instanceof NextResponse) return userId;
  try {
    const conversation = await createConversation(userId);
    return NextResponse.json({ conversation }, {
      status: 201, headers: { "Cache-Control": "no-store" },
    });
  } catch { return chatError(); }
}
