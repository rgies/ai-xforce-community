import type { WorkforceConfig } from "@/lib/workforce-config";
import type { ChatAttachmentInput } from "@/lib/chat-attachment-policy";
import { workforceAttachmentBody } from "@/lib/workforce-gateway";

export class TeamGatewayError extends Error {
  constructor(public readonly status: number, message:string) { super(message); }
}
/** Same authenticated adjacent facade as the single-agent chat; no n8n REST or DB access. */
export async function postTeamRequest(config:WorkforceConfig,payload:Record<string,unknown>,attachments:readonly ChatAttachmentInput[]=[]):Promise<unknown>{
  const url=new URL(config.directoryUrl);
  if(!url.pathname.endsWith("/directory"))throw new TeamGatewayError(502,"Team-Schnittstelle nicht konfiguriert.");
  url.pathname=url.pathname.slice(0,-"/directory".length)+"/team";
  const body=workforceAttachmentBody(payload,attachments);
  let response:Response;
  try {
    response=await fetch(url,{method:"POST",headers:{"X-Internal-Token":config.headerToken,...(typeof body==="string"?{"Content-Type":"application/json"}:{}),Accept:"application/json"},body,cache:"no-store",redirect:"error",signal:AbortSignal.timeout(payload.action==="plan"||payload.action==="revise"?180000:12000)});
  } catch {throw new TeamGatewayError(502,"Team-Anfrage konnte nicht bestätigt werden. Bitte Status aktualisieren, nicht erneut senden.");}
  if(!response.ok)throw new TeamGatewayError(response.status===409?409:502,response.status===409?"Planstatus oder Version hat sich geändert. Bitte Verlauf aktualisieren.":"Team-Schnittstelle nicht verfügbar oder Auftrag nicht bestätigt. Bitte Status prüfen.");
  const raw=await response.text();
  if(raw.length>4_000_000)throw new TeamGatewayError(502,"Team-Antwort zu groß.");
  try{return JSON.parse(raw);}catch{throw new TeamGatewayError(502,"Ungültige Team-API-Antwort.");}
}
