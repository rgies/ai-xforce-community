import {readWorkforceConfig} from "@/lib/workforce-config";
import {parseInstalledPlugins,parsePluginDocument,type PluginDocument} from "@/lib/plugins";

/** Serverseitiger Aufruf der n8n-Fassade für Plugins (`plugins`) und Plugin-Seiten (`plugin/<id>`). Nie im Browser. */
/** `repair`: ein Update ist gescheitert und hat womöglich schon Workflows überschrieben; „repair“ spielt die installierte Version neu ein. */
export class PluginFacadeError extends Error{constructor(public status:number,message:string,public details:string[]=[],public repair=false){super(message);}}

export async function callPluginFacade(endpoint:string,body:object,timeoutMs=45000):Promise<unknown>{
  const config=readWorkforceConfig();if(!config)throw new PluginFacadeError(503,"AI-Workforce nicht verbunden.");
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new PluginFacadeError(409,"Ungültige Verzeichnis-URL.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/"+endpoint;
  const response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},
    body:JSON.stringify(body),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(timeoutMs)});
  const text=await response.text();
  if(text.length>2_000_000)throw new PluginFacadeError(502,"Antwort der Workforce zu groß.");
  let value:unknown=null;try{value=JSON.parse(text);}catch{value=null;}
  const v=value&&typeof value==="object"?value as {version?:unknown;error?:unknown;details?:unknown;repair?:unknown}:null;
  const error=v&&typeof v.error==="string"?v.error.slice(0,300):null;
  const details=Array.isArray(v?.details)?(v!.details as unknown[]).filter((d):d is string=>typeof d==="string").map(d=>d.slice(0,200)).slice(0,10):[];
  if(!response.ok){
    if(response.status===404&&!error)throw new PluginFacadeError(404,endpoint==="plugins"?"Plugins sind in dieser Workforce noch nicht eingerichtet (n8n-Update nötig).":"Das Plugin bietet keine Seite an oder ist nicht installiert.");
    if(error&&[400,404,409,422,502].includes(response.status))throw new PluginFacadeError(response.status,error,details,v?.repair===true);
    throw new PluginFacadeError(502,"Antwort der Workforce nicht eindeutig. Bitte Stand prüfen und nicht blind wiederholen.");
  }
  if(response.status===207&&error)throw new PluginFacadeError(207,error,details);
  return value;
}

/** Antwort auf eine Leseaktion (`view`). Der Inhalt geht nur an den Browser, nie in Portal-Daten oder Logs. */
export function pluginDocument(result:unknown):PluginDocument{
  const document=parsePluginDocument((result as {document?:unknown}|null)?.document);
  if(!document)throw new PluginFacadeError(502,"Das Plugin liefert keinen lesbaren Inhalt.");
  return document;
}

/** Anzahl installierter Plugins (Limit „Plugins“). Ein Plugin zählt als Einheit, egal wie viele Werkzeuge und Skills es mitbringt. */
export async function readInstalledPluginCount():Promise<number>{
  const plugins=parseInstalledPlugins(await callPluginFacade("plugins",{action:"list"}));
  if(!plugins)throw new PluginFacadeError(502,"Ungültige Antwort der Workforce.");
  return plugins.length;
}
