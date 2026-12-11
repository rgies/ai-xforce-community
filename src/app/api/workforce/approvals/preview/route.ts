import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { guardWorkforceRequest } from "@/lib/workforce-auth";
import { postApprovalRequest } from "@/lib/approval-gateway";
import { approvalContext } from "@/lib/inbox-server";
import { APPROVAL_ID, parseApprovalDetail } from "@/lib/approval-policy";
import { conversationsBySession } from "@/lib/chat-store";
import { isChatImage } from "@/lib/chat-attachment-policy";
import { readSmartOriginal, smartFileScope, verifySmartImageResult } from "@/lib/smart-file-gateway";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const ASSET = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const missing = () => new NextResponse(null, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Bildvorschau für eine Freigabe: nur für die auslösende Person, nur für ein Bild, das in den Angaben der Freigabe steht,
 * und nur aus dem Smart-Files-Bereich ihres Ursprungsgesprächs (gleiche Prüfung wie Chat-Anhänge). Alles andere: 404.
 */
export async function GET(request: NextRequest) {
  const blocked = await guardWorkforceRequest(request);
  if (blocked) return blocked;
  const id = request.nextUrl.searchParams.get("id") ?? "", assetId = (request.nextUrl.searchParams.get("asset") ?? "").toLowerCase();
  if (!APPROVAL_ID.test(id) || !ASSET.test(assetId)) return missing();
  const session = await getAuth().api.getSession({ headers: request.headers });
  if (!session) return NextResponse.json({ error: "Anmeldung erforderlich." }, { status: 401 });
  const ctx = approvalContext(session.user);
  if (!ctx) return missing();
  try {
    const approval = parseApprovalDetail(await postApprovalRequest(ctx.config, { action: "get", id: Number(id), viewer: ctx.viewer }), Number(id));
    const origin = approval.origin;
    if (!approval.requestedByMe || !origin?.session || !JSON.stringify(approval.args ?? null).toLowerCase().includes("asset:" + assetId)) return missing();
    const conversationId = (await conversationsBySession(session.user.id)).get(origin.session);
    if (!conversationId) return missing();
    const scope = smartFileScope(session.user.id, conversationId, origin.teamId, origin.agentId);
    const file = await verifySmartImageResult(ctx.config, scope, assetId, AbortSignal.timeout(12000));
    if (!isChatImage(file.mimeType)) return missing();
    const data = await readSmartOriginal(ctx.config, scope, file, file.size);
    return new NextResponse(new Uint8Array(data), { headers: {
      "Content-Type": file.mimeType, "Content-Length": String(file.size), "Content-Disposition": "inline",
      "Content-Security-Policy": "default-src 'none'; sandbox", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    } });
  } catch { return missing(); }
}
