import { NextRequest, NextResponse } from "next/server";
import { authorizeKnowledge } from "@/lib/knowledge-access";
import { askCompanyBrain, validKnowledgeQuestion, KnowledgeGatewayError } from "@/lib/knowledge-gateway";


export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: NextRequest) {
  const access = await authorizeKnowledge(request, "ask", true);
  if (access instanceof NextResponse) return access;
  try {
    if (Number(request.headers.get("content-length") || 0) > 50000) return json({ error: "Anfrage zu groß." }, 413);
    const raw = await request.text();
    if (raw.length > 50000) return json({ error: "Anfrage zu groß." }, 413);
    const body: unknown = JSON.parse(raw);
    const question = body && typeof body === "object" && "question" in body ? body.question : null;
    if (!validKnowledgeQuestion(question)) return json({ error: "Bitte eine Frage mit maximal 8000 Zeichen eingeben." }, 400);
    const {config} = access;
    return json({ answer: await askCompanyBrain(config, question) });
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Ungültige Anfrage." }, 400);
    return json({ error: error instanceof KnowledgeGatewayError ? error.message : "Company Brain nicht verfügbar." }, 502);
  }
}
