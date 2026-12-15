import type { WorkforceConfig } from "@/lib/workforce-config";
import { parseWorkforceTeams, type PortalTeam } from "@/lib/team-access-policy";
import { shareRead, sharedReadKey } from "@/lib/workforce-gateway";

type Mutation = {action:"create"|"update"|"delete";id:string;version:number;name?:string;agentIds?:string[];mission?:string};
async function request(config:WorkforceConfig, mutation?:Mutation):Promise<Response>{
  const url = new URL(config.directoryUrl);
  if (!url.pathname.endsWith("/directory")) throw Error("Die AI-Workforce-Fassade benötigt eine gültige Directory-URL.");
  url.pathname = url.pathname.slice(0,-"/directory".length)+"/teams";
  try{
    return await fetch(url,{method:mutation?"POST":"GET",headers:{"X-Internal-Token":config.headerToken,Accept:"application/json",...(mutation?{"Content-Type":"application/json"}:{})},...(mutation?{body:JSON.stringify(mutation)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(mutation?30000:12000)});
  }catch{throw Error("Die AI-Workforce-Fassade für Teams ist nicht erreichbar. Bitte Status prüfen und nicht blind erneut speichern.");}
}
async function json(response:Response):Promise<unknown>{
  const raw=await response.text();
  if(raw.length>2_000_000)throw Error("Die AI-Workforce-Fassade für Teams hat eine zu große Antwort geliefert.");
  try{return JSON.parse(raw);}catch{throw Error("Die AI-Workforce-Fassade für Teams hat kein gültiges JSON geliefert.");}
}
// Gleichzeitige Leser teilen sich eine laufende Abfrage; danach wird wieder frisch gelesen (keine alten Teamfreigaben).
export function readWorkforceTeams(config:WorkforceConfig):Promise<PortalTeam[]>{
  return shareRead(sharedReadKey("teams",config.directoryUrl,config.headerToken),()=>fetchWorkforceTeams(config));
}
async function fetchWorkforceTeams(config:WorkforceConfig):Promise<PortalTeam[]>{
  const response=await request(config);
  if(!response.ok)throw Error("Die AI-Workforce-Fassade für Teams ist nicht verfügbar (HTTP "+response.status+"). Keine alten Teamfreigaben verwenden.");
  return parseWorkforceTeams(await json(response));
}
export async function mutateWorkforceTeam(config:WorkforceConfig, mutation:Mutation):Promise<boolean>{
  const response=await request(config,mutation);
  if(response.status===409)return false;
  if(!response.ok)throw Error("Die AI-Workforce-Fassade für Teams hat die Änderung nicht bestätigt. Bitte neu laden, nicht erneut senden.");
  const data=await json(response) as {version?:unknown;ok?:unknown;id?:unknown;mission?:unknown}|null;
  if(data?.version!==1||data.ok!==true||data.id!==mutation.id||(mutation.mission!==undefined&&data.mission!==mutation.mission))throw Error("Die AI-Workforce-Fassade für Teams hat die Änderung nicht eindeutig bestätigt. Bitte neu laden.");
  return true;
}
