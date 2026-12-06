import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {parsePersonalProfile} from "@/lib/personal-context";
import {savePersonalProfile} from "@/lib/profile-store";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{write:true});
  if(blocked)return blocked;
  try{
    const session=await getAuth().api.getSession({headers:request.headers});
    if(!session)return reply({error:"Anmeldung erforderlich."},401);
    if(Number(request.headers.get("content-length")||0)>10000)return reply({error:"Profil zu groß."},413);
    const raw=await request.text();
    if(raw.length>10000)return reply({error:"Profil zu groß."},413);
    const profile=parsePersonalProfile(JSON.parse(raw));
    if(!profile)return reply({error:"Bitte Namen und Feldlängen prüfen."},400);
    await savePersonalProfile(session.user.id,profile);
    return reply({profile});
  }catch(error){return reply({error:"Profil konnte nicht gespeichert werden."},error instanceof SyntaxError?400:503);}
}
