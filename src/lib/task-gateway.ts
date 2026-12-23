import type {WorkforceConfig} from "@/lib/workforce-config";
export class TaskGatewayError extends Error{constructor(public readonly status:number,message:string){super(message);}}
export async function postTaskRequest(config:WorkforceConfig,payload:Record<string,unknown>,timeoutMs=30000):Promise<unknown>{
 const url=new URL(config.directoryUrl);
 if(!url.pathname.endsWith("/directory"))throw new TaskGatewayError(409,"Auftrags-Schnittstelle nicht konfiguriert.");
 url.pathname=url.pathname.slice(0,-"/directory".length)+"/tasks";
 let response:Response;
 try{response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(timeoutMs)});}
 catch{throw new TaskGatewayError(502,"Auftrags-Anfrage nicht bestätigt. Bitte Status prüfen; nicht blind erneut starten.");}
 if(!response.ok){
   if(response.status===404)throw new TaskGatewayError(payload.action==="detail"?404:503,payload.action==="detail"?"Auftrag nicht verfügbar.":"Auftrags-API nicht eingerichtet oder nicht erreichbar.");
   if(response.status===403)throw new TaskGatewayError(403,"Für diese Auftragsaktion fehlt die Berechtigung.");
   if(response.status===409)throw new TaskGatewayError(409,"Auftragsstatus oder Zuordnung hat sich geändert. Bitte erneut öffnen und prüfen.");
   if(response.status===429)throw new TaskGatewayError(429,"Verbrauchslimit erreicht. Der Auftrag bleibt offen und kann nach dem Reset gestartet werden; den Zeitpunkt nennt der Hinweis oben auf der Seite.");
   if(response.status===400)throw new TaskGatewayError(400,"Auftrags-Eingabe wurde abgelehnt.");
   throw new TaskGatewayError(502,"Auftrags-Schnittstelle nicht verfügbar oder Änderung nicht bestätigt.");
 }
 const raw=await response.text();if(raw.length>4_000_000)throw new TaskGatewayError(502,"Auftrags-Antwort zu groß.");
 try{return JSON.parse(raw);}catch{throw new TaskGatewayError(502,"Ungültige Auftrags-Antwort.");}
}
