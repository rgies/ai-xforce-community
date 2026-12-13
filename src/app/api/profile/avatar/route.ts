import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "@/lib/auth";
import { getPortalBaseUrl } from "@/lib/portal-url";
import { isAdministrator } from "@/lib/agent-access-policy";
import { canReadAvatar, MAX_AVATAR_BYTES, validAvatarJpeg, validAvatarVersion } from "@/lib/avatar-policy";
import { readAvatar, saveAvatar } from "@/lib/avatar-store";
import { peopleRelated } from "@/lib/team-people-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const reply = (body: unknown, status=200) => NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
async function boundedBody(request: NextRequest): Promise<Buffer | null> {
  if (Number(request.headers.get("content-length") || 0) > MAX_AVATAR_BYTES || !request.body) return null;
  const reader = request.body.getReader(), chunks: Uint8Array[] = [];
  let size=0;
  try {
    while (true) {
      const {done,value} = await reader.read();
      if (done) return Buffer.concat(chunks,size);
      size+=value.byteLength;
      if (size>MAX_AVATAR_BYTES) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
}
export async function GET(request: NextRequest) {
  try {
    const session = await getAuth().api.getSession({headers:request.headers});
    if (!session) return reply({error:"Anmeldung erforderlich."},401);
    const userId=request.nextUrl.searchParams.get("userId") ?? "";
    const version=request.nextUrl.searchParams.get("v");
    const admin=isAdministrator(session.user.role);
    const related=!admin&&session.user.id!==userId&&userId.length<=200?await peopleRelated(session.user.id,userId):false;
    if (!canReadAvatar(session.user.id,userId,admin,related)) return reply({error:"Kein Zugriff."},403);
    if (userId.length>200 || !validAvatarVersion(version)) return reply({error:"Profilbild nicht verfügbar."},404);
    const image=await readAvatar(userId,version);
    if (!image) return reply({error:"Profilbild nicht verfügbar."},404);
    return new NextResponse(new Uint8Array(image),{headers:{
      "Content-Type":"image/jpeg","Content-Disposition":'inline; filename="avatar.jpg"',
      "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; sandbox",
      "Cache-Control":"private, max-age=60","Vary":"Cookie","Cross-Origin-Resource-Policy":"same-origin"
    }});
  } catch { return reply({error:"Profilbild nicht verfügbar."},503); }
}
async function write(request: NextRequest, remove: boolean) {
  try {
    const session = await getAuth().api.getSession({headers:request.headers});
    if (!session) return reply({error:"Anmeldung erforderlich."},401);
    if (request.headers.get("origin") !== getPortalBaseUrl()) return reply({error:"Ungültiger Ursprung."},403);
    if (remove) return reply({image:await saveAvatar(session.user.id,null)});
    if (request.headers.get("content-type") !== "image/jpeg") return reply({error:"Ungültiges Bildformat."},415);
    const bytes=await boundedBody(request);
    if (!bytes) return reply({error:"Profilbild zu groß."},413);
    if (!validAvatarJpeg(bytes)) return reply({error:"Ungültiges oder nicht unterstütztes Profilbild."},400);
    return reply({image:await saveAvatar(session.user.id,bytes)});
  } catch { return reply({error:"Profilbild konnte nicht gespeichert werden."},503); }
}
export function POST(request: NextRequest) { return write(request,false); }
export function DELETE(request: NextRequest) { return write(request,true); }
