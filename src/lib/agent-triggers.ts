// Auslöser der KI-Mitarbeiter (Fassade `triggers-api`, v1 Art E-Mail) und Whitelist (`email-allowlist-api`): Typen, strenge Prüfung, Anzeigetexte.
const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==="object"&&!Array.isArray(v);
const str=(v:unknown,max:number)=>typeof v==="string"?v.slice(0,max):"";
const date=(v:unknown)=>typeof v==="string"&&v&&Number.isFinite(Date.parse(v))?v:null;
const ID=(v:unknown):v is number=>Number.isSafeInteger(v)&&(v as number)>0;
const HOST=/^[a-z0-9.-]{1,253}$/;

export type TriggerStatus="active"|"paused"|"error"|"unknown";
export type AgentTrigger={id:number;memberId:number;type:string;name:string;routeKey:string;status:TriggerStatus;statusDetail:string;resumedAt:string|null;checkedAt:string|null;authservId:string};
/** Für Berechtigte ohne Verwaltungsrecht: nur Art, Name und Status. */
export type TriggerSummary=Pick<AgentTrigger,"id"|"type"|"name"|"status">;
export type TriggerType={type:string;label:string;available:boolean;requirement:string;readyMemberIds:number[];plugin?:string;routeKeyLabel?:string};
export type IngressEntry={id:number;receivedAt:string|null;sender:string;senderClass:string;subject:string;status:string;reason:string};
export type TriggerRequest=
  |{action:"create";memberId:number;type:"email";settings:{authservId:string};name?:string}
  |{action:"create";memberId:number;type:string;routeKey:string;name?:string}
  |{action:"update";id:number;name?:string;settings?:{authservId:string}}
  |{action:"pause"|"resume"|"remove";id:number}
  |{action:"log";id:number;limit:number};
/** Verwaltung (Anlegen, Ändern, Entfernen) nur Administratoren; Betrieb (Pausieren, Fortsetzen, Eingänge) auch Systembetreuer. */
export const MANAGE_ACTIONS=["create","update","remove"] as const;

export function parseTriggerRequest(v:unknown):TriggerRequest|null{
  if(!isRecord(v)||typeof v.action!=="string")return null;
  const name=v.name===undefined?undefined:typeof v.name==="string"&&v.name.trim()&&v.name.trim().length<=80&&!/[\u0000-\u001f\u007f]/.test(v.name)?v.name.trim():null;
  const auth=(x:unknown)=>{if(!isRecord(x)||Object.keys(x).some(k=>k!=="authservId"))return null;const a=String(x.authservId??"").trim().toLowerCase();return HOST.test(a)?{authservId:a}:null;};
  if(v.action==="create"){
    // Plugin-Art (ab Plugin-Vertrag 6): Kennung beim Anbieter statt Einstellungen; ob die Art existiert, prüft die Workforce.
    if(ID(v.memberId)&&typeof v.type==="string"&&v.type!=="email"&&/^[a-z][a-z0-9-]{1,30}$/.test(v.type)&&name!==null&&v.settings===undefined){
      const routeKey=String(v.routeKey??"").trim();return /^[A-Za-z0-9._:+-]{1,120}$/.test(routeKey)?{action:"create",memberId:v.memberId,type:v.type,routeKey,...(name?{name}:{})}:null;}
    if(!ID(v.memberId)||v.type!=="email"||name===null)return null;
    const settings=auth(v.settings);if(!settings)return null;
    return {action:"create",memberId:v.memberId,type:"email",settings,...(name?{name}:{})};
  }
  if(!ID(v.id))return null;
  if(v.action==="update"){
    if(name===null||(name===undefined&&v.settings===undefined))return null;
    const settings=v.settings===undefined?undefined:auth(v.settings);if(settings===null)return null;
    return {action:"update",id:v.id,...(name?{name}:{}),...(settings?{settings}:{})};
  }
  if(v.action==="pause"||v.action==="resume"||v.action==="remove")return {action:v.action,id:v.id};
  if(v.action==="log"){const limit=v.limit===undefined?20:v.limit;return Number.isSafeInteger(limit)&&(limit as number)>=1&&(limit as number)<=100?{action:"log",id:v.id,limit:limit as number}:null;}
  return null;
}

export function parseTriggers(v:unknown):AgentTrigger[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.triggers))return null;
  const out:AgentTrigger[]=[];
  for(const t of v.triggers.slice(0,500)){
    if(!isRecord(t)||!ID(t.id)||!ID(t.memberId))continue;
    const status=["active","paused","error"].includes(t.status as string)?t.status as TriggerStatus:"unknown";
    out.push({id:t.id,memberId:t.memberId,type:str(t.type,30),name:str(t.name,80),routeKey:str(t.routeKey,254),status,statusDetail:str(t.statusDetail,300),
      resumedAt:date(t.resumedAt),checkedAt:date(t.checkedAt),authservId:isRecord(t.settings)?str(t.settings.authservId,253):""});
  }
  return out;
}
export function parseTriggerTypes(v:unknown):TriggerType[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.types))return null;
  return v.types.slice(0,20).filter(isRecord).filter(t=>typeof t.type==="string"&&/^[a-z][a-z0-9-]{0,29}$/.test(t.type)).map(t=>({type:t.type as string,label:str(t.label,80)||String(t.type),
    available:t.available===true,requirement:str(t.requirement,300),readyMemberIds:Array.isArray(t.readyMemberIds)?t.readyMemberIds.filter(ID):[],
    ...(typeof t.plugin==="string"&&/^[a-z0-9-]{1,40}$/.test(t.plugin)?{plugin:t.plugin}:{}),...(str(t.routeKeyLabel,60)?{routeKeyLabel:str(t.routeKeyLabel,60)}:{})}));
}
export function parseIngress(v:unknown):IngressEntry[]|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.entries))return null;
  return v.entries.slice(0,100).filter(isRecord).filter(e=>ID(e.id)).map(e=>({id:e.id as number,receivedAt:date(e.receivedAt),sender:str(e.sender,254),senderClass:str(e.senderClass,30),
    subject:str(e.subject,200),status:str(e.status,30),reason:str(e.reason,40)}));
}
export const summarizeTriggers=(rows:AgentTrigger[]):TriggerSummary[]=>rows.map(({id,type,name,status})=>({id,type,name,status}));

const REASONS:Record<string,string>={
  not_allowed:"Absender nicht erlaubt",not_public:"Absender der Whitelist · KI-Mitarbeiter ist nicht Public",auth_failed:"Echtheit nicht bestätigt (DMARC)",
  auth_unconfigured:"Echtheit nicht prüfbar · authserv-id fehlt",auto_reply:"Automatische Mail",own_agent:"Eigener KI-Mitarbeiter · dafür gibt es Internal Talk",
  rate_limit:"Mengenbremse · 20 Läufe je Stunde erreicht",rate_limit_sender:"Mengenbremse · 5 Läufe je Absender erreicht",paused:"Während Pause eingegangen",
  no_sender:"Ohne Absender",no_message_id:"Ohne Nachrichten-ID",empty:"Leere Nachricht",already_received:"Schon empfangen",run_failed:"Lauf fehlgeschlagen"};
/** Ergebnis eines Eingangsbelegs für die Anzeige. */
export function ingressResult(e:Pick<IngressEntry,"status"|"reason">):{label:string;tone:"ok"|"warn"|"error"|"neutral"}{
  if(e.status==="done")return {label:"Bearbeitet",tone:"ok"};
  if(e.status==="accepted"||e.status==="processing")return {label:"In Bearbeitung",tone:"neutral"};
  if(e.status==="duplicate")return {label:"Doppelt",tone:"neutral"};
  if(e.status==="failed")return {label:REASONS[e.reason]??"Lauf fehlgeschlagen",tone:"error"};
  return {label:REASONS[e.reason]??"Nicht bearbeitet",tone:e.reason==="auth_failed"||e.reason==="auth_unconfigured"?"warn":"neutral"};
}
/** Wer einen E-Mail-Auslöser auslösen darf (folgt aus der Erreichbarkeit der Personalakte). */
export const senderRule=(reachability:"internal"|"public"|undefined)=>reachability==="public"?"Intern und Absender der Whitelist · Wirkung nach außen nur mit Freigabe":"Nur intern";
export const statusLabel=(s:TriggerStatus)=>({active:"Aktiv",paused:"Pausiert",error:"Fehler",unknown:"Unbekannt"})[s];

// ---------------- Whitelist ----------------
export type AllowlistEntry={id:number;pattern:string;kind:"internal"|"external";use:"sender"|"recipient"|"both";note:string};
export type AllowlistRequest=
  |{action:"set";pattern:string;kind:"internal"|"external";use:"sender"|"recipient"|"both";note:string;id?:number}
  |{action:"remove";id:number}|{action:"check";address:string};
// E-Mail-Muster oder Telefonnummer (+E.164, exakt) für Plugin-Auslöser wie WhatsApp.
export const PATTERN=/^((\*|[a-z0-9._%+-]+)@[a-z0-9-]+(\.[a-z0-9-]+)+|\+[1-9][0-9]{6,14})$/;
export function parseAllowlistRequest(v:unknown):AllowlistRequest|null{
  if(!isRecord(v))return null;
  if(v.action==="remove")return ID(v.id)?{action:"remove",id:v.id}:null;
  if(v.action==="check"){const a=String(v.address??"").trim().toLowerCase();return a.length<=254&&/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(a)?{action:"check",address:a}:null;}
  if(v.action!=="set")return null;
  const pattern=String(v.pattern??"").trim().toLowerCase(),note=String(v.note??"").trim();
  if(pattern.length>254||!PATTERN.test(pattern)||!["internal","external"].includes(v.kind as string)||!["sender","recipient","both"].includes(v.use as string)||note.length>200||/[\u0000-\u001f]/.test(note))return null;
  if(v.id!==undefined&&!ID(v.id))return null;
  return {action:"set",pattern,kind:v.kind as "internal"|"external",use:v.use as "sender"|"recipient"|"both",note,...(v.id!==undefined?{id:v.id as number}:{})};
}
export function parseAllowlist(v:unknown):{approvalRecipient:string;entries:AllowlistEntry[]}|null{
  if(!isRecord(v)||v.version!==1||!Array.isArray(v.entries))return null;
  const entries=v.entries.slice(0,1000).filter(isRecord).filter(e=>ID(e.id)&&typeof e.pattern==="string"&&["internal","external"].includes(e.kind as string)&&["sender","recipient","both"].includes(e.use as string))
    .map(e=>({id:e.id as number,pattern:str(e.pattern,254),kind:e.kind as AllowlistEntry["kind"],use:e.use as AllowlistEntry["use"],note:str(e.note,200)}));
  return {approvalRecipient:str(v.approvalRecipient,254),entries};
}
export type AllowlistCheck={address:string;internal:boolean;sender:boolean;recipient:boolean;matches:string[]};
export function parseAllowlistCheck(v:unknown):AllowlistCheck|null{
  if(!isRecord(v)||typeof v.address!=="string")return null;
  return {address:str(v.address,254),internal:v.internal===true,sender:v.sender===true,recipient:v.recipient===true,matches:Array.isArray(v.matches)?v.matches.filter(m=>typeof m==="string").slice(0,20) as string[]:[]};
}
