import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig} from "@/lib/workforce-config";
import {keyProviderForModel,parseProviderKeyList,parseProviderKeyRequest,providerKeyInfo,type ProviderId,type ProviderKeyRequest} from "@/lib/provider-keys";
import {providerForModel} from "@/lib/model-settings";

export const runtime="nodejs";
export const dynamic="force-dynamic";
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});
class FacadeError extends Error{constructor(public status:number,message:string){super(message);}}

/** Vor dem Entfernen: Nutzt ein freigegebenes Modell den Anbieter, fielen Agenten aus. Ohne lesbaren Katalog wird nicht entfernt. */
async function providerInUse(provider:ProviderId){
  const config=readWorkforceConfig();if(!config)throw new FacadeError(503,"AI-Workforce nicht verbunden.");
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new FacadeError(409,"Ungültige Verzeichnis-URL.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/personnel";
  url.searchParams.set("view","model-settings-v2");
  const response=await fetch(url,{headers:{"X-Internal-Token":config.headerToken,Accept:"application/json"},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)}).catch(()=>null);
  // Ältere Fassaden ohne v2 kennen nur OpenAI-Modelle.
  if(response&&[400,404,405].includes(response.status))return false;
  const value:unknown=response?.ok?await response.json().catch(()=>null):null;
  const ids=value&&typeof value==="object"&&Array.isArray((value as {allowedModelIds?:unknown}).allowedModelIds)?(value as {allowedModelIds:unknown[]}).allowedModelIds:null;
  if(!ids)throw new FacadeError(502,"Modellkatalog nicht lesbar. Der Schlüssel wurde nicht entfernt.");
  return ids.some(id=>typeof id==="string"&&keyProviderForModel(providerForModel(id))===provider);
}

/** Leitet an die n8n-Fassade weiter. Der Schlüssel wird nie protokolliert und nie an den Browser zurückgegeben. */
async function call(req:ProviderKeyRequest){
  const config=readWorkforceConfig();if(!config)throw new FacadeError(503,"AI-Workforce nicht verbunden.");
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new FacadeError(409,"Ungültige Verzeichnis-URL.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/provider-keys";
  const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify(req),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(45000)});
  const value:unknown=await response.json().catch(()=>null);
  const facadeError=value&&typeof value==="object"&&(value as {version?:unknown}).version===1&&typeof (value as {error?:unknown}).error==="string"?(value as {error:string}).error.slice(0,300):null;
  if(!response.ok){
    if(facadeError&&[400,409,422].includes(response.status))throw new FacadeError(response.status,facadeError);
    if(response.status===404)throw new FacadeError(404,"Die Schlüsselpflege ist in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).");
    throw new FacadeError(502,req.action==="set"||req.action==="remove"?"Speichern nicht bestätigt. Bitte Status prüfen und nicht blind wiederholen.":"Anbieterstatus nicht verfügbar.");
  }
  const providers=parseProviderKeyList(value);if(!providers)throw new FacadeError(502,"Ungültige Antwort der Workforce.");
  return reply({version:1,providers});
}
const fail=(e:unknown,set=false)=>e instanceof FacadeError?reply({error:e.message},e.status):reply({error:set?"Speichern nicht bestätigt. Bitte Status prüfen und nicht blind wiederholen.":"Anbieterstatus nicht verfügbar."},502);

export async function GET(request:NextRequest){
  const blocked=await guardWorkforceRequest(request,{admin:true,system:true});if(blocked)return blocked;
  try{return await call({action:"list"});}catch(e){return fail(e);}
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
    if(req.action==="remove"&&await providerInUse(req.provider))
      return reply({error:providerKeyInfo[req.provider].label+" wird von einem freigegebenen Modell genutzt. Zuerst unter KI-Modelle die Freigabe entfernen."},409);
    return await call(req);
  }catch(e){return fail(e,set);}
}
