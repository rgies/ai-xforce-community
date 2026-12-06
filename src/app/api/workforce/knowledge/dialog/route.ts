import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {parseBrainDialogRequest,parseBrainDialogResponse} from "@/lib/brain-dialog";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request:NextRequest){
 const blocked=await guardWorkforceRequest(request,{admin:true,write:true});if(blocked)return blocked;
 try{
  if(Number(request.headers.get("content-length")||0)>50000)return json({error:"Anfrage zu groß."},413);
  const raw=await request.text();if(raw.length>50000)return json({error:"Anfrage zu groß."},413);
  const parsed=parseBrainDialogRequest(JSON.parse(raw));if(!parsed)return json({error:"Ungültige oder nicht bestätigte Brain-Aktion."},400);
  const c=readWorkforceConfig();if(!c)return json({error:"AI-Workforce nicht verbunden."},409);
  const url=new URL(c.directoryUrl);
  if(!url.pathname.endsWith("/directory"))return json({error:"Ungültige Verzeichnis-URL."},409);
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/knowledge-dialog";url.search="";url.hash="";
  const result=await fetch(url,{method:"POST",headers:{"X-Internal-Token":c.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(parsed),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(180000)});
  if(!result.ok)return json({error:result.status===404?"Die Brain-Dialog-Schnittstelle ist noch nicht angebunden.":"Aktion nicht bestätigt. Bitte Eintrag und aktuellen Status prüfen."},502);
  const data=parseBrainDialogResponse(await result.json(),parsed);
  return data?json(data):json({error:"Ungültige Brain-Antwort. Bitte Status prüfen; nicht blind erneut senden."},502);
 }catch(e){if(e instanceof SyntaxError)return json({error:"Ungültige Anfrage."},400);return json({error:"Brain-Aktion nicht bestätigt. Bitte Status prüfen; nicht blind erneut senden."},502);}
}
