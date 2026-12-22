import {NextRequest,NextResponse} from "next/server";
import {guardWorkforceRequest} from "@/lib/workforce-auth";
import {readWorkforceConfig,type WorkforceConfig} from "@/lib/workforce-config";
import {checkPortalLimit} from "@/lib/portal-limits";
import {normalizeStakeholderRequest,parseStakeholderCatalog,confirmStakeholderResult,type StakeholderCatalog,type StakeholderRequest} from "@/lib/stakeholder-contract";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
class ApiError extends Error{constructor(public status:number,message:string){super(message);}}
type PersonaKind="stakeholders"|"experts"|"skills";
async function request(kind:PersonaKind,config:WorkforceConfig,body?:StakeholderRequest){
 const expert=kind==="experts";
 const url=new URL(config.directoryUrl);
 if(!url.pathname.endsWith("/directory"))throw new ApiError(409,"Ungültige Verzeichnis-URL.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/"+kind;
 const response=await fetch(url,{method:body?"POST":"GET",headers:{"X-Internal-Token":config.headerToken,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(body?(body.action==="generate"||body.action==="test"?180000:60000):15000)});
 if(response.status===404&&!body)throw new ApiError(404,"Diese AI-Workforce unterstützt keine Persona-Verwaltung.");
 const raw=await response.text();if(raw.length>9_000_000)throw new ApiError(502,"Persona-Antwort zu groß.");
 let data;try{data=JSON.parse(raw);}catch{throw new ApiError(502,"Ungültige Persona-Antwort.");}
 if(!response.ok){
  const msg=typeof data?.error==="string"?data.error:"";
  const allowed=["Stakeholder ist noch in Agentenfreigaben enthalten:","Bitte eine Persona-Beschreibung","Workflow-Version hat sich geändert.","Workflow hat unveröffentlichte Änderungen","Aktive Stakeholder-Version hat sich geändert.","Mindestens eine Stakeholder-Vorlage","Name oder MCP-Tool-Name bereits vorhanden.","Stakeholder hat zusätzliche Verbindungen","Stakeholder hat weitere eingehende Verbindungen","Verzeichnis beschäftigt","Verzeichnissperre nicht bestätigt","Agentenfreigaben nicht eindeutig","Stakeholder nicht gefunden.","Sprachmodell","Kommt aus einem Plugin"];
  const safe=allowed.some(prefix=>msg.startsWith(expert?prefix.replace(/Stakeholder/g,"Experten"):prefix))?msg.slice(0,600):"Persona-Anfrage nicht eindeutig bestätigt. Bitte Stand prüfen.";
  throw new ApiError([400,404,409].includes(response.status)?response.status:502,safe);
 }
 // Both catalogs use the same validated internal shape. The n8n expert facade uses expert-specific keys.
 if(expert&&data&&typeof data==="object"){const {experts,expert:profile,...rest}=data;data={...rest,...(experts!==undefined?{stakeholders:experts}:{}),...(profile!==undefined?{stakeholder:profile}:{})};}
 return data as unknown;
}
const fail=(e:unknown)=>e instanceof ApiError?json({error:e.message},e.status):json({error:"Persona-Schnittstelle nicht eindeutig verfügbar. Bitte Stand prüfen; Schreibvorgänge nicht wiederholen."},502);
/** Eigene Einträge zählen beim Limit; Einträge aus Plugins zählen beim Limit „Plugins“ (ein Plugin = eine Einheit). */
const ownCount=(c:StakeholderCatalog)=>c.stakeholders.filter(s=>!s.plugin).length;
/** Anzahl der Personas einer Art für die Limits-Übersicht. */
export async function readPersonaCount(kind:PersonaKind,config:WorkforceConfig):Promise<number>{
 return ownCount(parseStakeholderCatalog(await request(kind,config),kind==="skills"?100000:40000));
}
export function personaManagementRoutes(kind:PersonaKind){
 const maxPrompt=kind==='skills'?100000:40000;
 async function GET(req:NextRequest){
 const denied=await guardWorkforceRequest(req,{admin:true});if(denied)return denied;
 try{const c=readWorkforceConfig();if(!c)return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);return json(parseStakeholderCatalog(await request(kind,c),maxPrompt));}catch(e){return fail(e);}
}
 async function POST(req:NextRequest){
 const denied=await guardWorkforceRequest(req,{admin:true,write:true});if(denied)return denied;
 try{
  const c=readWorkforceConfig();if(!c)return json({error:"Bitte zuerst die AI-Workforce verbinden."},409);
  const raw=await req.text();if(raw.length>(kind==="skills"?800000:200000))return json({error:"Persona-Anfrage zu groß."},413);
  let input;try{input=normalizeStakeholderRequest(JSON.parse(raw),maxPrompt);}catch{return json({error:"Ungültige Persona-Anfrage. Bitte Angaben prüfen."},400);}
  const catalog=parseStakeholderCatalog(await request(kind,c),maxPrompt);
  if(!catalog.capabilities[input.action])return json({error:"Diese Aktion ist derzeit nicht verfügbar."},409);
  if(input.action!=="generate"&&input.expectedVersion!==catalog.workflowVersion)return json({error:"Workflow-Version hat sich geändert. Bitte Profil neu laden."},409);
  if(input.action!=="generate"&&input.action!=="create"&&!catalog.stakeholders.some(s=>s.id===input.id))return json({error:"Persona nicht gefunden."},404);
  if(input.action==="create"){const limit=await checkPortalLimit(kind,ownCount(catalog));if(limit)return json({error:limit},409);}
  if((input.action==="update"||input.action==="delete")&&catalog.stakeholders.find(s=>s.id===input.id)?.plugin)return json({error:"Kommt aus einem Plugin und ist nur lesbar. Für Anpassungen eine eigene Kopie anlegen."},409);
  if((input.action==="create"||input.action==="update")&&input.draft.modelId!==undefined){
   if(!catalog.models)return json({error:"Die verbundene n8n-Fassade unterstützt die Modellauswahl noch nicht."},409);
   const current=input.action==="update"?catalog.stakeholders.find(s=>s.id===input.id)?.modelId:null;
   if(input.draft.modelId!==current&&!catalog.models.allowedModelIds.includes(input.draft.modelId))return json({error:"Sprachmodell ist nicht freigegeben. Bitte Profil neu laden."},409);
  }
  const result=confirmStakeholderResult(await request(kind,c,input),input,maxPrompt);
  if(input.action==="create"||input.action==="update"||input.action==="delete"){
   const after=parseStakeholderCatalog(await request(kind,c),maxPrompt);
   if(!("stakeholder" in result)||after.workflowVersion!==result.workflowVersion||after.activeVersion!==result.activeVersion)throw new ApiError(502,"Veröffentlichung nicht eindeutig bestätigt. Bitte Stand prüfen, nicht erneut speichern.");
   const actual=after.stakeholders.find(s=>s.id===result.stakeholder.id);
   if(input.action==="delete"?!!actual:!actual||JSON.stringify(actual)!==JSON.stringify(result.stakeholder))throw new ApiError(502,"Veröffentlichung nicht eindeutig bestätigt. Bitte Stand prüfen.");
   return json({...result,catalog:after});
  }
  return json(result);
 }catch(e){return fail(e);}
}

 return {GET,POST};
}
