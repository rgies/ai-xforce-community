import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {parseModelSettingsView,readModelSettingsChange,sameModelSettings} from "@/lib/model-settings";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
class CatalogError extends Error{constructor(public status:number,message:string){super(message);}}
const fail=(e:unknown)=>e instanceof CatalogError?json({error:e.message},e.status):json({error:"Modellkatalog nicht eindeutig verfügbar. Bitte den aktuellen Stand prüfen."},502);
async function request(config:WorkforceConfig,body?:object,legacy=false):Promise<ReturnType<typeof parseModelSettingsView>>{
 const url=new URL(config.directoryUrl);
 if(!url.pathname.endsWith("/directory"))throw new CatalogError(409,"Ungültige Verzeichnis-URL.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/personnel";
 if(!body)url.searchParams.set("view",legacy?"model-settings":"model-settings-v2");
 const res=await fetch(url,{method:body?"POST":"GET",headers:{"X-Internal-Token":config.headerToken,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(body?30000:15000)});
 if(!res.ok){
  if(!body&&[400,404,405].includes(res.status)){if(!legacy)return request(config,undefined,true);throw new CatalogError(404,"Die verbundene n8n-Fassade unterstützt die Modellpflege noch nicht.");}
  if(res.status===409){let message="Modellkatalog geändert, belegt oder nicht verfügbar. Bitte Stand prüfen.";try{const data=await res.json();if(data?.error==="Ein Modell wird noch in einer Personalakte verwendet.")message=data.error;}catch{/* safe fallback */}throw new CatalogError(409,message);}
  if(body&&res.status===400)throw new CatalogError(400,"Ungültige Modellkonfiguration.");
  throw new CatalogError(502,"Modellkatalog nicht eindeutig verfügbar. Bitte Stand prüfen.");
 }
 const raw=await res.text();if(raw.length>300000)throw Error("Oversized catalog");
 return parseModelSettingsView(JSON.parse(raw),config.updatedAt);
}
export async function GET(req:NextRequest){
 const denied=await guardWorkforceRequest(req,{admin:true,system:true});if(denied)return denied;
 try{const config=readWorkforceConfig();if(!config)return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);return json(await request(config));}catch(e){return fail(e);}
}
export async function PUT(req:NextRequest){
 const denied=await guardWorkforceRequest(req,{admin:true,system:true,write:true});if(denied)return denied;
 try{
  if(Number(req.headers.get("content-length")||0)>300000)return json({error:"Anfrage zu groß."},413);
  const raw=await req.text();if(raw.length>300000)return json({error:"Anfrage zu groß."},413);
  let input;try{input=readModelSettingsChange(JSON.parse(raw));}catch{return json({error:"Ungültige Modellkonfiguration."},400);}
  const config=readWorkforceConfig();if(!config||config.updatedAt!==input.connectionRevision)return json({error:"Die Verbindung wurde geändert. Bitte Stand prüfen."},409);
  const v2=input.changes.modelDescriptions!==undefined;
  const result=await request(config,{action:v2?"publishModelSettingsV2":"publishModelSettings",expected:input.expected,changes:input.changes});
  if(result.version!==(v2?2:1)||!sameModelSettings(result,input.changes))throw Error("Unconfirmed catalog");
  return json(result);
 }catch(e){return fail(e);}
}
