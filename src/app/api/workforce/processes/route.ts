import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {parseProcessRequest,parseProcessList,parseToggleResponse} from "@/lib/n8n-processes";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});

/** Zeitgesteuerte n8n-Prozesse: nur Administratoren, ausschließlich über die n8n-Fassade. */
export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true,write:true});if(blocked)return blocked;
  let toggle=false;
  try{
    if(Number(request.headers.get("content-length")||0)>2000)return reply({error:"Anfrage zu groß."},413);
    const raw=await request.text();if(raw.length>2000)return reply({error:"Anfrage zu groß."},413);
    const req=parseProcessRequest(JSON.parse(raw));
    if(!req)return reply({error:"Ungültige Anfrage."},400);
    toggle=req.action!=="list";
    const config=readWorkforceConfig();if(!config)return reply({error:"AI-Workforce nicht verbunden."},503);
    const url=new URL(config.directoryUrl);
    if(!url.pathname.endsWith("/directory"))return reply({error:"Ungültige Verzeichnis-URL."},409);
    url.pathname=url.pathname.slice(0,-"/directory".length)+"/processes";
    const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},
      body:JSON.stringify(req),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(toggle?60000:90000)});
    const value:unknown=await response.json().catch(()=>null);
    const facadeError=value&&typeof value==="object"&&(value as {version?:unknown}).version===1&&typeof (value as {error?:unknown}).error==="string"?(value as {error:string}).error.slice(0,200):null;
    if(!response.ok){
      if(facadeError&&[400,404,409].includes(response.status))return reply({error:facadeError},response.status);
      return reply({error:response.status===404?"Die Prozess-Schnittstelle ist in dieser Workforce noch nicht eingerichtet.":toggle?"Schaltung nicht bestätigt. Bitte neu laden; nicht blind wiederholen.":"Prozesse nicht verfügbar."},502);
    }
    if(req.action==="list"){
      const processes=parseProcessList(value);if(!processes)throw Error("Ungültige Antwort.");
      return reply({version:1,processes});
    }
    const result=parseToggleResponse(value,req);if(!result)throw Error("Ungültige Antwort.");
    return reply({version:1,...result});
  }catch(error){
    if(error instanceof SyntaxError)return reply({error:"Ungültige Anfrage."},400);
    return reply({error:toggle?"Schaltung nicht bestätigt. Bitte neu laden; nicht blind wiederholen.":"Prozesse nicht verfügbar."},502);
  }
}
