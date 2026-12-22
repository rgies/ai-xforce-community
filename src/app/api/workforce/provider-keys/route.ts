import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {isModelListProvider,parseProviderKeyList,parseProviderKeyRequest,parseProviderModelList,type ModelListProvider,type ProviderKeyRequest} from "@/lib/provider-keys";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
class FacadeError extends Error{constructor(public status:number,message:string){super(message);}}

/** Leitet an die n8n-Fassade weiter. Der Schlüssel wird nie protokolliert und nie an den Browser zurückgegeben. */
async function call(req:ProviderKeyRequest|{action:"models";provider:ModelListProvider}){
  const config=readWorkforceConfig();if(!config)throw new FacadeError(503,"AI-Workforce nicht verbunden.");
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new FacadeError(409,"Ungültige Verzeichnis-URL.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/provider-keys";
  const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify(req),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(45000)});
  const value:unknown=await response.json().catch(()=>null);
  const facadeError=value&&typeof value==="object"&&(value as {version?:unknown}).version===1&&typeof (value as {error?:unknown}).error==="string"?(value as {error:string}).error.slice(0,300):null;
  if(!response.ok){
    // Ältere Fassaden kennen die Aktion nicht und antworten mit 400.
    if(req.action==="models"&&response.status===400)throw new FacadeError(404,"Die Modellliste braucht ein n8n-Update.");
    if(facadeError&&[400,409,422].includes(response.status))throw new FacadeError(response.status,facadeError);
    if(response.status===404)throw new FacadeError(404,"Die Schlüsselpflege ist in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).");
    throw new FacadeError(502,req.action==="set"||req.action==="remove"?"Speichern nicht bestätigt. Bitte Status prüfen und nicht blind wiederholen.":req.action==="models"?"Modellliste nicht verfügbar.":"Anbieterstatus nicht verfügbar.");
  }
  if(req.action==="models"){
    const list=parseProviderModelList(value,req.provider);if(!list)throw new FacadeError(502,"Ungültige Antwort der Workforce.");
    return reply({version:1,...list});
  }
  const providers=parseProviderKeyList(value);if(!providers)throw new FacadeError(502,"Ungültige Antwort der Workforce.");
  return reply({version:1,providers});
}
const fail=(e:unknown,set=false)=>e instanceof FacadeError?reply({error:e.message},e.status):reply({error:set?"Speichern nicht bestätigt. Bitte Status prüfen und nicht blind wiederholen.":"Anbieterstatus nicht verfügbar."},502);

export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true});if(blocked)return blocked;
  // ?models=<Anbieter> liest die Modellliste des Anbieters, sonst Schlüsselstatus.
  const models=request.nextUrl.searchParams.get("models");
  if(models!==null&&!isModelListProvider(models))return reply({error:"Unbekannter Anbieter."},400);
  try{return await call(models!==null?{action:"models",provider:models}:{action:"list"});}catch(e){return fail(e);}
}

export async function POST(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true,write:true});if(blocked)return blocked;
  let set=false;
  try{
    if(Number(request.headers.get("content-length")||0)>2000)return reply({error:"Anfrage zu groß."},413);
    const raw=await request.text();if(raw.length>2000)return reply({error:"Anfrage zu groß."},413);
    let req:ProviderKeyRequest|null=null;
    try{req=parseProviderKeyRequest(JSON.parse(raw));}catch{req=null;}
    if(!req||req.action==="list")return reply({error:"Ungültige Anfrage. Bitte Format des Schlüssels prüfen."},400);
    set=req.action==="set"||req.action==="remove";
    return await call(req);
  }catch(e){return fail(e,set);}
}
