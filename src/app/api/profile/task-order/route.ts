import {NextRequest,NextResponse} from "next/server";
import {getAuth} from "@/lib/auth";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {parseOrderChange} from "@/lib/task-order";
import {loadTaskOrder,saveTaskOrder} from "@/lib/task-order-store";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const MAX=20000;
const reply=(body:unknown,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
// Eigene Reihenfolge auf dem Aufgaben-Board. Nur die eigene; die Identität kommt aus der Sitzung.
export async function GET(request:NextRequest){
 const blocked=await guardWorkforceRequest(request);if(blocked)return blocked;
 const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
 try{return reply({version:1,order:await loadTaskOrder(session.user.id)});}catch{return reply({error:"Reihenfolge nicht erreichbar."},503);}
}
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{write:true});if(blocked)return blocked;
 const session=await getAuth().api.getSession({headers:request.headers});if(!session)return reply({error:"Anmeldung erforderlich."},401);
 try{
  if(Number(request.headers.get("content-length")||0)>MAX)return reply({error:"Anfrage zu groß."},413);
  const raw=await request.text();if(raw.length>MAX)return reply({error:"Anfrage zu groß."},413);
  const change=parseOrderChange(JSON.parse(raw));if(!change)return reply({error:"Ungültige Reihenfolge."},400);
  await saveTaskOrder(session.user.id,change);return reply({version:1});
 }catch(error){return error instanceof SyntaxError?reply({error:"Ungültige Anfrage."},400):reply({error:"Reihenfolge konnte nicht gespeichert werden."},503);}
}
